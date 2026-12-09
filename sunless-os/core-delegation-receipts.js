/**
 * Read-only local delegation evidence (disconnected prototype). Verified ledger
 * records only; not delivered communication. No runtime wiring.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.SunlessCoreDelegationReceipts = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  'use strict';

  const MAX_RECORDED_DELEGATIONS = 16;
  const MAX_EVENTS_SCAN = 512;
  const MAX_TASKS_SCAN = 256;
  const RECEIPT_RECENT_MS = 8 * 1000;
  const EVENT_WINDOW_MS = 15 * 60 * 1000;
  const RUNTIME_SOURCE = 'sunless-runtime';
  const CLASSIFICATION = 'recorded-delegation';
  const ORCHESTRATOR_AGENT = 6;
  const ORCHESTRATOR_DEPTH = 0;
  const SHADOW_DEPTH = 1;

  function parseIso(value) {
    if (typeof value !== 'string' || !value) return null;
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }

  function opaqueRecordDigest(recordId) {
    let h = 2166136261;
    for (let i = 0; i < recordId.length; i += 1) {
      h ^= recordId.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  function connectionFromHealth(health, now) {
    const ledgerError = health?.ledgerStatus === 'error';
    const bridgeReady = health?.bridgeReady === true;
    const rawLast = health && Number.isFinite(health.lastReceiptAt) ? health.lastReceiptAt : null;
    const receiptOk = rawLast !== null && rawLast > 0 && rawLast <= now;
    const explicitDisconnected = health?.disconnected === true;
    const futureReceipt = rawLast !== null && rawLast > now;
    const staleReceipt = receiptOk && (now - rawLast) > RECEIPT_RECENT_MS;
    const disconnected = explicitDisconnected || staleReceipt || futureReceipt;
    const recentReceipt = receiptOk && (now - rawLast) <= RECEIPT_RECENT_MS;
    if (bridgeReady && !disconnected && !ledgerError && recentReceipt) return 'recent';
    if (receiptOk) return 'saved';
    return 'unavailable';
  }

  function taskById(state, id) {
    if (!state || typeof id !== 'string' || !id) return null;
    const tasks = state.tasks;
    let found = null;
    for (const t of tasks) {
      if (!t || t.id !== id) continue;
      if (found) return null;
      found = t;
    }
    return found;
  }

  function roleFromAgentIndex(agent) {
    if (agent === ORCHESTRATOR_AGENT) return 'orchestrator';
    if (Number.isInteger(agent) && agent >= 0 && agent <= 5) return `shadow-${agent}`;
    return null;
  }

  function runtimeTaskProvenance(task) {
    if (!task || task.source !== RUNTIME_SOURCE) return null;
    const missionId = typeof task.missionId === 'string' ? task.missionId : '';
    const requestId = typeof task.requestId === 'string' ? task.requestId : '';
    if (!missionId || !requestId) return null;
    return { missionId, requestId };
  }

  /** @private Orchestrator (depth 0, agent 6) → shadow (depth 1, agent 0..5) only; not helpers. */
  function parentChildEdge(state, childTaskId) {
    const child = taskById(state, childTaskId);
    if (!child) return null;
    if (child.depth !== SHADOW_DEPTH) return null;
    if (!Number.isInteger(child.agent) || child.agent < 0 || child.agent > 5) return null;

    const parentId = typeof child.parentTaskId === 'string' ? child.parentTaskId : '';
    if (!parentId || parentId === child.id) return null;
    const parent = taskById(state, parentId);
    if (!parent) return null;
    if (parent.depth !== ORCHESTRATOR_DEPTH || parent.agent !== ORCHESTRATOR_AGENT) return null;

    const childProv = runtimeTaskProvenance(child);
    const parentProv = runtimeTaskProvenance(parent);
    if (!childProv || !parentProv) return null;
    if (childProv.missionId !== parentProv.missionId || childProv.requestId !== parentProv.requestId) {
      return null;
    }
    const fromRole = roleFromAgentIndex(parent.agent);
    const toRole = roleFromAgentIndex(child.agent);
    if (!fromRole || !toRole || fromRole === toRole) return null;
    return { parentId, childId: child.id, fromRole, toRole, ...childProv };
  }

  // A display-only slot attribution for an exact recorded local task edge.
  // This does not say the shadow or any external provider is currently active.
  function localShadowSlotForTask(state, taskId) {
    if (!Array.isArray(state?.tasks) || state.tasks.length > MAX_TASKS_SCAN) return null;
    const edge = parentChildEdge(state, taskId);
    return edge ? Number(edge.toRole.slice(-1)) : null;
  }

  // Bind rendered named history to its exact local parent/request/mission,
  // not merely an opaque event key or a still-valid numeric slot.
  function createLocalShadowWitness(win, taskId, slot, clock = Date.now) {
    if (!win || !Number.isInteger(slot) || slot < 0 || slot > 5 || typeof clock !== 'function') return null;
    function current() {
      const bridge = win.SunlessBridge;
      if (connectionFromHealth(bridge?.health, clock()) !== 'recent') return null;
      const state = bridge?.lastState;
      if (!Array.isArray(state?.tasks) || state.tasks.length > MAX_TASKS_SCAN) return null;
      const edge = parentChildEdge(state, taskId);
      return edge?.toRole === `shadow-${slot}` ? edge : null;
    }
    const original = current();
    if (!original) return null;
    return Object.freeze({
      stillValid() {
        const edge = current();
        return !!edge && edge.childId === original.childId && edge.parentId === original.parentId &&
          edge.requestId === original.requestId && edge.missionId === original.missionId;
      },
    });
  }

  function delegationReceiptKey(at, fromRole, toRole, opaque) {
    return [at, CLASSIFICATION, fromRole, toRole, opaque].join('~');
  }

  function witnessShapeOk(witness) {
    if (!witness || typeof witness !== 'object') return false;
    if (witness.classification !== CLASSIFICATION) return false;
    if (witness.fromRole !== 'orchestrator') return false;
    if (typeof witness.toRole !== 'string' || !/^shadow-[0-5]$/.test(witness.toRole)) return false;
    if (typeof witness.opaque !== 'string' || !/^[0-9a-z]{1,7}$/.test(witness.opaque)) return false;
    const atMs = parseIso(witness.at);
    if (atMs === null || typeof witness.at !== 'string' || !witness.at) return false;
    return true;
  }

  function scanRecordedDelegations(input, now = Date.now()) {
    const health = input?.health ?? null;
    const connection = connectionFromHealth(health, now);
    if (connection !== 'recent') return { connection, byKey: null, ambiguous: null };

    const state = input?.state;
    if (!state || typeof state !== 'object' || !Array.isArray(state.events) || !Array.isArray(state.tasks) ||
        state.events.length > MAX_EVENTS_SCAN || state.tasks.length > MAX_TASKS_SCAN) {
      return { connection, byKey: null, ambiguous: null };
    }

    const windowStart = now - EVENT_WINDOW_MS;
    const raw = state.events;
    const duplicates = new Set();
    const ambiguous = new Set();
    const byKey = new Map();

    const sorted = raw
      .filter((e) => e && e.kind === 'delegated' && typeof e.taskId === 'string')
      .map((e) => ({ e, atMs: parseIso(e.at) }))
      .filter((row) => row.atMs !== null && row.atMs <= now && row.atMs >= windowStart)
      .sort((a, b) => b.atMs - a.atMs || String(a.e.taskId).localeCompare(String(b.e.taskId)));

    for (const { e, atMs } of sorted) {
      const edge = parentChildEdge(state, e.taskId);
      if (!edge) continue;
      const at = new Date(atMs).toISOString();
      const opaque = opaqueRecordDigest(`${edge.parentId}\0${edge.childId}\0${at}`);
      const key = delegationReceiptKey(at, edge.fromRole, edge.toRole, opaque);
      const existing = byKey.get(key);
      if (existing) {
        if (existing.parentId !== edge.parentId || existing.childId !== edge.childId) ambiguous.add(key);
        else duplicates.add(key);
        continue;
      }
      byKey.set(key, {...edge, at, opaque, classification: CLASSIFICATION});
    }

    return { byKey, ambiguous, duplicates };
  }

  function listRecordedDelegations(input, now = Date.now()) {
    const scanned = scanRecordedDelegations(input, now);
    if (!scanned.byKey || !scanned.ambiguous) return [];

    const candidates = [];
    for (const [key, row] of scanned.byKey) {
      if (scanned.ambiguous.has(key)) continue;
      candidates.push({
        opaque: row.opaque,
        at: row.at,
        classification: row.classification,
        fromRole: row.fromRole,
        toRole: row.toRole,
      });
    }

    const out = candidates
      .slice(0, MAX_RECORDED_DELEGATIONS)
      .map(({ opaque, at, classification, fromRole, toRole }) => ({
        opaque,
        at,
        classification,
        fromRole,
        toRole,
      }));

    out.sort((a, b) => b.at.localeCompare(a.at) || a.opaque.localeCompare(b.opaque));
    return out;
  }

  // A public projection can locate the original unique witness for display.
  // The full witness stays inside this closure and is rechecked on every use.
  function createRecordedTaskOpener(win, projected, clock = Date.now) {
    if (!win || !witnessShapeOk(projected) || typeof clock !== 'function') return null;
    const key = delegationReceiptKey(projected.at, projected.fromRole, projected.toRole, projected.opaque);
    const currentWitness = () => {
      const bridge = win.SunlessBridge;
      const scan = scanRecordedDelegations({health:bridge?.health,state:bridge?.lastState}, clock());
      if (!scan.byKey || scan.ambiguous.has(key) || scan.duplicates.has(key)) return null;
      return scan.byKey.get(key) ?? null;
    };
    const original = currentWitness();
    if (!original) return null;
    const stillValid = () => {
      const next = currentWitness();
      return !!next && next.parentId === original.parentId && next.childId === original.childId &&
        next.missionId === original.missionId && next.requestId === original.requestId;
    };
    return Object.freeze({
      stillValid,
      open() {
        if (!stillValid() || typeof win.SunlessCommand?.open !== 'function') return false;
        win.SunlessCommand.open('task', original.childId);
        return true;
      },
    });
  }

  // Admit an accepted local turn only after a baseline ledger on this live
  // connection. Expose role slots only; IDs stay inside the tracker.
  function createActiveLocalTurnTracker() {
    let baselineAt = null;
    let admitted = new Map();
    const priorTokens = new Set();
    const cancelled = new Set();
    let visible = [];
    let newlyAccepted = [];
    function reset() {
      baselineAt = null;
      admitted.clear();
      priorTokens.clear();
      cancelled.clear();
      visible = [];
      newlyAccepted = [];
    }
    function acceptedToken(edge, turnId) {
      return JSON.stringify([edge.childId, edge.parentId, edge.missionId, edge.requestId, turnId]);
    }
    function update(input, now, ledgerReceipt) {
      newlyAccepted = [];
      if (connectionFromHealth(input?.health, now) !== 'recent' || input?.runtime?.status !== 'ready') {
        reset();
        return [];
      }
      if (!ledgerReceipt) return visible.slice();
      const state = input.state;
      if (!Array.isArray(state?.tasks) || state.tasks.length > MAX_TASKS_SCAN ||
          !Array.isArray(state.events) || state.events.length > MAX_EVENTS_SCAN) {
        reset();
        return [];
      }
      const delegated = new Set(state.events.filter(e => e?.kind === 'delegated' &&
        parseIso(e.at) !== null && parseIso(e.at) <= now).map(e => e.taskId));
      const next = new Map();
      const roles = new Set();
      const struck = new Set();
      const tokens = new Set();
      for (const task of state.tasks) {
        if (!task || !['working', 'blocked'].includes(task.status) ||
            typeof task.turnId !== 'string' || !task.turnId.trim() || task.turnId.length > 256) continue;
        const edge = parentChildEdge(state, task.id);
        if (!edge || cancelled.has(edge.requestId) || taskById(state, edge.parentId)?.status !== 'working') continue;
        const token = acceptedToken(edge, task.turnId);
        tokens.add(token);
        if (baselineAt === null) continue;
        const acceptedAt = parseIso(task.updatedAt);
        if (!admitted.has(token) && (priorTokens.has(token) || task.status !== 'working' || !delegated.has(task.id) ||
            acceptedAt === null || acceptedAt < baselineAt - 1500 || acceptedAt > now)) continue;
        if (!admitted.has(token)) struck.add(edge.toRole);
        next.set(token, {...edge, working:task.status === 'working'});
        if (task.status === 'working') roles.add(edge.toRole);
      }
      admitted = next;
      for (const token of tokens) priorTokens.add(token);
      if (priorTokens.size > MAX_EVENTS_SCAN) { reset(); return []; }
      if (baselineAt === null) baselineAt = now;
      visible = [...roles].sort();
      newlyAccepted = [...struck].sort();
      return visible.slice();
    }
    function cancel(requestId) {
      newlyAccepted = [];
      if (typeof requestId !== 'string' || !requestId || requestId.length > 256) return visible.slice();
      if (cancelled.size >= MAX_TASKS_SCAN) { reset(); return []; }
      cancelled.add(requestId);
      for (const [token, edge] of admitted) if (edge.requestId === requestId) admitted.delete(token);
      visible = [...new Set([...admitted.values()].filter(edge => edge.working).map(edge => edge.toRole))].sort();
      return visible.slice();
    }
    function takeNewlyAcceptedRoles() {
      const roles = newlyAccepted;
      newlyAccepted = [];
      return roles;
    }
    function createCurrentTaskOpener(win, role, clock = Date.now) {
      if (!win || typeof role !== 'string' || !/^shadow-[0-5]$/.test(role) || typeof clock !== 'function') return null;
      function witness() {
        const bridge = win.SunlessBridge;
        if (connectionFromHealth(bridge?.health, clock()) !== 'recent' || bridge?.runtime?.status !== 'ready') return null;
        const state = bridge.lastState;
        const tasks = state?.tasks;
        if (!Array.isArray(tasks) || tasks.length > MAX_TASKS_SCAN ||
            !Array.isArray(state.events) || state.events.length > MAX_EVENTS_SCAN) return null;
        const slot = Number(role.slice(-1));
        let match = null;
        for (const task of tasks) {
          if (!task || task.agent !== slot || task.depth !== SHADOW_DEPTH || task.source !== RUNTIME_SOURCE ||
              task.status !== 'working' || typeof task.turnId !== 'string' ||
              !task.turnId.trim() || task.turnId.length > 256) continue;
          // A second working turn for the same role makes a singular "current
          // task" ambiguous even if only one of those turns is admitted.
          if (match) return null;
          match = task;
        }
        if (!match) return null;
        const edge = parentChildEdge(state, match.id);
        if (!edge || edge.toRole !== role || cancelled.has(edge.requestId) ||
            taskById(state, edge.parentId)?.status !== 'working') return null;
        const token = acceptedToken(edge, match.turnId);
        if (!admitted.get(token)?.working) return null;
        return { token, childId: edge.childId };
      }
      const original = witness();
      if (!original) return null;
      const stillValid = () => witness()?.token === original.token;
      return Object.freeze({
        stillValid,
        openInCommand() {
          if (win.document?.querySelector?.('dialog[open]') ||
              typeof win.SunlessCommand?.open !== 'function' || !stillValid()) return false;
          win.SunlessCommand.open('task', original.childId);
          return true;
        },
      });
    }

    return Object.freeze({update, reset, cancel, takeNewlyAcceptedRoles, createCurrentTaskOpener});
  }

  return {
    MAX_RECORDED_DELEGATIONS,
    RECEIPT_RECENT_MS,
    EVENT_WINDOW_MS,
    RUNTIME_SOURCE,
    CLASSIFICATION,
    connectionFromHealth,
    listRecordedDelegations,
    localShadowSlotForTask,
    createLocalShadowWitness,
    createRecordedTaskOpener,
    createActiveLocalTurnTracker,
  };
});
