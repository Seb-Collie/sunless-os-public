"""Run with python3 -B -m unittest discover -s sunless-os/bridge -p 'test_*.py'."""
import concurrent.futures, json, pathlib, subprocess, sys, tempfile, unittest
CLI=pathlib.Path(__file__).with_name('sunless.py')
HOOK=pathlib.Path(__file__).with_name('hook.py')
ROOT=CLI.resolve().parents[2]
class BridgeTest(unittest.TestCase):
 def setUp(self):self.tmp=tempfile.TemporaryDirectory(prefix='sunless-test-',dir='/private/tmp');self.store=pathlib.Path(self.tmp.name)
 def tearDown(self):self.tmp.cleanup()
 def run_cli(self,*args):
  p=subprocess.run([sys.executable,str(CLI),'--store',str(self.store),*args],text=True,capture_output=True)
  self.assertEqual(p.returncode,0,p.stderr);return json.loads(p.stdout)
 def test_concurrent_events_and_artifact(self):
  self.run_cli('mission','--id','test','--goal','Test mission')
  def start(i):return self.run_cli('start','--id',str(i),'--agent','saint','--mission','test','--title','Actual task')
  with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:list(pool.map(start,range(12)))
  state=self.run_cli('status');self.assertEqual(len(state['tasks']),12);self.assertEqual(len(state['missions'][0]['taskIds']),12)
  self.run_cli('start','--id','0','--agent','saint','--mission','test','--title','Replay')
  self.assertEqual(len(self.run_cli('status')['tasks']),12)
  result=self.run_cli('update','0','--status','complete','--detail','Verified','--artifact',str(CLI));self.assertEqual(result['status'],'complete');self.assertEqual(result['artifacts'],[str(CLI.resolve())])
 def test_request_claim_is_atomic(self):
  r=self.run_cli('request','--goal','Research this','--hubs','2,5');self.assertEqual(r['status'],'queued')
  result=self.run_cli('claim',r['id']);self.assertEqual(result['status'],'claimed')
  p=subprocess.run([sys.executable,str(CLI),'--store',str(self.store),'claim',r['id']],capture_output=True);self.assertNotEqual(p.returncode,0)
 def test_simultaneous_claim_has_one_winner(self):
  request=self.run_cli('request','--goal','Single-owner task','--hubs','4')
  def claim(_):
   return subprocess.run([sys.executable,str(CLI),'--store',str(self.store),'claim',request['id']],capture_output=True).returncode
  with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:results=list(pool.map(claim,range(8)))
  self.assertEqual(results.count(0),1)
  state=self.run_cli('status');self.assertEqual(state['requests'][0]['status'],'claimed')
  self.assertEqual(sum(e['kind']=='claimed' for e in state['events']),1)
 def test_failed_update_preserves_existing_state(self):
  self.run_cli('start','--id','kept','--agent','fiend','--title','Existing real task')
  request=self.run_cli('request','--goal','Preserved inbox item','--hubs','4')
  before=(self.store/'state.json').read_bytes()
  result=subprocess.run([sys.executable,str(CLI),'--store',str(self.store),'update','kept','--status','complete','--detail','Should not commit','--artifact',str(self.store/'not-in-project.txt')],capture_output=True)
  self.assertNotEqual(result.returncode,0)
  self.assertEqual((self.store/'state.json').read_bytes(),before)
  state=self.run_cli('status');self.assertEqual(state['tasks'][0]['status'],'working');self.assertEqual(state['requests'][0]['id'],request['id'])
 def test_malformed_json_is_not_overwritten(self):
  raw=b'{"version":1,"tasks": [broken'
  (self.store/'state.json').write_bytes(raw)
  result=subprocess.run([sys.executable,str(CLI),'--store',str(self.store),'start','--agent','fiend','--title','Must not replace corrupt ledger'],capture_output=True)
  self.assertNotEqual(result.returncode,0)
  self.assertEqual((self.store/'state.json').read_bytes(),raw)
 def test_hooks_do_not_leak_tool_data_or_cross_projects(self):
  def emit(event,**extra):
   payload=dict(hook_event_name=event,session_id='test',turn_id='turn',cwd=str(ROOT));payload.update(extra)
   p=subprocess.run([sys.executable,str(HOOK),'--store',str(self.store)],input=json.dumps(payload),text=True,capture_output=True);self.assertEqual(p.returncode,0);self.assertEqual(json.loads(p.stdout),{})
  emit('UserPromptSubmit',prompt='Test safe goal');emit('PreToolUse',tool_name='Bash',tool_input={'command':'SECRET_MARKER'});emit('Stop')
  state=self.run_cli('status');self.assertEqual(state['tasks'][0]['status'],'complete');self.assertNotIn('SECRET_MARKER',json.dumps(state))
  emit('UserPromptSubmit',cwd='/private/tmp',prompt='OTHER_PROJECT');self.assertNotIn('OTHER_PROJECT',json.dumps(self.run_cli('status')))
if __name__=='__main__':unittest.main()
