const $ = selector => document.querySelector(selector);
const bridge = window.SunlessBridge;
function check(condition, message) { if (!condition) throw new Error(message); }
async function until(predicate, message) {
  const deadline = Date.now() + 13000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 75));
  }
  throw new Error(message);
}
const requests = () => bridge.lastState?.requests || [];
const find = id => requests().find(row => row.id === id);
const related = id => (bridge.lastState?.tasks || []).filter(task => task.requestId === id);
await until(() => bridge.runtime?.status === 'ready', 'Simulated runtime did not connect');
check(bridge.runtime.message.includes('Simulated provider'), 'Missing simulated status');
$('#hub-0').dispatchEvent(new MouseEvent('click',{bubbles:true}));
await until(() => $('[data-station]'), 'Spire station not shown');
$('[data-station]').dispatchEvent(new MouseEvent('click',{bubbles:true}));
async function submit(goal) {
  await until(() => $('#missionGoal'), 'Spire form missing');
  const old = new Set(requests().map(row => row.id));
  $('#missionGoal').value = goal;
  for (const box of document.querySelectorAll('[name="destination"]')) box.checked = box.value === '1';
  $('#delegationForm').requestSubmit();
  await until(() => requests().some(row => !old.has(row.id)), 'Goal was not saved');
  const created = requests().filter(row => !old.has(row.id));
  check(created.length === 1, 'More than one run created');
  const id = created[0].id;
  await until(() => related(id).some(task => task.status === 'working'), 'No working state observed');
  return id;
}
const success = await submit('Simulate a successful job');
await until(() => find(success).status === 'complete', 'Simulated job did not complete');
window.SunlessCommand.open('goal', success);
check($('#workDetail').textContent.includes('No external model was called'), 'Result missing in Command');
check(related(success).length === 1 && related(success)[0].title.includes('Simulated provider'), 'Provider or job count is wrong');
$('#commandNew').click();
const failure = await submit('[simulate failure]');
await until(() => find(failure).status === 'failed', 'No failed outcome observed');
window.SunlessCommand.open('goal', failure);
check($('#workDetail').textContent.includes('Intentional test failure'), 'Failure not visible');
$('#commandNew').click();
const stop = await submit('[simulate cancellation]');
window.SunlessCommand.open('goal', stop);
check($('#cancelRun'), 'Stop work control missing');
$('#cancelRun').click();
await until(() => find(stop).status === 'cancelled', 'Job did not stop');
check(related(stop).length === 1 && related(stop)[0].status === 'cancelled', 'A stopped job remains active');
window.SunlessCommand.open('goal', success);
check($('#workDetail').textContent.includes('Test completed'), 'Result not retained after reopening Command');
check(requests().length === 3 && bridge.approvals.size === 0, 'Unexpected run or approval');
return {ok:true, provider:'Simulated provider', cases:{success:find(success).status, failure:find(failure).status, cancellation:find(stop).status}, runs:requests().length, persistedResult:true};
