'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadModule() {
  const script = fs.readFileSync(path.join(__dirname, '..', 'operator-mission-board.js'), 'utf8');
  const listeners = new Map();
  const window = {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent() {},
    SunlessBridge: undefined,
  };
  let intervalFn = null;
  const document = {
    documentElement: { childList: true },
    getElementById(id) {
      if (id === 'commandCenter') return document._commandCenter || null;
      return null;
    },
    createElement(tag) {
      return {
        tagName: tag.toUpperCase(),
        id: '',
        hidden: true,
        className: '',
        dataset: {},
        innerHTML: '',
        setAttribute() {},
        insertAdjacentElement() {},
        replaceChildren() {},
        querySelector() { return null; },
        querySelectorAll() { return []; },
        contains() { return false; },
        isConnected: true,
      };
    },
  };
  const context = {
    window,
    document,
    setInterval(fn) {
      intervalFn = fn;
      return 1;
    },
    clearInterval() {},
    Date,
    CSS: { escape: (s) => String(s).replace(/["\\]/g, '\\$&') },
  };
  context.window = window;
  vm.createContext(context);
  vm.runInContext(script, context);
  return {
    OMB: context.window.SunlessOperatorMissionBoard,
    window: context.window,
    document,
    listeners,
    tickInterval: () => { if (intervalFn) intervalFn(); },
  };
}

const { OMB, window: browserWindow, document: doc, tickInterval, listeners } = loadModule();

const NOW = Date.parse('2025-06-01T12:00:00.000Z');
const OBSERVED_FRESH = '2025-06-01T11:59:30.000Z';
const OBSERVED_STALE = '2025-06-01T11:00:00.000Z';
const OBSERVED_FUTURE = '2025-06-01T12:10:00.000Z';

function withFixedNow(nowMs, fn) {
  const orig = Date.now;
  Date.now = () => nowMs;
  try {
    return fn();
  } finally {
    Date.now = orig;
  }
}

function baseCounts(overrides = {}) {
  return {
    queued: 0,
    assigned: 0,
    acknowledged: 0,
    needs_review: 0,
    blocked: 0,
    ...overrides,
  };
}

function snap(overrides = {}) {
  return {
    version: 1,
    available: true,
    observedAt: OBSERVED_FRESH,
    rowsTruncated: false,
    counts: baseCounts({ assigned: 1 }),
    rows: [{
      task_key: 'task-a',
      owner: 'op',
      lane: 'default',
      current_state: 'assigned',
      has_acknowledged_run: false,
      dispatch_unconfirmed: true,
    }],
    ...overrides,
  };
}

function liveHealth() {
  return { bridgeReady: true, disconnected: false, ledgerStatus: 'ready' };
}

assert.strictEqual(OMB.hasReceivedEvent, false);
assert.strictEqual(doc.getElementById('commandCenter'), null);

assert.strictEqual(OMB.validateSnapshot(null), null);
assert.strictEqual(OMB.validateSnapshot({ version: 2 }), null);

const validated = OMB.validateSnapshot(snap());
assert(validated);
assert.strictEqual(validated.rows.length, 1);

withFixedNow(NOW, () => {
  assert.strictEqual(OMB.allowsLiveInterpretation(validated, true, NOW), true);
  assert.strictEqual(
    OMB.allowsLiveInterpretation(validated, false, NOW),
    false,
  );
});

withFixedNow(NOW + OMB.STALE_SNAPSHOT_MAX_AGE_MS + 1000, () => {
  const proj = OMB.projectSnapshot(snap(), NOW + OMB.STALE_SNAPSHOT_MAX_AGE_MS + 1000, true);
  assert.strictEqual(proj.liveInterpretation, false);
  assert.strictEqual(proj.stale, true);
});

withFixedNow(NOW, () => {
  const proj = OMB.projectSnapshot(snap({ observedAt: OBSERVED_FUTURE }), NOW, true);
  assert.strictEqual(proj.liveInterpretation, false);
  assert.strictEqual(proj.stale, true);
});

assert.strictEqual(OMB.isBridgeLive(liveHealth()), true);
assert.strictEqual(OMB.isBridgeLive({ bridgeReady: false }), false);
assert.strictEqual(OMB.isBridgeLive({ bridgeReady: true, disconnected: true }), false);
assert.strictEqual(OMB.isBridgeLive({ bridgeReady: true, ledgerStatus: 'error' }), false);
assert.strictEqual(OMB.isBridgeLive(undefined), false);

const ackRow = {
  task_key: 'ack-1',
  owner: 'o',
  lane: 'l',
  current_state: 'acknowledged',
  has_acknowledged_run: true,
  dispatch_unconfirmed: false,
};
const unconfirmedAck = { ...ackRow, dispatch_unconfirmed: true };
const assignedWithAck = { ...ackRow, current_state: 'assigned', has_acknowledged_run: true };

assert.strictEqual(OMB.showAckRunBadge(OMB.validateRow(ackRow)), true);
assert.strictEqual(OMB.showAckRunBadge(OMB.validateRow(unconfirmedAck)), false);
assert.strictEqual(OMB.showAckRunBadge(OMB.validateRow(assignedWithAck)), false);
assert.strictEqual(OMB.showAckRunBadge(OMB.validateRow({ ...ackRow, has_acknowledged_run: false })), false);

const dupSnap = snap({
  rows: [
    ackRow,
    { ...ackRow },
    { task_key: 'other', owner: 'o', lane: 'l', current_state: 'queued' },
  ],
});
const deduped = OMB.validateSnapshot(dupSnap);
assert.strictEqual(deduped.rows.length, 2);

const manyRows = [];
for (let i = 0; i < 14; i += 1) {
  manyRows.push({
    task_key: `t-${i}`,
    owner: 'o',
    lane: 'l',
    current_state: 'queued',
  });
}
assert.strictEqual(OMB.validateSnapshot(snap({ rows: manyRows })).rows.length, 12);

function makeSection() {
  const section = doc.createElement('section');
  section.dataset = {};
  section.hidden = false;
  section.querySelectorAll = () => [];
  section.querySelector = () => null;
  section.contains = () => false;
  section.replaceChildren = () => {};
  return section;
}

withFixedNow(NOW, () => {
  const section = makeSection();
  const view = OMB.projectSnapshot(snap({
    rows: [{
      task_key: '<script>&',
      owner: 'evil',
      lane: 'x',
      current_state: 'assigned',
    }],
  }), NOW, true);
  view.liveInterpretation = false;
  OMB.renderSection(section, view);
  assert(section.innerHTML.includes('&lt;script&gt;&amp;'));
  assert(!section.innerHTML.includes('<script>'));
  assert(section.innerHTML.includes('class="omb-task"'));
});

withFixedNow(NOW, () => {
  const section = makeSection();
  const longKey = 'lane-alpha-very-long-task-key-for-narrow-viewport-wrapping-check';
  const view = OMB.projectSnapshot(snap({
    rows: [{ task_key: longKey, owner: longKey, lane: longKey, current_state: 'queued' }],
  }), NOW, true);
  OMB.renderSection(section, view);
  assert(section.innerHTML.includes(longKey));
  assert(section.innerHTML.includes('omb-rows-details'));
  const cssText = fs.readFileSync(path.join(__dirname, '..', 'operator-mission-board.css'), 'utf8');
  assert(cssText.includes('word-break: break-word'));
  assert(cssText.includes('overflow-wrap: anywhere'));
});

withFixedNow(NOW, () => {
  const section = makeSection();
  const view = OMB.projectSnapshot(snap(), NOW, true);
  view.valid = false;
  OMB.renderSection(section, view);
  assert.strictEqual(section.hidden, true);
});

withFixedNow(NOW, () => {
  const section = makeSection();
  browserWindow.SunlessBridge = { health: liveHealth() };
  const view = OMB.projectSnapshot(snap({ observedAt: OBSERVED_FRESH }), NOW, OMB.isBridgeLive(liveHealth()));
  OMB.renderSection(section, view);
  assert(section.className.includes('operator-mission-board'));
  assert(!section.className.includes('--saved'));
  assert(section.innerHTML.includes('omb-count-value'));
  assert(!section.innerHTML.match(/role="status"/));
});

assert.strictEqual(
  OMB.rowsSummaryLabel(12, true),
  '12 visible rows in snapshot · global row list truncated in source',
);
assert.strictEqual(OMB.rowsSummaryLabel(1, false), '1 visible row in snapshot');

withFixedNow(NOW, () => {
  const section = makeSection();
  const view = OMB.projectSnapshot(snap({ rowsTruncated: true, rows: manyRows.slice(0, 3) }), NOW, true);
  OMB.renderSection(section, view);
  assert(section.innerHTML.includes('omb-truncated'));
  assert(section.innerHTML.includes('global row list truncated in source'));
  assert(section.innerHTML.includes('3 visible rows in snapshot'));
});

withFixedNow(NOW, () => {
  const section = makeSection();
  const view = OMB.projectSnapshot(snap({ observedAt: OBSERVED_STALE }), NOW, false);
  OMB.renderSection(section, view);
  assert(section.className.includes('operator-mission-board--saved'));
  assert(section.innerHTML.includes('omb-counts--saved'));
  assert(section.innerHTML.includes('No current execution verified'));
  assert(section.innerHTML.includes('acknowledgments are not a provider heartbeat'));
  const statusRegions = (section.innerHTML.match(/role="status"/g) || []).length;
  assert.strictEqual(statusRegions, 1);
  assert(section.innerHTML.includes('id="ombRowsDetails"'));
  assert(section.innerHTML.includes('omb-rows-summary'));
  assert(section.innerHTML.includes('visible row'));
  assert(!section.innerHTML.includes('<details id="ombRowsDetails" class="omb-rows-details" open'));
  assert(!section.innerHTML.includes('omb-ack-badge') || section.innerHTML.includes('omb-state--saved'));
});

withFixedNow(NOW, () => {
  const section = makeSection();
  const view = OMB.projectSnapshot(snap({
    rows: [ackRow],
    counts: baseCounts({ acknowledged: 1 }),
  }), NOW, false);
  OMB.renderSection(section, view);
  assert(section.innerHTML.includes('omb-ack-badge'));
  assert(section.innerHTML.includes('omb-state--saved'));
});

withFixedNow(NOW, () => {
  const section = makeSection();
  const view = OMB.projectSnapshot(snap({ rows: [unconfirmedAck] }), NOW, true);
  OMB.renderSection(section, view);
  assert(!section.innerHTML.includes('omb-ack-badge'));
  assert(section.innerHTML.includes('dispatch unconfirmed'));
});

const fp1 = OMB.presentationFingerprint(OMB.projectSnapshot(snap(), NOW, true));
const fp2 = OMB.presentationFingerprint(OMB.projectSnapshot(snap(), NOW, true));
assert.strictEqual(fp1, fp2);

withFixedNow(NOW, () => {
  const section = makeSection();
  const view = OMB.projectSnapshot(snap(), NOW, false);
  OMB.renderSection(section, view);
  const html1 = section.innerHTML;
  const fpBefore = section.dataset.presentationFingerprint;
  const changed = OMB.renderSection(section, view);
  assert.strictEqual(changed, false);
  assert.strictEqual(section.innerHTML, html1);
  assert.strictEqual(section.dataset.presentationFingerprint, fpBefore);
});

assert.strictEqual('lastRawSnapshot' in OMB, false);

withFixedNow(NOW, () => {
  const aged = NOW + OMB.STALE_SNAPSHOT_MAX_AGE_MS + 5000;
  const freshView = OMB.projectSnapshot(snap(), NOW, true);
  const staleView = OMB.projectSnapshot(snap(), aged, true);
  assert.notStrictEqual(
    OMB.presentationFingerprint(freshView),
    OMB.presentationFingerprint(staleView),
  );
});

function setupCommandCenter() {
  const conn = doc.createElement('details');
  conn.id = 'connectionDetails';
  conn.insertAdjacentElement = function insertAdjacentElement(_pos, el) {
    this._omb = el;
  };
  const center = {
    id: 'commandCenter',
    scrollTop: 0,
    getBoundingClientRect: () => ({ top: 0, bottom: 800 }),
    querySelector(sel) {
      if (sel === '#connectionDetails') return conn;
      if (sel === '#operatorMissionWorkstreams') return conn._omb || null;
      return null;
    },
  };
  doc._commandCenter = center;
  return { center, conn };
}

withFixedNow(NOW, () => {
  setupCommandCenter();
  const handlers = listeners.get('sunless:mission-snapshot');
  assert(handlers && handlers.length);
  handlers[0]({ detail: snap() });
  assert.strictEqual(OMB.hasReceivedEvent, true);
  const mounted = doc._commandCenter.querySelector('#operatorMissionWorkstreams');
  assert(mounted);
  assert.strictEqual(mounted.hidden, false);
});

withFixedNow(NOW, () => {
  setupCommandCenter();
  listeners.get('sunless:mission-snapshot')[0]({ detail: { version: 99 } });
  const mounted = doc._commandCenter.querySelector('#operatorMissionWorkstreams');
  assert(mounted);
  assert.strictEqual(mounted.hidden, true);
});

function makeParsingSection() {
  let html = '';
  const detailsState = { open: false };
  const section = {
    id: 'operatorMissionWorkstreams',
    hidden: false,
    className: '',
    dataset: {},
    isConnected: true,
    get innerHTML() { return html; },
    set innerHTML(value) { html = value; },
    replaceChildren() { html = ''; },
    setAttribute() {},
    contains(el) { return el === section._active; },
    querySelector(sel) {
      if (sel === '#ombRowsDetails') {
        return {
          get open() { return detailsState.open; },
          set open(value) { detailsState.open = Boolean(value); },
          querySelector(innerSel) {
            if (innerSel === '.omb-rows-summary') {
              return { focus() { section._focused = 'summary'; } };
            }
            if (innerSel === '.omb-task') {
              return { focus() { section._focused = 'task'; }, setAttribute() {} };
            }
            return null;
          },
        };
      }
      const rowMatch = html.match(/data-task-key="([^"]+)"/);
      if (sel.startsWith('.omb-row[data-task-key=') && rowMatch) {
        return {
          dataset: { taskKey: rowMatch[1] },
          querySelector(innerSel) {
            if (innerSel === '.omb-task') {
              return { focus() { section._focused = 'task'; }, setAttribute() {} };
            }
            return null;
          },
          getBoundingClientRect: () => ({ top: 100, bottom: 140, height: 40 }),
        };
      }
      return null;
    },
    querySelectorAll(sel) {
      if (sel === '.omb-row' && html.includes('omb-row')) {
        const rowMatch = html.match(/data-task-key="([^"]+)"/);
        return [{
          dataset: { taskKey: rowMatch ? rowMatch[1] : 'task-a' },
          getBoundingClientRect: () => ({ top: 100, bottom: 140, height: 40 }),
        }];
      }
      return [];
    },
    _active: null,
    _focused: null,
  };
  return section;
}

