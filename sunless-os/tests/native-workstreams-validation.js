const check = (c, m) => { if (!c) throw Error(m); };

let malformedRejected = 0;
let defaultPanelChecks = 0;
let staleVisibleChecks = 0;
let compactCollapsedChecks = 0;
let markupChecks = 0;
let healthSurvivalChecks = 0;

const board = () => document.getElementById('operatorMissionWorkstreams');
const emit = (detail) => dispatchEvent(new CustomEvent('sunless:mission-snapshot', { detail }));
const rowsDetails = () => board()?.querySelector('#ombRowsDetails');
const rowsSummary = () => rowsDetails()?.querySelector('.omb-rows-summary');

const synthRow = (task_key, overrides = {}) => ({
  task_key,
  owner: 'Synthetic',
  lane: 'validation',
  current_state: 'queued',
  has_acknowledged_run: false,
  acknowledged_run_age_seconds: null,
  stalled: false,
  dispatch_unconfirmed: false,
  ...overrides,
});

const blank = () => ({
  version: 1,
  available: true,
  observedAt: new Date().toISOString(),
  rows: [],
  counts: { queued: 0, assigned: 0, acknowledged: 0, needs_review: 0, blocked: 0 },
  rowsTruncated: false,
});

SunlessCommand.open();
check(!board(), 'no workstreams panel before any snapshot');
defaultPanelChecks += 1;

const malformedCases = [
  ['unknown version', { ...blank(), version: 2 }],
  ['invalid time', { ...blank(), observedAt: 'not-an-iso-time' }],
  ['negative count', { ...blank(), counts: { ...blank().counts, assigned: -1 } }],
  ['unsupported state', {
    ...blank(),
    rows: [synthRow('bad-state-row', { current_state: 'active' })],
  }],
  ['missing rows', { ...blank(), rows: null }],
  ['non-object row', { ...blank(), rows: [null] }],
  ['empty task key', { ...blank(), rows: [synthRow('')] }],
];

for (const [name, snapshot] of malformedCases) {
  emit(snapshot);
  check(!board() || board().hidden, `${name} must stay hidden`);
  malformedRejected += 1;
}

Object.assign(SunlessBridge.health, { disconnected: true });
dispatchEvent(new CustomEvent('sunless:health'));

const untrustedTaskKey = '<button id="untrusted-action">Text only</button>';
emit({
  ...blank(),
  rows: [synthRow(untrustedTaskKey, { owner: 'Verification', lane: 'qa' })],
  counts: { ...blank().counts, queued: 1 },
});
check(board() && !board().hidden, 'valid snapshot shows panel after malformed payloads');

check(rowsDetails() && rowsDetails().open === false, 'row details compact section starts collapsed');
compactCollapsedChecks += 1;

rowsDetails().open = true;
const taskCell = board().querySelector('.omb-task');
check(taskCell && taskCell.textContent === untrustedTaskKey, 'unexpected markup stays plain text in the task cell');
markupChecks += 1;
check(!document.getElementById('untrusted-action'), 'unexpected markup must not become live controls');
markupChecks += 1;

check(board().classList.contains('operator-mission-board--saved'), 'non-live snapshot uses saved board styling');
staleVisibleChecks += 1;
const staleBanner = board().querySelector('.omb-stale');
check(staleBanner && /not live/i.test(staleBanner.textContent), 'stale snapshot shows visible not-live banner');
staleVisibleChecks += 1;
check(board().querySelector('.omb-counts--saved'), 'stale snapshot marks counts as saved, not live');
staleVisibleChecks += 1;
check(board().querySelector('.omb-row--saved'), 'stale snapshot marks rows as saved, not live');
staleVisibleChecks += 1;

Object.assign(SunlessBridge.health, { bridgeReady: true, disconnected: false, ledgerStatus: 'ready' });
dispatchEvent(new CustomEvent('sunless:health'));
check(!board().classList.contains('operator-mission-board--saved'), 'fresh connected snapshot is distinct from saved data');

const staleMs = (window.SunlessOperatorMissionBoard?.STALE_SNAPSHOT_MAX_AGE_MS ?? 120000) + 5000;
emit({
  ...blank(),
  observedAt: new Date(Date.now() - staleMs).toISOString(),
  rows: [synthRow('aged-snapshot-row')],
  counts: { ...blank().counts, queued: 1 },
});
check(board() && !board().hidden, 'aged snapshot remains visible as historical');
check(board().querySelector('.omb-stale'), 'aged snapshot still shows stale banner');
staleVisibleChecks += 1;
check(board().classList.contains('operator-mission-board--saved'),
  'aged snapshot does not present as fully live board');
staleVisibleChecks += 1;

emit({ ...blank(), rows: [synthRow('health-transition-row')], counts: { ...blank().counts, queued: 1 } });
rowsDetails().open = true;
const summaryEl = rowsSummary();
check(summaryEl, 'rows summary present for focus test');
summaryEl.focus({ preventScroll: true });
check(rowsDetails().open, 'details expanded before health refresh');
check(document.activeElement === summaryEl, 'summary focused before health refresh');

Object.assign(SunlessBridge.health, { disconnected: true });
dispatchEvent(new CustomEvent('sunless:health'));

check(rowsDetails().open, 'details expansion survives health-driven re-render');
healthSurvivalChecks += 1;
check(board().classList.contains('operator-mission-board--saved'), 'disconnect changed the rendered presentation');
healthSurvivalChecks += 1;
check(document.activeElement === rowsSummary(), 'summary focus survives the genuinely changed render');
healthSurvivalChecks += 1;

return {
  ok: true,
  malformedRejected,
  defaultPanelChecks,
  staleVisibleChecks,
  compactCollapsedChecks,
  markupChecks,
  healthSurvivalChecks,
  newProviderRuns: 0,
};
