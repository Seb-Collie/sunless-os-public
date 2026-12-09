'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const FIXTURE_NOW = 1_700_000_000_000;

function freshAt(offsetMs) {
  return new Date(FIXTURE_NOW + offsetMs).toISOString();
}

const FIXTURE_AGENTS = [
  { name: 'Saint', role: 'Builder', hub: 1 },
  { name: 'Serpent', role: 'Researcher', hub: 2 },
  { name: 'Nightmare', role: 'Strategist', hub: 5 },
  { name: 'Fiend', role: 'Engineer', hub: 4 },
  { name: 'Mimic', role: 'Archivist', hub: 3 },
  { name: 'Wisp', role: 'Scout', hub: 2 },
  { name: 'Sunless', role: 'Orchestrator', hub: 0 },
];

function loadInternals(options) {
  options = options || {};
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'intelligence-core.js'),
    'utf8'
  );
  class PureFixtureClock extends Date { static now(){ return FIXTURE_NOW; } }
  const sandbox = { window: {}, globalThis: {}, Date: PureFixtureClock };
  sandbox.window = sandbox.globalThis;
  sandbox.globalThis.SunlessUI = {
    getAgents: () => (options.agents ? options.agents.map((a) => ({ ...a })) : FIXTURE_AGENTS.map((a) => ({ ...a }))),
  };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  return { internals: sandbox.globalThis.SunlessIntelligenceCore._internals, sandbox };
}

function createDom(options) {
  options = options || {};
  const listeners = new Map();
  const el = {
    className: '',
    innerHTML: '',
    appendChild(child) {
      this._child = child;
      child.parentNode = this;
    },
    querySelector(sel) {
      return this._child && this._child.querySelector
        ? this._child.querySelector(sel)
        : null;
    },
    querySelectorAll() {
      return [];
    },
    removeChild(child) { if(this._child===child) child.parentNode=null; },
    _child: null,
  };

  function stubButton(html) {
    const m = html.match(/data-event-key="([^"]*)"/);
    const agent = html.match(/data-agent-key="([^"]*)"/);
    const cls = html.includes('sl-core-history-item')
      ? 'sl-core-history-item'
      : html.includes('sl-core-attention-btn')
        ? 'sl-core-attention-btn'
        : '';
    const btn = {
      className: cls,
      innerHTML: html,
      parentNode: null,
      classList: {
        _c: new Set(cls ? [cls] : []),
        add(c) {
          this._c.add(c);
        },
        remove(c) {
          this._c.delete(c);
        },
        contains(c) {
          return this._c.has(c);
        },
      },
      getAttribute(name) {
        if (name === 'data-event-key') return m ? m[1] : null;
        if (name === 'data-agent-key') return agent ? agent[1] : null;
        return null;
      },
      addEventListener(type, fn) {
        if (type === 'click') this._click = fn;
      },
      click() {
        if (this._click) this._click();
      },
      focus() {
        this._focused = true;
        window._activeElement = this;
      },
      contains() {
        return false;
      },
    };
    return btn;
  }

  function indexNodes(root) {
    root._agentButtons = [];
    root._historyButtons = [];
    root._detailPanel = null;
    const html = root.innerHTML || '';
    const buttonChunks = html.match(/<button[^>]*>[\s\S]*?<\/button>/g) || [];
    for (const chunk of buttonChunks) {
      const btn = stubButton(chunk);
      btn.parentNode = root;
      if (chunk.includes('sl-core-agent-btn')) root._agentButtons.push(btn);
      if (chunk.includes('sl-core-history-item')) root._historyButtons.push(btn);
      if (chunk.includes('sl-core-attention-btn')) root._attentionButton = btn;
    }
    if (html.includes('sl-core-detail-panel')) {
      root._detailPanel = { focus() { this._focused = true; }, contains: () => true };
    }
  }

  function makeElement(tag) {
    const node = {
      tagName: tag.toUpperCase(),
      className: '',
      innerHTML: '',
      parentNode: null,
      children: [],
      ownerDocument: { activeElement: null },
      classList: {
        _c: new Set(),
        add(c) {
          this._c.add(c);
        },
        remove(c) {
          this._c.delete(c);
        },
        contains(c) {
          return this._c.has(c);
        },
      },
      appendChild(c) {
        this.children.push(c);
        c.parentNode = this;
      },
      set innerHTML(val) {
        this._html = val;
        indexNodes(this);
      },
      get innerHTML() {
        return this._html || '';
      },
      contains(el) {
        if (el === this) return true;
        if (this._agentButtons?.includes(el)) return true;
        if (this._historyButtons?.includes(el)) return true;
        if (this._attentionButton === el) return true;
        return this.children.includes(el);
      },
      querySelector(sel) {
        if (sel === '.sl-core-graph-wrap') {
          return { classList: this.classList };
        }
        if (sel === '.sl-core-detail-panel') return this._detailPanel;
        if (sel === '.sl-core-attention-btn') return this._attentionButton || null;
        if (sel === '.sl-core-agent-btn' && this._agentButtons?.[0]) return this._agentButtons[0];
        if (sel === '.sl-core-history-item' && this._historyButtons?.[0]) return this._historyButtons[0];
        return null;
      },
      querySelectorAll(sel) {
        if (sel === '.sl-core-agent-btn') return this._agentButtons || [];
        if (sel === '.sl-core-history-item') return this._historyButtons || [];
        return [];
      },
      addEventListener() {},
      focus() {},
    };
    if (tag === 'div') return node;
    return node;
  }

  const document = {
    createElement(tag) {
      const node = makeElement(tag);
      node.ownerDocument = document;
      return node;
    },
    get activeElement() {
      return window._activeElement || null;
    },
  };

  const reduced = !!options.prefersReducedMotion;
  const window = {
    _activeElement: null,
    document,
    matchMedia(query) {
      return {
        matches:
          reduced && String(query).includes('prefers-reduced-motion'),
      };
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type) || [];
      const i = arr.indexOf(fn);
      if (i >= 0) arr.splice(i, 1);
    },
    dispatchCoreState(detail, { ledger = true } = {}) {
      this.SunlessCoreEvents.current = detail;
      const arr = listeners.get('sunless:core-state') || [];
      arr.forEach((fn) => fn({ detail }));
      if (ledger) (listeners.get('sunless:state') || []).forEach((fn) => fn({ detail }));
    },
    SunlessCoreEvents: { current: null },
  };

  return { window, el };
}

