const $ = selector => document.querySelector(selector);
const bridge = window.SunlessBridge;
function check(condition, message) { if (!condition) throw new Error(message); }
async function until(predicate, message, timeout = 12000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 90));
  }
  throw new Error(message);
}
const requests = () => bridge.lastState?.requests || [];
await until(() => bridge.runtime?.status === 'ready', 'Verification runtime not ready');
check(bridge.runtime.message.includes('Grok Build'), 'Unexpected provider');
$('#hub-0').dispatchEvent(new MouseEvent('click',{bubbles:true}));
await until(() => $('[data-station]'), 'Spire station not visible');
$('[data-station]').dispatchEvent(new MouseEvent('click',{bubbles:true}));
await until(() => $('#missionGoal'), 'Spire form not visible');
$('#missionGoal').value = 'Verify Grok Build using the read-only fixture';
for (const box of document.querySelectorAll('[name="destination"]')) box.checked = box.value === '1';
$('#delegationForm').requestSubmit();
await until(() => requests().length === 1, 'Did not see one submitted goal');
await until(() => ['complete','failed','cancelled'].includes(requests()[0]?.status), 'Missing terminal result', 105000);
const result = requests()[0];
check(result.status === 'complete', result.outcome?.detail || 'Live SDK run failed');
window.SunlessCommand.open('goal', result.id);
check($('#workDetail').textContent.includes('returned its exact marker'), 'Live result not visible in Command');
check(bridge.approvals.size === 0 && requests().length === 1, 'Unexpected approval or extra request');
return {ok:true, provider:'Grok Build', runs:1, status:result.status, readOnlySyntheticFixture:true, displayedInCommand:true};
