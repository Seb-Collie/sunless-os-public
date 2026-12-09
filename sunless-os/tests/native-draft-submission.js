// Async WKWebView test body. Use --verify-ui exclusively with a fresh
// /private/tmp/sunless-test-* store and a script copied beneath that prefix.
// This exercises the real native save/acknowledgement path; verification mode
// disables runtime execution. Only two disposable fixture goals are created.
const $ = selector => document.querySelector(selector);
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const until = async (predicate, message) => {
  const deadline = Date.now() + 6000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await pause(30);
  }
  throw new Error(message);
};
const button = () => $('#delegationForm button[type="submit"]');
const requests = () => SunlessBridge.lastState?.requests || [];
const draft = () => JSON.parse(localStorage.getItem('sunless-goal-draft'));
const selectedHubs = () => [...document.querySelectorAll('#delegationForm [name="destination"]:checked')].map(input => Number(input.value));
const setText = value => {
  $('#missionGoal').value = value;
  $('#missionGoal').dispatchEvent(new Event('input', { bubbles: true }));
};
const setHubs = values => {
  document.querySelectorAll('#delegationForm [name="destination"]').forEach(input => {
    input.checked = values.includes(Number(input.value));
  });
  $('#delegationForm').dispatchEvent(new Event('input', { bubbles: true }));
};
const submitted = [], errors = [], checks = [];
const onResult = event => {
  if (event.detail.type === 'submitted') submitted.push(event.detail);
  if (event.detail.type === 'error') errors.push(event.detail);
};
window.addEventListener('sunless:request-result', onResult);
try {
  assert(location.protocol === 'file:', 'Native test must render bundled files');
  await until(() => SunlessBridge.health?.bridgeReady && ['ready', 'empty'].includes(SunlessBridge.health.ledgerStatus), 'Isolated native bridge not ready');
  assert(requests().length === 0, 'Use a fresh isolated store without queued goals');
  assert(SunlessBridge.lastState.tasks.length === 0 && SunlessBridge.lastState.missions.length === 0, 'Use an empty fixture store');
  SunlessUI.openCouncil();

  const firstGoal = 'Native draft A: saved while the next draft is being written';
  const newerGoal = 'Native draft B: preserve my newer text and workspaces';
  setText(firstGoal);
  setHubs([1, 2, 3, 4, 5]);
  $('#delegationForm').requestSubmit();
  assert(button().disabled, 'First submission did not enter pending state');

  // Do not await between the first submit and these edits. WebKit cannot
  // deliver the native asynchronous receipt until this JS turn yields.
  setText(newerGoal);
  setHubs([2, 4]);
  SunlessUI.closePanel();
  SunlessUI.openCouncil();
  assert(button().disabled, 'Reopening unlocked the pending submission');
  assert(button().getAttribute('aria-busy') === 'true', 'Pending state lost its accessibility indication');
  $('#delegationForm').requestSubmit();
  assert(button().disabled, 'requestSubmit unlocked the pending submission');
  assert($('#missionGoal').value === newerGoal, 'New draft lost before native receipt');
  assert(JSON.stringify(selectedHubs()) === '[2,4]', 'New workspace selection lost before native receipt');

  await until(() => submitted.length >= 1 && requests().length >= 1, 'Native first save/receipt did not arrive');
  assert(submitted.length === 1 && requests().length === 1, 'Pending requestSubmit created a duplicate goal');
  assert(requests()[0].goal === firstGoal, 'Native saved the newer draft instead of submitted A');
  assert(JSON.stringify(requests()[0].hubs) === '[1,2,3,4,5]', 'Native first save used newer workspaces');
  assert($('#missionGoal').value === newerGoal, 'Delayed native receipt erased newer text');
  assert(JSON.stringify(selectedHubs()) === '[2,4]', 'Delayed native receipt erased newer workspaces');
  assert(JSON.stringify(draft()) === JSON.stringify({ goal: newerGoal, hubs: [2, 4] }), 'Delayed receipt changed saved local draft');
  assert(!button().disabled, 'Successful native receipt did not unlock the next draft');
  checks.push('Same-turn newer text and workspaces survive real native acknowledgement', 'Reopen and requestSubmit cannot duplicate a pending native save');

  $('#delegationForm').requestSubmit();
  assert(button().disabled, 'Second submission did not enter pending state');
  await until(() => submitted.length >= 2 && requests().length >= 2, 'Native second save/receipt did not arrive');
  assert(submitted.length === 2 && requests().length === 2, 'Native goal count is not exactly two');
  assert(requests()[1].goal === newerGoal && JSON.stringify(requests()[1].hubs) === '[2,4]', 'Native second goal did not match preserved draft');
  assert($('#missionGoal').value === '' && draft().goal === '', 'Unchanged second draft did not clear');
  assert(JSON.stringify(selectedHubs()) === '[2,4]' && JSON.stringify(draft().hubs) === '[2,4]', 'Successful save reset workspace preference');
  assert(!button().disabled, 'Second acknowledgement left the form pending');
  checks.push('Unchanged next draft saves once and clears after native acknowledgement');

  const invalidGoal = 'Native validation failure must retain this draft';
  setText(invalidGoal);
  const invalidDestination = $('#delegationForm [name="destination"]');
  document.querySelectorAll('#delegationForm [name="destination"]').forEach(input => { input.checked = false; });
  invalidDestination.value = '99';
  invalidDestination.checked = true;
  $('#delegationForm').dispatchEvent(new Event('input', { bubbles: true }));
  $('#delegationForm').requestSubmit();
  assert(button().disabled, 'Invalid fixture did not reach native validation');
  await until(() => errors.length >= 1 && !button().disabled, 'Native validation error did not unlock its correlated draft');
  assert(errors.length === 1 && typeof errors[0].requestId === 'string' && errors[0].requestId.length > 0, 'Native error omitted the submission correlation id');
  assert(!requests().some(request => request.id === errors[0].requestId), 'Save error correlation unexpectedly used a persisted goal id');
  assert(errors[0].message.includes('choose a workspace'), 'Unexpected native validation error');
  assert($('#delegateStatus').textContent === errors[0].message, 'Native validation message missing from composer');
  assert($('#missionGoal').value === invalidGoal, 'Native validation error cleared text');
  assert(JSON.stringify(draft()) === JSON.stringify({ goal: invalidGoal, hubs: [99] }), 'Native validation error changed saved draft');

  // Cross a native one-second refresh tick so duplicate saves or automatic
  // resends have time to become visible in the accepted snapshot.
  await pause(1300);
  assert(requests().length === 2 && submitted.length === 2 && errors.length === 1, 'Validation or refresh created a third request or resent automatically');
  assert(requests().every(request => request.status === 'queued'), 'Verification unexpectedly executed a goal');
  assert(SunlessBridge.lastState.tasks.length === 0 && SunlessBridge.lastState.missions.length === 0, 'Verification unexpectedly started runtime work');
  checks.push('Real native hub validation echoes correlation id, retains draft, and unlocks', 'No third request or automatic resend after native refresh');

  return {
    ok: true,
    checks,
    local: true,
    isolatedRequests: requests().length,
    submittedReceipts: submitted.length,
    correlatedSaveErrors: errors.length,
    liveLedgerWrites: 0,
    runtimeStarted: false
  };
} finally {
  window.removeEventListener('sunless:request-result', onResult);
}