function loadMount(window) {
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'intelligence-core.js'),
    'utf8'
  );
  class ClockDate extends Date { static now() { return FIXTURE_NOW; } }
  if (!window.SunlessUI) {
    window.SunlessUI = {
      getAgents: () => FIXTURE_AGENTS.map((a) => ({ ...a })),
    };
  }
  const sandbox = { window, globalThis: window, document: window.document, Date: ClockDate, setTimeout, clearTimeout };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  if (window.SunlessCoreEvents.current) window.dispatchCoreState(window.SunlessCoreEvents.current);
  return window.SunlessIntelligenceCore;
}

function delegationRow(toRole, at, opaque = 'abc12') {
  return {
    classification: 'recorded-delegation',
    fromRole: 'orchestrator',
    toRole,
    opaque,
    at,
  };
}

test('normalizeCoreState maps connection actionable and omits unknown event fields', () => {
  const { internals: { normalizeCoreState } } = loadInternals();
  const out = normalizeCoreState({
    connection: 'recent',
    agents: [{ key: 'sunless', name: 'Sunless', state: 'ready' }],
    counts: {},
    events: [
      {
        key: 'opaque-only',
        type: 'delegated',
        label: 'Work delegated',
        agent: 'sunless',
        at: '2025-01-01',
        actionable: true,
        recordId: 'must-not-appear',
      },
    ],
  });
  assert.equal(out.events[0].actionable, true);
  assert.equal(out.events[0].recordId, undefined);
});

test('normalizeCoreState retains delegations on recent bridge only', () => {
  const { internals: { normalizeCoreState } } = loadInternals();
  const at = freshAt(-2000);
  const recent = normalizeCoreState({
    connection: 'recent',
    agents: [],
    events: [],
    delegations: [
      delegationRow('shadow-1', at),
      delegationRow('shadow-6', at),
      { classification: 'recorded-delegation', fromRole: 'orchestrator', toRole: 'shadow-0', opaque: '!!!', at },
    ],
  });
  assert.equal(recent.delegations.length, 1);
  assert.equal(recent.delegations[0].toRole, 'shadow-1');
  const saved = normalizeCoreState({
    connection: 'saved',
    agents: [],
    events: [],
    delegations: [delegationRow('shadow-0', at)],
  });
  assert.equal(saved.delegations.length, 0);
});

test('resolveLocalShadowName maps fixed shadow slots via getAgents', () => {
  const { internals: { resolveLocalShadowName, pickLatestDelegation } } = loadInternals();
  assert.equal(resolveLocalShadowName('shadow-0'), 'Saint');
  assert.equal(resolveLocalShadowName('shadow-5'), 'Wisp');
  assert.equal(resolveLocalShadowName('shadow-6'), null);
  assert.equal(resolveLocalShadowName('room-shadow-1'), null);
  const latest = pickLatestDelegation([
    delegationRow('shadow-2', freshAt(-5000)),
    delegationRow('shadow-1', freshAt(-1000)),
  ]);
  assert.equal(latest.toRole, 'shadow-1');
  assert.equal(resolveLocalShadowName(latest.toRole), 'Serpent');
});

test('planAssignmentPulse mirrors live bridge rules without generic event coupling', () => {
  const { internals: { planAssignmentPulse } } = loadInternals();
  const seen = new Set();
  const row = delegationRow('shadow-3', freshAt(-400));
  const freshPlan = planAssignmentPulse({
    connection: 'recent',
    priorConnection: 'recent',
    historicalLoaded: true,
    delegations: [row],
    seenDelegationKeys: seen,
    nowMs: FIXTURE_NOW,
  });
  assert.equal(freshPlan.pulse, true);
  assert.equal(freshPlan.pulseToRole, 'shadow-3');
  seen.add([row.at, row.fromRole, row.toRole, row.opaque].join('~'));
  assert.equal(
    planAssignmentPulse({
      connection: 'recent',
      priorConnection: 'recent',
      historicalLoaded: true,
      delegations: [row],
      seenDelegationKeys: seen,
      nowMs: FIXTURE_NOW,
    }).pulse,
    false
  );
  assert.equal(
    planAssignmentPulse({
      connection: 'saved',
      priorConnection: 'recent',
      historicalLoaded: true,
      delegations: [row],
      seenDelegationKeys: new Set(),
      nowMs: FIXTURE_NOW,
    }).clearSignal,
    true
  );
});

test('normalizeCoreState maps connection and filters events', () => {
  const { internals: { normalizeCoreState } } = loadInternals();
  const out = normalizeCoreState({
    connection: 'recent',
    agents: [{ key: 'sunless', name: 'Sunless', state: 'ready' }],
    counts: { observedProviders: 2, reportedTasks: 1, attention: 0 },
    events: [{ key: 'a', type: 't', label: 'L', agent: 'sunless', at: '2025-01-01' }],
  });
  assert.equal(out.connection, 'recent');
  assert.equal(out.agents.length, 1);
  assert.equal(out.counts.observedProviders, 2);
  assert.equal(out.events.length, 1);
});

test('invalid connection becomes unavailable', () => {
  const { internals: { normalizeCoreState } } = loadInternals();
  const out = normalizeCoreState({ connection: 'bogus', agents: [], events: [] });
  assert.equal(out.connection, 'unavailable');
});

