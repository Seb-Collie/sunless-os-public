#!/usr/bin/env python3
"""Notification-only Codex hooks for the local Sunless ledger.

Receives documented hook JSON on stdin. Never reads transcripts or returns
instructions, approval decisions, or continuation requests. Always exits zero.
"""
import argparse
import hashlib
import os
import tempfile
import fcntl
import json
import pathlib
import re
import sys

from sunless import ROOT, DEFAULT, AGENTS, mutate, event, now

SOURCE = 'dot-hook'
SUPPORTED = {'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'SubagentStart',
             'SubagentStop', 'Stop', 'Interrupt'}
TERMINAL = {'complete', 'failed', 'cancelled'}


def identifier(*parts):
    return 'hook-' + hashlib.sha256('\0'.join(parts).encode('utf-8')).hexdigest()[:28]


def text(value, limit=500):
    return value[:limit] if isinstance(value, str) else ''


def in_project(cwd):
    if not isinstance(cwd, str) or not cwd:
        return False
    try:
        pathlib.Path(cwd).resolve().relative_to(ROOT.resolve())
        return True
    except (OSError, ValueError):
        return False


def normalize_prompt(value):
    return value.replace('\r\n', '\n').rstrip('\r\n')


def prompt_answers(value):
    value=normalize_prompt(value)
    opening='<send_user_message_question_reply>'
    closing='</send_user_message_question_reply>'
    if not value.startswith(opening) or not value.endswith(closing):return []
    try:items=json.loads(value[len(opening):-len(closing)])
    except (ValueError,TypeError):return []
    if not isinstance(items,list) or not items or any(not isinstance(item,dict) or not isinstance(item.get('answer'),str) for item in items):return []
    return [normalize_prompt(item['answer']) for item in items]


def capture_prompt(record, prompt):
    normalized = normalize_prompt(prompt)
    preview = normalized[:2000]
    capture = {'sha256': hashlib.sha256(normalized.encode('utf-8')).hexdigest(),
               'characters': len(normalized), 'storedCharacters': len(preview),
               'truncated': len(normalized) > len(preview), 'receivedAt': now(), 'text': preview}
    answers=prompt_answers(normalized)
    if answers:
        capture['answerDigests']=[hashlib.sha256(answer.encode('utf-8')).hexdigest() for answer in answers]
        capture['displayText']='\n\n'.join(answers)[:2000]
    captures = record.setdefault('promptCaptures', [])
    old = record.get('goal')
    if not captures and isinstance(old,str) and old != 'Dot work in this project' and normalize_prompt(old) != normalized:
        # Preserve pre-upgrade display text, without claiming a full-prompt digest.
        captures.append({'text': normalize_prompt(old), 'legacy': True,
                         'receivedAt': record.get('createdAt'), 'sha256': None})
    previous = next((item for item in captures if item.get('sha256') == capture['sha256']), None)
    if previous is None:
        captures.append(capture)
    else:
        capture = previous
    record['promptCapture'] = capture
    return capture.get('displayText',preview)


def capture_result(record, value):
    """Keep the runtime-supplied final response, never transcripts/tool output."""
    if not isinstance(value, str) or not value.strip():
        return False
    digest = hashlib.sha256(value.encode('utf-8')).hexdigest()
    captures = record.setdefault('resultCaptures', [])
    previous = next((item for item in captures if item.get('sha256') == digest), None)
    if previous is not None:
        return False  # A replay must not replace a newer final response.
    capture = {'text': value, 'sha256': digest, 'characters': len(value),
               'storedCharacters': len(value), 'truncated': False,
               'receivedAt': now(), 'source': 'last_assistant_message'}
    captures.append(capture)
    record['resultCapture'] = capture
    record['updatedAt'] = capture['receivedAt']
    return True


