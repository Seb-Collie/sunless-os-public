#!/usr/bin/env python3
"""Isolated runtime tests. No model requests, keys, or live ledger mutations."""
import json
from pathlib import Path
import tempfile
import threading
import time
import unittest

import runtime
import sunless


class FakeServer:
    mode = 'success'
    instances = []

    def __init__(self, executable, notify):
        self.notify = notify
        self.closed = False
        self.sent = []
        self.calls = []
        self.threads = {}
        self.counter = 0
        self.active = {}
        self.instances.append(self)

    def initialize(self):
        pass

    def send(self, value):
        self.sent.append(value)

    def close(self):
        self.closed = True
        self.notify({'method': 'sunless/disconnected', 'params': {}})

    def request(self, method, params, timeout=30):
        self.calls.append((method, params))
        if method == 'thread/start':
            self.counter += 1
            tid = 'owned-thread-' + str(self.counter)
            self.threads[tid] = params
            return {'thread': {'id': tid}}
        if method == 'turn/interrupt':
            self.notify({'method': 'turn/completed', 'params': {'threadId': params['threadId'],
                'turn': {'id': params['turnId'], 'status': 'interrupted'}}})
            return {}
        if method != 'turn/start':
            raise AssertionError(method)
        tid = params['threadId']
        turn = 'turn-' + tid
        self.active[tid] = turn
        self.notify({'method': 'turn/started', 'params': {'threadId': tid, 'turn': {'id': turn}}})
        is_plan = self.threads[tid]['sandbox'] == 'read-only'
        if self.mode == 'hang':
            return {'turn': {'id': turn}}
        if self.mode == 'disconnect':
            self.close()
            return {'turn': {'id': turn}}
        if is_plan:
            hubs = params['outputSchema']['properties']['tasks']['items']['properties']['hub']['enum']
            answer = {'summary': 'Plan', 'tasks': [{'hub': h, 'title': 'Work %d' % h,
                      'instructions': 'Create proof-%d.txt' % h} for h in hubs]}
            if self.mode == 'badplan':
                answer['tasks'][0]['hub'] = 99
        else:
            path = Path(self.threads[tid]['cwd']) / ('proof-' + tid + '.txt')
            path.write_text('real mock tool fixture')
            answer = {'status': 'complete', 'summary': 'Created and checked ' + path.name, 'artifacts': [str(path)]}
            if self.mode == 'missing':
                answer['artifacts'] = ['missing.txt']
            self.notify({'method': 'item/started', 'params': {'threadId': tid, 'turnId': turn,
                'item': {'id': 'command', 'type': 'commandExecution', 'command': 'write assigned proof'}}})
            self.notify({'method': 'item/completed', 'params': {'threadId': tid, 'turnId': turn,
                'item': {'id': 'command', 'type': 'commandExecution', 'command': 'write assigned proof', 'exitCode': 0}}})
        # Intentionally deliver all notifications BEFORE the turn/start ACK.
        self.notify({'method': 'item/completed', 'params': {'threadId': tid, 'turnId': turn,
            'item': {'id': 'answer', 'type': 'agentMessage', 'text': json.dumps(answer)}}})
        self.notify({'method': 'turn/completed', 'params': {'threadId': tid,
            'turn': {'id': turn, 'status': 'completed'}}})
        return {'turn': {'id': turn}}


