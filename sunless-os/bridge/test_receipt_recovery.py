#!/usr/bin/env python3
import errno
import json
import os
import socket
import stat
import sys
import subprocess
import tempfile
import threading
import time
import unittest
import uuid
from pathlib import Path
from unittest import mock

_BRIDGE = Path(__file__).resolve().parent
if str(_BRIDGE) not in sys.path:
    sys.path.insert(0, str(_BRIDGE))

import types

JOB_ID = 'a1111111-1111-4111-8111-111111111111'


def minimal_ledger(requests=()):
    """Minimal sunless state.json shape (matches read_ledger / change_request)."""
    return {
        'version': 1,
        'revision': 0,
        'tasks': [],
        'missions': [],
        'requests': list(requests),
        'events': [],
    }


_STUB_LEDGER = None


def _stub_read_ledger(_store):
    global _STUB_LEDGER
    if _STUB_LEDGER is None:
        _STUB_LEDGER = minimal_ledger()
    return _STUB_LEDGER


def _stub_mutate(_store, fn):
    global _STUB_LEDGER
    if _STUB_LEDGER is None:
        _STUB_LEDGER = minimal_ledger()
    out = fn(_STUB_LEDGER)
    if isinstance(out, dict):
        _STUB_LEDGER = out
    return _STUB_LEDGER


try:
    import bounded_verification  # noqa: F401
except ImportError:
    _bv = types.ModuleType('bounded_verification')
    _bv.normalize_verify_payload = lambda x: x
    _bv.parse_verify_file_bytes = lambda x: {'criteria': 'c', 'evidence': 'e'}
    sys.modules['bounded_verification'] = _bv

try:
    import sunless  # noqa: F401
except ImportError:
    _sunless = types.ModuleType('sunless')
    _sunless.DEFAULT = Path('/tmp/sunless-default-store')
    _sunless.ROOT = Path('/tmp/sunless-root')
    _sunless.read_ledger = _stub_read_ledger
    _sunless.mutate = _stub_mutate
    _sunless.now = lambda: '2020-01-01T00:00:00Z'
    _sunless.request_defaults = lambda r: None
    _sunless.change_request = lambda *a, **k: None
    _sunless.goal_fields = lambda g, h, p: (g, [])
    sys.modules['sunless'] = _sunless

import control  # noqa: E402
import receipt_recovery  # noqa: E402


def write_state(store, requests):
    root = Path(store).resolve()
    root.mkdir(parents=True, exist_ok=True)
    path = root / 'state.json'
    path.write_text(json.dumps(minimal_ledger(requests)), encoding='utf-8')


