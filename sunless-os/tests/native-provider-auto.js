const $=selector=>document.querySelector(selector);
const bridge=window.SunlessBridge;
function check(ok, message){if(!ok)throw new Error(message);}
async function until(predicate, message, time=12000){
 const end=Date.now()+time;
 while(Date.now()<end){if(predicate())return;await new Promise(resolve=>setTimeout(resolve,80));}
 throw new Error(message);
}
const requests=()=>bridge.lastState?.requests||[];
await until(()=>bridge.runtime?.status==='ready','Runtime not ready');
const live=!bridge.runtime.message.startsWith('Simulated provider');
$('#hub-0').dispatchEvent(new MouseEvent('click',{bubbles:true}));
await until(()=>$('[data-station]'),'Spire missing');
$('[data-station]').dispatchEvent(new MouseEvent('click',{bubbles:true}));
async function submit(goal, expected){
 await until(()=>$('[name=provider]'),'Automatic provider control unavailable');
 check($('[name=provider]').value==='auto','Automatic mode was not selected without manual input');
 check(!$('.mission-provider').open,'Override should be tucked away');
 const old=new Set(requests().map(row=>row.id));
 $('#missionGoal').value=goal;
 $('#missionGoal').dispatchEvent(new Event('input',{bubbles:true}));
 $('#delegationForm').requestSubmit();
 await until(()=>requests().some(row=>!old.has(row.id)&&['complete','failed','cancelled'].includes(row.status)),'No terminal result',110000);
 const latest=requests().filter(row=>!old.has(row.id));
 check(latest.length===1,'Unexpected duplicate request');
 const request=latest[0];
 check(request.provider==='auto'&&request.resolvedProvider===expected,'Wrong route: '+JSON.stringify(request));
 check(request.status==='complete',request.outcome?.detail||'Task did not complete');
 window.SunlessCommand.open('goal',request.id);
 const detail=$('#workDetail').textContent;
 check(detail.includes(expected==='grok-build'?'Grok Build':'Codex')&&detail.includes(request.routingReason),'Missing routing explanation');
 return detail;
}
const text=await submit(live?'Reply with the exact words SUNLESS AUTO HELLO.':'Draft a short thank-you note','grok-build');
if(live){
 check(text.includes('SUNLESS AUTO HELLO'),'No live text result in Command');
}else{
 $('#commandNew').click();
 await submit('Write a Python script to count words','codex');
}
return {ok:true,live,routes:requests().map(row=>row.resolvedProvider),manualProviderSelections:0};
