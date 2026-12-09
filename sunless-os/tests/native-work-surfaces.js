// Async WKWebView test body for --verify-ui, at the native 1360 x 900 window (1360 x 872 web content).
// All work below is an in-page fixture delivered through SunlessBridge.receive.
// Never submit a form, send a native action, or write fixture work to a ledger.
const $ = selector => document.querySelector(selector);
const assert = (value, message) => { if (!value) throw new Error(message); };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const until = async (predicate, message) => {
  const end = performance.now() + 5000;
  while (performance.now() < end) {
    if (predicate()) return;
    await pause(25);
  }
  throw new Error(message);
};
await until(() => window.SunlessBridge?.health?.bridgeReady && window.SunlessCommand && $('#activityFeed'), 'Native work surfaces not ready');
assert(location.protocol === 'file:', 'Use the native bundled page');
assert(innerWidth === 1360 && innerHeight === 872, 'Expected the native 1360 x 872 web content frame; got ' + innerWidth + ' x ' + innerHeight);
assert(document.body.classList.contains('topdown'), 'Top-down presentation is not loaded');
assert([...document.styleSheets].some(sheet => sheet.href?.endsWith('/work-surfaces.css')), 'work-surfaces.css is not bundled');

const checks = [];
const now = Date.now();
const time = offset => new Date(now + offset).toISOString();
const longPrompt = 'Design the complete reading experience.\n' + 'Retain the full user request, clear language, and contextual evidence across incoming events. '.repeat(32) + '\nPROMPT_END_KEEP';
const turnContext = 'Distinct planning context for this task.\n' + 'This contextual instruction is separate from the short task title and remains available for inspection. '.repeat(28) + '\nCONTEXT_END_KEEP';
const shortContext = 'Review the next layout together.';
const baseTask = (id, title, extra = {}) => ({ id, title, agent: 1, status: 'complete', source: 'dot-hook', updatedAt: time(0), createdAt: time(-1000), artifacts: [], detail: 'Recorded task detail.', ...extra });
const state = {
  version: 1, revision: (SunlessBridge.lastState?.revision || 0) + 1, events: [],
  tasks: [
    baseTask('surface-same-title', longPrompt, { missionId: 'surface-mission-same' }),
    baseTask('surface-history', 'Review captured prompt history', { missionId: 'surface-mission-history', promptCaptures: [{ text: longPrompt, receivedAt: time(-100), characters: longPrompt.length, truncated: false }] }),
    baseTask('surface-context', 'Review a short task with separate context', { missionId: 'surface-mission-context' }),
    baseTask('surface-short', 'Review a short inline turn', { source: 'dot', missionId: 'surface-mission-short' }),
    baseTask('surface-runtime', 'Runtime completed task', { source: 'sunless-runtime' }),
    baseTask('surface-stale', 'Task without a recent update', { source: 'sunless-runtime', status: 'working', updatedAt: time(-20 * 60 * 1000) }),
    baseTask('surface-activity-first', 'Newest recorded work with readable status and a complete title', { agent: 3, source: 'sunless-runtime', status: 'working', updatedAt: time(300) }),
    baseTask('surface-activity-reader', 'Keep this selected activity text steady while genuine work arrives', { agent: 1, source: 'dot-hook', updatedAt: time(200) }),
    baseTask('surface-activity-third', 'Third recent recorded task with a visible title', { agent: 4, source: 'sunless-runtime', status: 'blocked', updatedAt: time(100) })
  ],
  missions: [
    { id: 'surface-mission-same', goal: longPrompt, source: 'dot-hook', taskIds: ['surface-same-title'] },
    { id: 'surface-mission-history', goal: longPrompt, source: 'dot-hook', taskIds: ['surface-history'] },
    { id: 'surface-mission-context', goal: turnContext, source: 'dot-hook', taskIds: ['surface-context'] },
    { id: 'surface-mission-short', goal: shortContext, source: 'dot', taskIds: ['surface-short'] }
  ],
  requests: [
    { id: 'surface-goal-queued', goal: 'Queued goal with existing edit controls', status: 'queued', source: 'dot', hubs: [1, 2], updatedAt: time(0), taskIds: ['surface-same-title'], artifacts: ['sunless-os/README.md'] },
    { id: 'surface-goal-runtime', goal: 'Runtime goal waiting to start', status: 'queued', source: 'sunless-runtime', hubs: [4], updatedAt: time(0), taskIds: [] },
    { id: 'surface-goal-failed', goal: 'Goal that can be retried explicitly', status: 'failed', source: 'sunless-runtime', hubs: [4], updatedAt: time(0), taskIds: [] },
    { id: 'surface-goal-complete', goal: 'Goal with a recorded complete outcome', status: 'complete', source: 'sunless-runtime', hubs: [4], updatedAt: time(0), taskIds: [], outcome: { detail: 'Recorded complete outcome.' } }
  ]
};
const originalSemantics = state.tasks.concat(state.requests).map(record => [record.id, record.source, record.status]);
const receive = () => {
  state.revision++;
  SunlessBridge.receive({ type: 'state', state: JSON.parse(JSON.stringify(state)) });
};
receive();

