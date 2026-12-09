'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadModule() {
  const script = fs.readFileSync(path.join(__dirname, '..', 'external-activity.js'), 'utf8');
  const window = {
    addEventListener() {},
    dispatchEvent() {},
  };
  const document = {
    body: { classList: { contains: () => false } },
    documentElement: null,
    getElementById: () => null,
    createElement: (tag) => ({
      tagName: tag.toUpperCase(),
      className: '',
      dataset: {},
      setAttribute() {},
      appendChild() {},
      querySelector: () => null,
      innerHTML: '',
    }),
    querySelector: () => null,
  };
  const context = {
    window,
    document,
    setInterval() { return 0; },
    MutationObserver: class {
      observe() {}
    },
    CustomEvent: class {
      constructor(_type, init) { this.detail = init?.detail; }
    },
    Date,
  };
  context.window = window;
  vm.createContext(context);
  vm.runInContext(script, context);
  return { EA: context.window.SunlessExternalActivity, window: context.window };
}

const { EA, window: browserWindow } = loadModule();

const NOW = Date.parse('2025-06-01T12:00:00.000Z');

function snap(items, connected = true) {
  return { connected, items, readAt: '2025-06-01T12:00:00.000Z' };
}

function withFixedNow(nowMs, fn) {
  const orig = Date.now;
  Date.now = () => nowMs;
  try {
    return fn();
  } finally {
    Date.now = orig;
  }
}

assert.strictEqual(
  EA.projectObservation({
    source: 'sdk',
    taskId: 'live-1',
    label: 'Build',
    state: 'running',
    observedAt: '2025-06-01T11:59:00.000Z',
    heartbeatAt: '2025-06-01T11:59:50.000Z',
  }, NOW).presentation,
  'live',
);

assert.strictEqual(
  EA.projectObservation({
    source: 'sdk',
    taskId: 'stale-1',
    label: 'Build',
    state: 'running',
    observedAt: '2025-06-01T11:00:00.000Z',
    heartbeatAt: '2025-06-01T11:00:10.000Z',
  }, NOW).presentation,
  'stale',
);

{
  const projected = EA.projectObservation({
    source: 'sdk',
    taskId: 'future-hb',
    label: 'Build',
    state: 'running',
    observedAt: '2025-06-01T11:59:00.000Z',
    heartbeatAt: '2025-06-01T12:05:00.000Z',
  }, NOW);
  assert(projected !== null, 'past valid observation must still project when heartbeat is in the future');
  assert.strictEqual(projected.presentation, 'stale');
  assert.notStrictEqual(projected.presentation, 'live');
  assert.strictEqual(projected.displayState, 'last seen');
}
assert.strictEqual(
  EA.projectObservation({
    source: 'sdk',
    taskId: 'future-obs',
    label: 'Build',
    state: 'running',
    observedAt: '2025-06-01T12:10:00.000Z',
    heartbeatAt: '2025-06-01T12:05:00.000Z',
  }, NOW),
  null,
);

assert.strictEqual(
  EA.projectObservation({
    source: 'grok-bot',
    taskId: 'reported-1',
    label: 'CI',
    state: 'completed',
    observedAt: '2025-06-01T11:50:00.000Z',
  }, NOW).presentation,
  'reported',
);

assert.strictEqual(
  EA.projectObservation({
    source: 'grok-bot',
    taskId: 'stale-bot',
    label: 'CI',
    state: 'completed',
    observedAt: '2025-06-01T10:00:00.000Z',
  }, NOW).presentation,
  'stale',
);

assert.strictEqual(
  EA.projectObservation({
    source: 'sdk',
    taskId: 'term-1',
    label: 'Done',
    state: 'failed',
    observedAt: '2025-06-01T11:00:00.000Z',
  }, NOW).presentation,
  'terminal',
);

assert.strictEqual(EA.projectObservation(null, NOW), null);
assert.strictEqual(
  EA.projectObservation({ source: 'evil', taskId: 'x', label: 'y', state: 'running', observedAt: '2025-06-01T11:00:00.000Z' }, NOW),
  null,
);

