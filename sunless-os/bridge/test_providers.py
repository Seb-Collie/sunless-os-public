"""The provider path records results with no app server, keys, or production state."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time
import unittest

from providers import GROK_BUILD_GOAL, GrokBuildReadOnlyProvider, ProviderResult, SimulatedProvider
from runtime import Runtime
import sunless


class ControlledProvider:
    label = 'Test provider'

    def __init__(self):
        self.started = threading.Event()
        self.release = threading.Event()

    def run(self, goal, check_cancel):
        self.started.set()
        if not self.release.wait(5):
            raise TimeoutError('Test did not release provider')
        # Deliberately do not honour cancellation here: a late result must still lose.
        if goal == 'fail':
            raise ValueError('intentional failure')
        return ProviderResult('intentional result')


class ProviderTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.store = self.root / 'store'

    def start(self, goal):
        provider = ControlledProvider()
        def no_app_server(*args):
            self.fail('Provider must not start Codex')
        state_events = []
        worker = Runtime(self.store, self.root, state_events.append, server_factory=no_app_server, provider=provider)
        self.addCleanup(worker.close)
        self.addCleanup(provider.release.set)
        def add(state):
            request = {'id': 'case', 'goal': goal, 'hubs': [1], 'status': 'queued'}
            sunless.request_defaults(request)
            state['requests'].append(request)
        sunless.mutate(self.store, add)
        worker.submit('case')
        self.assertTrue(provider.started.wait(2))
        return worker, provider, state_events

    def result(self, events):
        deadline = time.monotonic() + 3
        while time.monotonic() < deadline:
            outcomes = [event for event in events if event['type'] == 'runtimeResult']
            if outcomes:
                self.assertEqual(len(outcomes), 1)
                return outcomes[0]
            time.sleep(.01)
        self.fail('Missing outcome')

    def state(self):
        return json.loads((self.store / 'state.json').read_text())

    def test_success_persists_lifecycle_and_result(self):
        worker, provider, events = self.start('succeed')
        with self.assertRaisesRegex(ValueError, 'already running'):
            worker.submit('case')
        self.assertEqual(self.state()['tasks'][0]['status'], 'working')
        provider.release.set()
        self.assertEqual(self.result(events)['status'], 'complete')
        state = self.state()
        self.assertEqual(len(state['tasks']), 1)
        self.assertIn('Test provider', state['tasks'][0]['title'])
        self.assertIn('intentional result', state['requests'][0]['outcome']['detail'])

    def test_failure_is_persisted(self):
        _, provider, events = self.start('fail')
        provider.release.set()
        self.assertEqual(self.result(events)['status'], 'failed')
        self.assertIn('intentional failure', self.state()['requests'][0]['outcome']['detail'])

    def test_late_success_cannot_erase_cancellation(self):
        worker, provider, events = self.start('late')
        worker.cancel('case')
        provider.release.set()
        self.assertEqual(self.result(events)['status'], 'cancelled')
        self.assertEqual(self.state()['tasks'][0]['status'], 'cancelled')

    def test_simulator_checks_cancellation_before_waiting(self):
        def stop():
            raise InterruptedError('stopped')
        with self.assertRaisesRegex(InterruptedError, 'stopped'):
            SimulatedProvider().run('[simulate cancellation]', stop)

    def test_live_check_refuses_other_goals_and_duplicate_attempts(self):
        provider = GrokBuildReadOnlyProvider()
        with self.assertRaisesRegex(ValueError, 'only accepts'):
            provider.run('read the active project', lambda: None)
        self.assertFalse(provider.used)
        provider.used = True
        with self.assertRaisesRegex(ValueError, 'already been attempted'):
            provider.run(GROK_BUILD_GOAL, lambda: None)

    def test_explicit_grok_route_works_without_codex_and_does_not_receive_workspaces(self):
        provider = ControlledProvider()
        events = []
        def missing_codex(*args):
            raise RuntimeError('offline')
        worker = Runtime(self.store, self.root, events.append, server_factory=missing_codex, grok_factory=lambda: provider)
        self.addCleanup(worker.close)
        self.addCleanup(provider.release.set)
        def add(state):
            state['requests'].extend([
                {'id':'grok', 'goal':'test prompt', 'hubs':[], 'status':'queued', 'provider':'grok-build'},
                {'id':'invalid', 'goal':'should not send', 'hubs':[1], 'status':'queued', 'provider':'grok-build'},
            ])
        sunless.mutate(self.store, add)
        with self.assertRaisesRegex(ValueError, 'Invalid'):
            worker.submit('invalid')
        self.assertFalse(provider.started.is_set())
        worker.submit('grok')
        self.assertTrue(provider.started.wait(2))
        provider.release.set()
        self.assertEqual(self.result(events)['status'], 'complete')
        self.assertEqual(self.state()['requests'][0]['provider'], 'grok-build')

    def test_disconnected_codex_request_cannot_fall_back_to_grok(self):
        provider = ControlledProvider()
        events = []
        def missing_codex(*args):
            raise RuntimeError('offline')
        worker = Runtime(self.store, self.root, events.append, server_factory=missing_codex, grok_factory=lambda: provider)
        self.addCleanup(worker.close)
        sunless.mutate(self.store, lambda state: state['requests'].append(
            {'id':'default', 'goal':'do not send', 'hubs':[1], 'status':'queued'}))
        worker.submit('default')
        self.assertEqual(self.result(events)['status'], 'failed')
        self.assertFalse(provider.started.is_set())
        self.assertEqual(self.state()['requests'][0]['provider'], 'codex')

    def test_cli_rejects_non_disposable_simulation_store(self):
        result = subprocess.run([sys.executable, str(Path(__file__).with_name('runtime.py')),
                                 '--simulate-provider', '--store', str(self.store), '--root', str(self.root)],
                                capture_output=True, text=True)
        self.assertEqual(result.returncode, 2)
        self.assertIn('isolated', result.stderr)
        self.assertFalse(self.store.exists())


if __name__ == '__main__':
    unittest.main()
