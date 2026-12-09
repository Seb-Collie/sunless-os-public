#!/usr/bin/env python3
"""Owner-only local IPC for explicit Sunless goals; no HTTP or approval bypass."""
import argparse
import errno
import hashlib
import json
import os
from pathlib import Path
import socket
import stat
import threading
import time
import uuid

import sunless
from bounded_verification import normalize_verify_payload, parse_verify_file_bytes
from receipt_recovery import is_definitive_transport_failure, offline_job_receipt

LOCAL_INTAKE = 'local-control'
BOUNDED_PROVIDERS = frozenset({'auto', 'grok-build'})
PROVIDERS = frozenset({'auto', 'codex', 'grok-build'})
TERMINAL_STATUSES = frozenset({'complete','failed','cancelled'})
MAX_COMMAND_BYTES = 16384
MAX_GOAL_BYTES = 8000
WAIT_POLL_SECONDS = 0.25


def endpoint(store):
    directory = Path('/private/tmp') / ('sunless-control-' + str(os.getuid()))
    directory.mkdir(mode=0o700, exist_ok=True)
    info = directory.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o700:
        raise ValueError('Unsafe local control directory')
    resolved = Path(store).resolve()
    logical = sunless.ROOT / '.sunless'
    identity = logical if resolved in (logical.resolve(), sunless.DEFAULT.resolve()) else resolved
    digest = hashlib.sha256(str(identity).encode()).hexdigest()[:24]
    return directory / (digest + '.sock')


def read_message(connection):
    data = bytearray()
    while b'\n' not in data:
        chunk = connection.recv(4096)
        if not chunk:
            raise ConnectionResetError(errno.ECONNRESET, 'Connection reset by peer')
        data.extend(chunk)
        if len(data) > MAX_COMMAND_BYTES:
            raise ValueError('Command too large')
    value = json.loads(data.split(b'\n', 1)[0])
    if not isinstance(value, dict):
        raise ValueError('Expected a command object')
    return value


def error(code, message):
    return {'ok': False, 'error': {'code': code, 'message': message}}


def codex_ready(runtime):
    server = runtime.server
    return server is not None and not server.closed


def grok_ready(runtime):
    probe = getattr(runtime, 'grok_ready', None)
    return bool(probe()) if callable(probe) else False


def submit_available(runtime, provider):
    if runtime.stopping.is_set():
        return False
    if runtime.provider is not None:
        return True  # explicit isolated verification provider
    if provider == 'codex':
        return codex_ready(runtime)
    if provider == 'grok-build':
        return grok_ready(runtime)
    return codex_ready(runtime) or grok_ready(runtime)


def is_terminal(request):
    return request.get('status') in TERMINAL_STATUSES


def job_snapshot(request, active_ids):
    view = {
        'id': request['id'],
        'status': request.get('status'),
        'provider': request.get('provider'),
        'terminal': is_terminal(request),
    }
    if request.get('resolvedProvider') is not None:
        view['resolvedProvider'] = request['resolvedProvider']
    if request.get('routingReason') is not None:
        view['routingReason'] = request['routingReason']
    view['active'] = request['id'] in active_ids
    outcome = request.get('outcome')
    if view['terminal'] and isinstance(outcome, dict) and outcome:
        detail = str(outcome.get('detail') or '')
        view['outcome'] = {
            'status': request['status'],
            'detail': detail[:1200],
            'detailTruncated': len(detail)>1200,
            'at': outcome.get('at'),
        }
    stages = request.get('verificationStages')
    if stages:
        view['verificationStages'] = [
            {'stage': item.get('stage'), 'status': item.get('status'), 'at': item.get('at')}
            for item in stages if isinstance(item, dict)
        ]
    return view


def find_local_control_request(state, ident):
    for record in state.get('requests') or ():
        if record.get('id') == ident and record.get('intake') == LOCAL_INTAKE:
            return record
    return None


