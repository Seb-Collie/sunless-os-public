#!/usr/bin/env python3
"""Sunless-owned local runtime. JSONL on stdin/stdout; model execution via Codex App Server.

Only an explicit run command claims a saved queued goal. No chat history is read.
State is persisted by actual model/tool lifecycle, independently of Dot hooks.
"""
from __future__ import annotations
import argparse
import concurrent.futures
import datetime
import fcntl
import json
import os
from pathlib import Path
import queue
import signal
import subprocess
import sys
import threading
import time
import uuid

import sunless
import bounded_verification as bounded
from providers import GrokBuildReadOnlyProvider, GrokBuildTextProvider, JobProvider, SimulatedProvider
from provider_router import AUTOMATIC, choose_provider
from review import review_batch

SOURCE = 'sunless-runtime'
BUNDLED_CODEX = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex'
HUBS = {1: ('Saint', 0, 'Bright Castle'), 2: ('Serpent', 1, 'Chained Isles'),
        3: ('Mimic', 4, 'Nameless Temple'), 4: ('Fiend', 3, 'Godgrave'),
        5: ('Nightmare', 2, 'Hollow Mountains')}
TERMINAL = {'complete', 'failed', 'cancelled'}
MAX_MODEL_TURNS = 4
MAX_CHILDREN = 2
MAX_GOAL_TASKS = 10
MAX_ASSIGNMENT_TASKS_SCAN = 256
ASSIGNMENT_MILESTONE_KINDS = {'delegated': 'delegated', 'started': 'runtime-event',
                             'blocked': 'blocked', 'failed': 'failed', 'complete': 'complete'}
DELEGATE_TOOL = {'type': 'function', 'name': 'delegate_tasks',
    'description': 'Create one or two independent helper agents in your workspace and wait for their real results. Give each a separate file/task scope. You can create at most two helpers total; helpers cannot delegate. You remain responsible for reviewing their results. Do not use for trivial work.',
    'inputSchema': {'type': 'object', 'additionalProperties': False, 'required': ['tasks'],
        'properties': {'tasks': {'type': 'array', 'minItems': 1, 'maxItems': MAX_CHILDREN,
            'items': {'type': 'object', 'additionalProperties': False,
                'required': ['title', 'instructions'], 'properties': {
                    'title': {'type': 'string', 'minLength': 1, 'maxLength': 160},
                    'instructions': {'type': 'string', 'minLength': 1, 'maxLength': 6000}}}}}}}

INSTRUCTIONS = '''You are executing a user-authorized Sunless OS goal in the provided local project.
Stay within the assigned task and project. Never inspect private chats or credential files.
Do not modify .sunless, runtime ledgers, hook configuration or trust state. Do not publish
mission/start/update events or run bridge reporting commands: the runtime owns reporting.
Delegate only through the provided delegate_tasks tool, if present. Do not use any other agent spawning mechanism. Helper agents cannot delegate. Do not send messages,
publish, deploy, or perform irreversible external actions without explicit authorization.
Return only the requested structured final result, honestly distinguishing failure from success.
Use relative project paths for artifacts. Existing unrelated files must be preserved.'''


def uid(prefix):
    return prefix + '-' + uuid.uuid4().hex


def record_assignment_event(state, kind, task, stage=None, *, detail=None):
    """Attach a write-time witness only to canonical local shadow milestones."""
    sunless.event(state, kind, task['id'], task['detail'] if detail is None else detail)
    if (ASSIGNMENT_MILESTONE_KINDS.get(stage) != kind or task.get('source') != SOURCE
            or type(task.get('depth')) is not int or task['depth'] != 1
            or type(task.get('agent')) is not int or task['agent'] not in range(6)):
        return
    tasks = state['tasks']
    if len(tasks) > MAX_ASSIGNMENT_TASKS_SCAN:
        return  # The consumer cannot verify uniqueness outside this same bound.
    parent_id = task.get('parentTaskId')
    if not isinstance(parent_id, str) or not parent_id or parent_id == task['id']:
        return
    parents = [record for record in tasks if isinstance(record, dict) and record.get('id') == parent_id]
    children = [record for record in tasks if isinstance(record, dict) and record.get('id') == task['id']]
    if len(parents) != 1 or len(children) != 1 or children[0] is not task:
        return
    parent = parents[0]
    if (type(parent.get('depth')) is not int or parent['depth'] != 0
            or type(parent.get('agent')) is not int or parent['agent'] != 6 or parent.get('source') != SOURCE
            or parent.get('missionId') != task.get('missionId') or parent.get('requestId') != task.get('requestId')):
        return
    proof = {'taskId': task['id'], 'parentTaskId': parent_id,
             'missionId': task.get('missionId'), 'requestId': task.get('requestId'),
             'taskCreatedAt': task.get('createdAt'), 'parentCreatedAt': parent.get('createdAt')}
    if any(not isinstance(value, str) or not 0 < len(value) <= 200 for value in proof.values()):
        return
    try:
        child_at = datetime.datetime.fromisoformat(proof['taskCreatedAt'])
        parent_at = datetime.datetime.fromisoformat(proof['parentCreatedAt'])
        if parent_at.utcoffset() != datetime.timedelta(0) or child_at.utcoffset() != datetime.timedelta(0) or parent_at > child_at:
            return
    except ValueError:
        return
    state['events'][-1]['assignmentTrail'] = {**proof, 'version': 1, 'source': SOURCE,
                                             'slot': task['agent'], 'stage': stage,
                                             'recordedAt': state['events'][-1]['at']}


def object_schema(properties):
    return {'type': 'object', 'properties': properties,
            'required': list(properties), 'additionalProperties': False}


def plan_schema(hubs):
    return object_schema({'summary': {'type': 'string'}, 'tasks': {'type': 'array',
        'minItems': len(hubs), 'maxItems': len(hubs), 'items': object_schema({
            'hub': {'type': 'integer', 'enum': hubs}, 'title': {'type': 'string'},
            'instructions': {'type': 'string'}})}})


RESULT_SCHEMA = object_schema({'status': {'type': 'string', 'enum': ['complete', 'failed']},
    'summary': {'type': 'string'}, 'artifacts': {'type': 'array', 'items': {'type': 'string'}}})


