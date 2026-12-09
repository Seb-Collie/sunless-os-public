const bridge=window.SunlessBridge;
const targetId='__TEST_JOB_UUID__';
const expectedResult='__TEST_RESULT__';
function check(ok,msg){if(!ok)throw new Error(msg);}
async function until(f,msg){
 const stop=Date.now()+25000;
 while(Date.now()<stop){const value=f();if(value)return value;await new Promise(r=>setTimeout(r,80));}
 throw new Error(msg);
}
const row=()=>bridge.lastState?.requests?.find(r=>r.id===targetId);
await until(()=>bridge.runtime?.status==='ready','Sunless did not start');
const result=await until(()=>{const r=row();return r?.outcome?r:null;},'Matching Dot job did not settle');
check(result.intake==='local-control','Wrong intake');
check(result.status==='complete','Dot job was not complete');
check(result.resolvedProvider==='grok-build','Unexpected provider');
check(bridge.lastState.requests.length===1,'Expected only one local job');
window.SunlessCommand.open('goal',targetId);
const detail=document.querySelector('#workDetail').textContent;
check(detail.includes(expectedResult),'Result missing from Command');
// Acknowledge the terminal receipt over the local socket before tearing down the test app.
await new Promise(resolve=>setTimeout(resolve,1200));
return {ok:true,jobId:targetId,provider:result.resolvedProvider,displayedInCommand:true};
