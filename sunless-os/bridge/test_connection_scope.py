import hashlib
import json
import unittest
from check_connection import inspect,check_native
class ConnectionScopeTest(unittest.TestCase):
 def test_other_runtime_success_does_not_prove_requested_message(self):
  s={'missions':[{'source':'dot-hook','goal':'Other test','taskIds':['a']}],'tasks':[{'source':'dot-hook','id':'a','status':'complete'}]}
  result=check_native(inspect(s,'Actual user message'),{'automaticTasks':[{'id':'a'}]})
  self.assertFalse(result['exactMessageReceived']);self.assertFalse(result['nativeReceived'])
 def test_manual_message_is_not_automatic_success(self):
  s={'missions':[{'source':'dot','goal':'Exact message','taskIds':['a']}],'tasks':[{'source':'dot','id':'a','status':'complete'}]}
  self.assertFalse(inspect(s,'Exact message')['exactMessageReceived'])
 def test_same_task_must_reach_native(self):
  s={'missions':[{'source':'dot-hook','goal':'Exact message','taskIds':['a']}],'tasks':[{'source':'dot-hook','id':'a','status':'working'}]}
  self.assertFalse(check_native(inspect(s,'Exact message'),{'automaticTasks':[{'id':'b'}]})['nativeReceived'])
  self.assertTrue(check_native(inspect(s,'Exact message'),{'automaticTasks':[{'id':'a'}]})['nativeReceived'])

 def capture(self,text,at='2026-12-07T12:00:00+00:00'):
  return {'sha256':hashlib.sha256(text.encode()).hexdigest(),'characters':len(text),
          'storedCharacters':len(text[:2000]),'truncated':len(text)>2000,'receivedAt':at,'text':text[:2000]}
 def captured_state(self,text,mission='m1',task='t1',at='2026-12-07T12:00:00+00:00'):
  capture=self.capture(text,at)
  return {'missions':[{'id':mission,'source':'dot-hook','goal':text[:2000],'taskIds':[task],
                       'promptCapture':capture,'promptCaptures':[capture]}],
          'tasks':[{'id':task,'source':'dot-hook','status':'working'}]}
 def test_legacy_transport_newline_is_not_a_missing_prompt(self):
  s={'missions':[{'source':'dot-hook','goal':'Line one\r\nLine two\r\n','taskIds':['a']}],
     'tasks':[{'source':'dot-hook','id':'a','status':'complete'}]}
  report=inspect(s,'Line one\nLine two')
  self.assertTrue(report['exactMessageReceived'])
  self.assertTrue(report['promptMatch'])
 def test_normalization_does_not_ignore_meaningful_spaces(self):
  s=self.captured_state('  Exact message  ')
  self.assertFalse(inspect(s,'Exact message')['exactMessageReceived'])
  self.assertTrue(inspect(s,'  Exact message  \n')['exactMessageReceived'])
 def test_long_prompt_matches_full_digest_not_preview(self):
  prompt='x'*2000+'distinct suffix'
  s=self.captured_state(prompt)
  self.assertTrue(inspect(s,prompt+'\r\n')['exactMessageReceived'])
  self.assertFalse(inspect(s,'x'*2000+'different suffix')['exactMessageReceived'])
  self.assertFalse(inspect(s,'x'*2000)['exactMessageReceived'])
 def test_previous_same_turn_prompt_is_still_receivable(self):
  s=self.captured_state('Latest prompt')
  s['missions'][0]['promptCaptures'].insert(0,self.capture('Earlier prompt'))
  self.assertTrue(inspect(s,'Earlier prompt')['exactMessageReceived'])
  self.assertTrue(inspect(s,'Latest prompt')['exactMessageReceived'])
 def test_mission_filter_excludes_same_message_in_another_chat(self):
  s=self.captured_state('Same message',mission='m1',task='t1')
  other=self.captured_state('Same message',mission='m2',task='t2')
  s['missions']+=other['missions'];s['tasks']+=other['tasks']
  report=inspect(s,'Same message',mission_id='m2')
  self.assertEqual(report['automaticTaskIds'],['t2'])
  self.assertFalse(inspect(s,'Same message',mission_id='missing')['exactMessageReceived'])
  self.assertFalse(check_native(report,{'automaticTasks':[{'id':'t1'}]})['nativeReceived'])
 def test_receipt_time_filter_uses_matching_capture_not_later_steer(self):
  s=self.captured_state('Old prompt',at='2026-12-07T10:00:00+00:00')
  latest=self.capture('New prompt','2026-12-07T12:00:00+00:00')
  s['missions'][0].update(goal='New prompt',promptCapture=latest,updatedAt='2026-12-07T12:00:00+00:00')
  s['missions'][0]['promptCaptures'].append(latest)
  cutoff='2026-12-07T11:00:00+00:00'
  self.assertFalse(inspect(s,'Old prompt',received_after=cutoff)['exactMessageReceived'])
  self.assertTrue(inspect(s,'New prompt',received_after=cutoff)['exactMessageReceived'])
 def test_child_prompt_capture_is_not_root_user_receipt(self):
  s=self.captured_state('Root prompt')
  child={'id':'child','source':'dot-hook','status':'complete','title':'Delegated prompt',
         'promptCapture':self.capture('Delegated prompt'),'promptCaptures':[self.capture('Delegated prompt')]}
  s['tasks'].append(child);s['missions'][0]['taskIds'].append('child')
  self.assertFalse(inspect(s,'Delegated prompt')['exactMessageReceived'])

 def test_native_prompt_must_belong_to_the_matched_mission(self):
  state=self.captured_state('Expected prompt')
  native={'automaticTasks':[{'id':'t1'}],
          'automaticMissions':[{'id':'other-mission','goal':'Expected prompt','promptCaptures':[self.capture('Expected prompt')]}]}
  report=check_native(inspect(state,'Expected prompt'),native)
  self.assertFalse(report['nativePromptReceived'])
  self.assertFalse(report['nativeReceived'])
 def test_native_full_digest_cannot_be_replaced_by_matching_display_text(self):
  state=self.captured_state('Expected prompt')
  native={'automaticTasks':[{'id':'t1'}],
          'automaticMissions':[{'id':'m1','goal':'Expected prompt','promptCaptures':[self.capture('Different actual prompt')]}]}
  report=check_native(inspect(state,'Expected prompt'),native)
  self.assertEqual(report['promptMatch'],'full_digest')
  self.assertFalse(report['nativePromptReceived'])
  self.assertFalse(report['nativeReceived'])
 def test_native_matching_capture_succeeds_even_after_later_steer_title(self):
  state=self.captured_state('Earlier prompt')
  native={'automaticTasks':[{'id':'t1'}],
          'automaticMissions':[{'id':'m1','goal':'Later prompt','promptCaptures':[self.capture('Earlier prompt'),self.capture('Later prompt')]}]}
  report=check_native(inspect(state,'Earlier prompt'),native)
  self.assertTrue(report['nativePromptReceived'])
  self.assertTrue(report['nativeReceived'])

 def answer_envelope(self,answer,question='Displayed question'):
  return '<send_user_message_question_reply>\n'+json.dumps([{'questionItemId':'["request_user_input_async","fixture-call",0]',
                                                          'question':question,'answer':answer}])+'\n</send_user_message_question_reply>'
 def test_existing_authenticated_envelope_can_supply_structured_answer_match(self):
  envelope=self.answer_envelope('Submitted answer')
  state=self.captured_state(envelope)
  report=inspect(state,'Submitted answer\n')
  self.assertTrue(report['exactMessageReceived'])
  self.assertEqual(report['promptMatch'],'structured_answer')
  self.assertEqual(report['acceptedPromptDigests'],[hashlib.sha256(envelope.encode()).hexdigest()])
 def test_question_text_never_counts_as_submitted_answer(self):
  state=self.captured_state(self.answer_envelope('Different answer','Target user text'))
  self.assertFalse(inspect(state,'Target user text')['exactMessageReceived'])
 def test_unverified_or_truncated_envelope_cannot_be_backfilled_as_answer(self):
  envelope=self.answer_envelope('Submitted answer')
  state=self.captured_state(envelope)
  capture=state['missions'][0]['promptCaptures'][0]
  capture['sha256']=hashlib.sha256(b'Different captured bytes').hexdigest()
  self.assertFalse(inspect(state,'Submitted answer')['exactMessageReceived'])
  long_state=self.captured_state(self.answer_envelope('Submitted answer','q'*2100))
  self.assertFalse(inspect(long_state,'Submitted answer')['exactMessageReceived'])
 def test_native_structured_answer_requires_the_accepted_raw_envelope_digest(self):
  envelope=self.answer_envelope('Submitted answer')
  state=self.captured_state(envelope)
  report=inspect(state,'Submitted answer')
  wrong=self.capture(self.answer_envelope('Submitted answer','Different question'))
  wrong['answerDigests']=[hashlib.sha256(b'Submitted answer').hexdigest()]
  native={'automaticTasks':[{'id':'t1'}],
          'automaticMissions':[{'id':'m1','goal':'Submitted answer','promptCaptures':[wrong]}]}
  checked=check_native(report,native)
  self.assertFalse(checked['nativePromptReceived'])
  self.assertFalse(checked['nativeReceived'])
  native['automaticMissions'][0]['promptCaptures']=[self.capture(envelope)]
  checked=check_native(inspect(state,'Submitted answer'),native)
  self.assertTrue(checked['nativePromptReceived'])
  self.assertTrue(checked['nativeReceived'])
