"""Subprocess coverage for documented hook payloads, isolated from live data."""
import json
import pathlib
import subprocess
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
HOOK = pathlib.Path(__file__).with_name('hook.py')

class HookDeliveryTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix='sunless-hook-delivery-', dir='/private/tmp')
        self.store = pathlib.Path(self.tmp.name)
    def tearDown(self):
        self.tmp.cleanup()
    def emit(self, kind, **extra):
        payload = {'session_id':'delivery-fixture', 'turn_id':'turn-one',
                   'cwd':str(ROOT), 'hook_event_name':kind, **extra}
        result = subprocess.run([sys.executable, str(HOOK), '--store', str(self.store)],
                                input=json.dumps(payload), text=True, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), {})
    def state(self):
        return json.loads((self.store/'state.json').read_text())
    def test_complete_documented_lifecycle(self):
        self.emit('UserPromptSubmit', prompt='Audit project connection')
        self.emit('SubagentStart', agent_id='child', agent_type='Serpent')
        self.emit('PreToolUse', tool_name='Bash', tool_input={'command':'PRIVATE_FIXTURE'})
        self.emit('PostToolUse', tool_name='Bash', tool_response='PRIVATE_FIXTURE')
        self.emit('SubagentStop', agent_id='child', agent_type='Serpent', last_assistant_message='Child findings')
        self.emit('Stop', last_assistant_message='Root result')
        state=self.state()
        self.assertEqual(len(state['tasks']),2)
        self.assertEqual({t['agent'] for t in state['tasks']},{1,6})
        self.assertTrue(all(t['status']=='complete' for t in state['tasks']))
        self.assertNotIn('PRIVATE_FIXTURE',json.dumps(state))
        self.assertEqual({t['resultCapture']['text'] for t in state['tasks']},{'Child findings','Root result'})
        self.emit('SubagentStart', agent_id='child', agent_type='Serpent')
        self.assertEqual(len(self.state()['tasks']),2)
        self.assertTrue(all(t['status']=='complete' for t in self.state()['tasks']))
    def test_interrupt_is_cancellation_not_completion(self):
        self.emit('UserPromptSubmit', prompt='Interrupted work')
        self.emit('Interrupt')
        self.assertEqual(self.state()['tasks'][0]['status'],'cancelled')
    def test_other_project_is_ignored(self):
        self.emit('UserPromptSubmit',cwd='/private/tmp',prompt='Unrelated')
        self.assertFalse((self.store/'state.json').exists())

    def test_full_result_is_retained_and_receipt_contains_only_metadata(self):
        result = '# Actual result\n' + 'Unicode ✓ <script>not code</script>\n' * 150
        self.emit('UserPromptSubmit', prompt='Verify result capture')
        self.emit('Stop', last_assistant_message=result, transcript_path='/do/not/read')
        task=self.state()['tasks'][0]
        self.assertEqual(task['resultCapture']['text'],result)
        self.assertFalse(task['resultCapture']['truncated'])
        self.assertEqual(task['resultCapture']['characters'],len(result))
        self.assertEqual(task['detail'],'Dot finished this turn')
        self.assertNotIn('outcome',task)
        health=json.loads((self.store/'hook-health.json').read_text())
        self.assertTrue(health['events']['Stop']['resultPresent'])
        self.assertEqual(health['events']['Stop']['resultSha256'],task['resultCapture']['sha256'])
        self.assertNotIn('Actual result',json.dumps(health))

    def test_late_results_append_without_reopening_or_replay_rollback(self):
        self.emit('UserPromptSubmit',prompt='Preserve results')
        self.emit('Stop')
        self.emit('Stop',last_assistant_message='First result')
        self.emit('Stop',last_assistant_message='Second result')
        self.emit('Stop',last_assistant_message='First result')
        self.emit('Stop',last_assistant_message='  ')
        self.emit('PreToolUse',tool_name='read',last_assistant_message='Not a final response')
        task=self.state()['tasks'][0]
        self.assertEqual(task['status'],'complete')
        self.assertEqual([r['text'] for r in task['resultCaptures']],['First result','Second result'])
        self.assertEqual(task['resultCapture']['text'],'Second result')

    def test_invalid_result_does_not_prevent_lifecycle_completion(self):
        self.emit('Stop',last_assistant_message={'text':'Unsupported shape'})
        task=self.state()['tasks'][0]
        self.assertEqual(task['status'],'complete')
        self.assertNotIn('resultCapture',task)

    def test_result_history_survives_cache_damage_and_cannot_be_removed(self):
        self.emit('Stop',last_assistant_message='Preserve this final answer')
        prior=self.state()['tasks'][0]['resultCaptures']
        (self.store/'state.json').write_text('{broken')
        self.emit('Stop',last_assistant_message='Additional result')
        self.assertEqual(self.state()['tasks'][0]['resultCaptures'][0],prior[0])
        sys.path.insert(0,str(HOOK.parent))
        import storage
        with self.assertRaises(ValueError):
            storage.mutate(self.store,lambda state:state['tasks'][0]['resultCaptures'].clear())
        self.assertEqual(self.state()['tasks'][0]['resultCaptures'][0],prior[0])

    def test_receipt_records_transport_without_payload(self):
        self.emit('UserPromptSubmit', prompt='PRIVATE_PROMPT', tool_input={'secret':'PRIVATE_ARGUMENT'})
        health=json.loads((self.store/'hook-health.json').read_text())
        self.assertEqual(health['event'],'UserPromptSubmit')
        self.assertEqual(health['outcome'],'persisted')
        self.assertEqual(health['lastPersistedAt'],health['receivedAt'])
        self.assertEqual(health['count'],1)
        self.assertNotIn('PRIVATE',json.dumps(health))
        self.assertNotIn('delivery-fixture',json.dumps(health))
    def test_receipt_explains_rejected_event(self):
        self.emit('UserPromptSubmit', turn_id='', prompt='PRIVATE_PROMPT')
        health=json.loads((self.store/'hook-health.json').read_text())
        self.assertEqual(health['outcome'],'missing_turn')
        self.assertFalse((self.store/'state.json').exists())

    def test_corrupt_cache_recovers_before_saving_the_next_hook(self):
        self.emit('UserPromptSubmit', prompt='First event')
        prior=self.state()
        corrupt='{"PRIVATE_BROKEN_LEDGER":'
        (self.store/'state.json').write_text(corrupt)
        self.emit('PreToolUse',tool_name='read',PRIVATE_FIELD='PRIVATE_VALUE')
        health=json.loads((self.store/'hook-health.json').read_text())
        self.assertEqual(health['outcome'],'persisted')
        self.assertNotIn('errorType',health)
        self.assertEqual(health['count'],2)
        state=self.state()
        self.assertEqual(state['revision'],prior['revision']+1)
        self.assertEqual(state['missions'],prior['missions'])
        self.assertEqual(state['tasks'][0]['id'],prior['tasks'][0]['id'])
        self.assertEqual(state['tasks'][0]['detail'],'Using read')
        self.assertNotIn('PRIVATE',json.dumps(health))

    def test_actual_journal_failure_is_not_reported_as_persisted(self):
        self.emit('UserPromptSubmit',prompt='First event')
        last_success=json.loads((self.store/'hook-health.json').read_text())['lastPersistedAt']
        cache=(self.store/'state.json').read_bytes()
        (self.store/'.ledger.sqlite3').write_bytes(b'PRIVATE_DAMAGED_JOURNAL')
        self.emit('PreToolUse',tool_name='read',PRIVATE_FIELD='PRIVATE_VALUE')
        health=json.loads((self.store/'hook-health.json').read_text())
        self.assertEqual(health['outcome'],'failed')
        self.assertEqual(health['errorType'],'ValueError')
        self.assertEqual(health['lastPersistedAt'],last_success)
        self.assertEqual(health['count'],2)
        self.assertEqual((self.store/'state.json').read_bytes(),cache)
        self.assertNotIn('PRIVATE',json.dumps(health))

    def test_malformed_payload_records_safe_failure(self):
        result=subprocess.run([sys.executable,str(HOOK),'--store',str(self.store)],input='{PRIVATE_INVALID_JSON',text=True,capture_output=True)
        self.assertEqual(result.returncode,0)
        self.assertEqual(json.loads(result.stdout),{})
        health=json.loads((self.store/'hook-health.json').read_text())
        self.assertEqual(health['outcome'],'failed')
        self.assertEqual(health['errorType'],'JSONDecodeError')
        self.assertIsNone(health['lastPersistedAt'])
        self.assertNotIn('PRIVATE',json.dumps(health)+result.stderr)

    def test_healthy_event_clears_failure_but_preserves_counter(self):
        (self.store/'state.json').write_text('{broken')
        self.emit('UserPromptSubmit',prompt='Failed')
        (self.store/'state.json').unlink()
        self.emit('UserPromptSubmit',prompt='Recovered')
        health=json.loads((self.store/'hook-health.json').read_text())
        self.assertEqual(health['outcome'],'persisted')
        self.assertNotIn('errorType',health)
        self.assertEqual(health['count'],2)

if __name__=='__main__':
    unittest.main()
