"""Prompt receipt regressions using only isolated, synthetic stores."""
import hashlib
import json
import pathlib
import subprocess
import sys
import tempfile
import unittest
from check_connection import inspect
from hook import prompt_answers

HOOK=pathlib.Path(__file__).with_name('hook.py')
ROOT=HOOK.resolve().parents[2]


class PromptCaptureTest(unittest.TestCase):
    def setUp(self):
        self.temporary=tempfile.TemporaryDirectory(prefix='sunless-prompt-test-',dir='/private/tmp')
        self.store=pathlib.Path(self.temporary.name)

    def tearDown(self):
        self.temporary.cleanup()

    def emit(self,kind,**extra):
        payload={'hook_event_name':kind,'session_id':'private-session-fixture',
                 'turn_id':'private-turn-fixture','cwd':str(ROOT),**extra}
        result=subprocess.run([sys.executable,'-B',str(HOOK),'--store',str(self.store)],
                              input=json.dumps(payload),capture_output=True,text=True)
        self.assertEqual(result.returncode,0,result.stderr)
        self.assertEqual(json.loads(result.stdout),{})

    def state(self):
        return json.loads((self.store/'state.json').read_text())

    def health(self):
        return json.loads((self.store/'hook-health.json').read_text())

    def test_transport_line_endings_are_normalized_but_spaces_preserved(self):
        self.emit('UserPromptSubmit',prompt='  Keep spaces  \r\nSecond line  \r\n')
        state=self.state();mission=state['missions'][0]
        expected='  Keep spaces  \nSecond line  '
        self.assertEqual(mission['goal'],expected)
        self.assertEqual(state['tasks'][0]['title'],expected)
        capture=mission['promptCapture']
        self.assertEqual(capture['sha256'],hashlib.sha256(expected.encode()).hexdigest())
        self.assertEqual(capture['characters'],len(expected))
        self.assertEqual(capture['text'],expected)
        self.assertFalse(capture['truncated'])

    def test_long_unicode_prompt_has_full_digest_and_bounded_preview(self):
        prompt='é🙂'*1200
        self.emit('UserPromptSubmit',prompt=prompt+'\n')
        mission=self.state()['missions'][0];capture=mission['promptCapture']
        self.assertEqual(capture['sha256'],hashlib.sha256(prompt.encode('utf-8')).hexdigest())
        self.assertEqual(capture['characters'],2400)
        self.assertEqual(capture['storedCharacters'],2000)
        self.assertEqual(capture['text'],prompt[:2000])
        self.assertEqual(mission['goal'],prompt[:2000])
        self.assertTrue(capture['truncated'])
        self.assertTrue(capture['receivedAt'])

    def test_steering_prompt_preserves_previous_capture_and_deduplicates_replay(self):
        self.emit('UserPromptSubmit',prompt='First goal\n')
        self.emit('UserPromptSubmit',prompt='Follow-up instruction')
        self.emit('UserPromptSubmit',prompt='Follow-up instruction\r\n')
        state=self.state();mission=state['missions'][0]
        self.assertEqual(len(state['missions']),1)
        self.assertEqual(len(state['tasks']),1)
        self.assertEqual([c['text'] for c in mission['promptCaptures']],['First goal','Follow-up instruction'])
        self.assertEqual(mission['promptCapture']['text'],'Follow-up instruction')
        self.assertEqual(mission['goal'],'Follow-up instruction')
        self.assertEqual(state['tasks'][0]['title'],'Follow-up instruction')

    def test_late_prompt_repairs_title_without_resurrecting_finished_turn(self):
        self.emit('PreToolUse',tool_name='read')
        self.emit('Stop')
        before=self.state()['tasks'][0]
        self.emit('UserPromptSubmit',prompt='Late delivered prompt\n')
        state=self.state();task=state['tasks'][0]
        self.assertEqual(task['title'],'Late delivered prompt')
        self.assertEqual(task['status'],'complete')
        self.assertEqual(task['detail'],before['detail'])
        self.assertEqual(state['missions'][0]['promptCapture']['text'],'Late delivered prompt')

    def test_tool_only_turn_is_not_marked_as_prompt_captured(self):
        self.emit('PreToolUse',tool_name='read')
        mission=self.state()['missions'][0]
        self.assertFalse(mission.get('promptCapture'))
        self.assertFalse(mission.get('promptCaptures'))

    def test_child_prompt_does_not_overwrite_root_goal_or_capture(self):
        self.emit('UserPromptSubmit',prompt='Root user goal')
        root_capture=self.state()['missions'][0]['promptCapture']
        self.emit('SubagentStart',agent_id='child-fixture',agent_type='Fiend')
        self.emit('UserPromptSubmit',agent_id='child-fixture',agent_type='Fiend',prompt='Private delegated instruction')
        state=self.state();mission=state['missions'][0]
        self.assertEqual(mission['goal'],'Root user goal')
        self.assertEqual(mission['promptCapture'],root_capture)
        self.assertEqual([capture['text'] for capture in mission['promptCaptures']],['Root user goal'])
        root_task=next(task for task in state['tasks'] if task['agent']==6)
        child=next(task for task in state['tasks'] if task['agent']!=6)
        self.assertEqual(root_task['title'],'Root user goal')
        self.assertEqual(child['promptCapture']['text'],'Private delegated instruction')
        self.assertEqual(child['title'],'Private delegated instruction')

    def test_child_first_prompt_does_not_create_a_root_prompt_receipt(self):
        self.emit('UserPromptSubmit',agent_id='child-fixture',agent_type='Fiend',prompt='Private delegated instruction')
        state=self.state();mission=state['missions'][0]
        self.assertFalse(mission.get('promptCapture'))
        self.assertFalse(mission.get('promptCaptures'))
        self.assertNotEqual(mission['goal'],'Private delegated instruction')
        self.assertEqual(state['tasks'][0]['promptCapture']['text'],'Private delegated instruction')

    def test_prompt_receipt_survives_tool_traffic_without_private_payload(self):
        prompt='PRIVATE_PROMPT_VALUE'
        self.emit('UserPromptSubmit',prompt=prompt)
        self.emit('PreToolUse',tool_name='read',tool_input={'secret':'PRIVATE_TOOL_VALUE'})
        self.emit('PostToolUse',tool_name='read',tool_response='PRIVATE_RESPONSE_VALUE')
        health=self.health();receipt=health['events']['UserPromptSubmit']
        self.assertEqual(health['event'],'PostToolUse')
        self.assertEqual(receipt['outcome'],'persisted')
        self.assertEqual(receipt['promptCharacters'],len(prompt))
        self.assertEqual(receipt['promptSha256'],hashlib.sha256(prompt.encode()).hexdigest())
        self.assertIn('prompt',receipt['fields'])
        serialized=json.dumps(health)
        for private in (prompt,'PRIVATE_TOOL_VALUE','PRIVATE_RESPONSE_VALUE','private-session-fixture','private-turn-fixture'):
            self.assertNotIn(private,serialized)

    def test_rejected_prompt_diagnostic_survives_later_successful_tool(self):
        self.emit('UserPromptSubmit',turn_id='',prompt='PRIVATE_REJECTED_PROMPT')
        self.emit('PreToolUse',tool_name='read')
        health=self.health()
        self.assertEqual(health['outcome'],'persisted')
        self.assertEqual(health['events']['UserPromptSubmit']['outcome'],'missing_turn')
        self.assertEqual(health['events']['PreToolUse']['outcome'],'persisted')
        self.assertNotIn('PRIVATE_REJECTED_PROMPT',json.dumps(health))

    def make_legacy_mission(self,prompt):
        self.emit('UserPromptSubmit',prompt=prompt)
        state=self.state()
        mission=state['missions'][0]
        mission.pop('promptCapture',None)
        mission.pop('promptCaptures',None)
        # Simulate a genuinely pre-upgrade store, not cache tampering after a commit.
        for name in ('.ledger.sqlite3','.ledger-initialized'):
            (self.store/name).unlink(missing_ok=True)
        (self.store/'state.json').write_text(json.dumps(state))

    def test_pre_upgrade_goal_survives_next_actual_prompt(self):
        self.make_legacy_mission('Previously observed goal\n')
        self.emit('UserPromptSubmit',prompt='New steering message')
        state=self.state();mission=state['missions'][0]
        legacy=mission['promptCaptures'][0]
        self.assertEqual(legacy['text'],'Previously observed goal')
        self.assertTrue(legacy['legacy'])
        self.assertIsNone(legacy['sha256'])
        self.assertEqual(mission['goal'],'New steering message')
        self.assertEqual(inspect(state,'Previously observed goal')['promptMatch'],'normalized_text')
        self.assertEqual(inspect(state,'New steering message')['promptMatch'],'full_digest')

    def test_legacy_preview_does_not_claim_a_full_prompt_digest(self):
        original='x'*2000+'unrecoverable historical suffix'
        self.make_legacy_mission(original)
        self.emit('UserPromptSubmit',prompt='New steering message')
        state=self.state()
        legacy=state['missions'][0]['promptCaptures'][0]
        self.assertIsNone(legacy['sha256'])
        preview=inspect(state,'x'*2000)
        self.assertTrue(preview['exactMessageReceived'])
        self.assertEqual(preview['promptMatch'],'normalized_text')
        self.assertFalse(inspect(state,original)['exactMessageReceived'])

    def answer_envelope(self,answer,question='Displayed question'):
        payload=[{'questionItemId':'["request_user_input_async","fixture-call",0]',
                  'question':question,'answer':answer}]
        return '<send_user_message_question_reply>\n'+json.dumps(payload)+'\n</send_user_message_question_reply>'

    def test_structured_answer_keeps_raw_receipt_and_human_title(self):
        answer='User submitted answer\r\n'
        envelope=self.answer_envelope(answer)
        self.emit('UserPromptSubmit',prompt=envelope)
        state=self.state();capture=state['missions'][0]['promptCapture']
        self.assertEqual(capture['sha256'],hashlib.sha256(envelope.encode()).hexdigest())
        self.assertEqual(capture['text'],envelope)
        self.assertEqual(capture['displayText'],'User submitted answer')
        self.assertIn(hashlib.sha256(b'User submitted answer').hexdigest(),capture['answerDigests'])
        self.assertEqual(state['tasks'][0]['title'],'User submitted answer')
        result=inspect(state,'User submitted answer')
        self.assertEqual(result['promptMatch'],'structured_answer')
        self.assertIn(capture['sha256'],result['acceptedPromptDigests'])

    def test_structured_long_answer_matches_without_unbounded_preview(self):
        answer='é🙂'*1200
        envelope=self.answer_envelope(answer)
        self.emit('UserPromptSubmit',prompt=envelope)
        state=self.state();capture=state['missions'][0]['promptCapture']
        self.assertEqual(capture['sha256'],hashlib.sha256(envelope.encode()).hexdigest())
        self.assertEqual(len(capture['text']),2000)
        self.assertEqual(capture['displayText'],answer[:2000])
        self.assertIn(hashlib.sha256(answer.encode()).hexdigest(),capture['answerDigests'])
        self.assertEqual(inspect(state,answer)['promptMatch'],'structured_answer')

    def test_only_exact_well_formed_answer_wrapper_is_extracted(self):
        valid=self.answer_envelope('Submitted answer','Question text must not be an answer')
        self.assertEqual(prompt_answers(valid),['Submitted answer'])
        for malformed in (
            'Prefix '+valid,
            valid+' suffix',
            valid.replace('send_user_message_question_reply','some_other_tag'),
            '<send_user_message_question_reply>not JSON</send_user_message_question_reply>',
            '<send_user_message_question_reply>{"answer":"Submitted answer"}</send_user_message_question_reply>',
            '<send_user_message_question_reply>[{"question":"Submitted answer"}]</send_user_message_question_reply>',
            '<send_user_message_question_reply>[{"answer":["Submitted answer"]}]</send_user_message_question_reply>',
        ):
            with self.subTest(malformed=malformed):
                self.assertEqual(prompt_answers(malformed),[])


if __name__=='__main__':unittest.main()
