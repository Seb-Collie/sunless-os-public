#!/usr/bin/env python3
"""Run native integration checks exclusively against disposable ledgers."""
import fcntl,json,os,pathlib,subprocess,tempfile,threading,time
ROOT=pathlib.Path(__file__).resolve().parents[2]
APP=ROOT/'sunless-os/Sunless OS.app/Contents/MacOS/SunlessOS'
TESTS=pathlib.Path(__file__).parent

def run(script,prepare=None,control=None):
 with tempfile.TemporaryDirectory(prefix='sunless-test-regression-',dir='/private/tmp') as name:
  directory=pathlib.Path(name);test=directory/'test.js';test.write_text((TESTS/script).read_text())
  cleanup=prepare(directory) if prepare else None
  env=dict(os.environ,SUNLESS_TEST_STORE=name,SUNLESS_UI_TEST_SCRIPT=str(test))
  child=subprocess.Popen([str(APP),'--verify-ui'],env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
  errors=[]
  def controller():
   try:control(directory,child)
   except Exception as error:errors.append(str(error))
  thread=threading.Thread(target=controller,daemon=True) if control else None
  if thread:thread.start()
  try:
   out,err=child.communicate(timeout=28)
   if thread:thread.join(timeout=2)
   print(script+': '+out.strip(),flush=True)
   if child.returncode or errors:raise RuntimeError(err+'; '.join(errors)+f' (exit {child.returncode})')
  finally:
   if child.poll() is None:child.kill();child.wait()
   if cleanup:cleanup()

def seed(directory):
 (directory/'state.json').write_text(json.dumps({'version':1,'revision':1,'tasks':[{'id':'health-fixture','title':'Preserved task','agent':3,'status':'complete','source':'dot','artifacts':[]}],'missions':[],'requests':[],'events':[]}))

def health_control(directory,child):
 file=directory/'state.json'
 def wait_goal(goal):
  deadline=time.monotonic()+7
  while time.monotonic()<deadline and child.poll() is None:
   try:
    if any(r['goal']==goal for r in json.loads(file.read_text()).get('requests',[])):return
   except (ValueError,OSError):pass
   time.sleep(.05)
  raise RuntimeError('No fixture checkpoint: '+goal)
 wait_goal('health-ready');good=file.read_bytes();file.write_text('{broken')
 time.sleep(2.5);file.write_bytes(good)
 wait_goal('health-restored');file.unlink()
 child.wait(timeout=8)
 if file.exists():raise RuntimeError('Native recreated a previously loaded missing ledger')

def hold_lock(directory):
 lock=(directory/'ledger.lock').open('a');fcntl.flock(lock,fcntl.LOCK_EX)
 return lock.close

def rollback_seed(directory):
 seed(directory)
 file=directory/'state.json';state=json.loads(file.read_text())
 state['missions']=[{'id':'preserved-mission','goal':'Preserve this mission','taskIds':['health-fixture'],'source':'dot'}]
 state['requests']=[{'id':'preserved-request','goal':'Preserve this goal','hubs':[4],'status':'complete'}]
 file.write_text(json.dumps(state))

def rollback_control(directory,child):
 file=directory/'state.json'
 def replace(data):
  temporary=directory/'fixture-next.json';temporary.write_bytes(data);temporary.replace(file)
 for scenario in ['revision','same-revision','tasks','missions','requests']:
  deadline=time.monotonic()+6
  while time.monotonic()<deadline and child.poll() is None:
   state=json.loads(file.read_text())
   if any(request['goal']=='rollback-checkpoint-'+scenario for request in state['requests']):break
   time.sleep(.035)
  else:raise RuntimeError('Missing rollback checkpoint: '+scenario)
  # The submit response refreshes the native accepted state before this fixture changes disk.
  time.sleep(.4)
  good=file.read_bytes();replacement=json.loads(good)
  if scenario=='revision':replacement['revision']=0
  elif scenario=='same-revision':replacement['tasks'][0]['title']='Unversioned replacement'
  else:
   replacement['revision']+=100
   replacement[scenario]=[]
  replace(json.dumps(replacement).encode())
  time.sleep(2.1)
  if any(request.get('goal','').startswith('must-not-write-') for request in json.loads(file.read_text()).get('requests',[])):
   raise RuntimeError('Native wrote to rejected ledger: '+scenario)
  replace(good)

if __name__=='__main__':
 import argparse
 parser=argparse.ArgumentParser(description=__doc__)
 parser.add_argument('--suite',choices=['all','ui','health','rollback','timeout'],default='all')
 suite=parser.parse_args().suite
 if suite in ('all','ui'):run('native-ui.js')
 if suite in ('all','health'):run('native-health.js',seed,health_control)
 if suite in ('all','rollback'):run('native-rollback.js',rollback_seed,rollback_control)
 if suite in ('all','timeout'):run('native-timeout.js',hold_lock)