test('stateLabel omits non-enumerated states', () => {
  const { internals: { stateLabel } } = loadInternals();
  assert.equal(stateLabel('ready'), 'ready');
  assert.equal(stateLabel('bogus'), null);
});

test('isPulseEligibleEvent rejects unknown type agent stale and future', () => {
  const { internals: { isPulseEligibleEvent } } = loadInternals();
  const now = FIXTURE_NOW;
  const ok = {
    key: '1',
    type: 'completed',
    agent: 'sunless',
    at: freshAt(-1000),
  };
  assert.equal(isPulseEligibleEvent(ok, now), true);
  assert.equal(isPulseEligibleEvent({ ...ok, type: 'queued' }, now), false);
  assert.equal(isPulseEligibleEvent({ ...ok, type: 'blocked' }, now), false);
  assert.equal(isPulseEligibleEvent({ ...ok, agent: 'unknown-bot' }, now), false);
  assert.equal(isPulseEligibleEvent({ ...ok, at: freshAt(-11000) }, now), false);
  assert.equal(isPulseEligibleEvent({ ...ok, at: freshAt(60000) }, now), false);
  assert.equal(isPulseEligibleEvent({ ...ok, at: 'not-a-date' }, now), false);
});

test('planEventPulse deterministic fixtures', () => {
  const { internals: { planEventPulse } } = loadInternals();
  const seen = new Set();
  const baseEv = {
    key: 'e-live',
    type: 'started',
    agent: 'dot',
    at: freshAt(-500),
  };

  assert.equal(
    planEventPulse({
      connection: 'saved',
      priorConnection: 'recent',
      historicalLoaded: true,
      events: [baseEv],
      seenEventKeys: seen,
      nowMs: FIXTURE_NOW,
    }).pulse,
    false
  );

  assert.equal(
    planEventPulse({
      connection: 'recent',
      priorConnection: null,
      historicalLoaded: false,
      events: [baseEv],
      seenEventKeys: seen,
      nowMs: FIXTURE_NOW,
    }).pulse,
    false
  );

  assert.equal(
    planEventPulse({
      connection: 'recent',
      priorConnection: 'unavailable',
      historicalLoaded: true,
      events: [baseEv],
      seenEventKeys: seen,
      nowMs: FIXTURE_NOW,
    }).seedLiveWithoutPulse,
    true
  );
  assert.equal(
    planEventPulse({
      connection: 'recent',
      priorConnection: 'unavailable',
      historicalLoaded: true,
      events: [baseEv],
      seenEventKeys: seen,
      nowMs: FIXTURE_NOW,
    }).pulse,
    false
  );

  const pulsePlan = planEventPulse({
    connection: 'recent',
    priorConnection: 'recent',
    historicalLoaded: true,
    events: [baseEv],
    seenEventKeys: seen,
    nowMs: FIXTURE_NOW,
  });
  assert.equal(pulsePlan.pulse, true);
  assert.equal(pulsePlan.pulseEventKey, 'e-live');

  seen.add('e-live');
  assert.equal(
    planEventPulse({
      connection: 'recent',
      priorConnection: 'recent',
      historicalLoaded: true,
      events: [baseEv],
      seenEventKeys: seen,
      nowMs: FIXTURE_NOW,
    }).pulse,
    false
  );
});

test('rememberSeenKey caps at SEEN_KEY_CAP', () => {
  const { internals: { rememberSeenKey, SEEN_KEY_CAP } } = loadInternals();
  const ms = { seenEventKeys: new Set(), seenEventKeysOrder: [] };
  for (let i = 0; i < SEEN_KEY_CAP + 4; i++) {
    rememberSeenKey(ms, 'k' + i);
  }
  assert.equal(ms.seenEventKeys.size, SEEN_KEY_CAP);
  assert.ok(!ms.seenEventKeys.has('k0'));
  assert.ok(ms.seenEventKeys.has('k' + (SEEN_KEY_CAP + 3)));
});

test('mount reads SunlessCoreEvents.current without signal', () => {
  const { window, el } = createDom();
  window.SunlessCoreEvents.current = {
    connection: 'saved',
    agents: [{ key: 'dot', name: 'Dot', state: 'observed' }],
    counts: {},
    events: [{ key: 'e1', type: 'completed', label: 'Init', agent: 'dot', at: '2025-06-01' }],
  };
  const SunlessIntelligenceCore = loadMount(window);
  const handle = SunlessIntelligenceCore.mount(el);
  assert.ok(el._child.innerHTML.includes('Saved snapshot'));
  assert.ok(el._child.innerHTML.includes('Dot'));
  assert.ok(!el._child.innerHTML.includes('sl-core-agent-state'));
  assert.ok(!el._child.innerHTML.includes('>observed<'));
  assert.ok(!el._child.innerHTML.includes('sl-core-signal-active'));
  handle.unmount();
});

test('novel completed event under recent live signals once; reconnect does not', () => {
  const { window, el } = createDom();
  const t0 = freshAt(-2000);
  const t1 = freshAt(-1500);
  window.SunlessCoreEvents.current = {
    connection: 'recent',
    agents: [{ key: 'sunless', name: 'Sunless', state: 'ready' }],
    counts: {},
    events: [{ key: 'e1', type: 'completed', label: 'First', agent: 'sunless', at: t0 }],
  };
  const SunlessIntelligenceCore = loadMount(window);
  const handle = SunlessIntelligenceCore.mount(el);
  assert.ok(el._child.innerHTML.includes('Bridge connected'));
  assert.ok(!el._child.innerHTML.includes('sl-core-signal-active'));

  window.dispatchCoreState({
    connection: 'unavailable',
    agents: [],
    counts: {},
    events: [],
  });
  window.dispatchCoreState({
    connection: 'recent',
    agents: [{ key: 'sunless', name: 'Sunless', state: 'ready' }],
    counts: {},
    events: [
      { key: 'e1', type: 'completed', label: 'First', agent: 'sunless', at: t0 },
      { key: 'e2', type: 'failed', label: 'During outage', agent: 'sunless', at: t1 },
    ],
  });
  assert.ok(!el._child.innerHTML.includes('sl-core-signal-active'));

  window.dispatchCoreState({
    connection: 'recent',
    agents: [{ key: 'sunless', name: 'Sunless', state: 'ready' }],
    counts: {},
    events: [
      { key: 'e1', type: 'completed', label: 'First', agent: 'sunless', at: t0 },
      { key: 'e2', type: 'failed', label: 'During outage', agent: 'sunless', at: t1 },
      {
        key: 'e3',
        type: 'delegated',
        label: 'Third',
        agent: 'sunless',
        at: freshAt(0),
      },
    ],
  });
  assert.ok(el._child.innerHTML.includes('sl-core-signal-active'));
  handle.unmount();
});