withFixedNow(NOW, () => {
  doc._commandCenter = {
    scrollTop: 50,
    getBoundingClientRect: () => ({ top: 0, bottom: 800 }),
  };
  const section = makeParsingSection();
  const view = OMB.projectSnapshot(snap(), NOW, true);
  OMB.renderSection(section, view);
  section._active = { matches: () => false, closest: () => null };
  const details = section.querySelector('#ombRowsDetails');
  details.open = true;
  doc.activeElement = section._active;
  const reading = OMB.captureOmbReading(section);
  assert.strictEqual(reading.detailsOpen, true);
  assert.strictEqual(reading.scrollTop, 50);
  OMB.renderSection(section, OMB.projectSnapshot(snap({ counts: baseCounts({ assigned: 2 }) }), NOW, true));
  assert.strictEqual(section.querySelector('#ombRowsDetails').open, true);
});

withFixedNow(NOW, () => {
  setupCommandCenter();
  const snapHandlers = listeners.get('sunless:mission-snapshot');
  snapHandlers[0]({ detail: snap() });
  browserWindow.SunlessBridge = { health: liveHealth() };
  const healthHandlers = listeners.get('sunless:health');
  healthHandlers[0]();
  const section = doc._commandCenter.querySelector('#operatorMissionWorkstreams');
  assert(section.innerHTML.includes('omb-count-value'));
});

withFixedNow(NOW, () => {
  setupCommandCenter();
  browserWindow.SunlessBridge = { health: liveHealth() };
  listeners.get('sunless:mission-snapshot')[0]({ detail: snap() });
  const section = doc._commandCenter.querySelector('#operatorMissionWorkstreams');
  const htmlLive = section.innerHTML;
  assert(!htmlLive.includes('operator-mission-board--saved'));
  browserWindow.SunlessBridge = { health: { bridgeReady: false } };
  listeners.get('sunless:health')[0]();
  assert.notStrictEqual(section.innerHTML, htmlLive);
  assert(section.className.includes('operator-mission-board--saved'));
});

assert.strictEqual(OMB.validateCounts({ queued: -1, assigned: 0, acknowledged: 0, needs_review: 0, blocked: 0 }), null);

withFixedNow(NOW, () => {
  assert.strictEqual(OMB.hasReceivedEvent, true);
  tickInterval();
});

delete browserWindow.SunlessBridge;

console.log('operator-mission-board.test.cjs: ok');