function nameOf(element) {
  const ids = element.getAttribute('aria-labelledby');
  if (ids) return ids.split(/\s+/).map(id => document.getElementById(id)?.textContent || '').join(' ').trim();
  return (element.getAttribute('aria-label') || element.textContent || '').trim();
}
function visibleWithinViewport(element, label) {
  assert(element && !element.closest('[hidden]'), label + ' is hidden or missing');
  const box = element.getBoundingClientRect(), css = getComputedStyle(element);
  assert(css.display !== 'none' && css.visibility !== 'hidden' && box.width > 0 && box.height > 0, label + ' has no visible box');
  assert(box.left >= -1 && box.top >= -1 && box.right <= innerWidth + 1 && box.bottom <= innerHeight + 1, label + ' is outside the desktop viewport');
  return box;
}
function button(selector, minHeight = 0) {
  const element = $(selector);
  assert(element?.tagName === 'BUTTON' && !element.disabled && element.tabIndex >= 0, selector + ' is not an enabled native button');
  assert(nameOf(element), selector + ' has no accessible-name source');
  element.scrollIntoView({ block: 'center', inline: 'nearest' });
  element.focus({ preventScroll: true });
  assert(document.activeElement === element, selector + ' cannot receive keyboard focus');
  const box = visibleWithinViewport(element, selector);
  assert(box.height >= minHeight - 1, selector + ' is smaller than the intended control height');
  return element;
}
function labelledControl(selector) {
  const element = $(selector);
  assert(element && element.labels?.length && [...element.labels].some(label => label.textContent.trim()), selector + ' lacks an associated label');
  element.scrollIntoView({ block: 'center', inline: 'nearest' });
  element.focus({ preventScroll: true });
  assert(document.activeElement === element, selector + ' cannot receive keyboard focus');
  visibleWithinViewport(element, selector);
  return element;
}
function openRecord(kind, id) {
  SunlessCommand.open(kind, id);
  assert(!$('#commandCenter').hidden, 'Command failed to open');
}
function noLongTurnCell() {
  assert(![...$('#workDetail').querySelectorAll('.work-facts dt')].some(term => term.textContent.trim() === 'Turn'), 'Long turn context was duplicated as a giant facts cell');
}
function disclosure(id, expectedText) {
  const toggle = button('#' + id + 'Toggle', 44);
  assert(toggle.getAttribute('aria-controls') === id + 'Body', id + ' disclosure has no valid controlled region');
  const body = $('#' + id + 'Body');
  assert(body && toggle.getAttribute('aria-expanded') === 'false' && body.hidden, id + ' should start collapsed');
  toggle.click();
  assert(toggle.getAttribute('aria-expanded') === 'true' && !body.hidden, id + ' did not expand accessibly');
  const paragraph = [...body.querySelectorAll('.work-description')].find(node => node.textContent === expectedText);
  assert(paragraph, id + ' dropped or truncated the complete text');
  assert(Number.parseFloat(getComputedStyle(paragraph).fontSize) >= 13, id + ' text is below the designed reading size');
  assert(!['hidden', 'clip'].includes(getComputedStyle(paragraph).overflowY), id + ' clips full text without scrolling');
  if (paragraph.scrollHeight > paragraph.clientHeight + 1) {
    assert(['auto', 'scroll'].includes(getComputedStyle(paragraph).overflowY), id + ' long text has no scroll path');
    paragraph.scrollTop = paragraph.scrollHeight;
    assert(paragraph.scrollTop >= paragraph.scrollHeight - paragraph.clientHeight - 2, id + ' full-text end cannot be reached');
    paragraph.scrollTop = 0;
  }
  return toggle;
}

