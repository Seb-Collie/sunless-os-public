import copy
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import uuid

from storage import mutate, read, valid_spire_time

BRIDGE = Path(__file__).with_name('sunless.py')


class SpireSubmitRecovery(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='sunless-spire-fixture-')
        self.addCleanup(self.temp.cleanup)
        self.token = str(uuid.uuid4())
        self.scope = 'ab' * 32

    def run_cli(self, *args, discard=False):
        return subprocess.run([sys.executable, '-B', str(BRIDGE), '--store', self.temp.name, *args],
                              stdout=subprocess.DEVNULL if discard else subprocess.PIPE,
                              stderr=subprocess.PIPE, check=False, text=True)

    def submit(self, token=None, scope=None, discard=False):
        return self.run_cli('request-spire', '--goal=fixture goal', '--hubs=1', '--provider=codex',
                            '--attempt-token=' + (self.token if token is None else token),
                            '--workspace-scope=' + (self.scope if scope is None else scope), discard=discard)

    def test_lost_output_recovers_exact_acceptance_without_replaying(self):
        self.assertEqual(self.submit(discard=True).returncode, 0)
        saved = read(self.temp.name)
        request, = saved['requests']
        self.assertEqual(request['intake'], 'spire')
        self.assertEqual(request['spireAcceptance'], {'attemptToken': self.token, 'workspaceScope': self.scope,
                                                      'acceptedAt': request['createdAt']})
        self.assertNotEqual(request['id'], self.token)
        for replay in (self.submit(), self.submit(scope='cd' * 32)):
            self.assertNotEqual(replay.returncode, 0)
            self.assertIn('Duplicate Spire save attempt', replay.stderr)
        self.assertEqual(read(self.temp.name), saved)
        edited = self.run_cli('request-edit', request['id'], '--goal=changed later', '--hubs=2')
        self.assertEqual(edited.returncode, 0, edited.stderr)
        self.assertEqual(json.loads(edited.stdout)['spireAcceptance'], request['spireAcceptance'])

    def test_invalid_tokens_and_foreign_records_do_not_create_a_stamp(self):
        for token, scope in [('malformed', self.scope), (self.token.upper(), self.scope),
                             (self.token+'\n', self.scope), (self.token, 'foreign')]:
            self.assertNotEqual(self.submit(token, scope).returncode, 0)
        plain = self.run_cli('request', '--goal=same fixture text', '--hubs=1')
        self.assertEqual(plain.returncode, 0, plain.stderr)
        record, = read(self.temp.name)['requests']
        self.assertNotIn('spireAcceptance', record)
        self.assertNotIn('intake', record)
        self.assertNotEqual(self.run_cli('request', '--goal=foreign', '--hubs=1',
                                        '--attempt-token=' + self.token).returncode, 0)

    def test_stamp_requires_a_real_utc_timestamp(self):
        self.assertTrue(valid_spire_time('2026-01-10T02:00:00.123456+00:00'))
        self.assertTrue(valid_spire_time('2026-01-10T02:00:00.123Z'))
        for value in ('1', '2026-02-31T09:00:00Z', '2026-01-10T02:00:00.123-08:00', '2026-01-10T02:00:00Z\n'):
            self.assertFalse(valid_spire_time(value))

    def test_existing_stamp_cannot_be_removed_rewritten_or_rebound(self):
        self.assertEqual(self.submit().returncode, 0)
        saved = read(self.temp.name)
        def remove(state):
            state['requests'][0].pop('spireAcceptance')
        def rebind(state):
            state['requests'][0]['spireAcceptance']['workspaceScope'] = 'cd' * 32
        def duplicate(state):
            cloned = copy.deepcopy(state['requests'][0])
            cloned['id'] = str(uuid.uuid4())
            state['requests'].append(cloned)
        for edit in (remove, rebind, duplicate):
            with self.assertRaises(ValueError):
                mutate(self.temp.name, edit)
            self.assertEqual(read(self.temp.name), saved)
