import json
import uuid
import unittest

from control import LocalControl, call
import test_runtime as support


class ControlTests(unittest.TestCase):
    setUp = support.RuntimeTests.setUp
    tearDown = support.RuntimeTests.tearDown
    start = support.RuntimeTests.start
    state = support.RuntimeTests.state
    wait_result = support.RuntimeTests.wait_result
    def test_explicit_submission_and_duplicate(self):
        worker = self.start()
        control = LocalControl(worker)
        try:
            self.assertTrue(call(self.store, {'action': 'status'})['ready'])
            command = {'action': 'submit', 'id': str(uuid.uuid4()), 'goal': 'Create proof', 'hubs': [1, 4]}
            self.assertTrue(call(self.store, command)['ok'])
            self.assertTrue(call(self.store, command)['duplicate'])
            self.assertEqual(self.wait_result()['status'], 'complete')
            self.assertEqual(len(self.state()['requests']), 1)
            self.assertEqual(control.path.stat().st_mode & 0o777, 0o600)
        finally:
            control.close()
        self.assertFalse(control.path.exists())

    def test_reject_invalid_or_approval_commands(self):
        worker = self.start()
        control = LocalControl(worker)
        try:
            for command in [{'action': 'approval'}, {'action': 'submit', 'id': str(uuid.uuid4()), 'goal': 'x', 'hubs': [0]}]:
                self.assertFalse(call(self.store, command)['ok'])
            self.assertEqual(self.state()['requests'], [])
        finally:
            control.close()

if __name__ == '__main__':
    unittest.main()