// Existing search, filters, forms, and goal action controls retain their roles.
openRecord('goal', 'surface-goal-queued');
labelledControl('#workSearch');
labelledControl('#workKind');
labelledControl('#showInternalActivity');
for (const filter of $('#workFilters').querySelectorAll('button')) {
  assert(filter.hasAttribute('aria-pressed'), 'Status filter lost selected-state semantics');
  button('#workFilters [data-bucket="' + filter.dataset.bucket + '"]', 40);
}
button('#editGoal', 44);
button('#cancelGoal', 44);
button('#workDetail [data-output]'); // Inspect only; never invoke an external opener.
$('#editGoal').click();
assert($('#editGoalForm')?.tagName === 'FORM', 'Existing Edit action did not open its form');
labelledControl('#editGoalText');
assert($('#editGoalForm fieldset legend')?.textContent === 'Workspaces', 'Edit workspace group lost its legend');
assert([...$('#editGoalForm').querySelectorAll('input[type="checkbox"]')].every(input => input.labels.length > 0), 'Edit workspace choice lost its label');
button('#editGoalForm button[type="submit"]', 44); // Never submit a fixture goal.
button('#discardEdit', 44).click();
assert(!$('#editGoalForm') && $('#editGoal'), 'Edit Back did not return to the record');
openRecord('goal', 'surface-goal-runtime');
button('#cancelRun', 44);
assert(!$('#editGoal') && !$('#cancelGoal'), 'Runtime-owned queued goal acquired manual edit actions');
openRecord('goal', 'surface-goal-failed');
button('#retryGoal', 44);
checks.push('Existing labelled controls, goal actions, Edit form and Back remain focusable without sending actions');

// Source meaning must stay visible: a hook turn ending is not goal completion.
for (const [kind, id, expected, hook] of [
  ['task', 'surface-same-title', 'Turn ended', true],
  ['task', 'surface-runtime', 'Complete', false],
  ['task', 'surface-stale', 'Status unconfirmed', false],
  ['goal', 'surface-goal-complete', 'Complete', false],
  ['goal', 'surface-goal-queued', 'Queued', false]
]) {
  openRecord(kind, id);
  assert($('#workDetail > .work-status').textContent === expected, id + ' changed state/source status meaning');
  assert($('#workDetail').textContent.includes('Automatic turn record.') === hook, id + ' has an incorrect hook source explanation');
}
checks.push('Hook Turn ended, runtime/goal Complete, Queued and Status unconfirmed labels retain their meanings');

openRecord('task', 'surface-same-title');
assert($('#workDetail h2').textContent.length <= 140, 'Long prompt still dominates the detail heading');
assert(!$('#turnContextToggle'), 'Matching task title generated redundant Turn context');
noLongTurnCell();
disclosure('goalText', longPrompt);
checks.push('Long prompt remains complete in Full prompt without a duplicate giant Turn cell');

