"""Read-only durable job receipts from the published state.json when IPC is down."""
import errno
import json
import os
from pathlib import Path
import socket
import stat
import uuid

LOCAL_INTAKE = 'local-control'
TERMINAL_STATUSES = frozenset({'complete', 'failed', 'cancelled'})
STATE_JSON_MAX_BYTES = 8 * 1024 * 1024


def state_json_path(store):
    return Path(store).resolve() / 'state.json'


def is_definitive_transport_failure(exc):
    if isinstance(exc, (socket.timeout, TimeoutError)):
        return True
    if isinstance(exc, OSError):
        return exc.errno in (
            errno.ENOENT,
            errno.ECONNREFUSED,
            errno.ECONNRESET,
            errno.EPIPE,
        )
    return False


def _find_local_control_request(state, ident):
    requests = state.get('requests')
    if not isinstance(requests, list):
        raise ValueError('State snapshot is malformed')
    matches = []
    for record in requests:
        if not isinstance(record, dict):
            raise ValueError('State snapshot is malformed')
        if record.get('id') == ident and record.get('intake') == LOCAL_INTAKE:
            matches.append(record)
    if len(matches) > 1:
        raise ValueError('State snapshot is malformed')
    return matches[0] if matches else None


def _durable_terminal_row(request):
    status = request.get('status')
    if status not in TERMINAL_STATUSES:
        return False
    outcome = request.get('outcome')
    if not isinstance(outcome, dict) or not outcome:
        return False
    outcome_status = outcome.get('status')
    if outcome_status not in TERMINAL_STATUSES or outcome_status != status:
        return False
    at = outcome.get('at')
    return at is not None and bool(str(at).strip())


def read_bounded_state_json(store):
    path = state_json_path(store)
    flags = os.O_RDONLY
    if hasattr(os, 'O_NOFOLLOW'):
        flags |= os.O_NOFOLLOW
    if hasattr(os, 'O_NONBLOCK'):
        flags |= os.O_NONBLOCK
    fd = os.open(path, flags)
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode):
            raise ValueError('State snapshot is not a regular file')
        if info.st_uid != os.getuid():
            raise ValueError('State snapshot is not owned by the current user')
        if info.st_size > STATE_JSON_MAX_BYTES:
            raise ValueError('State snapshot is too large')
        chunks = []
        total = 0
        while True:
            part = os.read(fd, min(65536, STATE_JSON_MAX_BYTES + 1 - total))
            if not part:
                break
            total += len(part)
            if total > STATE_JSON_MAX_BYTES:
                raise ValueError('State snapshot is too large')
            chunks.append(part)
        raw = b''.join(chunks)
    finally:
        os.close(fd)
    try:
        state = json.loads(raw.decode('utf-8'))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError('State snapshot is not valid JSON') from exc
    if not isinstance(state, dict):
        raise ValueError('State snapshot is malformed')
    return state


def offline_job_receipt(store, ident, snapshot_formatter):
    """Build a cached job view from state.json only; never writes or uses the ledger."""
    try:
        ident = str(uuid.UUID(str(ident)))
    except (ValueError, AttributeError, TypeError):
        return {
            'ok': False,
            'error': {'code': 'invalid_argument', 'message': 'Invalid job ID'},
        }
    try:
        state = read_bounded_state_json(store)
        request = _find_local_control_request(state, ident)
    except OSError:
        return {
            'ok': False,
            'error': {
                'code': 'unavailable',
                'message': 'Could not read the saved ledger snapshot',
            },
        }
    except ValueError:
        return {
            'ok': False,
            'error': {
                'code': 'unavailable',
                'message': 'Could not use the saved ledger snapshot',
            },
        }
    if request is None:
        return {
            'ok': False,
            'error': {'code': 'not_found', 'message': 'Job not found'},
        }
    view = snapshot_formatter(request, set())
    view['ok'] = True
    view['cached'] = True
    view['connection'] = 'offline'
    view['active'] = False
    view['recordedStatus'] = request.get('status')
    if _durable_terminal_row(request):
        view['terminal'] = True
        view['status'] = request.get('status')
    else:
        view['status'] = 'unconfirmed'
        view['terminal'] = False
        view.pop('outcome', None)
    return view