test('queued event never triggers pulse on live stream', () => {
  const { window, el } = createDom();
  window.SunlessCoreEvents.current = {
    connection: 'recent',
    agents: [{ key: 'sunless', name: 'Sunless', state: 'ready' }],
    counts: {},
    events: [],
  };
  const SunlessIntelligenceCore = loadMount(window);
  SunlessIntelligenceCore.mount(el);

  window.dispatchCoreState({
    connection: 'recent',
    agents: [{ key: 'sunless', name: 'Sunless', state: 'ready' }],
    counts: {},
    events: [
      {
        key: 'q1',
        type: 'queued',
        label: 'Waiting',
        agent: 'sunless',
        at: freshAt(0),
      },
    ],
  });
  assert.ok(!el._child.innerHTML.includes('sl-core-signal-active'));
});

test('prefers-reduced-motion suppresses pulse', () => {
  const { window, el } = createDom({ prefersReducedMotion: true });
  window.SunlessCoreEvents.current = {
    connection: 'recent',
    agents: [{ key: 'dot', name: 'Dot', state: 'ready' }],
    counts: {},
    events: [],
  };
  const SunlessIntelligenceCore = loadMount(window);
  SunlessIntelligenceCore.mount(el);

  window.dispatchCoreState({
    connection: 'recent',
    agents: [{ key: 'dot', name: 'Dot', state: 'ready' }],
    counts: {},
    events: [
      {
        key: 'n1',
        type: 'complete',
        label: 'Done',
        agent: 'dot',
        at: freshAt(0),
      },
    ],
  });
  assert.ok(!el._child.innerHTML.includes('sl-core-signal-active'));
});

test('loss of recent clears active pulse class on render', () => {
  const { window, el } = createDom();
  window.SunlessCoreEvents.current = {
    connection: 'recent',
    agents: [{ key: 'grok-build', name: 'Build', state: 'ready' }],
    counts: {},
    events: [],
  };
  const SunlessIntelligenceCore = loadMount(window);
  SunlessIntelligenceCore.mount(el);

  window.dispatchCoreState({
    connection: 'recent',
    agents: [{ key: 'grok-build', name: 'Build', state: 'ready' }],
    counts: {},
    events: [
      {
        key: 'x1',
        type: 'started',
        label: 'Run',
        agent: 'grok-build',
        at: freshAt(0),
      },
    ],
  });
  assert.ok(el._child.innerHTML.includes('sl-core-signal-active'));

  window.dispatchCoreState({
    connection: 'saved',
    agents: [{ key: 'grok-build', name: 'Build', state: 'ready' }],
    counts: {},
    events: [
      {
        key: 'x1',
        type: 'started',
        label: 'Run',
        agent: 'grok-build',
        at: freshAt(0),
      },
    ],
  });
  assert.ok(!el._child.innerHTML.includes('sl-core-signal-active'));
});

test('null initial state shows no-data copy and persistent graph', () => {
  const { window, el } = createDom();
  const SunlessIntelligenceCore = loadMount(window);
  const handle = SunlessIntelligenceCore.mount(el);
  assert.ok(el._child.innerHTML.includes('No bridge data'));
  assert.ok(el._child.innerHTML.includes('Waiting for bridge connection or saved snapshot'));
  assert.ok(el._child.innerHTML.includes('sl-core-eclipse'));
  assert.ok(el._child.innerHTML.includes('sl-core-stage-face--front'));
  assert.ok(!el._child.innerHTML.includes('sl-core-contour'));
  handle.unmount();
});

test('actionable history uses opaque event keys and never raw record ids in DOM', () => {
  const core = require('../core-events.js');
  const health = {
    bridgeReady: true,
    ledgerStatus: 'ready',
    lastReceiptAt: FIXTURE_NOW - 100,
    disconnected: false,
  };
  const state = {
    tasks: [{ id: 'secret-record-id-42', source: 'sunless-runtime' }],
    requests: [],
    events: [{ taskId: 'secret-record-id-42', kind: 'delegated', at: freshAt(-800) }],
  };
  const snap = core.computeCoreState({ health, state }, FIXTURE_NOW);
  const { window, el } = createDom();
  let openKey = null;
  window.SunlessCoreEvents = {
    current: snap,
    openRecordForEvent(_win, key) {
      openKey = key;
      return false;
    },
  };
  const SunlessIntelligenceCore = loadMount(window);
  const handle = SunlessIntelligenceCore.mount(el);
  const root = el._child;
  const sunlessBtn = root._agentButtons.find((b) => b.getAttribute('data-agent-key') === 'sunless');
  assert.ok(sunlessBtn);
  sunlessBtn.click();
  assert.ok(root.innerHTML.includes('sl-core-history-item'));
  assert.ok(root.innerHTML.includes('data-event-key'));
  assert.ok(!root.innerHTML.includes('secret-record-id-42'));
  const hist = root._historyButtons[0];
  assert.ok(hist);
  hist.click();
  assert.equal(openKey, snap.events[0].key);
  handle.unmount();
});