const host = {
  querySelector(sel) {
    if (sel === '[data-external-activity-root]') return null;
    if (sel === '#externalActivitySection') return null;
    return null;
  },
  appendChild(node) { this._child = node; },
  _child: null,
};
withFixedNow(NOW, () => {
  EA.renderSection(host, snap([
    { source: 'sdk', taskId: 'html', label: '<script>&', state: 'running', observedAt: '2025-06-01T11:59:00.000Z', heartbeatAt: '2025-06-01T11:59:30.000Z' },
  ], true));
});
const html = host._child.innerHTML;
assert(html.includes('&lt;script&gt;&amp;'));
assert(!html.includes('<script>'));
assert(html.includes('data-presentation="live"'));

withFixedNow(NOW, () => {
  EA.renderSection(host, snap([], false));
});
assert(host._child.innerHTML.includes('not connected'));

const fp1 = EA.fingerprint(snap([{ source: 'sdk', taskId: 'a', label: 'l', state: 'running', observedAt: '2025-06-01T11:00:00.000Z' }]));
const fp2 = EA.fingerprint(snap([{ source: 'sdk', taskId: 'a', label: 'l', state: 'running', observedAt: '2025-06-01T11:00:00.000Z' }]));
assert.strictEqual(fp1, fp2);

assert.strictEqual(
  EA.presentationFingerprint(
    snap([{ source: 'grok-bot', taskId: 'z', label: 'L', state: 'queued', observedAt: '2025-06-01T11:59:00.000Z' }]),
    NOW,
  ).length > 2,
  true,
);

function assertSummary(actual, expected) {
  assert.strictEqual(actual.showCounts, expected.showCounts);
  assert.strictEqual(actual.liveSdk, expected.liveSdk);
  assert.strictEqual(actual.recentBotReports, expected.recentBotReports);
  assert.strictEqual(actual.staleTotal, expected.staleTotal);
}

function projectedItems(rawItems, nowMs = NOW, linkLive = true) {
  return rawItems
    .map((entry) => EA.projectObservation(entry, nowMs))
    .filter(Boolean)
    .map((item) => EA.applyLinkPolicy(item, linkLive));
}

function projectedSnap(rawItems, connected = true, nowMs = NOW) {
  const items = projectedItems(rawItems, nowMs, connected);
  return { items, connected };
}

assertSummary(
  EA.summarizeProjectedActivity(projectedItems([
    { source: 'sdk', taskId: 'live-1', label: 'A', state: 'running', observedAt: '2025-06-01T11:59:00.000Z', heartbeatAt: '2025-06-01T11:59:50.000Z' },
    { source: 'sdk', taskId: 'stale-1', label: 'B', state: 'running', observedAt: '2025-06-01T11:00:00.000Z', heartbeatAt: '2025-06-01T11:00:10.000Z' },
    { source: 'grok-bot', taskId: 'bot-1', label: 'C', state: 'running', observedAt: '2025-06-01T11:55:00.000Z' },
    { source: 'grok-bot', taskId: 'bot-old', label: 'D', state: 'completed', observedAt: '2025-06-01T10:00:00.000Z' },
    { source: 'sdk', taskId: 'q-1', label: 'E', state: 'queued', observedAt: '2025-06-01T11:58:00.000Z' },
    { source: 'sdk', taskId: 'done-1', label: 'F', state: 'completed', observedAt: '2025-06-01T11:30:00.000Z' },
  ], NOW, true), true),
  { showCounts: true, liveSdk: 1, recentBotReports: 1, staleTotal: 2 },
);

assertSummary(
  EA.summarizeProjectedActivity([], false),
  { showCounts: false, liveSdk: 0, recentBotReports: 0, staleTotal: 0 },
);

assertSummary(
  EA.summarizeProjectedActivity(projectedItems([
    { source: 'sdk', taskId: 'live-1', label: 'A', state: 'running', observedAt: '2025-06-01T11:59:00.000Z', heartbeatAt: '2025-06-01T11:59:50.000Z' },
  ], NOW, true), false),
  { showCounts: false, liveSdk: 0, recentBotReports: 0, staleTotal: 0 },
);