def apply_payload(state, payload):
    kind = payload.get('hook_event_name')
    session = text(payload.get('session_id'), 200)
    turn = text(payload.get('turn_id'), 200)
    if payload_reason(payload) != 'accepted':
        return
    scope = identifier(session, turn)
    mid = scope + '-mission'
    aid = text(payload.get('agent_id'), 200)
    subagent_event = kind in {'SubagentStart', 'SubagentStop'}
    if subagent_event and not aid:
        return
    # Current schemas may omit agent_id on tool hooks. Without an explicit ID,
    # tool telemetry belongs to the turn, never an inferred individual shadow.
    tid = identifier(session, turn, aid) if aid else scope + '-turn'
    mission = next((m for m in state['missions'] if m['id'] == mid), None)
    if mission is None:
        mission = {'id': mid, 'goal': 'Dot work in this project',
                   'taskIds': [], 'createdAt': now(), 'source': SOURCE}
        state['missions'].append(mission)
        event(state, 'mission', mid, 'Dot turn observed')
    elif mission.get('source') != SOURCE:
        return
    task = next((t for t in state['tasks'] if t['id'] == tid), None)
    if task is not None and task.get('source') != SOURCE:
        return  # Never change an unrelated, manually created ledger task.
    if task is None:
        profile = text(payload.get('agent_type'), 80)
        profile_key = re.sub(r'[^a-z]', '', profile.lower())
        if aid:
            agent = AGENTS.get(profile_key)
            if agent is None or agent == AGENTS['sunless']:
                occupied = {t['agent'] for t in state['tasks']
                            if t.get('hookScope') == scope and t.get('source') == SOURCE
                            and t['status'] not in TERMINAL}
                available = [i for i in range(6) if i not in occupied]
                agent = available[0] if available else int(identifier(aid)[5:13], 16) % 6
        else:
            agent = AGENTS['sunless']
        title = ('Delegated agent' + (': ' + profile if profile else '')) if aid else mission['goal']
        task = {'id': tid, 'agent': agent, 'title': title, 'status': 'working',
                'detail': 'Dot agent observed' if aid else 'Dot received this turn',
                'source': SOURCE, 'missionId': mid, 'hookScope': scope,
                'createdAt': now(), 'updatedAt': now(), 'artifacts': [], 'progress': None}
        state['tasks'].append(task)
        mission['taskIds'].append(tid)
        event(state, 'started', tid, task['detail'])
    # Capture every observed root prompt, including steering in the same turn.
    # Child prompts belong to their task and must not replace the user's goal.
    if kind == 'UserPromptSubmit':
        target = task if aid else mission
        task['title'] = capture_prompt(target, payload['prompt'])
        if not aid:
            mission['goal'] = task['title']
    # Results may arrive after lifecycle completion. Preserve them even then,
    # without converting a turn ending into proof of goal success.
    if kind in {'Stop', 'SubagentStop'} and capture_result(task, payload.get('last_assistant_message')):
        event(state, 'result', tid, 'Assistant result captured')
    # Replayed start/tool notifications must not resurrect a finished task.
    if task['status'] in TERMINAL:
        return
    if kind == 'UserPromptSubmit':
        detail, status = 'Dot received this turn', 'working'
    elif kind in {'PreToolUse', 'PostToolUse'}:
        tool = re.sub(r'[^a-zA-Z0-9_./:-]', '', text(payload.get('tool_name'), 120)) or 'tool'
        detail = ('Using ' if kind == 'PreToolUse' else 'Returned from ') + tool
        status = 'working'
    elif kind == 'SubagentStart':
        detail, status = 'Dot delegated work to this agent', 'working'
    elif kind == 'SubagentStop':
        detail, status = 'Delegated agent finished its turn', 'complete'
    elif kind == 'Stop':
        detail, status = 'Dot finished this turn', 'complete'
    else:
        detail, status = 'Dot turn interrupted', 'cancelled'
    if task['detail'] != detail or task['status'] != status:
        task.update(detail=detail, status=status, updatedAt=now())
        event(state, status, tid, detail)


def payload_reason(payload):
    kind = payload.get('hook_event_name')
    return ('unsupported_event' if not isinstance(kind, str) or kind not in SUPPORTED else
              'outside_project' if not in_project(payload.get('cwd')) else
              'missing_session' if not text(payload.get('session_id')) else
              'missing_turn' if not text(payload.get('turn_id')) else
              'missing_prompt' if kind == 'UserPromptSubmit' and (not isinstance(payload.get('prompt'),str) or not payload['prompt'].strip()) else
              'missing_agent' if kind in {'SubagentStart','SubagentStop'} and not text(payload.get('agent_id')) else
              'accepted')