test('history open path does not call bridge or synthesize activity', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'intelligence-core.js'),
    'utf8'
  );
  const openBlock = src.slice(src.indexOf('function openEventRecord'), src.indexOf('function bindUI'));
  assert.ok(openBlock.includes('openRecordForEvent'));
  assert.ok(!openBlock.includes('SunlessBridge'));
  assert.ok(!openBlock.includes('dispatchEvent'));
  const renderBlock = src.slice(src.indexOf('function renderDetail'), src.indexOf('function renderRoot'));
  assert.ok(renderBlock.includes('data-event-key'));
  assert.ok(!renderBlock.includes('data-record'));
});

test('bindUI only re-renders locally (no core-state traffic)', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'intelligence-core.js'),
    'utf8'
  );
  const bindBlock = src.slice(src.indexOf('function bindUI'), src.indexOf('function mount'));
  assert.ok(!bindBlock.includes('dispatchEvent'));
  assert.ok(!bindBlock.includes("addEventListener('sunless:core-state'"));
});

test('CSS defines core custom properties', () => {
  const css = fs.readFileSync(
    path.join(__dirname, '..', 'intelligence-core.css'),
    'utf8'
  );
  assert.match(css, /--sl-core-bg/);
  assert.match(css, /--sl-core-accent/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /\.sl-core-stage-bevel/);
  assert.match(css, /\.sl-core-monolith-inlay/);
  assert.match(css, /\.sl-core-stage-face/);
  assert.match(css, /\.sl-core-monolith-face/);
  assert.match(css, /\.sl-core-recorded-assignment/);
});

test('recent delegations render recorded assignment without provider aliases', () => {
  const { window, el } = createDom();
  const at = freshAt(-3000);
  window.SunlessCoreEvents.current = {
    connection: 'recent',
    agents: [{ key: 'sunless', name: 'Sunless', state: 'ready' }],
    counts: {},
    events: [],
    delegations: [delegationRow('shadow-0', at)],
  };
  const SunlessIntelligenceCore = loadMount(window);
  SunlessIntelligenceCore.mount(el);
  assert.ok(el._child.innerHTML.includes('Recorded assignment'));
  assert.ok(el._child.innerHTML.includes('Sunless'));
  assert.ok(el._child.innerHTML.includes('Saint'));
  assert.ok(el._child.innerHTML.includes('not message delivery'));
  assert.ok(!el._child.innerHTML.includes('shadow-0'));
});

test('fresh assignment alone is recorded without an active lightning bolt', () => {
  const { window, el } = createDom();
  window.SunlessCoreEvents.current = {
    connection: 'recent',
    agents: [{ key: 'sunless', name: 'Sunless', state: 'ready' }],
    counts: {},
    events: [],
    delegations: [],
  };
  const SunlessIntelligenceCore = loadMount(window);
  SunlessIntelligenceCore.mount(el);

  window.dispatchCoreState({
    connection: 'recent',
    agents: [{ key: 'sunless', name: 'Sunless', state: 'ready' }],
    counts: {},
    events: [
      {
        key: 'deleg-event',
        type: 'delegated',
        label: 'Work delegated',
        agent: 'sunless',
        at: freshAt(0),
      },
    ],
    delegations: [delegationRow('shadow-2', freshAt(0), 'z9')],
  });
  const html = el._child.innerHTML;
  assert.ok(!html.includes('sl-core-active-bolt'));
  assert.ok(html.includes('sl-core-local-shadow'));
  assert.ok(!html.includes('sl-core-assignment-route--signal'));
  assert.ok(!html.includes('sl-core-signal-active'));
  assert.ok(html.includes('Nightmare'));
});

test('bridge loss clears assignment signal styling', () => {
  const { window, el } = createDom();
  window.SunlessCoreEvents.current = {
    connection: 'recent',
    agents: [{ key: 'sunless', name: 'Sunless', state: 'ready' }],
    counts: {},
    events: [],
    delegations: [delegationRow('shadow-1', freshAt(-1000))],
  };
  const SunlessIntelligenceCore = loadMount(window);
  SunlessIntelligenceCore.mount(el);

  window.dispatchCoreState({
    connection: 'recent',
    agents: [{ key: 'sunless', name: 'Sunless', state: 'ready' }],
    counts: {},
    events: [],
    delegations: [
      delegationRow('shadow-1', freshAt(-1000)),
      delegationRow('shadow-4', freshAt(0), 'n1'),
    ],
  });
  assert.ok(!el._child.innerHTML.includes('sl-core-active-bolt'));
  assert.ok(!el._child.innerHTML.includes('sl-core-assignment-route--signal'));

  window.dispatchCoreState({
    connection: 'unavailable',
    agents: [],
    counts: {},
    events: [],
    delegations: [],
  });
  assert.ok(!el._child.innerHTML.includes('Recorded assignment'));
  assert.ok(!el._child.innerHTML.includes('sl-core-assignment-route--signal'));
  assert.ok(el._child.innerHTML.includes('sl-core-local-shadow-point'));
  assert.ok(!el._child.innerHTML.includes('sl-core-assignment-lightning--signal'));
});

test('six configured shadows stay 60 degrees apart over a full continuous orbit', () => {
  const { internals: { localShadowGraphPosition, shadowOrbitPoint } } = loadInternals();
  assert.equal(localShadowGraphPosition('shadow-7'), null);
  assert.equal(localShadowGraphPosition('shadow-0').idx, 0);
  assert.equal(localShadowGraphPosition('shadow-5').idx, 5);
  for (const t of [0, 4100, 15900, 27000]) {
    const angle = (i, ms) => localShadowGraphPosition('shadow-' + i, ms).angle;
    for (let i = 1; i < 6; i++) assert.ok(Math.abs(angle(i,t) - angle(i-1,t) - Math.PI/3) < 1e-9);
    assert.deepEqual(shadowOrbitPoint(50,50,'shadow-0',t), shadowOrbitPoint(50,50,'shadow-0',t+28500));
  }
  assert.notDeepEqual(shadowOrbitPoint(50,50,'shadow-0',0), shadowOrbitPoint(50,50,'shadow-0',1500));
});