const liveEntry = { source: 'sdk', taskId: 'age-1', label: 'Age', state: 'running', observedAt: '2025-06-01T11:59:00.000Z', heartbeatAt: '2025-06-01T11:59:50.000Z' };
const atLive = EA.summarizeProjectedActivity(
  [EA.projectObservation(liveEntry, NOW)].filter(Boolean),
  true,
);
assert.strictEqual(atLive.liveSdk, 1);
const agedMs = NOW + EA.SDK_HEARTBEAT_MS + 1000;
const atStale = EA.summarizeProjectedActivity(
  [EA.projectObservation(liveEntry, agedMs)].filter(Boolean),
  true,
);
assert.strictEqual(atStale.liveSdk, 0);
assert.strictEqual(atStale.staleTotal, 1);

const presLive = EA.presentationFingerprint(snap([liveEntry], true), NOW);
const presStale = EA.presentationFingerprint(snap([liveEntry], true), agedMs);
assert.notStrictEqual(presLive, presStale);

let sectionNode = null;
const hostStable = {
  querySelector(sel) {
    if (sel === '[data-external-activity-root]') return null;
    if (sel === '#externalActivitySection') return sectionNode;
    return null;
  },
  appendChild(node) {
    sectionNode = node;
    this._child = node;
  },
  _child: null,
};
withFixedNow(NOW, () => {
  EA.renderSection(hostStable, snap([
    { source: 'sdk', taskId: 'live-1', label: 'Build', state: 'running', observedAt: '2025-06-01T11:59:00.000Z', heartbeatAt: '2025-06-01T11:59:50.000Z' },
    { source: 'grok-bot', taskId: 'bot-1', label: 'CI', state: 'queued', observedAt: '2025-06-01T11:50:00.000Z' },
  ], true));
});
let htmlStable = sectionNode.innerHTML;
assert(htmlStable.includes('external-activity-summary'));
assert(htmlStable.includes('Live SDK runs'));
assert(htmlStable.includes('Grok Bot reports only'));
assert(/external-activity-summary-value">1</.test(htmlStable));

const fpBefore = sectionNode.dataset.presentationFingerprint;
withFixedNow(NOW, () => {
  EA.renderSection(hostStable, snap([
    { source: 'sdk', taskId: 'live-1', label: 'Build', state: 'running', observedAt: '2025-06-01T11:59:00.000Z', heartbeatAt: '2025-06-01T11:59:50.000Z' },
    { source: 'grok-bot', taskId: 'bot-1', label: 'CI', state: 'queued', observedAt: '2025-06-01T11:50:00.000Z' },
  ], true));
});
assert.strictEqual(sectionNode.innerHTML, htmlStable);
assert.strictEqual(sectionNode.dataset.presentationFingerprint, fpBefore);

withFixedNow(NOW, () => {
  EA.renderSection(hostStable, snap([], false));
});
assert(!hostStable._child.innerHTML.includes('external-activity-summary'));
assert(!hostStable._child.innerHTML.includes('Live SDK runs'));

assert.strictEqual(EA.applyLinkPolicy(
  EA.projectObservation({
    source: 'sdk',
    taskId: 'live-1',
    label: 'Build',
    state: 'running',
    observedAt: '2025-06-01T11:59:00.000Z',
    heartbeatAt: '2025-06-01T11:59:50.000Z',
  }, NOW),
  false,
).presentation, 'stale');

assert.strictEqual(EA.isEffectivelyConnected(snap([], true)), true);
browserWindow.SunlessBridge = { health: { disconnected: true } };
assert.strictEqual(EA.isEffectivelyConnected(snap([], true)), false);
browserWindow.SunlessBridge = { health: { ledgerStatus: 'error' } };
assert.strictEqual(EA.isEffectivelyConnected(snap([], true)), false);
browserWindow.SunlessBridge = { health: { disconnected: false, ledgerStatus: 'ok' } };
assert.strictEqual(EA.isEffectivelyConnected(snap([], true)), true);
delete browserWindow.SunlessBridge;

const liveSdkRow = {
  source: 'sdk',
  taskId: 'sidecar-live',
  label: 'Build',
  state: 'running',
  observedAt: '2025-06-01T11:59:00.000Z',
  heartbeatAt: '2025-06-01T11:59:50.000Z',
};
const hostBridge = {
  querySelector(sel) {
    if (sel === '[data-external-activity-root]') return null;
    if (sel === '#externalActivitySection') return sectionBridge;
    return null;
  },
  appendChild(node) {
    sectionBridge = node;
    this._child = node;
  },
  _child: null,
};
let sectionBridge = null;
browserWindow.SunlessBridge = { health: { disconnected: true } };
withFixedNow(NOW, () => {
  EA.renderSection(hostBridge, snap([liveSdkRow], true));
});
assert(!sectionBridge.innerHTML.includes('external-activity-summary'));
assert(!sectionBridge.innerHTML.includes('Live SDK'));
assert(sectionBridge.innerHTML.includes('data-presentation="stale"'));
assert(sectionBridge.innerHTML.includes('Connection unavailable'));
let sectionBot = null;
const hostBotOffline = {
  querySelector(sel) {
    if (sel === '[data-external-activity-root]') return null;
    if (sel === '#externalActivitySection') return sectionBot;
    return null;
  },
  appendChild(node) {
    sectionBot = node;
    this._child = node;
  },
  _child: null,
};
withFixedNow(NOW, () => {
  EA.renderSection(hostBotOffline, snap([
    { source: 'grok-bot', taskId: 'bot-1', label: 'CI', state: 'queued', observedAt: '2025-06-01T11:50:00.000Z' },
  ], true));
});
assert(sectionBot.innerHTML.includes('data-presentation="reported"'));
assert(sectionBot.innerHTML.includes('Reported'));
delete browserWindow.SunlessBridge;

browserWindow.SunlessBridge = { health: { disconnected: false, ledgerStatus: 'ok' } };
withFixedNow(NOW, () => {
  EA.renderSection(hostBridge, snap([{
    source: 'sdk',
    taskId: 'reconnected-stale',
    label: 'Build',
    state: 'running',
    observedAt: '2025-06-01T11:00:00.000Z',
    heartbeatAt: '2025-06-01T11:00:10.000Z',
  }], true));
});
assert(sectionBridge.innerHTML.includes('external-activity-summary'));
assert(sectionBridge.innerHTML.includes('data-presentation="stale"'));
assert(!sectionBridge.innerHTML.includes('data-presentation="live"'));
assertSummary(
  EA.summarizeProjectedActivity(
    projectedItems([{
      source: 'sdk',
      taskId: 'reconnected-stale',
      label: 'Build',
      state: 'running',
      observedAt: '2025-06-01T11:00:00.000Z',
      heartbeatAt: '2025-06-01T11:00:10.000Z',
    }], NOW, true),
    true,
  ),
  { showCounts: true, liveSdk: 0, recentBotReports: 0, staleTotal: 1 },
);
delete browserWindow.SunlessBridge;

withFixedNow(NOW, () => {
  EA.renderSection(hostStable, snap([
    { source: 'sdk', taskId: 'live-1', label: 'Build', state: 'running', observedAt: '2025-06-01T11:59:00.000Z', heartbeatAt: '2025-06-01T11:59:50.000Z' },
    { source: 'grok-bot', taskId: 'bot-1', label: 'CI', state: 'queued', observedAt: '2025-06-01T11:50:00.000Z' },
  ], true));
});
const htmlPreserved = sectionNode.innerHTML;
const fpPreserved = sectionNode.dataset.renderFingerprint;
withFixedNow(NOW, () => {
  EA.renderSection(hostStable, snap([
    { source: 'sdk', taskId: 'live-1', label: 'Build', state: 'running', observedAt: '2025-06-01T11:59:00.000Z', heartbeatAt: '2025-06-01T11:59:50.000Z' },
    { source: 'grok-bot', taskId: 'bot-1', label: 'CI', state: 'queued', observedAt: '2025-06-01T11:50:00.000Z' },
  ], true));
});
assert.strictEqual(sectionNode.innerHTML, htmlPreserved);
assert.strictEqual(sectionNode.dataset.renderFingerprint, fpPreserved);
assert(fpPreserved.includes(':true'));