def record_receipt(directory, payload, outcome, error_type=None):
    """Record persistence health, never prompt text, IDs, arguments, or responses."""
    kind = payload.get('hook_event_name')
    directory = pathlib.Path(directory)
    directory.mkdir(parents=True, exist_ok=True)
    with (directory / 'hook-health.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        target = directory / 'hook-health.json'
        try:
            previous = json.loads(target.read_text())
            if not isinstance(previous, dict):previous = {}
        except (OSError, ValueError):
            previous = {}
        timestamp = now()
        safe_fields = {'hook_event_name','session_id','turn_id','cwd','agent_id','agent_type',
                       'prompt','tool_name','tool_input','tool_response','last_assistant_message',
                       'transcript_path','permission_mode','tool_use_id','stop_hook_active'}
        count = previous.get('count',0)
        receipt = {'receivedAt': timestamp, 'event': kind if isinstance(kind,str) and kind in SUPPORTED else 'unknown',
                   'outcome': outcome, 'fields': sorted(set(payload) & safe_fields),
                   'count': (count if isinstance(count,int) else 0)+1,
                   'lastPersistedAt': timestamp if outcome == 'persisted' else previous.get('lastPersistedAt')}
        if error_type:receipt['errorType'] = error_type
        # Keep per-event receipts: frequent tool events must not erase prompt failures.
        events = previous.get('events', {})
        if not isinstance(events, dict):events = {}
        events = {key:value for key,value in events.items() if key in SUPPORTED and isinstance(value,dict)}
        detail = {key:receipt[key] for key in ('receivedAt','outcome','fields')}
        if error_type:detail['errorType'] = error_type
        if kind == 'UserPromptSubmit' and isinstance(payload.get('prompt'),str):
            normalized = normalize_prompt(payload['prompt'])
            detail['promptCharacters'] = len(normalized)
            detail['promptSha256'] = hashlib.sha256(normalized.encode('utf-8')).hexdigest()
        if kind in {'Stop', 'SubagentStop'}:
            result = payload.get('last_assistant_message')
            detail['resultPresent'] = isinstance(result, str) and bool(result.strip())
            if detail['resultPresent']:
                detail['resultCharacters'] = len(result)
                detail['resultSha256'] = hashlib.sha256(result.encode('utf-8')).hexdigest()
        if isinstance(kind,str) and kind in SUPPORTED:events[kind] = detail
        receipt['events'] = events
        fd, tmp = tempfile.mkstemp(prefix='.hook-health-',dir=directory)
        try:
            with os.fdopen(fd,'w') as out:
                json.dump(receipt,out);out.flush();os.fsync(out.fileno())
            os.replace(tmp,target)
        finally:
            if os.path.exists(tmp):os.unlink(tmp)


def main():
    args = None
    payload = {}
    try:
        parser = argparse.ArgumentParser(description=__doc__)
        parser.add_argument('--store', default=str(DEFAULT), help='Ledger directory; use a temporary directory for tests')
        args = parser.parse_args()
        raw = sys.stdin.buffer.read(1024 * 1024 + 1)
        if len(raw) > 1024 * 1024:
            raise ValueError('Hook input exceeds size limit')
        parsed = json.loads(raw)
        if not isinstance(parsed, dict):
            raise ValueError('Hook input must be an object')
        payload = parsed
        reason = payload_reason(payload)
        if reason == 'accepted':
            mutate(args.store, lambda state: apply_payload(state, payload))
            reason = 'persisted'
        record_receipt(args.store, payload, reason)
    except BaseException as exc:
        # Deliberately omit exception text: it can contain untrusted prompt data.
        print('Sunless hook notification skipped (' + type(exc).__name__ + ').', file=sys.stderr)
        if args is not None:
            try:record_receipt(args.store, payload, 'failed', type(exc).__name__)
            except BaseException:pass  # Health-file failure must never block the runtime.
    finally:
        print('{}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