class LocalControl:
    def __init__(self, runtime):
        self.runtime = runtime
        self.path = endpoint(runtime.store)
        self.path.unlink(missing_ok=True)
        self.socket = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.socket.bind(str(self.path))
        self.path.chmod(0o600)
        self.socket.listen(4)
        self.socket.settimeout(.3)
        self.stopping = threading.Event()
        self.thread = threading.Thread(target=self.serve, daemon=True)
        self.thread.start()

    def handle_status(self):
        with self.runtime.lock:
            return {
                'ok': True,
                'ready': submit_available(self.runtime, 'auto'),
                'running': list(self.runtime.jobs),
                'features': ['job-receipt', 'auto-intake', 'bounded-verification'],
            }

    def handle_job(self, command):
        ident = str(uuid.UUID(command['id']))
        with self.runtime.lock:
            state = sunless.read_ledger(self.runtime.store)
            request = find_local_control_request(state, ident)
            if request is None:
                raise ValueError('Job not found')
            active_ids = set(self.runtime.jobs)
        snapshot = job_snapshot(request, active_ids)
        snapshot['ok'] = True
        return snapshot

    def handle_submit(self, command):
        ident = str(uuid.UUID(command['id']))
        provider = command.get('provider', 'auto')
        if provider not in PROVIDERS:
            raise ValueError('Invalid provider')
        bounded_raw = command.get('boundedVerification')
        bounded = None
        if bounded_raw is not None:
            if not isinstance(bounded_raw, dict):
                raise ValueError('Invalid bounded verification payload')
            bounded = normalize_verify_payload(bounded_raw)
            if provider not in BOUNDED_PROVIDERS:
                raise ValueError('Bounded verification requires provider auto or grok-build')
            if provider == 'codex':
                raise ValueError('Bounded verification is not available for Codex')
        hubs_in = command.get('hubs')
        if hubs_in is None:
            hub_list = []
        elif not isinstance(hubs_in, list) or any(type(h) is not int for h in hubs_in):
            raise ValueError('Invalid workspaces')
        else:
            hub_list = hubs_in
        if bounded is not None and hub_list:
            raise ValueError('Workspaces are not allowed with bounded verification')
        goal_text = command['goal']
        if not isinstance(goal_text, str):
            raise ValueError('Invalid goal')
        if len(goal_text.encode()) > MAX_GOAL_BYTES:
            raise ValueError('Goal too large')
        goal, hubs = sunless.goal_fields(goal_text, ','.join(map(str, hub_list)), provider)
        with self.runtime.lock:
            def create(state):
                prior = find_local_control_request(state, ident)
                if prior is None:
                    prior = next((r for r in state.get('requests') or () if r.get('id') == ident), None)
                    if prior is not None:
                        raise ValueError('Submission ID already belongs to another intake')
                if prior:
                    prior_provider = prior.get('provider', 'auto')
                    prior_normalized = (prior.get('boundedVerification') or {}).get('normalized')
                    new_normalized = bounded.get('normalized') if bounded else None
                    if (prior.get('goal') != goal or prior.get('hubs') != hubs or prior_provider != provider
                            or prior_normalized != new_normalized):
                        raise ValueError('Submission ID already belongs to another goal')
                    return False
                if bounded is not None and self.runtime.provider is None and not grok_ready(self.runtime):
                    raise RuntimeError('Grok Build is required for bounded verification')
                if not submit_available(self.runtime, provider):
                    raise RuntimeError('Selected provider is unavailable; no job was started')
                request = {
                    'id': ident,
                    'goal': goal,
                    'hubs': hubs,
                    'status': 'queued',
                    'createdAt': sunless.now(),
                }
                sunless.request_defaults(request)
                request['provider'] = provider
                request['intake'] = LOCAL_INTAKE
                if bounded is not None:
                    request['boundedVerification'] = bounded
                state.setdefault('requests', []).append(request)
                sunless.change_request(
                    state, request, 'request', 'Goal received through local Sunless control',
                )
                return True

            created = sunless.mutate(self.runtime.store, create)
            if created:
                # If acknowledgement is lost, a repeat returns the persisted receipt;
                # it must never turn a previously recorded request into a second send.
                self.runtime.submit(ident)
        return {'ok': True, 'requestId': ident, 'duplicate': not created}

    def handle(self, command):
        action = command.get('action')
        if action == 'status':
            return self.handle_status()
        if action == 'job':
            return self.handle_job(command)
        if action == 'submit':
            return self.handle_submit(command)
        raise ValueError('Unsupported action')

    def serve(self):
        while not self.stopping.is_set():
            try:
                connection, _ = self.socket.accept()
            except socket.timeout:
                continue
            except OSError:
                break
            with connection:
                connection.settimeout(3)
                try:
                    response = self.handle(read_message(connection))
                except ValueError as exc:
                    response = error('invalid_argument', str(exc))
                except RuntimeError as exc:
                    response = error('unavailable', str(exc))
                except Exception:
                    response = error('internal', 'Request failed')
                try:
                    connection.sendall(json.dumps(response, ensure_ascii=False).encode() + b'\n')
                except OSError:
                    pass

    def close(self):
        self.stopping.set()
        self.socket.close()
        self.thread.join(timeout=4)
        self.path.unlink(missing_ok=True)