class Cancelled(Exception):
    pass


class AppServer:
    """A single owned app-server process; no attach/read/resume of existing chats."""
    def __init__(self, executable, notify):
        self.notify = notify
        self.pending = {}
        self.lock = threading.RLock()
        self.counter = 0
        self.close_lock = threading.Lock()
        self.reaped = False
        self.closed = False
        self.process = subprocess.Popen([executable, '-c', 'features.hooks=false', '-c', 'features.multi_agent=false', '-c', 'features.multi_agent_v2=false', 'app-server', '--stdio'],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            text=True, bufsize=1, start_new_session=True)
        self.reader = threading.Thread(target=self._read, daemon=True)
        self.reader.start()

    def send(self, value):
        with self.lock:
            if self.closed:
                raise RuntimeError('Model runtime disconnected')
            self.process.stdin.write(json.dumps(value) + '\n')
            self.process.stdin.flush()

    def request(self, method, params, timeout=30):
        future = concurrent.futures.Future()
        with self.lock:
            self.counter += 1
            ident = self.counter
            self.pending[ident] = future
        try:
            self.send({'id': ident, 'method': method, 'params': params})
            return future.result(timeout=timeout)
        finally:
            with self.lock:
                self.pending.pop(ident, None)

    def _read(self):
        try:
            for line in self.process.stdout:
                try:
                    message = json.loads(line)
                    if 'method' in message:
                        self.notify(message)
                    elif 'id' in message:
                        with self.lock:
                            future = self.pending.get(message['id'])
                        if future and not future.done():
                            if 'error' in message:
                                future.set_exception(RuntimeError(str(message['error'])))
                            else:
                                future.set_result(message.get('result', {}))
                except (ValueError, KeyError, TypeError):
                    continue
        finally:
            with self.lock:
                self.closed = True
                for future in self.pending.values():
                    if not future.done():
                        future.set_exception(RuntimeError('Model runtime disconnected'))
            self.notify({'method': 'sunless/disconnected', 'params': {}})

    def initialize(self):
        self.request('initialize', {'clientInfo': {'name': 'sunless-os', 'version': '1.0'},
                                   'capabilities': {'experimentalApi': True}})
        self.send({'method': 'initialized', 'params': {}})

    def close(self):
        # The server owns a fresh process group, including its running tools.
        # Stop that entire group; never target the desktop app or other chats.
        with self.close_lock:
            if self.reaped:
                return
            try:
                os.killpg(self.process.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
            try:
                self.process.wait(timeout=2)
            except subprocess.TimeoutExpired:
                pass
            try:
                os.killpg(self.process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            self.process.wait(timeout=2)
            self.reaped = True


class Turn:
    def __init__(self, job, task_id, assignment=None):
        self.assignment = assignment or {}
        self.child_cancel = threading.Event()
        self.child_cancel_context = {'reason': 'Managing shadow ended before this helper finished'}
        self.delegations = []
        self.tool_calls = {}
        self.delegated_count = 0
        self.job = job
        self.task_id = task_id
        self.thread_id = None
        self.turn_id = None
        self.done = threading.Event()
        self.text = ''
        self.status = None
        self.error = None
        self.items = {}


class Runtime:
    def __init__(self, store, root, emit, server_factory=AppServer, executable=BUNDLED_CODEX, timeout=600, provider: JobProvider | None = None, grok_factory=None, grok_ready=None):
        self.store = Path(store).resolve()
        self.root = Path(root).resolve()
        if not self.root.is_dir():
            raise ValueError('Project root does not exist')
        self.emit = emit
        self.timeout = timeout
        self.provider = provider
        self.grok_factory = grok_factory
        self.grok_ready = grok_ready or (lambda: grok_factory is not None)
        self.lock = threading.RLock()
        self.turns = {}
        self.approvals = {}
        self.jobs = {}
        self.queue = queue.Queue()
        self.model_slots = threading.BoundedSemaphore(MAX_MODEL_TURNS)
        self.stopping = threading.Event()
        # One runtime owns each store. This also makes interruption recovery race-free.
        self.store.mkdir(parents=True, exist_ok=True)
        self.owner_lock = (self.store / 'runtime.lock').open('a')
        try:
            fcntl.flock(self.owner_lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            self.owner_lock.close()
            raise RuntimeError('Another Sunless runtime already owns this store')
        self.server = None
        self.emit({'type': 'runtime', 'status': 'starting', 'message': 'Starting the local model runtime'})
        try:
            self.recover()
            if self.provider is None:
                try:
                    self.server = server_factory(executable, self.on_message)
                    self.server.initialize()
                except Exception:
                    if self.grok_factory is None:
                        raise
                    if self.server is not None:
                        self.server.close()
                    self.server = None
        except BaseException:
            if self.server:
                self.server.close()
            self.owner_lock.close()
            raise
        self.worker = threading.Thread(target=self._work, daemon=True)
        self.worker.start()
        message = (self.provider.label + ' ready.' if self.provider is not None
                   else 'Sunless is ready to receive goals' if self.server is not None
                   else 'Codex is disconnected. Grok Build can run separately.')
        self.emit({'type': 'runtime', 'status': 'ready', 'message': message})

    def recover(self):
        def apply(state):
            for request in state.get('requests', []):
                if request.get('owner') == SOURCE and request.get('status') not in TERMINAL | {'queued'}:
                    request['status'] = 'failed'
                    detail = 'The previous local runtime stopped before this goal finished. Retry to run it again.'
                    request['outcome'] = {'status': 'failed', 'detail': detail, 'at': sunless.now()}
                    sunless.request_defaults(request)
                    sunless.change_request(state, request, 'runtime-interrupted', detail)
            for task in state.get('tasks', []):
                if task.get('source') == SOURCE and task.get('status') not in TERMINAL:
                    task.update(status='failed', detail='Local runtime interrupted before completion', updatedAt=sunless.now())
                    sunless.event(state, 'runtime-interrupted', task['id'], task['detail'])
        sunless.mutate(self.store, apply)

    def update_task(self, task_id, status=None, detail=None, *, trail_started=False, **fields):
        def apply(state):
            task = next(t for t in state['tasks'] if t['id'] == task_id and t.get('source') == SOURCE)
            if task['status'] in TERMINAL and status not in TERMINAL:
                return
            previous_status = task['status']
            first_turn = (trail_started and not task.get('turnId') and isinstance(fields.get('turnId'), str)
                          and bool(fields['turnId']))
            if status:
                task['status'] = status
            if detail:
                task['detail'] = str(detail)[:4000]
            task.update(fields, updatedAt=sunless.now())
            stage = ('started' if first_turn else
                     status if status in {'blocked', 'failed', 'complete'} and status != previous_status else None)
            record_assignment_event(state, status or 'runtime-event', task, stage)
        sunless.mutate(self.store, apply)

    def request_status(self, job, status, detail, artifacts=None):
        def apply(state):
            request = next(r for r in state['requests'] if r['id'] == job['id'])
            if request.get('owner') != SOURCE:
                raise RuntimeError('Goal ownership changed')
            if request['status'] in TERMINAL:
                return
            request['status'] = status
            if artifacts:
                request['artifacts'] = list(dict.fromkeys(request['artifacts'] + artifacts))
            request['outcome'] = ({'status': status, 'detail': detail[:4000], 'at': sunless.now()}
                                  if status in TERMINAL else None)
            sunless.change_request(state, request, 'runtime-' + status, detail[:4000])
        sunless.mutate(self.store, apply)

    def submit(self, request_id):
        if self.stopping.is_set():
            raise RuntimeError('Local runtime is unavailable')
        with self.lock:
            if request_id in self.jobs:
                raise ValueError('This goal is already running')
            def apply(state):
                request = next((r for r in state.get('requests', []) if r['id'] == request_id), None)
                if not request or request.get('status') != 'queued':
                    raise ValueError('Only an existing queued goal can run')
                hubs = request.get('hubs', [])
                requested = request.get('provider', 'codex')
                bounded_payload = request.get('boundedVerification')
                is_bounded = bounded_payload is not None
                if is_bounded:
                    bounded.validate_stored_bounded(bounded_payload)
                    if not isinstance(hubs, list) or hubs:
                        raise ValueError('Workspaces are not allowed with bounded verification')
                    if requested not in ('auto', 'grok-build'):
                        raise ValueError('Invalid provider for bounded verification')
                    if bounded.already_attempted(request):
                        raise ValueError('Bounded verification already attempted for this goal')
                if (requested not in AUTOMATIC or not isinstance(hubs, list)
                        or any(type(h) is not int or h not in HUBS for h in hubs)
                        or len(set(hubs)) != len(hubs) or (requested == 'codex' and not hubs and not is_bounded)
                        or (requested == 'grok-build' and hubs)
                        or not isinstance(request.get('goal'), str) or not request['goal'].strip()
                        or len(request['goal']) > 2000):
                    raise ValueError('Invalid goal or workspace selection')
                sunless.request_defaults(request)
                sunless.request_history(request, 'before-runtime-claim')
                if is_bounded:
                    route, reason = bounded.resolve_route(
                        requested, self.provider is not None, self.grok_ready(),
                    )
                else:
                    route, reason = choose_provider(requested, request['goal'],
                        self.provider is not None or self.grok_ready(),
                        request.get('resolvedProvider'), request.get('routingReason'))
                request.update(resolvedProvider=route, routingReason=reason)
                effective_hubs = [] if is_bounded else ((hubs or list(HUBS)) if route == 'codex' else [])
                mid, tid = uid('mission'), uid('sunless')
                state['missions'].append({'id': mid, 'goal': request['goal'], 'taskIds': [tid],
                    'source': SOURCE, 'requestId': request_id, 'createdAt': sunless.now()})
                label = self.provider.label if self.provider is not None else ('Grok Build' if route == 'grok-build' else 'Sunless')
                waiting = 'Waiting for ' + label
                state['tasks'].append(self.task(tid, 6, label + ' · ' + request['goal'][:100], mid, request_id,
                                                'queued', waiting))
                request.update(owner=SOURCE, source=SOURCE, status='working', claimedAt=sunless.now())
                request['missionIds'].append(mid)
                request['taskIds'].append(tid)
                sunless.change_request(state, request, 'runtime-claimed', 'Accepted by the local Sunless runtime')
                payload = {'id': request_id, 'goal': request['goal'], 'hubs': effective_hubs[:],
                           'mission': mid, 'task': tid, 'provider': route}
                if is_bounded:
                    payload['bounded'] = True
                return payload
            job = sunless.mutate(self.store, apply)
            job['cancel'] = threading.Event()
            job['active'] = False
            job['finished'] = False
            job['child_results'] = {}
            self.jobs[request_id] = job
            self.queue.put(job)
        self.emit({'type': 'runtimeAccepted', 'requestId': request_id})

    @staticmethod
    def task(tid, agent, title, mission, request, status, detail, parent=None, depth=None, hub=None):
        return {'id': tid, 'agent': agent, 'title': title, 'status': status, 'detail': detail,
                'source': SOURCE, 'missionId': mission, 'requestId': request, 'createdAt': sunless.now(),
                'updatedAt': sunless.now(), 'artifacts': [], 'progress': None,
                'parentTaskId': parent, 'depth': (0 if agent == 6 else 1) if depth is None else depth,
                'hub': (0 if agent == 6 else sunless.HUBS[agent]) if hub is None else hub,
                'phase': 'waiting' if status == 'queued' else 'planning', 'activity': None}

    def _work(self):
        while True:
            job = self.queue.get()
            if job is None:
                return
            with self.lock:
                if job['finished']:
                    self.queue.task_done()
                    continue
                job['active'] = True
            try:
                if job.get('bounded'):
                    provider = self.provider if self.provider is not None else self.grok_factory()
                    self.run_bounded_verification(job, provider)
                elif self.provider is not None:
                    self.run_provider(job, self.provider)
                elif job['provider'] == 'grok-build':
                    if self.grok_factory is None:
                        raise RuntimeError('Grok Build is not configured.')
                    self.run_provider(job, self.grok_factory())
                else:
                    if self.server is None or self.server.closed:
                        raise RuntimeError('Codex is disconnected. Nothing was sent to Grok Build.')
                    self.run_goal(job)
            except Cancelled:
                self.finish(job, 'cancelled', 'Goal cancelled. Any completed files are preserved.')
            except Exception as exc:
                with self.lock:
                    label = self.provider.label if self.provider is not None else ('Grok Build' if job['provider'] == 'grok-build' else 'Sunless')
                    if job['cancel'].is_set() or self.stopping.is_set():
                        self.finish(job, 'cancelled', label + ': cancelled.')
                    else:
                        self.finish(job, 'failed', label + ' could not finish this goal: ' + str(exc))
            finally:
                with self.lock:
                    if self.jobs.get(job['id']) is job:
                        self.jobs.pop(job['id'], None)
                self.queue.task_done()

    def finish(self, job, status, detail, artifacts=None):
        with self.lock:
            if job['finished']:
                return
            artifacts = artifacts or []
            def apply(state):
                for task in state['tasks']:
                    if task.get('missionId') == job['mission'] and task.get('source') == SOURCE:
                        for path in task.get('artifacts', []):
                            if path not in artifacts:
                                try:
                                    approved = self.validate_result({'status':'complete','summary':'Verify output','artifacts':[path]})
                                except (ValueError,OSError,TypeError,RuntimeError):
                                    continue
                                artifacts.extend(approved['artifacts'])
                        if task['status'] not in TERMINAL or task['id'] == job['task']:
                            task.update(status=status, detail=detail[:4000], updatedAt=sunless.now(), phase='reviewing' if status == 'complete' else 'waiting', activity=None)
                            record_assignment_event(state, status, task, 'failed' if status == 'failed' else None)
            sunless.mutate(self.store, apply)
            self.request_status(job, status, detail, artifacts)
            job['finished'] = True
            self.emit({'type': 'runtimeResult', 'requestId': job['id'], 'status': status,
                       'detail': detail[:4000], 'artifacts': artifacts})

    def check_cancel(self, job, assignment=None):
        if self.stopping.is_set():
            raise Cancelled('Local runtime stopped before this task finished')
        if job['cancel'].is_set():
            raise Cancelled('Shadow stopped at your request')
        if assignment and assignment.get('cancel') and assignment['cancel'].is_set():
            raise Cancelled(assignment.get('cancel_context', {}).get('reason',
                            'Managing shadow ended before this helper finished'))

    def run_provider(self, job, provider):
        self.check_cancel(job)
        self.update_task(job['task'], 'working', provider.label + ' is running', phase='working')
        result = provider.run(job['goal'], lambda: self.check_cancel(job))
        # Serialize the last check and final write with an explicit cancellation.
        with self.lock:
            self.check_cancel(job)
            self.finish(job, 'complete', provider.label + ': ' + result.summary)

    def run_bounded_verification(self, job, provider):
        request_id = job['id']
        self.check_cancel(job)
        self.update_task(job['task'], 'working', provider.label + ' is drafting', phase='working')
        bounded.append_stage(self.store, request_id, 'draft', 'started')
        draft_result = provider.run(job['goal'], lambda: self.check_cancel(job))
        raw_draft = str(draft_result.summary or '')
        draft_reason = bounded.draft_unacceptable_for_verification(raw_draft)
        draft = bounded.cap_draft(raw_draft)
        bounded.persist_draft_result(self.store, request_id, draft)
        self.check_cancel(job)

        def finalize(stage_status, finish_status, receipt_summary):
            receipt = bounded.compose_receipt(
                bounded.cap_draft(raw_draft),
                receipt_summary,
            )
            with self.lock:
                self.check_cancel(job)
                bounded.append_stage(self.store, request_id, 'verification', stage_status)
                bounded.mark_bounded_finished(self.store, request_id)
                self.finish(job, finish_status, provider.label + ': ' + receipt)

        if draft_reason:
            bounded.append_stage(self.store, request_id, 'draft', 'needs-review')
            finalize('needs-review', 'failed', draft_reason)
            return

        bounded.append_stage(self.store, request_id, 'draft', 'complete')
        self.check_cancel(job)

        ledger = sunless.read_ledger(self.store)
        request = next(r for r in ledger['requests'] if r['id'] == request_id)
        bounded.validate_stored_bounded(request['boundedVerification'])
        criteria = request['boundedVerification']['criteria']
        evidence = request['boundedVerification']['evidence']
        verify_draft = raw_draft.strip()
        bounded.append_stage(self.store, request_id, 'verification', 'started')
        self.update_task(
            job['task'],
            'working',
            provider.label + ' is verifying',
            phase='reviewing',
        )
        verification_prompt = bounded.build_verification_prompt(verify_draft, criteria, evidence)
        verify_result = provider.run(verification_prompt, lambda: self.check_cancel(job))
        try:
            verdict = bounded.parse_verification_response(verify_result.summary)
        except ValueError as exc:
            finalize('needs-review', 'failed', str(exc))
            return
        if verdict['verdict'] == 'needs_review':
            finalize('needs-review', 'failed', verdict['summary'])
            return
        finalize('complete', 'complete', verdict['summary'])

    def run_goal(self, job):
        self.check_cancel(job)
        self.update_task(job['task'], 'working', 'Sunless is planning assignments for the selected workspaces', phase='planning')
        places = '\n'.join('%s: %s (%s)' % (h, HUBS[h][2], HUBS[h][0]) for h in job['hubs'])
        prompt = ("You are Sunless, the orchestrating agent in the Forgotten Spire. Plan this goal; do not perform it. "
                  "Produce exactly one independent concrete assignment for EACH selected workspace, with no other hubs. "
                  "Assignments run concurrently, so avoid shared-file edits or dependencies. "
                  "Honor all user requirements and explicit artifact filenames. Split requested deliverables among shadows. "
                  "Do not invent completion, unsupported capabilities, or unnecessary tasks. Keep each instructions under 6000 characters.\n"
                  "Selected workspaces:\n" + places + '\nUser goal:\n' + job['goal'])
        plan = self.run_turn(job, job['task'], prompt, plan_schema(job['hubs']), readonly=True)
        tasks = plan.get('tasks')
        if (not isinstance(tasks, list) or len(tasks) != len(job['hubs'])
                or sorted(t.get('hub', -1) for t in tasks) != sorted(job['hubs'])
                or any(not isinstance(t.get('title'), str) or not t['title'].strip() or len(t['title']) > 200
                       or not isinstance(t.get('instructions'), str) or not t['instructions'].strip()
                       or len(t['instructions']) > 6000 for t in tasks)):
            raise ValueError('Sunless returned an invalid workspace plan; nothing was delegated')
        self.check_cancel(job)
        def add(state):
            mission = next(m for m in state['missions'] if m['id'] == job['mission'])
            request = next(r for r in state['requests'] if r['id'] == job['id'])
            for assignment in tasks:
                tid = uid('shadow')
                assignment.update(taskId=tid, depth=1, parentTaskId=job['task'])
                name, agent, place = HUBS[assignment['hub']]
                child = self.task(tid, agent, assignment['title'], job['mission'], job['id'],
                                  'queued', 'Assigned by Sunless; waiting for an execution slot', parent=job['task'], hub=assignment['hub'])
                state['tasks'].append(child)
                mission['taskIds'].append(tid)
                request['taskIds'].append(tid)
                record_assignment_event(state, 'delegated', child, 'delegated', detail='%s assigned to %s' % (name, place))
        sunless.mutate(self.store, add)
        self.update_task(job['task'], 'working', 'Delegated %d assignments' % len(tasks), phase='delegating')
        results = []
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(self.run_shadow, job, task) for task in tasks]
            self.update_task(job['task'], 'working', 'Watching %d assignments' % len(tasks), phase='monitoring')
            for future in concurrent.futures.as_completed(futures):
                results.append(future.result())
                self.check_cancel(job)
                self.update_task(job['task'], 'working', '%d/%d assignments returned' % (len(results),len(tasks)), phase='monitoring')
        self.check_cancel(job)
        self.update_task(job['task'], 'working', 'Checking assignment results and reported outputs', phase='reviewing')
        status, detail, artifacts = review_batch(tasks, results, self.validate_result)
        with self.lock:
            self.check_cancel(job)
            self.finish(job, status, detail, artifacts)

    def run_shadow(self, job, task):
        name, _, place = HUBS[task['hub']]
        if task.get('depth', 1) == 2:
            name += ' helper · ' + task['title'][:80]
        tid = task['taskId']
        acquired = False
        try:
            self.check_cancel(job, task)
            while not self.model_slots.acquire(timeout=.1):
                self.check_cancel(job, task)
            acquired = True
            self.check_cancel(job, task)
            self.update_task(tid, 'working', name + ' is starting work in ' + place, phase='planning')
            delegation = ('You may use delegate_tasks for up to two independent helper assignments. '
                          'Give helpers non-overlapping scopes, then review their returned results before finishing. '
                          if task.get('depth', 1) == 1 else 'You are a helper agent. Complete your own assignment; do not delegate. ')
            prompt = (f'You are {name}, working in {place} for Sunless. Perform the assignment using real tools. '
                      'Other shadows work concurrently; edit only files assigned to you. '
                      + delegation +
                      'Return status complete only if the assignment is actually achieved and verified. '
                      'If blocked or impossible, return failed and explain. Report actual created or changed artifacts, '
                      f"not proposed paths.\nOriginal user goal:\n{job['goal']}\nYour assignment:\n{task['instructions']}")
            result = self.run_turn(job, tid, prompt, RESULT_SCHEMA, assignment=task)
            self.check_cancel(job, task)
            result = self.validate_result(result)
            with self.lock:
                children = list(job['child_results'].get(tid, []))
            result['artifacts'] = list(dict.fromkeys(result['artifacts'] + [p for child in children for p in child['artifacts']]))
            failures = [child['summary'] for child in children if child['status'] != 'complete']
            if failures:
                result['status'] = 'failed'
                result['summary'] = (result['summary'] + '\nHelper work did not complete: ' + '; '.join(failures))[:4000]
            self.update_task(tid, result['status'], result['summary'], artifacts=result['artifacts'], phase='reviewing', activity=None)
            return dict(result, name=name, taskId=tid)
        except Cancelled as exc:
            self.update_task(tid, 'cancelled', str(exc) or 'Shadow work was interrupted', phase='waiting', activity=None)
            raise
        except Exception as exc:
            self.update_task(tid, 'failed', str(exc), phase='waiting', activity=None)
            return {'name': name, 'taskId': tid, 'status': 'failed', 'summary': str(exc), 'artifacts': []}
        finally:
            if acquired:
                self.model_slots.release()

    def validate_result(self, result):
        if (result.get('status') not in ('complete', 'failed') or not isinstance(result.get('summary'), str)
                or not result['summary'].strip() or len(result['summary']) > 12000
                or not isinstance(result.get('artifacts'), list) or len(result['artifacts']) > 100):
            raise ValueError('Shadow returned an invalid structured result')
        artifacts = []
        for value in result['artifacts']:
            if not isinstance(value, str):
                raise ValueError('Invalid artifact path')
            path = (self.root / value).resolve()
            if not path.is_relative_to(self.root) or not path.is_file():
                raise ValueError('Reported artifact is missing or outside the project: ' + value[:200])
            if str(path) not in artifacts:
                artifacts.append(str(path))
        return {'status': result['status'], 'summary': result['summary'][:4000], 'artifacts': artifacts}

    def run_turn(self, job, task_id, prompt, schema, readonly=False, assignment=None):
        self.check_cancel(job, assignment)
        tracker = Turn(job, task_id, assignment)
        response = self.server.request('thread/start', {'cwd': str(self.root), 'ephemeral': True,
            'sandbox': 'read-only' if readonly else 'workspace-write', 'approvalPolicy': 'on-request',
            'approvalsReviewer': 'user', 'developerInstructions': INSTRUCTIONS,
            **({'dynamicTools': [DELEGATE_TOOL]} if assignment and assignment.get('depth', 1) == 1 else {})})
        tracker.thread_id = response['thread']['id']
        with self.lock:
            self.turns[tracker.thread_id] = tracker
        self.update_task(task_id, threadId=tracker.thread_id)
        turn_requested = False
        try:
            self.check_cancel(job, assignment)
            turn_requested = True
            response = self.server.request('turn/start', {'threadId': tracker.thread_id,
                'input': [{'type': 'text', 'text': prompt}], 'outputSchema': schema,
                **({} if readonly else {'sandboxPolicy': {'type': 'workspaceWrite',
                    'writableRoots': [str(self.root)], 'networkAccess': False,
                    'excludeSlashTmp': True, 'excludeTmpdirEnvVar': True}})})
            tracker.turn_id = response['turn']['id']
            self.update_task(task_id, turnId=tracker.turn_id, trail_started=True)
            started_at = time.monotonic()
            interrupted = False
            while not tracker.done.wait(.15):
                # Only actual accepted helpers extend a manager's deadline. This
                # covers bounded helper-slot waiting without making turns immortal.
                with self.lock:
                    helpers = min(MAX_CHILDREN, tracker.delegated_count) if tracker.assignment.get('depth') == 1 else 0
                deadline = started_at + self.timeout * (1 + helpers)
                if job['cancel'].is_set() or self.stopping.is_set() or (assignment and assignment.get('cancel') and assignment['cancel'].is_set()) or time.monotonic() > deadline:
                    if not interrupted:
                        if time.monotonic() > deadline:
                            with self.lock:
                                tracker.child_cancel_context['reason'] = 'Managing shadow timed out; helper work was interrupted'
                        self.interrupt(tracker)
                        interrupted = True
                        interrupt_deadline = time.monotonic() + 15
                    elif time.monotonic() > interrupt_deadline:
                        # A hung turn must not continue invisibly after a terminal result.
                        self.server.close()
                        raise RuntimeError('Model runtime did not acknowledge interruption; local process stopped')
            self.check_cancel(job, assignment)
            if interrupted:
                raise TimeoutError('Model turn timed out and was interrupted')
            if tracker.status != 'completed':
                raise RuntimeError(tracker.error or 'Model turn ended with status ' + str(tracker.status))
            try:
                result = json.loads(tracker.text)
            except ValueError:
                raise ValueError('Model finished without a valid structured result')
            if not isinstance(result, dict):
                raise ValueError('Model result must be an object')
            return result
        except BaseException:
            # A timed-out RPC can have started a turn before its ACK was lost.
            # Keep its tracker until execution is known stopped.
            if turn_requested and not tracker.done.is_set():
                self.interrupt(tracker)
                if not tracker.done.wait(2):
                    self.server.close()
            raise
        finally:
            with self.lock:
                tracker.child_cancel.set()
            for pending in list(tracker.delegations):
                try:
                    pending.result(timeout=20)
                except Exception:
                    if not pending.done():
                        self.server.close()
            with self.lock:
                self.turns.pop(tracker.thread_id, None)
            self.clear_approvals(tracker)

    def interrupt(self, tracker):
        if tracker.turn_id and not tracker.done.is_set():
            try:
                self.server.request('turn/interrupt', {'threadId': tracker.thread_id, 'turnId': tracker.turn_id}, timeout=5)
            except Exception:
                pass

    def on_message(self, message):
        method, params = message.get('method', ''), message.get('params', {})
        if method == 'sunless/disconnected':
            with self.lock:
                for tracker in self.turns.values():
                    tracker.status, tracker.error = 'failed', 'Local model runtime disconnected'
                    tracker.done.set()
            if not self.stopping.is_set():
                self.emit({'type': 'runtime', 'status': 'ready' if self.grok_factory else 'error',
                           'message': 'Codex is disconnected. Grok Build can run separately.' if self.grok_factory else 'Local model runtime disconnected'})
            return
        with self.lock:
            tracker = self.turns.get(params.get('threadId'))
        if 'id' in message:
            self.handle_server_request(message, tracker)
            return
        if not tracker:
            return
        if method in ('turn/started', 'turn/completed'):
            turn = params.get('turn', {})
            tracker.turn_id = turn.get('id', tracker.turn_id)
            if method == 'turn/completed':
                tracker.status = turn.get('status')
                tracker.error = str(turn['error']) if turn.get('error') else None
                tracker.done.set()
        elif method in ('item/started', 'item/completed'):
            item = params.get('item', {})
            kind = item.get('type')
            tracker.items[item.get('id')] = item
            if kind == 'agentMessage' and method == 'item/completed':
                tracker.text = item.get('text', '')
            if kind in ('commandExecution', 'fileChange', 'mcpToolCall', 'webSearch', 'dynamicToolCall'):
                action = 'Started' if method == 'item/started' else 'Finished'
                description = {'commandExecution': 'a command', 'fileChange': 'file changes',
                               'mcpToolCall': 'a connected tool', 'webSearch': 'a web search', 'dynamicToolCall': 'a helper delegation'}[kind]
                detail = action + ' ' + description
                if kind == 'commandExecution':
                    detail += ': ' + str(item.get('command', ''))[:350]
                    if method == 'item/completed' and item.get('exitCode') is not None:
                        detail += ' (exit %s)' % item['exitCode']
                phase = {'commandExecution': 'executing', 'fileChange': 'writing', 'mcpToolCall': 'executing',
                         'webSearch': 'reading', 'dynamicToolCall': 'delegating'}[kind]
                self.update_task(tracker.task_id, detail=detail, phase=phase,
                    activity={'kind': kind, 'itemId': item.get('id'), 'state': 'started' if method == 'item/started' else 'completed'})
        elif method == 'serverRequest/resolved':
            for aid, approval in list(self.approvals.items()):
                if approval['serverId'] == params.get('requestId'):
                    self.approvals.pop(aid, None)
                    self.emit({'type': 'approvalResolved', 'approvalId': aid})

    def handle_delegation(self, message, tracker):
        params = message.get('params', {})
        def reply(value):
            try:
                self.server.send({'id': message['id'], 'result': value})
            except Exception:
                pass
        def result_payload(value, success=True):
            # contentItems is supported by both older and current App Servers.
            return {'success': success, 'contentItems': [{'type': 'inputText', 'text': json.dumps(value)}]}
        try:
            with self.lock:
                self.check_cancel(tracker.job, tracker.assignment)
                if tracker.done.is_set() or tracker.child_cancel.is_set():
                    raise ValueError('The managing shadow is no longer running')
                if params.get('tool') != 'delegate_tasks' or tracker.assignment.get('depth') != 1:
                    raise ValueError('Only managing shadows can use delegate_tasks; helpers cannot delegate')
                call_id = params.get('callId')
                if not isinstance(call_id, str) or not call_id:
                    raise ValueError('Missing delegation call ID')
                if call_id in tracker.tool_calls:
                    raise ValueError('This delegation call was already received; no duplicate agents were created')
                args = params.get('arguments')
                tasks = args.get('tasks') if isinstance(args, dict) else None
                if (not isinstance(tasks, list) or not 1 <= len(tasks) <= MAX_CHILDREN
                        or any(not isinstance(t, dict) or not isinstance(t.get('title'), str)
                               or not t['title'].strip() or len(t['title']) > 160
                               or not isinstance(t.get('instructions'), str) or not t['instructions'].strip()
                               or len(t['instructions']) > 6000 for t in tasks)):
                    raise ValueError('Provide one or two independent tasks, each with a title and instructions')
                if tracker.delegated_count + len(tasks) > MAX_CHILDREN:
                    raise ValueError('Each shadow can create at most two helpers total')
                job, parent, hub = tracker.job, tracker.task_id, tracker.assignment['hub']
                def add(state):
                    mission = next(m for m in state['missions'] if m['id'] == job['mission'])
                    if len(mission['taskIds']) + len(tasks) > MAX_GOAL_TASKS:
                        raise ValueError('The goal has reached its ten-task delegation budget')
                    request = next(r for r in state['requests'] if r['id'] == job['id'])
                    parent_record = next(t for t in state['tasks'] if t['id'] == parent)
                    assignments = []
                    for spec in tasks:
                        tid = uid('helper')
                        assignment = dict(spec, taskId=tid, hub=hub, depth=2, parentTaskId=parent)
                        state['tasks'].append(self.task(tid, HUBS[hub][1], spec['title'], job['mission'], job['id'],
                            'queued', 'Assigned by ' + HUBS[hub][0] + '; waiting for an execution slot',
                            parent=parent, depth=2, hub=hub))
                        mission['taskIds'].append(tid)
                        request['taskIds'].append(tid)
                        parent_record.setdefault('childTaskIds', []).append(tid)
                        sunless.event(state, 'delegated', tid, HUBS[hub][0] + ' created a helper: ' + spec['title'])
                        assignments.append(assignment)
                    return assignments
                assignments = sunless.mutate(self.store, add)
                for task in assignments:
                    task['cancel'] = tracker.child_cancel
                    task['cancel_context'] = tracker.child_cancel_context
                tracker.delegated_count += len(assignments)
                pending = concurrent.futures.Future()
                tracker.delegations.append(pending)
                tracker.tool_calls[call_id] = pending
            self.update_task(parent, 'working', 'Managing %d helper assignments' % len(assignments), phase='delegating',
                             activity={'kind': 'delegation', 'itemId': call_id, 'state': 'started'})
            def execute():
                results = []
                try:
                    with concurrent.futures.ThreadPoolExecutor(max_workers=MAX_CHILDREN) as pool:
                        futures = {pool.submit(self.run_shadow, job, task): task for task in assignments}
                        for future in concurrent.futures.as_completed(futures):
                            task = futures[future]
                            try:
                                child = future.result()
                            except Cancelled as exc:
                                child = {'taskId': task['taskId'], 'status': 'cancelled', 'summary': str(exc) or 'Helper work was interrupted', 'artifacts': []}
                            results.append(child)
                    with self.lock:
                        job['child_results'].setdefault(parent, []).extend(results)
                    payload = result_payload({'tasks': results, 'message': 'Review these actual results before completing your assignment.'},
                                             all(r['status'] == 'complete' for r in results))
                    if not tracker.done.is_set() and not tracker.child_cancel.is_set():
                        self.update_task(parent, 'working', 'Helpers returned results; reviewing their work', phase='reviewing',
                                         activity={'kind': 'delegation', 'itemId': call_id, 'state': 'completed'})
                    reply(payload)
                    pending.set_result(payload)
                except BaseException as exc:
                    payload = result_payload({'error': str(exc)}, False)
                    reply(payload)
                    pending.set_result(payload)
            threading.Thread(target=execute, name='sunless-helpers', daemon=True).start()
        except Exception as exc:
            reply(result_payload({'error': str(exc)}, False))

    def handle_server_request(self, message, tracker):
        method, params = message['method'], message.get('params', {})
        if method == 'item/tool/call' and tracker:
            self.handle_delegation(message, tracker)
            return
        supported = ('item/commandExecution/requestApproval', 'item/fileChange/requestApproval',
                     'item/permissions/requestApproval')
        if not tracker or method not in supported:
            self.server.send({'id': message['id'], 'error': {'code': -32601,
                'message': 'Sunless does not support this interactive request. Return a failed result explaining what is needed.'}})
            return
        aid = uid('approval')
        description = params.get('reason') or 'The shadow needs your permission to continue.'
        if params.get('command'):
            description += '\nCommand: ' + params['command']
        if params.get('cwd'):
            description += '\nWorking directory: ' + params['cwd']
        if 'permissions' in params:
            description += '\nRequested permissions: ' + json.dumps(params['permissions'])
        if params.get('networkApprovalContext'):
            description += '\nNetwork access: ' + json.dumps(params['networkApprovalContext'])
        if params.get('grantRoot'):
            description += '\nRequested root: ' + params['grantRoot']
        if method == 'item/fileChange/requestApproval':
            item = tracker.items.get(params.get('itemId'), {})
            description += '\nChanges: ' + json.dumps(item.get('changes', []))
        with self.lock:
            self.approvals[aid] = {'serverId': message['id'], 'tracker': tracker, 'method': method, 'params': params}
        self.update_task(tracker.task_id, 'blocked', 'Waiting for your approval in the Spire', phase='waiting')
        self.request_status(tracker.job, 'blocked', 'A shadow needs your approval in the Spire')
        self.emit({'type': 'approval', 'approvalId': aid, 'requestId': tracker.job['id'],
                   'taskId': tracker.task_id, 'kind': method, 'description': description})

    def approve(self, approval_id, decision):
        if decision not in ('accept', 'decline'):
            raise ValueError('Approval decision must be accept or decline')
        with self.lock:
            approval = self.approvals.pop(approval_id, None)
            if not approval:
                raise ValueError('Approval is no longer pending')
            tracker = approval['tracker']
            cancelled = (tracker.job['cancel'].is_set() or self.stopping.is_set() or tracker.done.is_set()
                         or bool(tracker.assignment.get('cancel') and tracker.assignment['cancel'].is_set()))
            if cancelled:
                decision = 'decline'
            if approval['method'] == 'item/permissions/requestApproval':
                result = {'permissions': approval['params'].get('permissions', {}) if decision == 'accept' else {}, 'scope': 'turn'}
            else:
                result = {'decision': decision}
            # Serialize this write with cancel(), so acceptance cannot overtake it.
            self.server.send({'id': approval['serverId'], 'result': result})
            waiting = any(a['tracker'].job['id'] == tracker.job['id'] for a in self.approvals.values())
        if not cancelled:
            self.update_task(tracker.task_id, 'working', 'Approval ' + ('accepted' if decision == 'accept' else 'declined'), phase='reviewing')
            if not waiting:
                self.request_status(tracker.job, 'working', 'Shadows are continuing the goal')
        self.emit({'type': 'approvalResolved', 'approvalId': approval_id})

    def clear_approvals(self, tracker):
        for aid, approval in list(self.approvals.items()):
            if approval['tracker'] is tracker:
                try:
                    self.approve(aid, 'decline')
                except Exception:
                    pass

    def cancel(self, request_id):
        with self.lock:
            job = self.jobs.get(request_id)
            if not job:
                raise ValueError('This goal is not running in the local runtime')
            job['cancel'].set()
            pending = [aid for aid, approval in self.approvals.items() if approval['tracker'].job is job]
            for aid in pending:
                self.approve(aid, 'decline')
            if not job['active']:
                self.finish(job, 'cancelled', 'Goal cancelled before any model work started.')
                self.jobs.pop(request_id, None)
                return
        self.emit({'type': 'runtimeCancelling', 'requestId': request_id})

    def close(self):
        self.stopping.set()
        with self.lock:
            for job in self.jobs.values():
                job['cancel'].set()
        self.queue.put(None)
        # Ask the runtime to stop its tools first (some tools own process groups),
        # then close our process group even if cancellation is not acknowledged.
        with self.lock:
            active = list(self.turns.values())
        for tracker in active:
            if tracker.turn_id and not tracker.done.is_set():
                try:
                    self.server.send({'id': uid('shutdown'), 'method': 'turn/interrupt',
                                      'params': {'threadId': tracker.thread_id, 'turnId': tracker.turn_id}})
                except Exception:
                    pass
        deadline = time.monotonic() + 1
        while any(not turn.done.is_set() for turn in active) and time.monotonic() < deadline:
            time.sleep(.05)
        if self.server is not None:
            self.server.close()
        self.worker.join(timeout=5)
        self.owner_lock.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--store', default=str(sunless.DEFAULT))
    parser.add_argument('--root', default=str(sunless.ROOT))
    parser.add_argument('--codex', default=BUNDLED_CODEX)
    parser.add_argument('--turn-timeout', type=int, default=600)
    providers = parser.add_mutually_exclusive_group()
    providers.add_argument('--simulate-provider', action='store_true', help='Offline test in a disposable store')
    providers.add_argument('--grok-build-smoke', action='store_true', help='One real read-only test in a disposable store')
    args = parser.parse_args()
    if args.simulate_provider or args.grok_build_smoke:
        store = Path(args.store).resolve()
        if (store.parent != Path('/private/tmp').resolve() or not store.name.startswith('sunless-test-')
                or Path(args.root).resolve() != store / 'workspace'):
            parser.error('Provider verification requires an isolated /private/tmp/sunless-test-* store and its workspace')
    output_lock = threading.Lock()
    def emit(value):
        with output_lock:
            print(json.dumps(value, ensure_ascii=False), flush=True)
    runtime = None
    control = None
    def terminate(signum, frame):
        raise SystemExit(0)
    signal.signal(signal.SIGTERM, terminate)
    try:
        provider = (SimulatedProvider() if args.simulate_provider else
                    GrokBuildReadOnlyProvider() if args.grok_build_smoke else None)
        runtime = Runtime(args.store, args.root, emit, executable=args.codex, timeout=args.turn_timeout,
                          provider=provider,
                          grok_factory=(lambda: GrokBuildTextProvider(args.store)) if provider is None else None,
                          grok_ready=GrokBuildTextProvider.configured if provider is None else None)
        from control import LocalControl
        control = LocalControl(runtime)
        for line in sys.stdin:
            command = None
            try:
                command = json.loads(line)
                action = command.get('action')
                if action == 'run':
                    runtime.submit(command['id'])
                elif action == 'cancel':
                    runtime.cancel(command['id'])
                elif action == 'approval':
                    runtime.approve(command['approvalId'], command['decision'])
                elif action == 'shutdown':
                    break
                else:
                    raise ValueError('Unknown runtime action')
            except Exception as exc:
                emit({'type': 'runtimeError', 'requestId': command.get('id') if isinstance(command, dict) else None,
                      'message': str(exc)})
    except Exception as exc:
        emit({'type': 'runtime', 'status': 'error', 'message': str(exc)})
        return 1
    finally:
        if control:
            control.close()
        if runtime:
            runtime.close()
    return 0


if __name__ == '__main__':
    sys.exit(main())