test('Dot and Grok gently shift only vertically, never around the tower', () => {
  const { internals: { hoverTransform } } = loadInternals();
  for (const key of ['dot','grok-build']) {
    assert.match(hoverTransform(0,key), /^translate\(0 -[\d.]+\)$/);
    assert.notEqual(hoverTransform(0,key), hoverTransform(1075,key));
  }
});

test('graph shows subdued local-shadow point for recent recorded assignment', () => {
  const { window, el } = createDom();
  const at = freshAt(-2000);
  window.SunlessCoreEvents.current = {
    connection: 'recent',
    agents: [{ key: 'sunless', name: 'Sunless', state: 'ready' }],
    counts: {},
    events: [],
    delegations: [delegationRow('shadow-0', at)],
  };
  const SunlessIntelligenceCore = loadMount(window);
  SunlessIntelligenceCore.mount(el);
  const html = el._child.innerHTML;
  assert.ok(html.includes('sl-core-local-shadow-point'));
  assert.match(html, /Saint · Sunless local slot/);
  assert.ok(html.includes('Saint'));
  assert.ok(!html.includes('shadow-0'));
  assert.ok(!html.includes('sl-core-assignment-lightning'));
  assert.ok(!html.includes('sl-core-assignment-lightning--signal'));
});

test('recent positive attention count renders actionable button that routes via core events', () => {
  const { window, el } = createDom();
  let routed = false;
  window.SunlessCoreEvents = {
    current: null,
    openAttentionView() {
      routed = true;
      return true;
    },
  };
  window.SunlessCoreEvents.current = {
    connection: 'recent',
    agents: [{ key: 'sunless', name: 'Sunless', state: 'ready' }],
    counts: { observedProviders: 0, reportedTasks: 1, attention: 2 },
    events: [],
    delegations: [],
  };
  const SunlessIntelligenceCore = loadMount(window);
  SunlessIntelligenceCore.mount(el);
  const html = el._child.innerHTML;
  assert.ok(html.includes('sl-core-attention-btn'));
  assert.ok(html.includes('Needs attention'));
  assert.ok(!html.match(/<dd>2<\/dd>/));
  window._activeElement = el._child._attentionButton;
  el._child._attentionButton.click();
  assert.equal(routed, true);
});

test('zero attention stays plain count without button on recent bridge', () => {
  const { window, el } = createDom();
  window.SunlessCoreEvents = { current: null };
  window.SunlessCoreEvents.current = {
    connection: 'recent',
    agents: [{ key: 'sunless', name: 'Sunless', state: 'ready' }],
    counts: { observedProviders: 0, reportedTasks: 0, attention: 0 },
    events: [],
  };
  const SunlessIntelligenceCore = loadMount(window);
  SunlessIntelligenceCore.mount(el);
  const html = el._child.innerHTML;
  assert.ok(html.includes('<dt>Attention</dt><dd>0</dd>'));
  assert.ok(!html.includes('sl-core-attention-btn'));
});

test('saved connection masks stale counts and cached provider status', () => {
  const { window, el } = createDom();
  window.SunlessCoreEvents.current = {
    connection: 'saved',
    agents: [
      { key: 'dot', name: 'Dot', state: 'observed', detail: 'SDK heartbeat active' },
      { key: 'sunless', name: 'Sunless', state: 'ready' },
    ],
    counts: { observedProviders: 0, reportedTasks: 3, attention: 1 },
    events: [
      {
        key: 'h1',
        type: 'completed',
        label: 'Saved task',
        agent: 'dot',
        at: freshAt(-60000),
      },
    ],
  };
  const SunlessIntelligenceCore = loadMount(window);
  SunlessIntelligenceCore.mount(el);
  const html = el._child.innerHTML;
  assert.ok(html.includes('Saved snapshot'));
  assert.ok(html.includes('cannot confirm current activity'));
  assert.ok(!html.includes('sl-core-counts'));
  assert.ok(!html.includes('SDK heartbeat'));
  assert.ok(!html.includes('Reported work'));
  assert.ok(!html.includes('sl-core-agent-state'));
  assert.ok(!html.includes('>observed<'));
  assert.ok(!html.includes('sl-core-status-list'));

  const dotBtn = el._child._agentButtons.find((b) => b.getAttribute('data-agent-key') === 'dot');
  assert.ok(dotBtn);
  dotBtn.click();
  assert.ok(el._child.innerHTML.includes('Saved task'));
  assert.ok(el._child.innerHTML.includes('sl-core-history'));
  assert.ok(!el._child.innerHTML.includes('SDK heartbeat active'));
});

test('saved graph node intensity does not reflect cached agent state', () => {
  const { window, el } = createDom();
  window.SunlessCoreEvents.current = {
    connection: 'saved',
    agents: [{ key: 'dot', name: 'Dot', state: 'observed' }],
  };
  const SunlessIntelligenceCore = loadMount(window);
  const handle = SunlessIntelligenceCore.mount(el);
  const dotGraph = () => el._child.innerHTML.match(/<g data-agent-key="dot"><g class="sl-core-hub-material" opacity="[^"]+">/)[0];
  const saved = dotGraph();
  window.dispatchCoreState({
    connection: 'saved',
    agents: [{ key: 'dot', name: 'Dot', state: 'unknown' }],
  });
  assert.equal(dotGraph(), saved);
  window.dispatchCoreState({
    connection: 'recent',
    agents: [{ key: 'dot', name: 'Dot', state: 'unknown' }],
  });
  assert.notEqual(dotGraph(), saved);
  handle.unmount();
});

