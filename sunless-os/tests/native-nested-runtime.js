// Real model execution through the native Spire. Never inject fixture events here.
const $=s=>document.querySelector(s),assert=(v,m)=>{if(!v)throw new Error(m);};
const observed={phases:new Set(),stations:new Set(),helpers:0,travelling:false};
const until=async(predicate,message,ms=480000)=>{const deadline=Date.now()+ms;while(Date.now()<deadline){
 for(const actor of window.SunlessCinema?.diagnostics.actors||[]){observed.phases.add(actor.phase);observed.stations.add(actor.station);observed.helpers=Math.max(observed.helpers,actor.helpers);observed.travelling||=actor.travelling;}
 if(window.SunlessBridge.approvals.size)throw new Error('Unexpected approval in isolated local test: '+[...window.SunlessBridge.approvals.values()].map(a=>a.description).join('; '));
 if(predicate())return;await new Promise(r=>setTimeout(r,100));
}throw new Error(message+'; requests='+JSON.stringify(window.SunlessBridge.lastState?.requests));};
await until(()=>window.SunlessBridge.runtime?.status==='ready','Runtime not ready',45000);
SunlessUI.openCouncil();
assert(!$('#recentGoals').open,'Recent goals should require a click');
$('#missionGoal').value='Run a real nested delegation check in Godgrave. Fiend MUST use its delegate_tasks tool to create two independent helper agents in parallel: helper one writes helper-one.txt containing exactly HELPER_ONE_OK, helper two writes helper-two.txt containing exactly HELPER_TWO_OK. Each helper must create and read back its own file and return it as an artifact. Fiend must wait for both real helpers, read and verify both files, then write parent-summary.txt containing exactly SUNLESS_TEAM_OK and report all three artifacts. Do not perform the helper tasks directly instead of delegating. Do not use network, change other files, or ask for extra permissions.';
for(const box of document.querySelectorAll('[name="destination"]'))box.checked=box.value==='4';
$('#delegationForm').requestSubmit();
await until(()=>window.SunlessBridge.lastState.requests.length===1,'Goal not saved',10000);
const requestId=window.SunlessBridge.lastState.requests[0].id;
SunlessUI.closePanel();SunlessUI.enterWorkspace(4);
await until(()=>['complete','failed','cancelled'].includes(window.SunlessBridge.lastState.requests[0].status),'Nested goal did not finish');
let state=window.SunlessBridge.lastState,request=state.requests[0];
assert(request.status==='complete','Nested goal failed: '+request.detail);
const tasks=state.tasks.filter(t=>t.requestId===requestId),parent=tasks.find(t=>t.depth===1),children=tasks.filter(t=>t.depth===2);
assert(parent&&children.length===2,'Expected one lead shadow and two real helper agents');
assert(children.every(t=>t.parentTaskId===parent.id&&t.hub===4&&t.agent===3&&t.status==='complete'&&t.threadId),'Invalid child ownership or outcome');
assert(tasks.every(t=>t.status==='complete'),'Some task did not complete');
assert(observed.helpers===2,'Real helper agents were not visible in the workspace');
assert(request.artifacts.length===3,'Expected three verified files');
assert(document.querySelectorAll('.film-helper').length===2,'Completed helper tasks are missing from workspace');
// A second actual nested run verifies Stop work reaches children, not only the parent.
SunlessUI.openCouncil();
$('#missionGoal').value='Nested cancellation check. Fiend must use delegate_tasks to create two independent helper agents now. Each helper must run the local command sleep 20, then report success. Do not write any files or use network. Fiend must wait for the two helpers. This goal will be stopped from the app after helpers start.';
for(const box of document.querySelectorAll('[name="destination"]'))box.checked=box.value==='4';
$('#delegationForm').requestSubmit();
await until(()=>window.SunlessBridge.lastState.requests.length===2,'Cancellation goal not saved',10000);
const cancelId=window.SunlessBridge.lastState.requests[1].id;
await until(()=>window.SunlessBridge.lastState.tasks.some(t=>t.requestId===cancelId&&t.depth===2&&t.turnId&&t.status==='working'),'No real child turn to interrupt',120000);
SunlessCommand.open('goal',cancelId);assert($('#cancelRun'),'Stop control missing');$('#cancelRun').click();
await until(()=>window.SunlessBridge.lastState.requests.find(r=>r.id===cancelId).status==='cancelled','Nested cancellation failed',35000);
const stopped=window.SunlessBridge.lastState.tasks.filter(t=>t.requestId===cancelId);
assert(stopped.every(t=>['cancelled','complete'].includes(t.status)),'Cancellation left a running child');
SunlessCommand.hide();SunlessUI.enterWorkspace(4);
await until(()=>SunlessCinema.diagnostics.ready&&!SunlessCinema.diagnostics.transitioning,'Final workspace not ready',8000);
await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
return {ok:true,requestId,status:request.status,tasks:tasks.map(t=>({id:t.id,parentTaskId:t.parentTaskId,depth:t.depth,title:t.title,status:t.status,threadId:t.threadId})),artifacts:request.artifacts,visual:{phases:[...observed.phases],stations:[...observed.stations],helpers:observed.helpers,travelling:observed.travelling},cancellation:{requestId:cancelId,status:'cancelled',tasks:stopped.map(t=>({depth:t.depth,status:t.status}))}};
