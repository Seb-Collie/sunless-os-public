// Runs inside the genuine native WKWebView against a disposable workspace/store.
// No synthetic state is injected. Every lifecycle assertion comes from the worker.
const $=s=>document.querySelector(s);
const assert=(condition,message)=>{if(!condition)throw new Error(message);};
const seen=new Set(), tasksSeen=new Set();
const until=async(predicate,message,ms=480000)=>{const end=Date.now()+ms;while(Date.now()<end){
 const state=window.SunlessBridge.lastState;
 for(const r of state?.requests||[])seen.add(r.status);
 for(const t of state?.tasks||[])tasksSeen.add(t.status);
 if(window.SunlessBridge.approvals.size)throw new Error('Unexpected approval: '+[...window.SunlessBridge.approvals.values()].map(a=>a.description).join('; '));
 if(predicate())return;await new Promise(r=>setTimeout(r,100));
}throw new Error(message+'; runtime='+JSON.stringify(window.SunlessBridge.runtime)+'; requests='+JSON.stringify(window.SunlessBridge.lastState?.requests));};
await until(()=>window.SunlessBridge.runtime?.status==='ready','Sunless runtime did not connect',45000);
$('#hub-0').dispatchEvent(new MouseEvent('click',{bubbles:true}));
await until(()=>!!$('[data-station]'),'Spire station missing',5000);
$('[data-station]').dispatchEvent(new MouseEvent('click',{bubbles:true}));
await until(()=>!!$('#missionGoal'),'Spire message form missing',5000);
$('#missionGoal').value='Create exactly two small text files in the current workspace. Delegate one independent task to Bright Castle: write castle-proof.txt containing exactly SUNLESS_CASTLE_OK. Delegate one independent task to Godgrave: write forge-proof.txt containing exactly SUNLESS_FORGE_OK. Each shadow must actually create its own file and read it back to verify the content. Return those files as artifacts. Do not modify other files, run network commands, or create additional agents. This is a minimal real execution verification.';
for(const box of document.querySelectorAll('[name="destination"]'))box.checked=['1','4'].includes(box.value);
$('#delegationForm').requestSubmit();
await until(()=>window.SunlessBridge.lastState?.requests?.length===1,'Goal did not save',10000);
const requestId=window.SunlessBridge.lastState.requests[0].id;
await until(()=>['complete','failed','cancelled'].includes(window.SunlessBridge.lastState.requests[0].status),'Goal did not finish');
const state=window.SunlessBridge.lastState,request=state.requests[0];
assert(request.status==='complete','Real goal failed: '+JSON.stringify(request));
const linked=state.tasks.filter(t=>request.taskIds.includes(t.id));
assert(linked.filter(t=>t.agent!==6).length===2,'Expected two delegated shadows');
assert(linked.every(t=>t.status==='complete'),'A linked task did not complete');
assert(linked.every(t=>t.source==='sunless-runtime'),'Unexpected task source');
assert(seen.has('working')||seen.has('claimed'),'No live goal progress observed');
assert(tasksSeen.has('working'),'No live shadow progress observed');
assert(request.artifacts.length===2,'Both output files must be linked');
window.SunlessCommand.open('goal',requestId);
assert($('#workDetail').textContent.includes('castle-proof.txt')&&$('#workDetail').textContent.includes('forge-proof.txt'),'Result files missing from rendered app');
const rendered=$('#workDetail').textContent;
// Stop a second real model turn from the app; a request ACK alone is insufficient.
$('#commandNew').click();
$('#missionGoal').value='Read the current directory and give a detailed overview of these two text files. Do not change any files.';
for(const box of document.querySelectorAll('[name="destination"]'))box.checked=box.value==='2';
$('#delegationForm').requestSubmit();
await until(()=>window.SunlessBridge.lastState.requests.length===2,'Cancellation goal did not save',10000);
const cancelId=window.SunlessBridge.lastState.requests[1].id;
await until(()=>window.SunlessBridge.lastState.tasks.some(t=>t.requestId===cancelId&&t.turnId&&t.status==='working'),'No running turn to interrupt',45000);
window.SunlessCommand.open('goal',cancelId);
assert($('#cancelRun'),'Stop work control missing');$('#cancelRun').click();
await until(()=>window.SunlessBridge.lastState.requests.find(r=>r.id===cancelId).status==='cancelled','Live turn did not acknowledge cancellation',30000);
assert(window.SunlessBridge.lastState.tasks.filter(t=>t.requestId===cancelId).every(t=>['complete','cancelled'].includes(t.status)),'Stopped goal still has running shadows');
window.SunlessCommand.open('goal',requestId);
return {ok:true,requestId,status:request.status,goalStates:[...seen],taskStates:[...tasksSeen],tasks:linked.map(t=>({id:t.id,agent:t.agent,status:t.status,title:t.title})),artifacts:request.artifacts,rendered,cancellation:{requestId:cancelId,status:'cancelled'}};