test('grok-build observed shows last SDK heartbeat datetime on recent bridge only', () => {
  const { window, el } = createDom();
  const hbAt = freshAt(-1200);
  const { internals: { normalizeAgentSdkHeartbeat, renderSdkHeartbeatStatus } } = loadInternals();
  assert.equal(
    normalizeAgentSdkHeartbeat(
      { key: 'grok-build', state: 'observed', sdkHeartbeat: { kind: 'sdk-heartbeat', at: hbAt } },
      'recent',
      FIXTURE_NOW
    ).at,
    hbAt
  );
  assert.equal(
    normalizeAgentSdkHeartbeat(
      { key: 'grok-build', state: 'observed', sdkHeartbeat: { kind: 'sdk-heartbeat', at: freshAt(-46000) } },
      'recent',
      FIXTURE_NOW
    ),
    null
  );
  assert.equal(
    normalizeAgentSdkHeartbeat(
      { key: 'dot', state: 'observed', sdkHeartbeat: { kind: 'sdk-heartbeat', at: hbAt } },
      'recent',
      FIXTURE_NOW
    ),
    null
  );
  const line = renderSdkHeartbeatStatus(
    { key: 'grok-build', state: 'observed', sdkHeartbeat: { kind: 'sdk-heartbeat', at: freshAt(5000) } },
    'recent',
    FIXTURE_NOW
  );
  assert.equal(line, '');

  window.SunlessCoreEvents.current = {
    connection: 'recent',
    agents: [
      {
        key: 'grok-build',
        name: 'Grok Build',
        state: 'observed',
        sdkHeartbeat: { kind: 'sdk-heartbeat', at: hbAt },
      },
    ],
    counts: { observedProviders: 1, reportedTasks: 0, attention: 0 },
    events: [],
  };
  const SunlessIntelligenceCore = loadMount(window);
  SunlessIntelligenceCore.mount(el);
  const grokBtn = el._child._agentButtons.find((b) => b.getAttribute('data-agent-key') === 'grok-build');
  grokBtn.click();
  const html = el._child.innerHTML;
  assert.ok(html.includes('Last SDK heartbeat'));
  assert.ok(html.includes('datetime="' + hbAt + '"'));
  assert.ok(!html.includes('fixture-sdk'));
});

test('saved and disconnected paths hide current SDK heartbeat evidence', () => {
  const { window, el } = createDom();
  const hbAt = freshAt(-500);
  window.SunlessCoreEvents.current = {
    connection: 'saved',
    agents: [
      {
        key: 'grok-build',
        name: 'Grok Build',
        state: 'observed',
        sdkHeartbeat: { kind: 'sdk-heartbeat', at: hbAt },
      },
    ],
    counts: {},
    events: [],
  };
  const SunlessIntelligenceCore = loadMount(window);
  SunlessIntelligenceCore.mount(el);
  el._child._agentButtons.find((b) => b.getAttribute('data-agent-key') === 'grok-build').click();
  assert.ok(!el._child.innerHTML.includes('Last SDK heartbeat'));
  assert.ok(!el._child.innerHTML.includes('sl-core-status-list'));

  window.dispatchCoreState({
    connection: 'recent',
    agents: [
      {
        key: 'grok-build',
        name: 'Grok Build',
        state: 'observed',
        sdkHeartbeat: { kind: 'sdk-heartbeat', at: hbAt },
      },
    ],
    counts: { observedProviders: 1, reportedTasks: 0, attention: 0 },
    events: [],
  });
  assert.ok(el._child.innerHTML.includes('Last SDK heartbeat'));
});

test('reconnect to recent restores live count summary and agent state chips', () => {
  const { window, el } = createDom();
  window.SunlessCoreEvents.current = {
    connection: 'saved',
    agents: [{ key: 'dot', name: 'Dot', state: 'observed' }],
    counts: { observedProviders: 0, reportedTasks: 0, attention: 0 },
    events: [],
  };
  const SunlessIntelligenceCore = loadMount(window);
  SunlessIntelligenceCore.mount(el);
  assert.ok(!el._child.innerHTML.includes('sl-core-counts'));

  window.dispatchCoreState({
    connection: 'recent',
    agents: [{ key: 'dot', name: 'Dot', state: 'observed' }],
    counts: { observedProviders: 2, reportedTasks: 1, attention: 0 },
    events: [],
  });
  const html = el._child.innerHTML;
  assert.ok(html.includes('Bridge connected'));
  assert.ok(html.includes('sl-core-counts'));
  assert.ok(html.includes('SDK heartbeat'));
  assert.ok(html.includes('sl-core-agent-state'));
  assert.ok(!html.includes('cannot confirm current activity'));
});

test('saved connection keeps configured shadow geometry but hides the recorded assignment', () => {
  const { window, el } = createDom();
  const at = freshAt(-1000);
  window.SunlessCoreEvents.current = {
    connection: 'saved',
    agents: [{ key: 'sunless', name: 'Sunless', state: 'ready' }],
    counts: {},
    events: [],
    delegations: [delegationRow('shadow-1', at)],
  };
  const SunlessIntelligenceCore = loadMount(window);
  SunlessIntelligenceCore.mount(el);
  assert.ok(el._child.innerHTML.includes('sl-core-local-shadow-point'));
  assert.ok(!el._child.innerHTML.includes('sl-core-assignment-lightning--signal'));
  assert.ok(!el._child.innerHTML.includes('Recorded assignment'));
});

test('graphAssignmentContext requires resolvable name via getAgents', () => {
  const { internals: { graphAssignmentContext } } = loadInternals({
    agents: [{ name: '', hub: 0 }],
  });
  const at = freshAt(-500);
  const ctx = graphAssignmentContext(
    [delegationRow('shadow-0', at)],
    'recent',
    false,
    null
  );
  assert.equal(ctx, null);
});