def call(store, command, timeout=10):
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as connection:
        connection.settimeout(timeout)
        connection.connect(str(endpoint(store)))
        connection.sendall(json.dumps(command, ensure_ascii=False).encode() + b'\n')
        return read_message(connection)


def call_job(store, ident, timeout=10):
    try:
        result = call(store, {'action': 'job', 'id': ident}, timeout=timeout)
    except Exception as exc:
        if not is_definitive_transport_failure(exc):
            raise
        return offline_job_receipt(store, ident, job_snapshot)
    if result.get('ok'):
        result = dict(result)
        result['cached'] = False
        result['connection'] = 'live'
    return result


def cmd_wait(store, ident, timeout_seconds):
    if timeout_seconds < 1 or timeout_seconds > 600:
        raise ValueError('Timeout must be between 1 and 600 seconds')
    deadline = time.monotonic() + timeout_seconds
    last = None
    while (remaining := deadline - time.monotonic()) > 0:
        last = call_job(store, ident, timeout=min(remaining, 5))
        if not last.get('ok'):
            print(json.dumps(last))
            return 1
        if last.get('terminal'):
            last = dict(last)
            if last.get('cached'):
                last['saved'] = True
            print(json.dumps(last))
            return 0
        time.sleep(min(WAIT_POLL_SECONDS, max(0, deadline - time.monotonic())))
    last = dict(last or {'ok': True, 'id': ident, 'status': 'unconfirmed', 'terminal': False})
    last['timedOut'] = True
    print(json.dumps(last))
    return 2


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--store', default=str(sunless.DEFAULT))
    sub = parser.add_subparsers(dest='action', required=True)
    sub.add_parser('status')
    submit = sub.add_parser('submit')
    submit.add_argument('--goal-file', type=Path, required=True)
    submit.add_argument('--hubs', default=None,
                        help='Comma-separated workspace hubs (Codex only; optional for Grok)')
    submit.add_argument('--provider', default='auto', choices=sorted(PROVIDERS))
    submit.add_argument(
        '--id', required=True,
        help='Unique UUID; retries with the same ID never execute twice',
    )
    submit.add_argument(
        '--verify-file', type=Path, default=None,
        help='Optional JSON {"criteria": str, "evidence": str} for bounded read-only verification',
    )
    job = sub.add_parser('job')
    job.add_argument('--id', required=True)
    wait = sub.add_parser('wait')
    wait.add_argument('--id', required=True)
    wait.add_argument('--timeout', type=int, default=60)
    args = parser.parse_args()
    try:
        if args.action == 'status':
            command = {'action': 'status'}
            result = call(args.store, command)
            print(json.dumps(result))
            return 0 if result.get('ok') else 1
        if args.action == 'job':
            result = call_job(args.store, args.id)
            print(json.dumps(result))
            return 0 if result.get('ok') else 1
        if args.action == 'wait':
            return cmd_wait(args.store, args.id, args.timeout)
        with args.goal_file.open('rb') as stream:
            body = stream.read(MAX_GOAL_BYTES + 1)
        if len(body) > MAX_GOAL_BYTES:
            print(json.dumps(error('invalid_argument', 'Goal too large')))
            return 1
        command = {
            'action': 'submit',
            'id': args.id,
            'goal': body.decode('utf-8'),
            'provider': args.provider,
        }
        if args.hubs is not None:
            command['hubs'] = [int(h) for h in args.hubs.split(',')]
        if args.verify_file is not None:
            with args.verify_file.open('rb') as stream:
                verify_body = stream.read(4097)
            if len(verify_body) > 4096:
                print(json.dumps(error('invalid_argument', 'Verify file too large')))
                return 1
            verified = parse_verify_file_bytes(verify_body)
            command['boundedVerification'] = {
                'criteria': verified['criteria'],
                'evidence': verified['evidence'],
            }
        result = call(args.store, command)
        print(json.dumps(result))
        return 0 if result.get('ok') else 1
    except ValueError as exc:
        print(json.dumps(error('invalid_argument', str(exc))))
        return 1
    except OSError:
        print(json.dumps(error('unavailable', 'Could not reach the local runtime or read the goal file')))
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
