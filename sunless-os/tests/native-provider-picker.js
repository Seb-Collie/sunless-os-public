const $ = sel => document.querySelector(sel);
const bridge = window.SunlessBridge;
function check(ok, hint) { if (!ok) throw new Error(hint); }
async function until(condition, message, timeout=12500) {
  const end = Date.now()+timeout;
  while(Date.now()<end) {
    if(condition()) return;
    await new Promise(resolve=>setTimeout(resolve,90));
  }
  throw new Error(message);
}
await until(()=>bridge.runtime?.status==='ready','Runtime not ready');
const live = !bridge.runtime.message.startsWith('Simulated provider');
$('#hub-0').dispatchEvent(new MouseEvent('click',{bubbles:true}));
await until(()=>$('[data-station]'),'Spire not shown');
$('[data-station]').dispatchEvent(new MouseEvent('click',{bubbles:true}));
const select=()=>$('#missionProvider');
const spaces=()=>$('#delegationForm fieldset');
function choose(value) {
  select().value=value;
  select().dispatchEvent(new Event('change',{bubbles:true}));
}
const requests=()=>bridge.lastState?.requests||[];
await until(()=>select(),'Provider picker missing');
check(select().value==='auto'&&spaces().hidden,'Automatic routing is not the default');
check(!!select().labels[0]&&select().getAttribute('aria-describedby')==='missionProviderHelp','Provider picker lacks accessibility description');
choose('grok-build');
check(spaces().hidden&&spaces().disabled,'Grok allowed workspace selection');
check($('#missionProviderHelp').textContent.includes('Only your prompt'),'Provider privacy not explained');
check($('#delegationForm button[type=submit]').textContent==='Send to Grok Build','Wrong provider submit label');
choose('codex');
check(!spaces().hidden&&!spaces().disabled,'Codex did not restore workspace controls');
choose('grok-build');
$('#missionGoal').value=live?'Reply with the exact words SUNLESS PICKER VERIFIED.':'Simulated provider-picker check';
$('#missionGoal').dispatchEvent(new Event('input',{bubbles:true}));
$('#delegationForm').requestSubmit();
await until(()=>requests().length===1,'Expected one saved goal');
await until(()=>['complete','failed','cancelled'].includes(requests()[0].status),'No final outcome',110000);
const request=requests()[0];
check(request.status==='complete','Provider failed: '+request.outcome?.detail);
check(request.provider==='grok-build'&&request.hubs.length===0,'Wrong provider or workspace data stored');
check(select().value==='auto'&&spaces().hidden&&$('#missionGoal').value==='','Next draft should restore Automatic after a successful save');
window.SunlessCommand.open('goal',request.id);
const detail=$('#workDetail').textContent;
check(detail.includes('Provider')&&detail.includes('Grok Build'),'Provider name missing from Command');
check(detail.includes(live?'SUNLESS PICKER VERIFIED':'No external model was called'),'Expected response missing from Command');
return {ok:true,live,provider:request.provider,workspaces:request.hubs.length,runs:requests().length,restoredDefault:true};