test('CSS defines local-shadow graph assignment accent styles', () => {
  const css = fs.readFileSync(
    path.join(__dirname, '..', 'intelligence-core.css'),
    'utf8'
  );
  assert.match(css, /\.sl-core-local-shadow-point/);
  assert.match(css, /\.sl-core-active-bolt-body/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /\.sl-core-active-bolt-highlight/);
});


test('visual-only snapshots preserve the first ledger baseline and cannot arm motion', () => {
  const {internals} = loadInternals();
  const policy = internals.ledgerMotionPolicy;
  const compare = (pending, connection, receipt, expected) => {
    const value = policy(pending, connection, receipt);
    assert.deepEqual([value.pending,value.mayPulse],expected);
  };
  compare(true,'recent',false,[true,false]);
  compare(true,'recent',true,[false,false]);
  compare(false,'recent',false,[false,false]);
  compare(false,'recent',true,[false,true]);
  compare(false,'saved',true,[true,false]);
});

test('first real ledger after health-only recovery is silent even when it contains an event', () => {
  const {window, el} = createDom();
  const snapshot = (connection, events=[]) => ({connection, agents:[], counts:{}, events});
  const event = (key,offset) => ({key,type:'started',label:'Started',agent:'sunless',at:freshAt(offset)});
  const api = loadMount(window);
  const handle = api.mount(el);
  const signal = () => el._child.innerHTML.includes('sl-core-signal-active');
  window.dispatchCoreState(snapshot('recent',[event('boot',-100)]));
  assert.equal(signal(),false);
  window.dispatchCoreState(snapshot('saved'),{ledger:false});
  window.dispatchCoreState(snapshot('recent'),{ledger:false});
  window.dispatchCoreState(snapshot('recent',[event('catchup',-10)]));
  assert.equal(signal(),false);
  window.dispatchCoreState(snapshot('recent',[event('catchup',-10),event('new',0)]),{ledger:false});
  assert.equal(signal(),false);
  window.dispatchCoreState(snapshot('recent',[event('catchup',-10),event('new',0)]));
  assert.equal(signal(),true);
  handle.unmount();
});


test('opening Core after recovery health sees a cached projection, not an already accepted ledger', () => {
  const {window, el} = createDom();
  const snapshot = (connection, events=[]) => ({connection, agents:[], counts:{}, events});
  const event = (key,offset) => ({key,type:'started',label:'Started',agent:'sunless',at:freshAt(offset)});
  const api = loadMount(window);
  window.dispatchCoreState(snapshot('recent',[event('earlier',-100)]));
  window.dispatchCoreState(snapshot('saved',[event('earlier',-100)]),{ledger:false});
  window.dispatchCoreState(snapshot('recent',[event('earlier',-100)]),{ledger:false});
  const handle = api.mount(el);
  window.dispatchCoreState(snapshot('recent',[event('catchup',-10)]));
  assert.ok(!el._child.innerHTML.includes('sl-core-signal-active'));
  window.dispatchCoreState(snapshot('recent',[event('catchup',-10),event('new',0)]));
  assert.ok(el._child.innerHTML.includes('sl-core-signal-active'));
  handle.unmount();
});


test('strike markup has a physical travelling leader for the exact role, separate from work status', () => {
  const {internals} = loadInternals();
  const slot={role:'shadow-2',name:'Nightmare',x:30,y:54};
  const early=internals.renderActiveBolt(slot,80);
  const late=internals.renderActiveBolt(slot,310);
  assert.match(early, /sl-core-active-bolt" data-shadow-slot="2"/);
  assert.match(early, /sl-core-strike-head/);
  assert.match(early, /sl-core-active-bolt-spine/);
  assert.notEqual(early,late);
  assert.doesNotMatch(early, /animateMotion|shadow-2/);
});

test('isometric projection separates lift on Z for raised stage geometry', () => {
  const { internals } = loadInternals();
  const ground = internals.isoPoint(50, 50, 0, 0, 0);
  const raised = internals.isoPoint(50, 50, 0, 0, 8);
  assert.ok(raised[1] < ground[1], 'positive lift should move toward screen north');
  const stage = internals.renderOperationsStage(50, 50);
  assert.match(stage, /sl-core-stage-face--top/);
  assert.match(stage, /sl-core-stage-face--front/);
  const monolith = internals.renderCentralMonolith(50, 50);
  assert.match(monolith, /sl-core-monolith-face--lit/);
  assert.match(monolith, /sl-core-eclipse/);
});

test('configured Sunless roster is stable and separate from assignment evidence', () => {
  const {internals} = loadInternals();
  const slots = internals.configuredLocalShadowSlots(50,50);
  const graph = status => internals.renderConfiguredLocalShadowHub(50,50,38,status,slots);
  assert.equal(slots.length,6);
  const idle = graph('unavailable'), live = graph('recent');
  const stems = html => html.match(/<line class="sl-core-local-shadow-stem"[^>]+>/g);
  assert.equal(stems(idle).length,6);
  assert.deepEqual(stems(idle),stems(live));
  assert.doesNotMatch(live,/active-bolt|Grok|Dot/);
});

test('electric charge is separate, attached to one named slot, and loops without discontinuity',()=>{
 const {internals}=loadInternals();
 const html=internals.renderShadowCharge({role:'shadow-2',name:'Nightmare',x:20,y:58},400);
 assert.match(html,/class="sl-core-shadow-charge" aria-hidden="true" data-shadow-slot="2" transform="translate\(20.000 58.000\)"/);
 assert.equal((html.match(/class="sl-core-shadow-charge-arc/g)||[]).length,2);
 assert.notEqual(internals.chargePose(0,'2',false),internals.chargePose(600,'2',false));
 assert.notEqual(internals.chargePose(0,'2',false),internals.chargePose(0,'2',true));
 assert.equal(internals.chargePose(0,'2',false),internals.chargePose(2400,'2',false));
});