openRecord('task', 'surface-history');
assert(!$('#turnContextToggle'), 'Prompt history already contains this turn, but Turn context was duplicated');
noLongTurnCell();
disclosure('promptHistory', longPrompt);
checks.push('Existing Prompt history contains the complete turn without redundant Turn context');

openRecord('task', 'surface-context');
noLongTurnCell();
const contextToggle = disclosure('turnContext', turnContext);
contextToggle.scrollIntoView({ block: 'center' });
contextToggle.focus({ preventScroll: true });
state.tasks.find(task => task.id === 'surface-context').detail = 'A fresh recorded detail arrived while reading the expanded context.';
receive();
assert($('#turnContextToggle').getAttribute('aria-expanded') === 'true' && !$('#turnContextBody').hidden, 'Incoming event collapsed Turn context');
assert($('#turnContextBody .work-description').textContent === turnContext, 'Incoming event lost the complete context');
assert(document.activeElement === $('#turnContextToggle'), 'Incoming event lost disclosure-button focus');
noLongTurnCell();
checks.push('Distinct Turn context is conditional, complete, expanded and focused after an incoming event');

openRecord('task', 'surface-short');
const turnTerm = [...$('#workDetail').querySelectorAll('.work-facts dt')].find(term => term.textContent === 'Turn');
assert(turnTerm?.nextElementSibling.textContent === shortContext && !$('#turnContextToggle'), 'Short turn no longer uses its existing compact facts cell');
checks.push('Short turn context stays in the existing facts layout');

// Open the existing composer without submitting it or changing the fixture store.
button('#newGoal').click();
labelledControl('#missionGoal');
assert($('#delegationForm')?.tagName === 'FORM' && $('#delegationForm fieldset legend')?.textContent === 'Workspaces', 'Composer lost its native form/group structure');
const destinations = [...$('#delegationForm').querySelectorAll('[name="destination"]')];
assert(destinations.length === 5 && destinations.every(input => input.labels.length > 0), 'Composer workspace choices are missing or unlabelled');
button('#delegationForm button[type="submit"]');
button('#closePanel').click();
checks.push('Existing composer form, textarea, workspace choices and Send remain labelled and focusable');

$('#viewRealm').click();
$('#viewActivity').click();
assert(!$('#activityPanel').hidden && $('#viewActivity').getAttribute('aria-expanded') === 'true', 'Activity did not open accessibly');
assert($('#activityPanel').getAttribute('aria-labelledby') === 'activityTitle', 'Activity heading association missing');
const panel = $('#activityPanel'), feed = $('#activityFeed');
assert(getComputedStyle(panel).display === 'flex' && getComputedStyle(panel).overflowY === 'hidden', 'Activity panel must keep its header/footer outside row scrolling');
assert(['auto', 'scroll'].includes(getComputedStyle(feed).overflowY), 'Activity rows do not own their scroll area');
assert(!feed.hasAttribute('aria-live'), 'Interactive Activity rows should not be a live region');
assert($('#activityAnnouncement').getAttribute('role') === 'status' && $('#activityAnnouncement').getAttribute('aria-live') === 'polite', 'Activity announcement region is missing');
button('#closeActivity', 44);
button('#allAssignments', 44);
assert(feed.querySelectorAll('button[data-task]').length === 3, 'Recent Activity no longer renders its three actual records');
checks.push('Desktop Activity retains visible Close and View all controls outside the scrolling feed');