_INTEGRATION_SCRIPT = r'''
import json
import sys
import time
import uuid
import tempfile
from pathlib import Path

BRIDGE = Path(sys.argv[1])
sys.path.insert(0, str(BRIDGE))

from control import LocalControl, call_job, job_snapshot  # noqa: E402
from providers import SimulatedProvider  # noqa: E402
from runtime import Runtime  # noqa: E402
import receipt_recovery  # noqa: E402
import sunless  # noqa: E402

temp = tempfile.TemporaryDirectory(prefix='sunless-receipt-intake-', dir='/private/tmp')
store = Path(temp.name) / 'store'
root = Path(temp.name) / 'workspace'
root.mkdir()
event_log = []
runtime = Runtime(store, root, event_log.append, provider=SimulatedProvider())
ident = str(uuid.uuid4())
submit_calls = []
real_submit = runtime.submit

def counted_submit(job_id):
    submit_calls.append(job_id)
    return real_submit(job_id)

runtime.submit = counted_submit
lc = LocalControl(runtime)
try:
    first = lc.handle_submit({
        'action': 'submit',
        'id': ident,
        'goal': 'Draft note DOT_LOCAL_FIXTURE',
        'provider': 'auto',
    })
    if not (first.get('ok') and not first.get('duplicate')):
        raise SystemExit('submit failed: ' + json.dumps(first))
finally:
    lc.close()

offline = call_job(str(store), ident, timeout=2)
if not (offline.get('ok') and offline.get('cached') and offline['status'] == 'unconfirmed'):
    raise SystemExit('expected offline unconfirmed: ' + json.dumps(offline))

deadline = time.monotonic() + 12
terminal_row = None
while time.monotonic() < deadline:
    for row in sunless.read_ledger(store).get('requests') or ():
        if row.get('id') == ident and row.get('status') in ('complete', 'failed', 'cancelled'):
            terminal_row = row
            break
    if terminal_row is not None:
        break
    time.sleep(0.05)
if terminal_row is None:
    raise SystemExit('job did not reach terminal status')

cached = receipt_recovery.offline_job_receipt(str(store), ident, job_snapshot)
if not (cached.get('terminal') and cached['status'] == terminal_row['status']):
    raise SystemExit('expected terminal cached receipt: ' + json.dumps(cached))

lc2 = LocalControl(runtime)
try:
    live = call_job(str(store), ident, timeout=3)
    if not (live.get('ok') and not live.get('cached') and live.get('connection') == 'live'):
        raise SystemExit('expected live receipt: ' + json.dumps(live))
    if live.get('id') != ident:
        raise SystemExit('live id mismatch')
    again = lc2.handle_submit({
        'action': 'submit',
        'id': ident,
        'goal': 'Draft note DOT_LOCAL_FIXTURE',
        'provider': 'auto',
    })
    if not (again.get('ok') and again.get('duplicate')):
        raise SystemExit('expected duplicate resubmit: ' + json.dumps(again))
finally:
    lc2.close()

if len(submit_calls) != 1:
    raise SystemExit('expected exactly one dispatch, got ' + str(len(submit_calls)))
if len(sunless.read_ledger(store)['requests']) != 1:
    raise SystemExit('expected exactly one ledger row')
runtime.close()
'''


