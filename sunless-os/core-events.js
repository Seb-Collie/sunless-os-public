/**
 * Bounded sanitized core state adapter. Listens to health/state/external-activity only.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    api.bootstrap(typeof document !== 'undefined' ? document.defaultView || root : root);
    root.SunlessCoreEvents = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  'use strict';

  const RECEIPT_RECENT_MS = 8 * 1000;
  const SDK_HEARTBEAT_MS = 45 * 1000;
  const MAX_RECENT_EVENTS = 24;
  const EVENT_WINDOW_MS = 15 * 60 * 1000;
  const MAX_EXTERNAL_TASK_ID = 200;
  const MAX_EXTERNAL_LABEL = 120;
  const VALID_SDK_STATES = new Set(['queued', 'running', 'completed', 'failed', 'cancelled']);
  const SDK_HEARTBEAT_EVIDENCE_KIND = 'sdk-heartbeat';

  const AGENT_ORDER = ['sunless', 'dot', 'grok-build'];
  const AGENT_NAMES = { sunless: 'Sunless', dot: 'Dot', 'grok-build': 'Grok Build' };

  const REQUEST_LEDGER_KINDS = new Set([
    'claimed', 'request-linked', 'request', 'request-retried', 'request-complete',
    'request-failed', 'request-working', 'request-blocked', 'request-edited', 'request-cancelled',
  ]);

  const LEDGER_EVENT_KINDS = new Map([
    ['delegated', { type: 'delegated', label: 'Work delegated' }],
    ['started', { type: 'started', label: 'Work started' }],
    ['complete', { type: 'complete', label: 'Work finished' }],
    ['failed', { type: 'failed', label: 'Work failed' }],
    ['cancelled', { type: 'failed', label: 'Work stopped' }],
    ['claimed', { type: 'delegated', label: 'Goal claimed' }],
    ['request-linked', { type: 'delegated', label: 'Goal linked' }],
    ['mission', { type: 'updated', label: 'Mission recorded' }],
    ['request', { type: 'queued', label: 'Goal queued' }],
    ['request-retried', { type: 'queued', label: 'Goal requeued' }],
    ['working', { type: 'updated', label: 'Work in progress' }],
    ['blocked', { type: 'blocked', label: 'Work blocked' }],
    ['request-complete', { type: 'complete', label: 'Goal finished' }],
    ['request-failed', { type: 'failed', label: 'Goal failed' }],
    ['request-working', { type: 'updated', label: 'Goal in progress' }],
    ['request-blocked', { type: 'blocked', label: 'Goal blocked' }],
    ['request-edited', { type: 'updated', label: 'Goal updated' }],
    ['request-cancelled', { type: 'failed', label: 'Goal cancelled' }],
  ]);

  const ASSIGNMENT_TRAIL_MAX = 20;
  const ASSIGNMENT_EVENT_SCAN = 300; // Same retention boundary as the local ledger.
  const ASSIGNMENT_MILESTONES = new Map([
    ['delegated', ['delegated', 'delegated']], ['started', ['runtime-event', 'started']],
    ['blocked', ['blocked', 'blocked']], ['failed', ['failed', 'failed']],
    ['complete', ['complete', 'complete']],
  ]);
  const ASSIGNMENT_LABELS = {
    delegated: 'Assignment recorded', started: 'Execution request accepted',
    failed: 'Failure recorded', complete: 'Completion recorded',
  };
  const ONE_TIME_ASSIGNMENT_STAGES = new Set(['delegated', 'started']);

  function assignmentTime(value) {
    // The local writer uses UTC and sub-millisecond precision; preserve it
    // for ordering, exact duplicate detection, and creation-time comparisons.
    const parts = typeof value === 'string' && value.match(/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,6}))?(?:Z|\+00:00)$/);
    const ms = parts ? parseIso(value) : null;
    if (ms === null || new Date(ms).toISOString().slice(0, 19) !== parts[1]) return null;
    return `${parts[1]}.${(parts[2] || '').padEnd(6, '0')}Z`;
  }

  function parseIso(value) {
    if (typeof value !== 'string' || !value) return null;
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }

  function connectionFromHealth(health, now) {
    const ledgerError = health?.ledgerStatus === 'error';
    const bridgeReady = health?.bridgeReady === true;
    const rawLast = health && Number.isFinite(health.lastReceiptAt) ? health.lastReceiptAt : null;
    const receiptOk = rawLast !== null && rawLast > 0 && rawLast <= now;
    const explicitDisconnected = health?.disconnected === true;
    const staleReceipt = receiptOk && (now - rawLast) > RECEIPT_RECENT_MS;
    const disconnected = explicitDisconnected || staleReceipt;
    const recentReceipt = receiptOk && (now - rawLast) <= RECEIPT_RECENT_MS;

    if (bridgeReady && !disconnected && !ledgerError && recentReceipt) return 'recent';
    if (receiptOk) return 'saved';
    return 'unavailable';
  }

  function isLinkLive(health, externalSnapshot, now) {
    if (externalSnapshot?.connected !== true) return false;
    if (!health || health.disconnected === true || health.ledgerStatus === 'error') return false;
    return connectionFromHealth(health, now) === 'recent';
  }

  function externalProjector() {
    const g = typeof globalThis !== 'undefined' ? globalThis : null;
    return g?.SunlessExternalActivity?.projectObservation ?? null;
  }

  const MAX_PROJECTED_DELEGATIONS = 16;
  const DELEGATION_CLASSIFICATION = 'recorded-delegation';
  const DELEGATION_FROM_ROLE = 'orchestrator';
  const DELEGATION_TO_ROLE = /^shadow-[0-5]$/;

  function delegationReceiptsLister() {
    const g = typeof globalThis !== 'undefined' ? globalThis : null;
    return g?.SunlessCoreDelegationReceipts?.listRecordedDelegations ?? null;
  }

  function normalizeDelegationRow(row, now) {
    if (!row || typeof row !== 'object') return null;
    if (row.classification !== DELEGATION_CLASSIFICATION) return null;
    if (row.fromRole !== DELEGATION_FROM_ROLE) return null;
    if (typeof row.toRole !== 'string' || !DELEGATION_TO_ROLE.test(row.toRole)) return null;
    if (typeof row.opaque !== 'string' || !/^[0-9a-z]{1,7}$/.test(row.opaque)) return null;
    const atMs = parseIso(row.at);
    if (atMs === null || atMs > now || now - atMs > EVENT_WINDOW_MS) return null;
    return {
      opaque: row.opaque,
      at: new Date(atMs).toISOString(),
      classification: DELEGATION_CLASSIFICATION,
      fromRole: DELEGATION_FROM_ROLE,
      toRole: row.toRole,
    };
  }

  function buildDelegations(health, state, now, listFn) {
    if (connectionFromHealth(health, now) !== 'recent' || !state) return [];
    const list = typeof listFn === 'function' ? listFn : delegationReceiptsLister();
    if (typeof list !== 'function') return [];
    let raw;
    try { raw = list({ health, state }, now); } catch { return []; }
    if (!Array.isArray(raw) || raw.length > MAX_PROJECTED_DELEGATIONS) return [];
    const unique = new Map();
    for (const row of raw) {
      const norm = normalizeDelegationRow(row, now);
      if (!norm) return [];
      const key = [norm.at, norm.fromRole, norm.toRole, norm.opaque].join('~');
      unique.set(key, norm);
    }
    return [...unique.values()];
  }

  function normalizeSdkEntry(entry, now) {
    if (!entry || typeof entry !== 'object' || entry.source !== 'sdk') return null;
    const state = entry.state;
    if (!VALID_SDK_STATES.has(state)) return null;
    const taskId = typeof entry.taskId === 'string' ? entry.taskId.trim() : '';
    const label = typeof entry.label === 'string' ? entry.label.trim() : '';
    if (!taskId || taskId.length > MAX_EXTERNAL_TASK_ID) return null;
    if (!label || label.length > MAX_EXTERNAL_LABEL) return null;
    const observedMs = parseIso(entry.observedAt);
    if (observedMs === null || observedMs > now) return null;
    let heartbeatMs = parseIso(entry.heartbeatAt);
    if (heartbeatMs !== null && heartbeatMs > now) heartbeatMs = null;
    return { state, observedMs, heartbeatMs };
  }

  function sdkEntryObserved(entry, now, linkLive) {
    if (!linkLive) return false;
    const norm = normalizeSdkEntry(entry, now);
    if (!norm || norm.state !== 'running' || norm.heartbeatMs === null ||
        now - norm.heartbeatMs > SDK_HEARTBEAT_MS) return false;
    const projector = externalProjector();
    if (!projector) return true;
    const row = projector(entry, now);
    return row?.source === 'sdk' && row.presentation === 'live';
  }

  function sdkEntryStale(entry, now, linkLive) {
    const projector = externalProjector();
    if (projector) {
      const row = projector(entry, now);
      if (!row || row.source !== 'sdk' || row.state !== 'running') return false;
      if (!linkLive) return false;
      return row.presentation === 'stale';
    }
    const norm = normalizeSdkEntry(entry, now);
    if (!norm || norm.state !== 'running') return false;
    if (!linkLive) return false;
    if (norm.heartbeatMs === null) return true;
    return (now - norm.heartbeatMs) > SDK_HEARTBEAT_MS;
  }

  function sdkRowValid(entry, now) {
    if (!normalizeSdkEntry(entry, now)) return false;
    if (externalProjector()) return externalProjector()(entry, now)?.source === 'sdk';
    return normalizeSdkEntry(entry, now) !== null;
  }

  function pickLatestLiveSdkHeartbeatAt(items, now, linkLive) {
    if (!linkLive || !Array.isArray(items)) return null;
    let bestMs = null;
    for (const entry of items) {
      if (!sdkEntryObserved(entry, now, linkLive)) continue;
      const norm = normalizeSdkEntry(entry, now);
      if (!norm || norm.heartbeatMs === null) continue;
      if (bestMs === null || norm.heartbeatMs > bestMs) bestMs = norm.heartbeatMs;
    }
    if (bestMs === null) return null;
    return new Date(bestMs).toISOString();
  }

  function requestById(state, id) {
    if (!state || !id) return null;
    return (state.requests || []).find((r) => r && r.id === id) || null;
  }

  function taskById(state, id) {
    if (!state || !id) return null;
    return (state.tasks || []).find((t) => t && t.id === id) || null;
  }

  function missionById(state, id) {
    if (!state || !id) return null;
    return (state.missions || []).find((m) => m && m.id === id) || null;
  }

  /** Ledger working/claimed/provider selection is never a live external provider signal. */
  function agentForRecordId(state, recordId) {
    const task = taskById(state, recordId);
    if (task) {
      const src = task.source;
      if (src === 'dot-hook' || src === 'dot') return 'dot';
      return src === 'sunless-runtime' ? 'sunless' : null;
    }
    if (requestById(state, recordId)) return 'sunless';
    if (missionById(state, recordId)) return 'sunless';
    return null;
  }

  function eventAssociation(state, taskId, kind) {
    if (typeof taskId !== 'string' || !taskId) return null;
    if (kind === 'mission') {
      return missionById(state, taskId) ? { agent: 'sunless', recordId: taskId } : null;
    }
    if (REQUEST_LEDGER_KINDS.has(kind)) {
      return requestById(state, taskId) ? { agent: 'sunless', recordId: taskId } : null;
    }
    const task = taskById(state, taskId);
    if (!task || (kind === 'delegated' && task.source !== 'sunless-runtime')) return null;
    const agent = agentForRecordId(state, taskId);
    return agent ? { agent, recordId: taskId } : null;
  }

  /** Command destinations are goals and tasks only; mission-only provenance is never openable. */
  function openableCommandKind(state, recordId, ledgerKind) {
    if (ledgerKind === 'mission') return null;
    if (REQUEST_LEDGER_KINDS.has(ledgerKind)) {
      return requestById(state, recordId) ? 'goal' : null;
    }
    const task = taskById(state, recordId);
    if (!task || (ledgerKind === 'delegated' && task.source !== 'sunless-runtime')) return null;
    return agentForRecordId(state, recordId) ? 'task' : null;
  }

  function opaqueRecordDigest(recordId) {
    let h = 2166136261;
    for (let i = 0; i < recordId.length; i += 1) {
      h ^= recordId.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  function dotHasReportedActivity(state, work, now) {
    const tasks = state?.tasks || [];
    const active = tasks.some((t) => {
      if (!t || (t.source !== 'dot' && t.source !== 'dot-hook')) return false;
      if (!['working', 'claimed', 'blocked', 'queued', 'complete', 'failed'].includes(t.status)) return false;
      if (work?.stale && work.stale(t, now)) return false;
      return true;
    });
    return active;
  }

  function dotHasStaleOnly(state, work, now) {
    const dotTasks = (state?.tasks || []).filter((t) => t && (t.source === 'dot' || t.source === 'dot-hook'));
    if (!dotTasks.length) return false;
    return dotTasks.every((t) => !work?.stale || work.stale(t, now) || ['complete', 'cancelled'].includes(t.status));
  }

  function buildAgents({ health, runtime, state, external, work }, now) {
    const connection = connectionFromHealth(health, now);
    const linkLive = isLinkLive(health, external, now);
    const items = Array.isArray(external?.items) ? external.items : [];

    const heartbeatAt = pickLatestLiveSdkHeartbeatAt(items, now, linkLive);
    const observedSdk = heartbeatAt !== null;
    const staleSdk = !observedSdk && linkLive && items.some((e) => sdkEntryStale(e, now, linkLive));
    const reportedSdk = linkLive && connection === 'recent'
      && items.some((e) => e?.source === 'sdk' && sdkRowValid(e, now) && !sdkEntryObserved(e, now, linkLive));

    let sunlessState = 'unknown';
    if (connection === 'recent' && runtime?.status === 'ready') sunlessState = 'ready';
    else if (connection === 'saved') sunlessState = 'stale';
    else if (connection === 'unavailable') sunlessState = 'unknown';

    let dotState = 'unknown';
    if (connection === 'recent' && dotHasReportedActivity(state, work, now)) dotState = 'reported';
    else if (connection === 'saved' && dotHasReportedActivity(state, work, now)) dotState = 'reported';
    else if (dotHasStaleOnly(state, work, now)) dotState = 'stale';

    let grokState = 'unknown';
    if (linkLive && connection === 'recent') {
      if (observedSdk) grokState = 'observed';
      else if (staleSdk) grokState = 'stale';
      else if (reportedSdk) grokState = 'reported';
    }

    const states = { sunless: sunlessState, dot: dotState, 'grok-build': grokState };
    return AGENT_ORDER.map((key) => {
      const row = {
        key,
        name: AGENT_NAMES[key],
        state: states[key],
        detail: '',
      };
      if (
        key === 'grok-build'
        && states[key] === 'observed'
        && linkLive
        && connection === 'recent'
        && heartbeatAt
      ) {
        row.sdkHeartbeat = { kind: SDK_HEARTBEAT_EVIDENCE_KIND, at: heartbeatAt };
      }
      return row;
    });
  }

  function defaultVisibleWorkRecords(state, work) {
    if (typeof work?.records !== 'function') return [];
    const records = work.records(state);
    if (!Array.isArray(records)) return [];
    return records.filter((r) => r && !r.internalActivity);
  }

  function attentionCount(state, work, now) {
    if (!state || typeof work?.category !== 'function') return 0;
    const visible = defaultVisibleWorkRecords(state, work);
    if (typeof work.filter === 'function') {
      const filtered = work.filter(visible, { bucket: 'attention', kind: 'all', query: '' }, now);
      return Array.isArray(filtered) ? filtered.length : 0;
    }
    return visible.filter((r) => work.category(r, now) === 'attention').length;
  }

  function reportedTasksCount(state, external, work, now) {
    let n = 0;
    for (const t of state?.tasks || []) {
      if (!t || (t.source !== 'dot' && t.source !== 'dot-hook')) continue;
      if (['working', 'claimed', 'blocked', 'queued'].includes(t.status)) {
        if (!work?.stale || !work.stale(t, now)) n += 1;
      }
    }
    for (const r of state?.requests || []) {
      if (!r) continue;
      if (['claimed', 'working', 'blocked', 'queued'].includes(r.status)) {
        if (!work?.stale || !work.stale(r, now)) n += 1;
      }
    }
    return n;
  }

  function observedProvidersCount(external, health, now) {
    const linkLive = isLinkLive(health, external, now);
    if (!linkLive) return 0;
    const items = Array.isArray(external?.items) ? external.items : [];
    return items.some((e) => sdkEntryObserved(e, now, linkLive)) ? 1 : 0;
  }

  function buildCounts(ctx, now) {
    const { health, state, external, work } = ctx;
    return {
      observedProviders: observedProvidersCount(external, health, now),
      reportedTasks: reportedTasksCount(state, external, work, now),
      attention: attentionCount(state, work, now),
    };
  }

  function eventKey(at, type, agent, kind, recordDigest) {
    return [at, type, agent, kind, recordDigest].join("~");
  }

  function buildEvents(state, now, options = {}) {
    const connection = options.connection;
    const slotForTask = options.localShadowSlotForTask || globalThis.SunlessCoreDelegationReceipts?.localShadowSlotForTask;
    const shadowSlots = new Map();
    const recentBridge = connection === 'recent';
    const raw = Array.isArray(state?.events) ? state.events.slice(-300) : [];
    const seen = new Map();
    const ambiguous = new Set();
    const out = [];
    const openTargets = new Map();
    const windowStart = now - EVENT_WINDOW_MS;

    const sorted = raw
      .filter((e) => e && typeof e.kind === 'string' && typeof e.taskId === 'string')
      .map((e) => ({ e, atMs: parseIso(e.at) }))
      .filter((row) => row.atMs !== null && row.atMs <= now && row.atMs >= windowStart)
      .sort((a, b) => b.atMs - a.atMs || String(a.e.kind).localeCompare(String(b.e.kind))
        || String(a.e.taskId).localeCompare(String(b.e.taskId)));

    for (const { e, atMs } of sorted) {
      const mapping = LEDGER_EVENT_KINDS.get(e.kind);
      if (!mapping) continue;
      const association = eventAssociation(state, e.taskId, e.kind);
      if (!association) continue;
      const at = new Date(atMs).toISOString();
      const digest = opaqueRecordDigest(association.recordId);
      const key = eventKey(at, mapping.type, association.agent, e.kind, digest);
      if (seen.has(key)) {
        if (seen.get(key) !== association.recordId) ambiguous.add(key);
        continue;
      }
      seen.set(key, association.recordId);
      if (out.length >= MAX_RECENT_EVENTS) continue;
      const row = {
        key,
        type: mapping.type,
        label: mapping.label,
        agent: association.agent,
        at,
      };
      if (association.agent === 'sunless' && e.kind !== 'mission' && !REQUEST_LEDGER_KINDS.has(e.kind) &&
          typeof slotForTask === 'function') {
        // Reuse the shared unique parent/child witness. Cache by internal ID only
        // within this projection; no parent, request, or task ID is emitted.
        if (!shadowSlots.has(association.recordId)) {
          shadowSlots.set(association.recordId, slotForTask(state, association.recordId));
        }
        const slot = shadowSlots.get(association.recordId);
        if (Number.isInteger(slot) && slot >= 0 && slot <= 5) row.shadowSlot = slot;
      }
      if (recentBridge) {
        const commandKind = openableCommandKind(state, association.recordId, e.kind);
        if (commandKind) {
          row.actionable = true;
          openTargets.set(key, { kind: commandKind, recordId: association.recordId });
        }
      }
      out.push(row);
    }

    for (const row of out) if (ambiguous.has(row.key)) {
      delete row.actionable;
      delete row.shadowSlot;
      openTargets.delete(row.key);
    }
    out.sort((a, b) => b.at.localeCompare(a.at) || a.key.localeCompare(b.key));
    return { events: out, openTargets };
  }

  function computeCoreState(input, now = Date.now(), options = {}) {
    const health = input?.health || null;
    const runtime = input?.runtime || null;
    const rawState = input?.state;
    const state = rawState && typeof rawState === 'object' ? {
      ...rawState,
      tasks: Array.isArray(rawState.tasks) ? rawState.tasks : [],
      requests: Array.isArray(rawState.requests) ? rawState.requests : [],
      missions: Array.isArray(rawState.missions) ? rawState.missions : [],
      events: Array.isArray(rawState.events) ? rawState.events : [],
    } : null;
    const external = input?.external || null;
    const work = input?.work || null;

    const connection = connectionFromHealth(health, now);
    const agents = buildAgents({ health, runtime, state, external, work }, now);
    const counts = buildCounts({ health, state, external, work }, now);
    let events = [];
    if (connection === 'recent' || connection === 'saved') {
      const built = buildEvents(state, now, { connection, localShadowSlotForTask: options.localShadowSlotForTask });
      events = built.events;
    }

    const delegations = buildDelegations(health, state, now, options.listRecordedDelegations);

    return {
      connection,
      agents,
      counts,
      events,
      delegations,
    };
  }

  function createRecordedTaskOpener(win, row) {
    const w = win || (typeof globalThis !== 'undefined' ? globalThis : null);
    const projected = normalizeDelegationRow(row, Date.now());
    if (!w || !projected) return null;
    try {
      return w.SunlessCoreDelegationReceipts?.createRecordedTaskOpener(w, projected) ?? null;
    } catch {
      return null;
    }
  }

  function resolveRecordForEvent(w, eventKey) {
    if (typeof eventKey !== 'string' || !/^[0-9A-Za-z._~:-]{1,140}$/.test(eventKey)) return null;
    const now = Date.now();
    const inputs = readInputs(w);
    const health = inputs.health;
    const connection = connectionFromHealth(health, now);
    if (connection !== 'recent') return null;
    const state = inputs.state;
    if (!state || typeof state !== 'object') return null;
    const built = buildEvents({
      ...state,
      tasks: Array.isArray(state.tasks) ? state.tasks : [],
      requests: Array.isArray(state.requests) ? state.requests : [],
      missions: Array.isArray(state.missions) ? state.missions : [],
      events: Array.isArray(state.events) ? state.events : [],
    }, now, { connection: 'recent', localShadowSlotForTask: w.SunlessCoreDelegationReceipts?.localShadowSlotForTask });
    const target = built.openTargets.get(eventKey);
    if (!target) return null;
    const projected = built.events.find((e) => e.key === eventKey);
    if (!projected || projected.actionable !== true) return null;
    if (target.kind === 'goal') {
      if (!requestById(state, target.recordId)) return null;
    } else if (target.kind === 'task') {
      if (!taskById(state, target.recordId)) return null;
    } else {
      return null;
    }
    return { ...target, shadowSlot: projected.shadowSlot };
  }

  function createNamedShadowTraceGuard(win, eventKey, shadowSlot) {
    if (!win || !Number.isInteger(shadowSlot) || shadowSlot < 0 || shadowSlot > 5) return null;
    const target = resolveRecordForEvent(win, eventKey);
    if (target?.kind !== 'task' || target.shadowSlot !== shadowSlot) return null;
    // Resolve the opaque event key internally, then hold only the shared
    // canonical witness closure; the UI never gets its private lineage.
    return win.SunlessCoreDelegationReceipts?.createLocalShadowWitness?.(win, target.recordId, shadowSlot) ?? null;
  }

  function exactLocalAssignment(w, state, taskId) {
    const slot = w.SunlessCoreDelegationReceipts?.localShadowSlotForTask?.(state, taskId);
    if (!Number.isInteger(slot) || slot < 0 || slot > 5) return null;
    // The shared proof establishes unique child/parent and matching local
    // source, request and mission. The creation times distinguish incarnations.
    const task = taskById(state, taskId), parent = taskById(state, task?.parentTaskId);
    const fields = [taskId, parent?.id, task?.missionId, task?.requestId, task?.createdAt, parent?.createdAt];
    if (!fields.every(field => typeof field === 'string' && field.length > 0 && field.length <= 200)) return null;
    const childAt = assignmentTime(task?.createdAt), parentAt = assignmentTime(parent?.createdAt);
    if (childAt === null || parentAt === null || childAt < parentAt) return null;
    return { taskId, slot, parentTaskId: parent.id, missionId: task.missionId, requestId: task.requestId,
      taskCreatedAt: task.createdAt, parentCreatedAt: parent.createdAt };
  }

  function sameLocalAssignment(witness, candidate) {
    return !!candidate && Object.keys(witness).every(field => candidate[field] === witness[field]);
  }

  const assignmentPins = new WeakMap();
  const freshAssignmentPinStates = new WeakMap();

  function resolveAssignmentPin(w, pin, now = Date.now()) {
    const state = w.SunlessBridge?.lastState;
    const current = exactLocalAssignment(w, state, pin.assignment.taskId);
    if (state && !sameLocalAssignment(pin.assignment, current)) pin.revoked = true;
    if (pin.revoked || !current || parseIso(current.taskCreatedAt) > now) return null;
    const connection = connectionFromHealth(w.SunlessBridge?.health, now);
    const previous = freshAssignmentPinStates.get(w);
    if (previous && (connection !== 'recent' || now - previous.receiptAt > RECEIPT_RECENT_MS)) freshAssignmentPinStates.delete(w);
    if (connection === 'unavailable') return null;
    const fresh = connection === 'recent' && freshAssignmentPinStates.get(w)?.state === state;
    return { connection: fresh ? 'recent' : 'saved', current, task: taskById(state, current.taskId) };
  }

  function assignmentPinTitle(task, proof) {
    let title = typeof task?.title === 'string' ? task.title.slice(0, 240) : '';
    for (const key of ['taskId', 'parentTaskId', 'missionId', 'requestId']) {
      if (proof[key].length >= 8) title = title.replaceAll(proof[key], '');
    }
    title = title.replace(/\b(?:https?:\/\/|file:)[^\s<>]+|(?:^|\s)(?:[A-Za-z]:\\|~?\/)[^\s<>]*/gi, ' ')
      .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\s]+/g, ' ').trim();
    return title.length > 90 ? title.slice(0, 87).trimEnd() + '…' : title || 'Local assignment';
  }

  function describeAssignmentPin(w, pin) {
    const resolved = resolveAssignmentPin(w, pin);
    if (!resolved) return { status: 'unavailable', title: '', slot: null };
    return { status: resolved.connection === 'saved' ? 'saved' : 'recorded',
      title: assignmentPinTitle(resolved.task, resolved.current), slot: resolved.current.slot };
  }

  function announceAssignmentPin(w, force = false) {
    const pin = assignmentPins.get(w);
    const next = pin ? JSON.stringify(describeAssignmentPin(w, pin)) : '';
    if (!force && (!pin || pin.lastShown === next)) return;
    if (pin) pin.lastShown = next;
    w.dispatchEvent?.(new w.CustomEvent('sunless:assignment-pin'));
  }

  // A candidate belongs to the exact selection the operator saw. A same-ID
  // reparent, duplicate or new incarnation cannot repin through its old button.
  function createAssignmentPinCandidate(w, taskId, displayedState = w?.SunlessBridge?.lastState) {
    if (!w) return null;
    const assignment = exactLocalAssignment(w, displayedState, taskId);
    if (!assignment || !sameLocalAssignment(assignment, exactLocalAssignment(w, w.SunlessBridge?.lastState, taskId))) return null;
    let revoked = false;
    function status() {
      const state = w.SunlessBridge?.lastState;
      if (state && !sameLocalAssignment(assignment, exactLocalAssignment(w, state, taskId))) revoked = true;
      const now = Date.now();
      if (revoked || !state || parseIso(assignment.taskCreatedAt) > now ||
          connectionFromHealth(w.SunlessBridge?.health, now) === 'unavailable') return null;
      const pin = assignmentPins.get(w);
      return pin && resolveAssignmentPin(w, pin) && sameLocalAssignment(assignment, pin.assignment) ? 'pinned' : 'eligible';
    }
    return Object.freeze({ status, toggle() {
      if (w.document?.querySelector?.('dialog[open]')) return false;
      const current = status();
      if (!current) return false;
      if (current === 'pinned') assignmentPins.delete(w);
      else assignmentPins.set(w, { assignment, token: Object.freeze({}), revoked: false, lastShown: '' });
      announceAssignmentPin(w, true);
      return true;
    } });
  }

  // The token is an in-memory capability for this exact pin, with no serialised
  // IDs or public snapshot data. Revalidate again when Command renders it.
  function resolvePinnedAssignmentForReview(w, token, now = Date.now()) {
    const pin = w && assignmentPins.get(w);
    if (!pin || pin.token !== token) return null;
    const resolved = resolveAssignmentPin(w, pin, now);
    return resolved ? { taskId: resolved.current.taskId, slot: resolved.current.slot, connection: resolved.connection } : null;
  }

  function currentAssignmentPin(w) {
    const pin = w && assignmentPins.get(w);
    if (!pin) return null;
    return { ...describeAssignmentPin(w, pin), key: pin.token,
      open(returnFocus) {
        if (w.document?.querySelector?.('dialog[open]') || !resolvePinnedAssignmentForReview(w, pin.token)) {
          announceAssignmentPin(w);
          return false;
        }
        return w.SunlessCommand?.openPinnedAssignment?.(pin.token, returnFocus) === true;
      },
      remove() {
        if (assignmentPins.get(w) !== pin || w.document?.querySelector?.('dialog[open]')) return false;
        assignmentPins.delete(w);
        announceAssignmentPin(w, true);
        return true;
      },
    };
  }

  // Not the Activity's current visual timeline: query this exact assignment
  // inside the retained ledger, with write-time provenance for each milestone.
  // The returned closure and rows never expose the private lineage or detail.
  function createAssignmentTrail(w, taskId, displayedState = w?.SunlessBridge?.lastState) {
    if (!w) return null;
    const original = exactLocalAssignment(w, displayedState, taskId);
    if (!original || !sameLocalAssignment(original, exactLocalAssignment(w, w.SunlessBridge?.lastState, taskId))) return null;
    let revoked = false;
    return Object.freeze({ read(now = Date.now()) {
      const connection = connectionFromHealth(w.SunlessBridge?.health, now);
      const state = w.SunlessBridge?.lastState;
      if (state && !sameLocalAssignment(original, exactLocalAssignment(w, state, taskId))) revoked = true;
      const unavailable = { status: 'unavailable', events: [], limited: false };
      if (revoked || connection === 'unavailable' || !Array.isArray(state?.events) ||
          state.events.length > ASSIGNMENT_EVENT_SCAN) return unavailable;
      const oldest = assignmentTime(original.taskCreatedAt);
      const unique = new Map();
      const once = new Map();
      const ambiguous = new Set();
      for (const event of state.events) {
        if (event?.taskId !== taskId) continue;
        const proof = event.assignmentTrail;
        if (proof?.version !== 1 || proof.source !== 'sunless-runtime' || proof.recordedAt !== event.at ||
            !sameLocalAssignment(original, proof)) continue;
        const milestone = ASSIGNMENT_MILESTONES.get(proof.stage);
        if (!milestone || event.kind !== milestone[0]) continue;
        const at = assignmentTime(event.at);
        if (at === null || at < oldest || parseIso(at) > now) continue;
        if (ONE_TIME_ASSIGNMENT_STAGES.has(proof.stage)) {
          if (once.has(proof.stage) && once.get(proof.stage) !== at) ambiguous.add(proof.stage);
          else once.set(proof.stage, at);
        }
        const normalized = LEDGER_EVENT_KINDS.get(milestone[1]);
        const label = ASSIGNMENT_LABELS[normalized.type] || normalized.label;
        unique.set(`${at}~${proof.stage}`, { at, label, stage: proof.stage });
      }
      const events = [...unique.values()].filter(event => !ambiguous.has(event.stage)).sort((a,b) => a.at.localeCompare(b.at));
      return { status: connection === 'recent' ? 'recorded' : 'saved',
        events: events.slice(-ASSIGNMENT_TRAIL_MAX).map(({ at, label }) => ({ at, label })), limited: events.length > ASSIGNMENT_TRAIL_MAX };
    } });
  }

  function openRecordForEvent(win, eventKey, returnToActivity, expectedShadowSlot) {
    const w = win || (typeof globalThis !== 'undefined' ? globalThis : null);
    if (!w || w.document?.querySelector?.('dialog[open]')) return false;
    const target = resolveRecordForEvent(w, eventKey);
    const open = w.SunlessCommand?.open;
    if (!target || typeof open !== 'function' ||
        (expectedShadowSlot !== undefined &&
         (!Number.isInteger(expectedShadowSlot) || expectedShadowSlot < 0 || expectedShadowSlot > 5 ||
          target.shadowSlot !== expectedShadowSlot))) return false;
    if (typeof returnToActivity === 'function') {
      // The callback only carries a view checkpoint. Neither it nor an opaque
      // UI key can substitute an unverified task, goal, or filesystem path.
      open(target.kind, target.recordId, { activityBack: () => {
        const latest = resolveRecordForEvent(w, eventKey);
        return returnToActivity(latest?.kind === target.kind && latest?.recordId === target.recordId &&
          latest?.shadowSlot === target.shadowSlot);
      } });
    } else {
      open(target.kind, target.recordId);
    }
    return true;
  }

  function openAttentionView(win) {
    const w = win || (typeof globalThis !== 'undefined' ? globalThis : null);
    if (!w) return false;
    const now = Date.now();
    const inputs = readInputs(w);
    const health = inputs.health;
    if (connectionFromHealth(health, now) !== 'recent') return false;
    const state = inputs.state;
    const work = inputs.work;
    if (!state || !work?.category) return false;
    if (attentionCount(state, work, now) <= 0) return false;
    const openView = w.SunlessCommand?.openAttentionView;
    if (typeof openView !== 'function') return false;
    try {
      return openView() === true;
    } catch {
      return false;
    }
  }

  function snapshotFingerprint(snapshot) {
    return JSON.stringify(snapshot);
  }

  let currentSnapshot = computeCoreState({});
  let lastFingerprint = snapshotFingerprint(currentSnapshot);

  function publish(win, snapshot) {
    const fp = snapshotFingerprint(snapshot);
    if (fp === lastFingerprint) return;
    lastFingerprint = fp;
    currentSnapshot = snapshot;
    if (win && typeof win.dispatchEvent === 'function') {
      win.dispatchEvent(new win.CustomEvent('sunless:core-state', { detail: snapshot }));
    }
  }

  function readInputs(win) {
    const w = win || (typeof globalThis !== 'undefined' ? globalThis : {});
    return {
      health: w.SunlessBridge?.health || null,
      runtime: w.SunlessBridge?.runtime || null,
      state: w.SunlessBridge?.lastState || null,
      external: w.SunlessExternalActivity?.lastSnapshot ?? null,
      work: w.SunlessWork || null,
    };
  }

  function recompute(win) {
    const snapshot = computeCoreState(readInputs(win), Date.now());
    publish(win, snapshot);
    return snapshot;
  }

  function bootstrap(win) {
    if (!win || typeof win.addEventListener !== 'function') return;
    const tick = () => recompute(win);
    const ledgerTick = () => {
      const previous = freshAssignmentPinStates.get(win), health = win.SunlessBridge?.health, now = Date.now();
      if (previous) {
        if (connectionFromHealth(health, now) !== 'recent' || health.lastReceiptAt < previous.receiptAt ||
            now - previous.receiptAt > RECEIPT_RECENT_MS) freshAssignmentPinStates.delete(win);
        else previous.receiptAt = health.lastReceiptAt;
      }
      tick();
      announceAssignmentPin(win);
    };
    win.addEventListener('sunless:health', ledgerTick);
    win.addEventListener('sunless:state', event => {
      const bridge = win.SunlessBridge, state = bridge?.lastState;
      if (state && event.detail === state) {
        if (bridge.isFreshLedgerReceipt?.(event) === true && connectionFromHealth(bridge.health, Date.now()) === 'recent') {
          freshAssignmentPinStates.set(win, { state, receiptAt: bridge.health.lastReceiptAt });
        } else {
          // Legacy/no marker and explicit cache-only envelopes are viewable,
          // never a new local ledger read or promotion after a disconnect.
          freshAssignmentPinStates.delete(win);
        }
      }
      tick();
      announceAssignmentPin(win);
    });
    win.addEventListener('sunless:external-activity', tick);
    win.addEventListener('sunless:runtime', tick);
    let expiryTimer = null;
    const scheduleExpiry = () => {
      if (expiryTimer) clearTimeout(expiryTimer);
      expiryTimer = setTimeout(ledgerTick, RECEIPT_RECENT_MS + 50);
    };
    win.addEventListener('sunless:health', scheduleExpiry);
    scheduleExpiry();
    tick();
  }

  return {
    RECEIPT_RECENT_MS,
    SDK_HEARTBEAT_MS,
    SDK_HEARTBEAT_EVIDENCE_KIND,
    pickLatestLiveSdkHeartbeatAt,
    MAX_RECENT_EVENTS,
    AGENT_ORDER,
    LEDGER_EVENT_KINDS,
    parseIso,
    connectionFromHealth,
    isLinkLive,
    sdkEntryObserved,
    sdkEntryStale,
    normalizeSdkEntry,
    agentForRecordId,
    eventAssociation,
    openableCommandKind,
    opaqueRecordDigest,
    buildAgents,
    buildCounts,
    buildEvents: (state, now, options) => buildEvents(state, now, options).events,
    computeCoreState,
    attentionCount,
    defaultVisibleWorkRecords,
    openRecordForEvent,
    createNamedShadowTraceGuard,
    createAssignmentPinCandidate,
    currentAssignmentPin,
    resolvePinnedAssignmentForReview,
    createAssignmentTrail,
    createRecordedTaskOpener,
    openAttentionView,
    snapshotFingerprint,
    recompute,
    readInputs,
    bootstrap,
    get current() {
      return currentSnapshot;
    },
  };
});