// Three rows may fit naturally at 1360x900. A temporary in-page height cap
// forces overflow to test the existing CSS scroll container, not phone layout.
const originalCap = panel.style.maxHeight;
panel.style.maxHeight = '420px';
try {
  assert(feed.scrollHeight > feed.clientHeight + 1, 'Controlled Activity height did not exercise overflow');
  const closeBefore = visibleWithinViewport($('#closeActivity'), 'Activity Close');
  const allBefore = visibleWithinViewport($('#allAssignments'), 'Activity View all');
  feed.scrollTop = feed.scrollHeight;
  assert(feed.scrollTop > 0, 'Activity feed could not scroll');
  const closeAfter = visibleWithinViewport($('#closeActivity'), 'Activity Close after scroll');
  const allAfter = visibleWithinViewport($('#allAssignments'), 'Activity View all after scroll');
  assert(Math.abs(closeAfter.top - closeBefore.top) < 1 && Math.abs(allAfter.top - allBefore.top) < 1, 'Activity row scroll moved Close or View all');
  const reader = feed.querySelector('[data-task="surface-activity-reader"]');
  assert(reader, 'Activity reading fixture is not present');
  reader.scrollIntoView({ block: 'center', inline: 'nearest' });
  reader.focus({ preventScroll: true });
  const textNode = reader.querySelector('.signal-title').firstChild;
  const selection = window.getSelection();
  selection.setBaseAndExtent(textNode, 5, textNode, 23);
  const selectedText = selection.toString(), readerTop = reader.getBoundingClientRect().top;
  const beforeAnnouncement = $('#activityAnnouncement').textContent;
  state.tasks.find(task => task.id === 'surface-activity-reader').updatedAt = time(250);
  receive();
  assert(feed.querySelector('[data-task="surface-activity-reader"]') === reader, 'Timestamp update replaced Activity button identity');
  assert(reader.querySelector('.signal-title').firstChild === textNode && selection.toString() === selectedText, 'Timestamp update lost selected text');
  assert(document.activeElement === reader, 'Timestamp update stole Activity focus');
  assert($('#activityAnnouncement').textContent === beforeAnnouncement, 'Timestamp-only snapshot created an announcement');
  state.tasks.push(baseTask('surface-activity-arrival', 'A genuine new recorded task arrived', { agent: 0, source: 'sunless-runtime', status: 'working', updatedAt: time(500) }));
  receive();
  assert(feed.querySelector('[data-task="surface-activity-reader"]') === reader && document.activeElement === reader, 'New work displaced the focused Activity reader');
  assert(selection.toString() === selectedText && reader.querySelector('.signal-title').firstChild === textNode, 'New work lost selected Activity text');
  assert(Math.abs(reader.getBoundingClientRect().top - readerTop) < 2, 'New work moved the Activity reading anchor');
  visibleWithinViewport($('#closeActivity'), 'Activity Close after update');
  visibleWithinViewport($('#allAssignments'), 'Activity View all after update');
  selection.removeAllRanges();
  checks.push('Controlled-height Activity overflow scrolls rows while controls stay fixed and keyed reading context survives events');
} finally {
  panel.style.maxHeight = originalCap;
  window.getSelection()?.removeAllRanges();
}
$('#closeActivity').click();
assert(panel.hidden && document.activeElement === $('#viewActivity') && $('#viewActivity').getAttribute('aria-expanded') === 'false', 'Activity Close did not restore trigger focus/state');
$('#viewActivity').click();
$('#allAssignments').click();
assert(panel.hidden && !$('#commandCenter').hidden, 'View all no longer opens the existing Command view');
checks.push('Activity Close restores trigger focus and View all opens Command');

for (const [id, source, status] of originalSemantics) {
  const record = SunlessBridge.lastState.tasks.concat(SunlessBridge.lastState.requests).find(item => item.id === id);
  assert(record?.source === source && record.status === status, 'Presentation altered source or status for ' + id);
}
return {
  ok: true, checks, viewport: { width: innerWidth, height: innerHeight },
  activityOverflowStressMaxHeight: 420, nativeActionsSent: 0, ledgerWrites: 0,
  limits: ['DOM semantics and programmatic focus, not a VoiceOver audit', 'Desktop 1360x872 web content only; no phone claim', 'No goal/action submission or runtime execution', 'Expanded disclosure state and focus tested; internal paragraph scroll restoration is not asserted']
};
