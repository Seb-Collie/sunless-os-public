"""Goal lifecycle contract; all mutations use isolated stores."""
import json
import pathlib
import subprocess
import sys
import tempfile
import unittest

CLI=pathlib.Path(__file__).with_name('sunless.py')
HOOK=pathlib.Path(__file__).with_name('hook.py')
ROOT=CLI.resolve().parents[2]

class RequestLifecycleTest(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(prefix='sunless-request-test-',dir='/private/tmp')
        self.store=pathlib.Path(self.tmp.name)
        self.request=self.cli('request','--goal','Original goal','--hubs','2,4')

    def tearDown(self):
        self.tmp.cleanup()

    def run_cli(self,*args):
        return subprocess.run([sys.executable,str(CLI),'--store',str(self.store),*args],text=True,capture_output=True)

    def cli(self,*args):
        result=self.run_cli(*args)
        self.assertEqual(result.returncode,0,result.stderr)
        return json.loads(result.stdout)

    def rejects(self,*args):
        before=(self.store/'state.json').read_bytes()
        result=self.run_cli(*args)
        self.assertNotEqual(result.returncode,0)
        self.assertEqual((self.store/'state.json').read_bytes(),before)

    def test_edit_cancel_retry_preserves_history(self):
        rid=self.request['id']
        edited=self.cli('request-edit',rid,'--goal','Revised goal','--hubs','4,4,5')
        self.assertEqual(edited['hubs'],[4,5])
        self.assertEqual(edited['history'][0]['goal'],'Original goal')
        self.cli('request-cancel',rid)
        retried=self.cli('request-retry',rid)
        self.assertEqual(retried['status'],'queued')
        self.assertEqual([h['status'] for h in retried['history']],['queued','queued','cancelled','queued'])
        self.assertEqual(retried['goal'],'Revised goal')

    def test_explicit_outcome_and_artifact(self):
        rid=self.request['id']
        self.cli('claim',rid,'--owner','Fiend')
        self.cli('request-outcome',rid,'--status','working','--detail','Implementing')
        self.cli('request-outcome',rid,'--status','blocked','--detail','Waiting for input')
        result=self.cli('request-outcome',rid,'--status','complete','--detail','Delivered and checked','--artifact',str(CLI))
        self.assertEqual(result['owner'],'Fiend')
        self.assertEqual(result['outcome']['status'],'complete')
        self.assertEqual(result['outcome']['detail'],'Delivered and checked')
        self.assertEqual(result['artifacts'],[str(CLI.resolve())])
        self.assertTrue(result['updatedAt'])
        self.rejects('request-retry',rid)
        self.rejects('request-outcome',rid,'--status','working','--detail','Resurrect')

    def test_failed_retry_preserves_outcome_evidence(self):
        rid=self.request['id']
        self.cli('claim',rid,'--owner','Fiend')
        self.cli('request-outcome',rid,'--status','failed','--detail','Dependency unavailable','--artifact',str(CLI))
        result=self.cli('request-retry',rid)
        self.assertIsNone(result['outcome'])
        self.assertNotIn('owner',result)
        self.assertNotIn('claimedAt',result)
        self.assertEqual(result['history'][-2]['outcome']['detail'],'Dependency unavailable')
        self.assertEqual(result['artifacts'],[str(CLI.resolve())])
        self.cli('claim',rid,'--owner','Wisp')

    def test_links_do_not_change_hook_records_or_infer_success(self):
        rid=self.request['id']
        payload={'hook_event_name':'UserPromptSubmit','session_id':'fixture','turn_id':'fixture','cwd':str(ROOT),'prompt':'Observed turn'}
        def emit():
            result=subprocess.run([sys.executable,str(HOOK),'--store',str(self.store)],input=json.dumps(payload),text=True,capture_output=True)
            self.assertEqual(result.returncode,0,result.stderr)
        emit()
        initial=self.cli('status')
        task=initial['tasks'][0];mission=initial['missions'][0]
        self.cli('claim',rid)
        result=self.cli('request-link',rid,'--task',task['id'],'--task',task['id'],'--mission',mission['id'])
        self.assertEqual(result['taskIds'],[task['id']])
        state=self.cli('status')
        self.assertEqual(state['tasks'],initial['tasks'])
        self.assertEqual(state['missions'],initial['missions'])
        payload['hook_event_name']='Stop';emit()
        state=self.cli('status')
        self.assertEqual(state['tasks'][0]['status'],'complete')
        self.assertEqual(state['requests'][0]['status'],'claimed')
        self.assertIsNone(state['requests'][0]['outcome'])

    def test_invalid_mutations_leave_bytes_unchanged(self):
        rid=self.request['id']
        self.rejects('request-edit',rid,'--goal',' ','--hubs','4')
        self.rejects('request-edit',rid,'--goal','Goal','--hubs','7')
        self.rejects('request-outcome',rid,'--status','complete','--detail','Unclaimed')
        self.rejects('request-retry',rid)
        self.cli('claim',rid)
        self.rejects('request-edit',rid,'--goal','Changed','--hubs','4')
        self.rejects('request-cancel',rid)
        self.rejects('request-link',rid,'--task','missing')
        self.rejects('request-link',rid,'--mission','missing')
        self.rejects('request-link',rid)
        self.rejects('request-outcome',rid,'--status','complete','--detail',' ')
        self.rejects('request-outcome',rid,'--status','complete','--detail','Done','--artifact',str(self.store))

    def test_legacy_request_upgrades_only_when_changed(self):
        state=self.cli('status')
        legacy={key:self.request[key] for key in ('id','goal','hubs','status','createdAt')}
        state['requests']=[legacy]
        # This fixture predates journal installation; modern stores reject evidence removal.
        for name in ('.ledger.sqlite3','.ledger-initialized'):
            (self.store/name).unlink(missing_ok=True)
        (self.store/'state.json').write_text(json.dumps(state))
        before=(self.store/'state.json').read_bytes()
        self.assertEqual(self.cli('requests'),[legacy])
        self.assertEqual((self.store/'state.json').read_bytes(),before)
        result=self.cli('claim',legacy['id'])
        self.assertEqual(result['history'][0]['action'],'legacy-state')
        self.assertEqual(result['taskIds'],[])
        self.assertEqual(result['status'],'claimed')

if __name__=='__main__':unittest.main()
