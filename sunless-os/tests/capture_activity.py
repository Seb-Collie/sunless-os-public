#!/usr/bin/env python3
"""Capture explicitly simulated activity for visual QA in disposable native sessions."""
import json,os,pathlib,shutil,subprocess,tempfile
ROOT=pathlib.Path(__file__).resolve().parents[2]
APP=ROOT/'sunless-os/Sunless OS.app/Contents/MacOS/SunlessOS'
SCRIPT="""
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const until=async fn=>{for(let i=0;i<160;i++){if(fn())return;await wait(50);}throw new Error('View not ready');};
await until(()=>window.SunlessAtlas?.ready&&window.SunlessBridge.lastState);
const stamp=new Date().toISOString(),baseline=window.SunlessBridge.lastState;
const task=(id,agent,hub,status,phase,extra={})=>({id,agent,hub,status,phase,title:'Visual QA fixture: '+id,detail:'Simulated status for layout verification only',source:'fixture',updatedAt:stamp,createdAt:stamp,artifacts:[],...extra});
const tasks=[task('leader',3,4,'working','writing',{depth:1}),task('child-one',3,4,'working','reading',{depth:2,parentTaskId:'leader'}),task('child-two',3,4,'blocked','waiting',{depth:2,parentTaskId:'leader'}),task('castle',0,1,'working','writing'),task('research',1,2,'queued','waiting'),task('sunless',6,0,'working','delegating')];
SunlessBridge.receive({type:'state',state:{...baseline,revision:baseline.revision+1,tasks}});
if(VIEW==='workspace'){
 SunlessUI.enterWorkspace(4);await until(()=>SunlessCinema.diagnostics.ready&&!SunlessCinema.diagnostics.transitioning&&!SunlessCinema.diagnostics.actors.some(a=>a.travelling));
}else{SunlessUI.leaveWorkspace();}
await wait(250);
if(!document.querySelector('#activityPanel').hidden)throw new Error('Recent work overlays realm');
return {ok:true,view:VIEW,simulated:true,actors:SunlessCinema.diagnostics.actors};
"""
def main():
 evidence=ROOT/'reports/realm-activity';evidence.mkdir(exist_ok=True,parents=True)
 for view in ['realm','workspace']:
  with tempfile.TemporaryDirectory(prefix='sunless-test-visual-',dir='/private/tmp') as name:
   directory=pathlib.Path(name);script=directory/'capture.js';script.write_text('const VIEW='+json.dumps(view)+';\n'+SCRIPT)
   env=dict(os.environ,SUNLESS_TEST_STORE=name,SUNLESS_UI_TEST_SCRIPT=str(script),SUNLESS_CAPTURE_UI='1')
   result=subprocess.run([str(APP),'--verify-ui'],env=env,capture_output=True,text=True,timeout=30)
   print(result.stdout,flush=True)
   if result.returncode:raise RuntimeError(result.stderr or result.stdout)
   shutil.copyfile(directory/'app-result.png',evidence/(view+'-fixture.png'))
 print(evidence)
if __name__=='__main__':main()