class NestedServer(FakeServer):
    mode = 'nested'
    hold_children = False
    fail_children = False

    def __init__(self, executable, notify):
        self.pending_parents = {}
        self.active_turns = set()
        self.peak = 0
        self.monitor = threading.RLock()
        def observed(message):
            if message.get('method') == 'turn/started':
                with self.monitor:
                    self.active_turns.add(message['params']['threadId'])
                    self.peak = max(self.peak, len(self.active_turns))
            if message.get('method') == 'turn/completed':
                with self.monitor:
                    self.active_turns.discard(message['params']['threadId'])
            notify(message)
        super().__init__(executable, observed)

    def request(self, method, params, timeout=30):
        if method != 'turn/start' or self.threads[params['threadId']]['sandbox'] == 'read-only':
            return super().request(method, params, timeout)
        tid = params['threadId']
        if not self.threads[tid].get('dynamicTools'):
            if self.hold_children:
                turn = 'turn-' + tid
                self.active[tid] = turn
                self.notify({'method': 'turn/started', 'params': {'threadId': tid, 'turn': {'id': turn}}})
                return {'turn': {'id': turn}}
            old = self.mode
            self.mode = 'missing' if self.fail_children else 'success'
            try:
                return super().request(method, params, timeout)
            finally:
                self.mode = old
        self.calls.append((method, params))
        turn = 'turn-' + tid
        self.active[tid] = turn
        request_id = 'delegate-' + tid
        self.pending_parents[request_id] = (tid, turn)
        self.notify({'method': 'turn/started', 'params': {'threadId': tid, 'turn': {'id': turn}}})
        self.notify({'id': request_id, 'method': 'item/tool/call', 'params': {
            'threadId': tid, 'turnId': turn, 'callId': request_id, 'tool': 'delegate_tasks',
            'arguments': {'tasks': [{'title': 'Helper A', 'instructions': 'Create a scoped proof file A'},
                                    {'title': 'Helper B', 'instructions': 'Create a scoped proof file B'}]}}})
        return {'turn': {'id': turn}}

    def send(self, value):
        super().send(value)
        parent = self.pending_parents.pop(value.get('id'), None)
        if parent:
            tid, turn = parent
            self.notify({'method': 'item/completed', 'params': {'threadId': tid,
                'item': {'id': 'answer', 'type': 'agentMessage', 'text': json.dumps({
                    'status': 'complete', 'summary': 'Reviewed helper results', 'artifacts': []})}}})
            self.notify({'method': 'turn/completed', 'params': {'threadId': tid,
                'turn': {'id': turn, 'status': 'completed'}}})


class TimedNestedServer(NestedServer):
    child_delay = .35
    hold_manager_results = False

    def __init__(self, executable, notify):
        self.timers = []
        self.manager_starts = {}
        super().__init__(executable, notify)

    def request(self, method, params, timeout=30):
        if method != 'turn/start' or self.threads[params['threadId']]['sandbox'] == 'read-only':
            return super().request(method, params, timeout)
        tid = params['threadId']
        if self.threads[tid].get('dynamicTools'):
            self.manager_starts[tid] = time.monotonic()
            return super().request(method, params, timeout)
        turn = 'turn-' + tid
        self.active[tid] = turn
        self.notify({'method': 'turn/started', 'params': {'threadId': tid, 'turn': {'id': turn}}})
        def complete():
            with self.monitor:
                if self.closed or tid not in self.active_turns:
                    return
                path = Path(self.threads[tid]['cwd']) / (tid + '.txt')
                path.write_text('completed delayed helper')
                answer = {'status': 'complete', 'summary': 'Verified delayed helper file', 'artifacts': [str(path)]}
                self.notify({'method': 'item/completed', 'params': {'threadId': tid,
                    'item': {'id': 'answer', 'type': 'agentMessage', 'text': json.dumps(answer)}}})
                self.notify({'method': 'turn/completed', 'params': {'threadId': tid,
                    'turn': {'id': turn, 'status': 'completed'}}})
        timer = threading.Timer(self.child_delay, complete)
        timer.daemon = True
        self.timers.append(timer)
        timer.start()
        return {'turn': {'id': turn}}

    def send(self, value):
        if self.hold_manager_results and value.get('id') in self.pending_parents:
            FakeServer.send(self, value)
        else:
            super().send(value)

    def close(self):
        for timer in self.timers:
            timer.cancel()
        super().close()


class RuntimeTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='sunless-runtime-', dir='/private/tmp')
        self.root = Path(self.temp.name) / 'work'
        self.root.mkdir()
        self.store = Path(self.temp.name) / 'store'
        self.events = []
        self.runtime = None
        FakeServer.mode = 'success'

    def tearDown(self):
        if self.runtime:
            self.runtime.close()
        self.temp.cleanup()

    def state(self):
        return json.loads((self.store / 'state.json').read_text())

    def add(self, ident='goal', status='queued', owner=None):
        def apply(state):
            request = {'id': ident, 'goal': 'Create two proof files', 'hubs': [1, 4], 'status': status}
            if owner:
                request['owner'] = owner
            sunless.request_defaults(request)
            state['requests'].append(request)
        sunless.mutate(self.store, apply)

    def start(self, timeout=5):
        self.runtime = runtime.Runtime(self.store, self.root, self.events.append,
                                       server_factory=FakeServer, timeout=timeout)
        return self.runtime

    def wait_result(self):
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            result = next((e for e in self.events if e['type'] == 'runtimeResult'), None)
            if result:
                return result
            time.sleep(.01)
        self.fail('Runtime did not finish')

    def test_full_flow_and_ack_race(self):
        self.add()
        self.add('old-queued')
        worker = self.start()
        worker.submit('goal')
        result = self.wait_result()
        self.assertEqual(result['status'], 'complete')
        self.assertEqual(len(result['artifacts']), 2)
        state = self.state()
        self.assertEqual(state['requests'][1]['status'], 'queued')
        self.assertEqual(state['requests'][0]['owner'], runtime.SOURCE)
        self.assertEqual(len(state['requests'][0]['taskIds']), 3)
        self.assertTrue(all(t['source'] == runtime.SOURCE for t in state['tasks']))
        self.assertTrue(all(Path(p).is_file() for p in result['artifacts']))
        self.assertEqual(sum(m == 'thread/start' for m, p in worker.server.calls), 3)
        for method, params in worker.server.calls:
            if method == 'thread/start':
                self.assertEqual(params['approvalsReviewer'], 'user')
            if method == 'turn/start' and 'sandboxPolicy' in params:
                self.assertEqual(params['sandboxPolicy']['writableRoots'], [str(self.root)])
        with self.assertRaises(ValueError):
            worker.submit('goal')

    def test_assignment_trail_witness_comes_from_real_runtime_lifecycle(self):
        self.add()
        self.start().submit('goal')
        self.assertEqual(self.wait_result()['status'], 'complete')
        state = self.state()
        parent = next(t for t in state['tasks'] if t['depth'] == 0)
        for child in (t for t in state['tasks'] if t['depth'] == 1):
            rows = [e for e in state['events'] if e['taskId'] == child['id']]
            stamped = [(e['kind'], e['assignmentTrail']) for e in rows if 'assignmentTrail' in e]
            self.assertEqual([(kind, proof['stage']) for kind, proof in stamped],
                             [('delegated', 'delegated'), ('runtime-event', 'started'), ('complete', 'complete')])
            self.assertTrue(any(e['kind'] == 'working' and 'assignmentTrail' not in e for e in rows))
            for e in (e for e in rows if 'assignmentTrail' in e):
                proof = e['assignmentTrail']
                self.assertEqual(proof, {'version': 1, 'source': runtime.SOURCE, 'slot': child['agent'],
                                         'stage': proof['stage'], 'taskId': child['id'], 'parentTaskId': parent['id'],
                                         'missionId': child['missionId'], 'requestId': child['requestId'],
                                         'taskCreatedAt': child['createdAt'], 'parentCreatedAt': parent['createdAt'],
                                         'recordedAt': e['at']})
        self.assertFalse(any('assignmentTrail' in e for e in state['events'] if e['taskId'] == parent['id']))

    def test_assignment_trail_transition_and_generic_cli_boundaries(self):
        worker = self.start()
        parent = worker.task('trail-parent', 6, 'Parent fixture', 'mission', 'request', 'working', 'recorded')
        shadow = worker.task('trail-shadow', 0, 'Child fixture', 'mission', 'request', 'queued', 'recorded', parent=parent['id'])
        def seed(state):
            state['tasks'].extend([parent, shadow])
            sunless.event(state, 'failed', shadow['id'], 'legacy same-ID event')
        sunless.mutate(self.store, seed)
        worker.update_task(shadow['id'], 'working')
        worker.update_task(shadow['id'], turnId='fixture', trail_started=True)
        worker.update_task(shadow['id'], turnId='fixture', trail_started=True)
        worker.update_task(shadow['id'], 'blocked')
        worker.update_task(shadow['id'], 'blocked')
        worker.update_task(shadow['id'], 'working')
        worker.update_task(shadow['id'], 'failed')
        worker.update_task(shadow['id'], 'failed')
        def append_unrelated(state):
            child, owner = state['tasks'][1], state['tasks'][0]
            for record, field, invalid in ((child, 'missionId', 'incorrect'), (child, 'source', 'dot'),
                                           (owner, 'depth', False), (child, 'createdAt', 'invalid date'),
                                           (owner, 'createdAt', '9999-01-01T00:00:00+00:00')):
                before, record[field] = record[field], invalid
                runtime.record_assignment_event(state, 'delegated', child, 'delegated')
                record[field] = before
            sunless.event(state, 'blocked', shadow['id'], 'same-ID generic CLI')
        sunless.mutate(self.store, append_unrelated)
        rows = self.state()['events']
        self.assertEqual([(e['kind'], e['assignmentTrail']['stage']) for e in rows if 'assignmentTrail' in e],
                         [('runtime-event', 'started'), ('blocked', 'blocked'), ('failed', 'failed')])
        self.assertEqual(rows[0]['detail'], 'legacy same-ID event')
        self.assertEqual(set(rows[-1]), {'at', 'kind', 'taskId', 'detail'})

    def test_unselected_plan_fails_without_workers(self):
        self.add()
        FakeServer.mode = 'badplan'
        worker = self.start()
        worker.submit('goal')
        self.assertEqual(self.wait_result()['status'], 'failed')
        self.assertEqual(len(self.state()['tasks']), 1)

    def test_missing_artifact_cannot_complete(self):
        self.add()
        FakeServer.mode = 'missing'
        self.start().submit('goal')
        self.assertEqual(self.wait_result()['status'], 'failed')
        self.assertEqual(self.state()['requests'][0]['artifacts'], [])

    def test_symlink_and_traversal_rejected(self):
        worker = self.start()
        outside = Path(self.temp.name) / 'outside.txt'
        outside.write_text('outside')
        (self.root / 'link.txt').symlink_to(outside)
        for path in ('link.txt', '../outside.txt', str(outside)):
            with self.assertRaises(ValueError):
                worker.validate_result({'status': 'complete', 'summary': 'done', 'artifacts': [path]})

    def test_cancel_waits_for_interrupted_turn(self):
        self.add()
        FakeServer.mode = 'hang'
        worker = self.start()
        worker.submit('goal')
        deadline = time.monotonic() + 2
        while not worker.server.active and time.monotonic() < deadline:
            time.sleep(.01)
        worker.cancel('goal')
        self.assertEqual(self.wait_result()['status'], 'cancelled')
        self.assertTrue(any(m == 'turn/interrupt' for m, p in worker.server.calls))

    def test_timeout_is_failure(self):
        self.add()
        FakeServer.mode = 'hang'
        worker = self.start(timeout=.05)
        worker.submit('goal')
        self.assertEqual(self.wait_result()['status'], 'failed')
        self.assertTrue(any(m == 'turn/interrupt' for m, p in worker.server.calls))

    def test_disconnect_cannot_complete(self):
        self.add()
        FakeServer.mode = 'disconnect'
        self.start().submit('goal')
        self.assertEqual(self.wait_result()['status'], 'failed')

    def test_recovery_is_owned_only_and_no_automatic_execution(self):
        self.add('interrupted', 'working', runtime.SOURCE)
        self.add('dot', 'working', 'dot')
        self.add('queued')
        def add_tasks(state):
            for source in ('dot-hook', runtime.SOURCE):
                state['tasks'].append({'id': source, 'source': source, 'status': 'working'})
        sunless.mutate(self.store, add_tasks)
        worker = self.start()
        state = self.state()
        self.assertEqual([r['status'] for r in state['requests']], ['failed', 'working', 'queued'])
        self.assertEqual([t['status'] for t in state['tasks']], ['working', 'failed'])
        self.assertEqual(worker.server.calls, [])

    def test_singleton_prevents_recovery_by_second_runtime(self):
        self.start()
        with self.assertRaises(RuntimeError):
            runtime.Runtime(self.store, self.root, self.events.append, server_factory=FakeServer)

    def test_approvals_are_explicit_and_scoped(self):
        self.add()
        FakeServer.mode = 'hang'
        worker = self.start()
        worker.submit('goal')
        deadline = time.monotonic() + 2
        while not worker.server.active and time.monotonic() < deadline:
            time.sleep(.01)
        tracker = next(iter(worker.turns.values()))
        params = {'threadId': tracker.thread_id, 'turnId': tracker.turn_id, 'itemId': 'tool',
                  'command': 'echo permission', 'reason': 'Test permission'}
        worker.on_message({'id': 901, 'method': 'item/commandExecution/requestApproval', 'params': params})
        approval = next(e for e in self.events if e['type'] == 'approval')
        self.assertFalse(worker.server.sent)
        self.assertEqual(self.state()['requests'][0]['status'], 'blocked')
        worker.approve(approval['approvalId'], 'decline')
        self.assertEqual(worker.server.sent[-1], {'id': 901, 'result': {'decision': 'decline'}})
        worker.on_message({'id': 902, 'method': 'item/permissions/requestApproval',
                          'params': dict(params, permissions={'network': {'enabled': True}})})
        aid = next(iter(worker.approvals))
        worker.approve(aid, 'accept')
        self.assertEqual(worker.server.sent[-1]['result'],
                         {'permissions': {'network': {'enabled': True}}, 'scope': 'turn'})
        worker.cancel('goal')
        self.assertEqual(self.wait_result()['status'], 'cancelled')

    def test_cancel_revokes_pending_approval(self):
        self.add()
        FakeServer.mode = 'hang'
        worker = self.start()
        worker.submit('goal')
        deadline = time.monotonic() + 2
        while not worker.server.active and time.monotonic() < deadline:
            time.sleep(.01)
        tracker = next(iter(worker.turns.values()))
        worker.on_message({'id': 903, 'method': 'item/commandExecution/requestApproval', 'params': {
            'threadId': tracker.thread_id, 'turnId': tracker.turn_id, 'command': 'needs approval'}})
        aid = next(iter(worker.approvals))
        worker.cancel('goal')
        with self.assertRaises(ValueError):
            worker.approve(aid, 'accept')
        self.assertEqual(worker.server.sent[-1], {'id': 903, 'result': {'decision': 'decline'}})
        self.assertEqual(self.wait_result()['status'], 'cancelled')

    def test_queued_goal_cancels_immediately_without_interrupting_active_goal(self):
        self.add('active')
        self.add('waiting')
        FakeServer.mode = 'hang'
        worker = self.start()
        worker.submit('active')
        deadline = time.monotonic() + 2
        while not worker.server.active and time.monotonic() < deadline:
            time.sleep(.01)
        worker.submit('waiting')
        worker.cancel('waiting')
        result = next(e for e in self.events if e['type'] == 'runtimeResult' and e['requestId'] == 'waiting')
        self.assertEqual(result['status'], 'cancelled')
        self.assertEqual([r['status'] for r in self.state()['requests']], ['working', 'cancelled'])
        self.assertFalse(any(m == 'turn/interrupt' for m, p in worker.server.calls))
        self.assertEqual(len(worker.server.threads), 1)
        worker.cancel('active')
        deadline = time.monotonic() + 2
        while worker.jobs and time.monotonic() < deadline:
            time.sleep(.01)
        self.assertEqual(len([e for e in self.events if e['type'] == 'runtimeResult' and e['requestId'] == 'waiting']), 1)
        self.assertEqual(len(worker.server.threads), 1)

    def test_shutdown_settles_goal_and_releases_store(self):
        self.add()
        FakeServer.mode = 'hang'
        worker = self.start()
        worker.submit('goal')
        deadline = time.monotonic() + 2
        while not worker.server.active and time.monotonic() < deadline:
            time.sleep(.01)
        worker.close()
        self.runtime = None
        self.assertEqual(self.state()['requests'][0]['status'], 'cancelled')
        self.assertTrue(worker.server.closed)
        self.assertFalse(worker.worker.is_alive())
        self.start()

    def test_unknown_request_is_not_executed(self):
        worker = self.start()
        with self.assertRaises(ValueError):
            worker.submit('invented')
        self.assertEqual(self.state()['tasks'], [])