class ReceiptRecoveryTests(unittest.TestCase):
    def setUp(self):
        self.store = tempfile.mkdtemp(prefix='sunless-receipt-test-')
        self.addCleanup(lambda: self._rmtree(self.store))

    @staticmethod
    def _rmtree(path):
        import shutil
        shutil.rmtree(path, ignore_errors=True)

    def test_offline_running_is_unconfirmed_not_terminal(self):
        write_state(self.store, [{
            'id': JOB_ID,
            'intake': 'local-control',
            'status': 'working',
            'provider': 'auto',
        }])
        reply = receipt_recovery.offline_job_receipt(
            self.store, JOB_ID, control.job_snapshot,
        )
        self.assertTrue(reply['ok'])
        self.assertTrue(reply['cached'])
        self.assertEqual(reply['connection'], 'offline')
        self.assertFalse(reply['active'])
        self.assertEqual(reply['status'], 'unconfirmed')
        self.assertFalse(reply['terminal'])
        self.assertEqual(reply['recordedStatus'], 'working')
        self.assertNotIn('outcome', reply)

    def test_incomplete_terminal_is_unconfirmed(self):
        write_state(self.store, [{
            'id': JOB_ID,
            'intake': 'local-control',
            'status': 'complete',
            'provider': 'auto',
            'outcome': {'status': 'complete', 'detail': 'maybe'},
        }])
        reply = receipt_recovery.offline_job_receipt(
            self.store, JOB_ID, control.job_snapshot,
        )
        self.assertEqual(reply['status'], 'unconfirmed')
        self.assertFalse(reply['terminal'])
        self.assertNotIn('outcome', reply)

    def test_contradictory_outcome_status_is_unconfirmed(self):
        write_state(self.store, [{
            'id': JOB_ID,
            'intake': 'local-control',
            'status': 'complete',
            'provider': 'auto',
            'outcome': {
                'status': 'failed',
                'detail': 'x',
                'at': '2026-01-02T00:00:00Z',
            },
        }])
        reply = receipt_recovery.offline_job_receipt(
            self.store, JOB_ID, control.job_snapshot,
        )
        self.assertEqual(reply['status'], 'unconfirmed')
        self.assertFalse(reply['terminal'])
        self.assertNotIn('outcome', reply)

    def test_eacces_socket_does_not_fallback(self):
        with mock.patch.object(control, 'call', side_effect=OSError(errno.EACCES, 'denied')):
            with self.assertRaises(OSError):
                control.call_job(self.store, JOB_ID, timeout=0.2)

    def test_terminal_cached_with_stages(self):
        write_state(self.store, [{
            'id': JOB_ID,
            'intake': 'local-control',
            'status': 'complete',
            'provider': 'grok-build',
            'outcome': {
                'status': 'complete',
                'detail': 'done',
                'at': '2026-01-02T00:00:00Z',
            },
            'verificationStages': [
                {'stage': 'verify', 'status': 'complete', 'at': '2026-01-02T00:01:00Z'},
            ],
        }])
        reply = receipt_recovery.offline_job_receipt(
            self.store, JOB_ID, control.job_snapshot,
        )
        self.assertTrue(reply['terminal'])
        self.assertEqual(reply['status'], 'complete')
        self.assertEqual(reply['verificationStages'][0]['stage'], 'verify')

    def test_reject_wrong_intake_and_uuid(self):
        write_state(self.store, [{
            'id': JOB_ID,
            'intake': 'spire',
            'status': 'complete',
            'outcome': {'detail': 'x', 'at': 't'},
        }])
        missing = receipt_recovery.offline_job_receipt(
            self.store, JOB_ID, control.job_snapshot,
        )
        self.assertFalse(missing['ok'])
        bad = receipt_recovery.offline_job_receipt(
            self.store, 'not-a-uuid', control.job_snapshot,
        )
        self.assertFalse(bad['ok'])

    def test_duplicate_local_control_uuid_rejected(self):
        row = {
            'id': JOB_ID,
            'intake': 'local-control',
            'status': 'complete',
            'provider': 'auto',
            'outcome': {'status': 'complete', 'detail': 'x', 'at': 't'},
        }
        write_state(self.store, [row, dict(row)])
        reply = receipt_recovery.offline_job_receipt(
            self.store, JOB_ID, control.job_snapshot,
        )
        self.assertFalse(reply['ok'])
        self.assertEqual(reply['error']['code'], 'unavailable')

    def test_malformed_requests_rejected(self):
        root = Path(self.store).resolve()
        root.mkdir(parents=True, exist_ok=True)
        (root / 'state.json').write_text(
            json.dumps({'requests': {'id': JOB_ID}}),
            encoding='utf-8',
        )
        reply = receipt_recovery.offline_job_receipt(
            self.store, JOB_ID, control.job_snapshot,
        )
        self.assertFalse(reply['ok'])
        self.assertEqual(reply['error']['code'], 'unavailable')
        self.assertNotIn(JOB_ID, reply['error']['message'])

    def test_symlink_and_permission_fail_closed(self):
        root = Path(self.store)
        root.mkdir(parents=True, exist_ok=True)
        real = root / 'state.real.json'
        real.write_text(json.dumps(minimal_ledger()), encoding='utf-8')
        (root / 'state.json').symlink_to(real)
        reply = receipt_recovery.offline_job_receipt(
            self.store, JOB_ID, control.job_snapshot,
        )
        self.assertFalse(reply['ok'])

    def test_call_job_transport_then_cached_receipt(self):
        write_state(self.store, [{
            'id': JOB_ID,
            'intake': 'local-control',
            'status': 'queued',
            'provider': 'auto',
        }])
        with mock.patch.object(control, 'call', side_effect=OSError(errno.ECONNREFUSED, 'refused')):
            reply = control.call_job(self.store, JOB_ID, timeout=0.2)
        self.assertTrue(reply['ok'])
        self.assertTrue(reply['cached'])
        self.assertEqual(reply['status'], 'unconfirmed')

    def test_read_message_eof_before_newline_is_connection_reset(self):
        class EOFConnection:
            def recv(self, _size):
                return b''

        with self.assertRaises(ConnectionResetError) as ctx:
            control.read_message(EOFConnection())
        self.assertEqual(ctx.exception.errno, errno.ECONNRESET)

    def test_read_message_malformed_complete_line_still_invalid(self):
        class OneLineConnection:
            def __init__(self, payload):
                self._payload = payload
                self._done = False

            def recv(self, _size):
                if self._done:
                    return b''
                self._done = True
                return self._payload

        with self.assertRaises(ValueError):
            control.read_message(OneLineConnection(b'{not json}\n'))

    def test_call_job_socket_eof_recovers_via_offline_receipt(self):
        write_state(self.store, [{
            'id': JOB_ID,
            'intake': 'local-control',
            'status': 'complete',
            'provider': 'auto',
            'outcome': {
                'status': 'complete',
                'detail': 'done',
                'at': '2026-01-02T00:00:00Z',
            },
        }])
        reset = ConnectionResetError(errno.ECONNRESET, 'Connection reset by peer')
        with mock.patch.object(control, 'call', side_effect=reset):
            reply = control.call_job(self.store, JOB_ID, timeout=0.2)
        self.assertTrue(reply['ok'])
        self.assertTrue(reply['cached'])
        self.assertEqual(reply['status'], 'complete')

    def test_reconnect_live_clears_cached_markers(self):
        write_state(self.store, [{
            'id': JOB_ID,
            'intake': 'local-control',
            'status': 'working',
            'provider': 'auto',
        }])
        live = {
            'ok': True,
            'id': JOB_ID,
            'status': 'complete',
            'terminal': True,
            'active': False,
        }
        with mock.patch.object(control, 'call', return_value=live):
            reply = control.call_job(self.store, JOB_ID, timeout=0.2)
        self.assertFalse(reply['cached'])
        self.assertEqual(reply['connection'], 'live')

    def test_live_job_marks_connection_live(self):
        live = {
            'ok': True,
            'id': JOB_ID,
            'status': 'working',
            'terminal': False,
            'active': True,
        }
        with mock.patch.object(control, 'call', return_value=live):
            reply = control.call_job(self.store, JOB_ID, timeout=0.2)
        self.assertFalse(reply['cached'])
        self.assertEqual(reply['connection'], 'live')

    def test_wait_finishes_on_terminal_cached_without_submit(self):
        write_state(self.store, [{
            'id': JOB_ID,
            'intake': 'local-control',
            'status': 'failed',
            'provider': 'auto',
            'outcome': {
                'status': 'failed',
                'detail': 'nope',
                'at': '2026-01-02T00:00:00Z',
            },
        }])
        submit = mock.Mock()
        with mock.patch.object(control, 'call_job') as job_call, \
             mock.patch('builtins.print') as printed, \
             mock.patch.object(control, 'call', submit):
            job_call.return_value = receipt_recovery.offline_job_receipt(
                self.store, JOB_ID, control.job_snapshot,
            )
            code = control.cmd_wait(self.store, JOB_ID, timeout_seconds=2)
        self.assertEqual(code, 0)
        submit.assert_not_called()
        payload = json.loads(printed.call_args[0][0])
        self.assertTrue(payload.get('saved'))
        self.assertTrue(payload.get('cached'))

    def test_wait_unconfirmed_polls_within_budget(self):
        states = [
            {
                'id': JOB_ID,
                'intake': 'local-control',
                'status': 'working',
                'provider': 'auto',
            },
        ]
        calls = {'n': 0}

        def job_side_effect(*_a, **_k):
            calls['n'] += 1
            write_state(self.store, states)
            return receipt_recovery.offline_job_receipt(
                self.store, JOB_ID, control.job_snapshot,
            )

        with mock.patch.object(control, 'call_job', side_effect=job_side_effect), \
             mock.patch('builtins.print'), \
             mock.patch.object(control.time, 'sleep', return_value=None):
            t0 = time.monotonic()
            code = control.cmd_wait(self.store, JOB_ID, timeout_seconds=1)
            elapsed = time.monotonic() - t0
        self.assertEqual(code, 2)
        self.assertGreaterEqual(calls['n'], 2)
        self.assertLess(elapsed, 5)

    def test_reopen_socket_same_id_no_duplicate_dispatch(self):
        """After transport loss, live job lookup must not resubmit."""
        submit_calls = []

        class FakeRuntime:
            store = None
            lock = threading.Lock()
            jobs = set()
            stopping = threading.Event()
            provider = None
            server = None

            def submit(self, ident):
                submit_calls.append(ident)

        runtime = FakeRuntime()
        runtime.store = self.store
        ledger = minimal_ledger()

        def mutate(store, fn):
            out = fn(ledger)
            if isinstance(out, dict):
                ledger.clear()
                ledger.update(out)
            return out

        import sunless
        with mock.patch.object(sunless, 'mutate', side_effect=mutate), \
             mock.patch.object(sunless, 'read_ledger', lambda store: ledger), \
             mock.patch.object(control, 'submit_available', return_value=True), \
             mock.patch.object(control, 'grok_ready', return_value=True):
            lc = control.LocalControl(runtime)
            try:
                first = lc.handle_submit({
                    'action': 'submit',
                    'id': JOB_ID,
                    'goal': 'g',
                    'provider': 'auto',
                })
                self.assertTrue(first['ok'])
                self.assertFalse(first['duplicate'])
                self.assertEqual(len(submit_calls), 1)
                second = lc.handle_submit({
                    'action': 'submit',
                    'id': JOB_ID,
                    'goal': 'g',
                    'provider': 'auto',
                })
                self.assertTrue(second['duplicate'])
                self.assertEqual(len(submit_calls), 1)
                snap = lc.handle_job({'action': 'job', 'id': JOB_ID})
                self.assertTrue(snap['ok'])
            finally:
                lc.close()

    def test_isolated_fake_socket_job_response(self):
        runtime = type('R', (), {
            'store': self.store,
            'lock': threading.Lock(),
            'jobs': {JOB_ID},
            'stopping': threading.Event(),
            'provider': None,
            'server': type('S', (), {'closed': False})(),
        })()
        write_state(self.store, [{
            'id': JOB_ID,
            'intake': 'local-control',
            'status': 'working',
            'provider': 'auto',
        }])
        import sunless
        with mock.patch.object(sunless, 'read_ledger', return_value=json.loads(
            (Path(self.store) / 'state.json').read_text(),
        )):
            lc = control.LocalControl(runtime)
            try:
                msg = lc.handle_job({'action': 'job', 'id': JOB_ID})
                self.assertTrue(msg['ok'])
                self.assertTrue(msg['active'])
                self.assertEqual(msg['status'], 'working')
            finally:
                lc.close()

    def test_no_durable_row_wait_returns_unavailable(self):
        with mock.patch.object(control, 'call_job', return_value={
            'ok': False,
            'error': {'code': 'not_found', 'message': 'Job not found'},
        }), mock.patch('builtins.print') as printed:
            code = control.cmd_wait(self.store, JOB_ID, timeout_seconds=1)
        self.assertEqual(code, 1)
        body = json.loads(printed.call_args[0][0])
        self.assertFalse(body['ok'])


class PersistedExactlyOneIntakeIntegration(unittest.TestCase):
    def test_persisted_exactly_one_intake(self):
        completed = subprocess.run(
            [sys.executable, '-c', _INTEGRATION_SCRIPT, str(_BRIDGE)],
            capture_output=True,
            text=True,
            timeout=30,
            cwd=str(_BRIDGE),
        )
        self.assertEqual(
            completed.returncode,
            0,
            (completed.stdout or '') + (completed.stderr or ''),
        )


if __name__ == '__main__':
    unittest.main()