class NestedRuntimeTests(unittest.TestCase):
    setUp = RuntimeTests.setUp
    tearDown = RuntimeTests.tearDown
    add = RuntimeTests.add
    state = RuntimeTests.state
    start = RuntimeTests.start
    wait_result = RuntimeTests.wait_result

    def start_nested(self):
        NestedServer.hold_children = False
        NestedServer.fail_children = False
        self.runtime = runtime.Runtime(self.store, self.root, self.events.append,
                                       server_factory=NestedServer, timeout=5)
        return self.runtime

    def test_two_managers_create_real_helpers_without_deadlock(self):
        self.add()
        worker = self.start_nested()
        worker.submit('goal')
        result = self.wait_result()
        self.assertEqual(result['status'], 'complete', result)
        self.assertEqual(len(result['artifacts']), 4)
        state = self.state()
        parents = [t for t in state['tasks'] if t['depth'] == 1]
        children = [t for t in state['tasks'] if t['depth'] == 2]
        self.assertEqual(len(parents), 2)
        self.assertEqual(len(children), 4)
        self.assertEqual(len(state['requests'][0]['taskIds']), 7)
        self.assertLessEqual(worker.server.peak, runtime.MAX_MODEL_TURNS)
        for child in children:
            parent = next(t for t in parents if t['id'] == child['parentTaskId'])
            self.assertEqual(child['agent'], parent['agent'])
            self.assertEqual(child['hub'], parent['hub'])
            self.assertIn(child['id'], parent['childTaskIds'])
            self.assertEqual(child['status'], 'complete')
        self.assertTrue(all(t['phase'] == 'reviewing' for t in state['tasks']))
        self.assertEqual(sum(bool(p.get('dynamicTools')) for m, p in worker.server.calls if m == 'thread/start'), 2)

    def test_child_failure_cannot_be_hidden_by_parent_success(self):
        self.add()
        worker = self.start_nested()
        worker.server.fail_children = True
        worker.submit('goal')
        result = self.wait_result()
        self.assertEqual(result['status'], 'failed')
        self.assertTrue(all(t['status'] == 'failed' for t in self.state()['tasks'] if t['depth'] == 1))

    def test_cancel_cascades_to_children_and_releases_waiting_slots(self):
        self.add()
        worker = self.start_nested()
        worker.server.hold_children = True
        worker.submit('goal')
        deadline = time.monotonic() + 2
        while len(worker.turns) < 4 and time.monotonic() < deadline:
            time.sleep(.01)
        self.assertEqual(len(worker.turns), 4)
        worker.cancel('goal')
        self.assertEqual(self.wait_result()['status'], 'cancelled')
        self.assertTrue(all(t['status'] == 'cancelled' for t in self.state()['tasks']))
        self.assertFalse(worker.turns)
        self.assertLessEqual(worker.server.peak, 4)

    def test_helper_approval_remains_explicit_while_parent_waits(self):
        self.add()
        worker = self.start_nested()
        worker.server.hold_children = True
        worker.submit('goal')
        deadline = time.monotonic() + 2
        children = []
        while time.monotonic() < deadline:
            children = [t for t in list(worker.turns.values()) if t.assignment.get('depth') == 2]
            if children:
                break
            time.sleep(.01)
        self.assertTrue(children)
        child = children[0]
        worker.on_message({'id': 1100, 'method': 'item/commandExecution/requestApproval', 'params': {
            'threadId': child.thread_id, 'turnId': child.turn_id, 'command': 'explicit helper action'}})
        approval = next(e for e in self.events if e['type'] == 'approval')
        self.assertEqual(approval['taskId'], child.task_id)
        self.assertFalse(any(m.get('id') == 1100 for m in worker.server.sent))
        self.assertEqual(self.state()['requests'][0]['status'], 'blocked')
        self.assertFalse(any(e['type'] == 'runtimeResult' for e in self.events))
        worker.approve(approval['approvalId'], 'decline')
        self.assertEqual(next(m for m in worker.server.sent if m.get('id') == 1100)['result'], {'decision': 'decline'})
        worker.cancel('goal')
        self.assertEqual(self.wait_result()['status'], 'cancelled')

    def test_parent_cancel_revokes_helper_approval_without_cancelling_goal(self):
        self.add()
        worker = self.start_nested()
        worker.server.hold_children = True
        worker.submit('goal')
        deadline = time.monotonic() + 2
        children = []
        while time.monotonic() < deadline:
            children = [t for t in list(worker.turns.values()) if t.assignment.get('depth') == 2]
            if children:
                break
            time.sleep(.01)
        self.assertTrue(children)
        child = children[0]
        with worker.lock:
            child.assignment['cancel'].set()
            worker.on_message({'id': 1101, 'method': 'item/commandExecution/requestApproval', 'params': {
                'threadId': child.thread_id, 'turnId': child.turn_id, 'command': 'must not execute'}})
            aid = next(aid for aid, a in worker.approvals.items() if a['serverId'] == 1101)
            worker.approve(aid, 'accept')
        self.assertEqual(next(m for m in worker.server.sent if m.get('id') == 1101)['result'], {'decision': 'decline'})
        self.assertFalse(child.job['cancel'].is_set())
        worker.cancel('goal')
        self.assertEqual(self.wait_result()['status'], 'cancelled')

    def test_parent_cancel_prevents_helper_start_before_and_after_thread_ack(self):
        self.add()
        worker = self.start()
        parent_cancel = threading.Event()
        assignment = {'depth': 2, 'hub': 1, 'cancel': parent_cancel}
        job = {'id': 'goal', 'cancel': threading.Event()}
        def seed(state):
            state['tasks'].append(worker.task('helper-preflight', 0, 'Preflight', 'manual', 'goal',
                                              'queued', 'Waiting', parent='parent', depth=2, hub=1))
            state['missions'].append({'id': 'manual', 'taskIds': ['helper-preflight']})
        sunless.mutate(self.store, seed)
        parent_cancel.set()
        with self.assertRaises(runtime.Cancelled):
            worker.run_turn(job, 'helper-preflight', 'No execution', runtime.RESULT_SCHEMA, assignment=assignment)
        self.assertEqual(worker.server.calls, [])
        parent_cancel.clear()
        original = worker.server.request
        def delayed_ack(method, params, timeout=30):
            result = original(method, params, timeout)
            if method == 'thread/start':
                parent_cancel.set()
            return result
        worker.server.request = delayed_ack
        with self.assertRaises(runtime.Cancelled):
            worker.run_turn(job, 'helper-preflight', 'No execution', runtime.RESULT_SCHEMA, assignment=assignment)
        self.assertEqual([method for method, params in worker.server.calls], ['thread/start'])
        self.assertFalse(worker.server.closed, 'A cancelled helper with no started turn must not kill unrelated work')
        self.assertFalse(worker.turns)

    def start_timed(self, timeout, delay=.35, hold_manager=False):
        self.runtime = runtime.Runtime(self.store, self.root, self.events.append,
                                       server_factory=TimedNestedServer, timeout=timeout)
        self.runtime.server.child_delay = delay
        self.runtime.server.hold_manager_results = hold_manager
        return self.runtime

    def test_manager_without_actual_delegation_keeps_base_deadline(self):
        self.add()
        worker = self.start_timed(timeout=.3)
        original = worker.server.request
        def without_helpers(method, params, timeout=30):
            if method == 'turn/start' and worker.server.threads[params['threadId']].get('dynamicTools'):
                tid = params['threadId']
                turn = 'turn-' + tid
                worker.server.calls.append((method, params))
                worker.server.active[tid] = turn
                worker.server.notify({'method': 'turn/started', 'params': {'threadId': tid, 'turn': {'id': turn}}})
                return {'turn': {'id': turn}}
            return original(method, params, timeout)
        worker.server.request = without_helpers
        started = time.monotonic()
        worker.submit('goal')
        self.assertEqual(self.wait_result()['status'], 'failed')
        self.assertLess(time.monotonic() - started, .8, 'Having the tool available must not grant the full delegated budget')
        self.assertEqual(len(self.state()['tasks']), 3)
        self.assertFalse(worker.server.pending_parents)

    def test_manager_survives_actual_helper_slot_wait_beyond_base_timeout(self):
        self.add()
        worker = self.start_timed(timeout=.5, delay=.35)
        started = time.monotonic()
        worker.submit('goal')
        result = self.wait_result()
        elapsed = time.monotonic() - started
        self.assertEqual(result['status'], 'complete', result)
        self.assertGreater(elapsed, worker.timeout)
        self.assertEqual(len(result['artifacts']), 4)
        self.assertLessEqual(worker.server.peak, runtime.MAX_MODEL_TURNS)
        self.assertFalse(any(method == 'turn/interrupt' for method, params in worker.server.calls))

    def test_delegating_manager_still_has_a_finite_deadline(self):
        self.add()
        worker = self.start_timed(timeout=.2, delay=.02, hold_manager=True)
        started = time.monotonic()
        worker.submit('goal')
        result = self.wait_result()
        elapsed = time.monotonic() - started
        self.assertEqual(result['status'], 'failed')
        self.assertGreaterEqual(elapsed, worker.timeout * (1 + runtime.MAX_CHILDREN))
        self.assertLess(elapsed, 2.5)
        managers = [t for t in self.state()['tasks'] if t['depth'] == 1]
        self.assertTrue(all('timed out' in t['detail'] for t in managers))
        self.assertTrue(all(t['status'] == 'complete' for t in self.state()['tasks'] if t['depth'] == 2))

    def test_manager_is_cancellable_during_extended_deadline(self):
        self.add()
        worker = self.start_timed(timeout=.25, delay=.02, hold_manager=True)
        worker.submit('goal')
        deadline = time.monotonic() + 2
        while len(worker.server.pending_parents) < 2 and time.monotonic() < deadline:
            time.sleep(.01)
        time.sleep(.35)
        self.assertFalse(any(e['type'] == 'runtimeResult' for e in self.events))
        worker.cancel('goal')
        self.assertEqual(self.wait_result()['status'], 'cancelled')
        self.assertFalse(worker.turns)

    def test_manager_timeout_cancels_waiting_helpers_with_accurate_reason(self):
        self.add()
        worker = self.start_timed(timeout=.1)
        # Reserve the extra slots: both managing turns can start but their
        # genuine delegate_tasks calls must wait for helper capacity.
        worker.model_slots.acquire()
        worker.model_slots.acquire()
        try:
            worker.submit('goal')
            self.assertEqual(self.wait_result()['status'], 'failed')
        finally:
            worker.model_slots.release()
            worker.model_slots.release()
        helpers = [t for t in self.state()['tasks'] if t['depth'] == 2]
        self.assertEqual(len(helpers), 4)
        self.assertTrue(all(t['status'] == 'cancelled' for t in helpers))
        self.assertTrue(all('Managing shadow timed out' in t['detail'] for t in helpers))
        self.assertTrue(all('at your request' not in t['detail'] for t in helpers))

    def test_delegation_limits_and_unknown_tools_fail_closed(self):
        self.add()
        FakeServer.mode = 'hang'
        worker = self.start()
        worker.submit('goal')
        deadline = time.monotonic() + 2
        while not worker.turns and time.monotonic() < deadline:
            time.sleep(.01)
        tracker = next(iter(worker.turns.values()))
        params = {'threadId': tracker.thread_id, 'turnId': tracker.turn_id, 'callId': 'probe',
                  'tool': 'delegate_tasks', 'arguments': {'tasks': [{'title': 'x', 'instructions': 'y'}]}}
        # Sunless planner has depth 0 and cannot use the helper tool.
        worker.on_message({'id': 900, 'method': 'item/tool/call', 'params': params})
        self.assertFalse(worker.server.sent[-1]['result']['success'])
        self.assertEqual(len(self.state()['tasks']), 1)
        tracker.assignment = {'depth': 1, 'hub': 1}
        tracker.delegated_count = 2
        worker.on_message({'id': 901, 'method': 'item/tool/call', 'params': dict(params, callId='limit')})
        self.assertFalse(worker.server.sent[-1]['result']['success'])
        tracker.delegated_count = 0
        def exhaust(state):
            mission = state['missions'][0]
            for n in range(runtime.MAX_GOAL_TASKS - len(mission['taskIds'])):
                ident = 'reserved-%d' % n
                mission['taskIds'].append(ident)
                state['tasks'].append(worker.task(ident, 0, 'Reserved', mission['id'], 'goal', 'queued', 'Reserved budget'))
        sunless.mutate(self.store, exhaust)
        worker.on_message({'id': 902, 'method': 'item/tool/call', 'params': dict(params, callId='budget')})
        self.assertFalse(worker.server.sent[-1]['result']['success'])
        self.assertEqual(len(self.state()['tasks']), runtime.MAX_GOAL_TASKS)
        worker.cancel('goal')
        self.wait_result()


if __name__ == '__main__':
    unittest.main()
