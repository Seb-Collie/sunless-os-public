/**
 * Sunless Intelligence Core — first slice.
 * mount(target) once; projects Core state. Signal motion requires a ledger receipt.
 */
(function (global) {
  'use strict';

  var KNOWN_AGENT_KEYS = ['sunless', 'dot', 'grok-build'];
  var KNOWN_STATES = ['ready', 'reported', 'observed', 'stale', 'unknown'];
  var SEEN_KEY_CAP = 96;
  var MAX_EVENT_AGE_MS = 10000;
  var SDK_HEARTBEAT_MS = 45 * 1000;
  var SDK_HEARTBEAT_EVIDENCE_KIND = 'sdk-heartbeat';
  var DELEGATION_CLASSIFICATION = 'recorded-delegation';
  var DELEGATION_FROM_ROLE = 'orchestrator';
  var SHADOW_SLOT_RE = /^shadow-[0-5]$/;
  var FUTURE_SKEW_MS = 500;
  var PULSE_EVENT_TYPES = {
    started: true,
    delegated: true,
    completed: true,
    complete: true,
    failed: true,
  };
  var NODE_LAYOUT = {
    sunless: { angle: -Math.PI / 2, shape: 'circle', intensity: 1 },
    dot: { angle: Math.PI / 6, shape: 'diamond', intensity: 0.75 },
    'grok-build': { angle: (5 * Math.PI) / 6, shape: 'hex', intensity: 0.6 },
  };
  // Decorative motion only. The six configured slots never imply six running jobs.
  var LOCAL_SHADOW_SLOT_COUNT = 6;
  var ORBIT_RX = 29;
  var ORBIT_RY = 16;
  var ORBIT_DROP = 7;
  var ORBIT_MS = 28500;
  var ASSIGNMENT_LIGHTNING_TOTAL_MS = 420;

  function localShadowGraphPosition(toRole, elapsed) {
    var match = SHADOW_SLOT_RE.exec(toRole);
    if (!match) return null;
    var idx = Number(toRole.slice(-1));
    var angle = Math.PI / 12 + idx * 2 * Math.PI / LOCAL_SHADOW_SLOT_COUNT +
      (elapsed || 0) % ORBIT_MS / ORBIT_MS * 2 * Math.PI;
    return { angle: angle, idx: idx };
  }

  function shadowOrbitPoint(cx, cy, role, elapsed) {
    var angle = localShadowGraphPosition(role, elapsed).angle;
    var depth = Math.sin(angle);
    return {x: cx + ORBIT_RX * Math.cos(angle), y: cy + ORBIT_DROP + ORBIT_RY * depth, depth: depth};
  }

  function configuredLocalShadowSlots(cx, cy, elapsed) {
    var slots = [];
    for (var idx = 0; idx < LOCAL_SHADOW_SLOT_COUNT; idx++) {
      var role = 'shadow-' + idx;
      var name = resolveLocalShadowName(role);
      if (!name) continue;
      slots.push(Object.assign({ role: role, name: name }, shadowOrbitPoint(cx, cy, role, elapsed)));
    }
    return slots;
  }

  function polylinePath(points) {
    return points.map(function (point, i) {
      return (i ? 'L' : 'M') + ' ' + point[0].toFixed(3) + ' ' + point[1].toFixed(3);
    }).join(' ');
  }

  var ISO_PLANE = 0.38;
  var ISO_LIFT = 0.82;

  /** Isometric projection from local east / south / up (up lifts toward screen north). */
  function isoPoint(anchorX, anchorY, east, south, up) {
    return [
      anchorX + (east - south) * ISO_PLANE,
      anchorY + (east + south) * ISO_PLANE * 0.52 - up * ISO_LIFT,
    ];
  }

  function polygonPath(points) {
    if (!points.length) return '';
    return (
      points
        .map(function (p, i) {
          return (i ? 'L' : 'M') + ' ' + p[0].toFixed(3) + ' ' + p[1].toFixed(3);
        })
        .join(' ') + ' Z'
    );
  }

  function isoSlab(x, y, east, south, height, family) {
    var locations = [[-east,-south],[east,-south],[east,south],[-east,south]];
    var top = locations.map(function (pos) { return isoPoint(x,y,pos[0],pos[1],0); });
    var bottom = locations.map(function (pos) { return isoPoint(x,y,pos[0],pos[1],-height); });
    return '<path class="' + family + '-face ' + family + '-face--side" d="' +
      polygonPath([top[1],top[2],bottom[2],bottom[1]]) + '"/>' +
      '<path class="' + family + '-face ' + family + '-face--front" d="' +
      polygonPath([top[2],top[3],bottom[3],bottom[2]]) + '"/>' +
      '<path class="' + family + '-face ' + family + '-face--top" d="' + polygonPath(top) + '"/>';
  }

  function renderOperationsStage(cx, cy) {
    return '<g class="sl-core-stage" aria-hidden="true">' +
      '<path class="sl-core-stage-ground-shadow" d="' + polygonPath([[6,55],[46,33],[96,59],[56,89]]) + '"/>' +
      '<g class="sl-core-stage-under">' + isoSlab(cx, cy + 9, 59, 48, 4.3, 'sl-core-stage') + '</g>' +
      isoSlab(cx, cy + 5, 57, 46, 7.1, 'sl-core-stage') +
      '<path class="sl-core-stage-bevel" d="M 10 57 L 47 36 M 56 76 L 88 59 M 18 59 L 47 42"/>' +
      '<path class="sl-core-stage-bounce" d="M 12 64 L 53 86 L 89 66"/>' +
      '<path class="sl-core-stage-ticks" d="M 57 79 l 4 -2 m 3 -1 l 4 -2 m 3 -1 l 4 -2 M 20 59 l 4 -2 m 2 -1 l 3 -1"/>' +
      '</g>';
  }

  function renderCentralMonolith(cx, cy) {
    var footprint = [[-12,-7],[2,-10],[13,-4],[12,7],[-1,11],[-11,6]];
    var lower = footprint.map(function (pos) { return isoPoint(cx,cy,pos[0],pos[1],3); });
    var upper = footprint.map(function (pos) { return isoPoint(cx,cy,pos[0]*0.82,pos[1]*0.78,27); });
    var crown = footprint.map(function (pos) { return isoPoint(cx,cy,pos[0]*0.64,pos[1]*0.64,31); });
    function face(points, light) {
      return '<path class="sl-core-monolith-face sl-core-monolith-face--' + light + '" d="' + polygonPath(points) + '"/>';
    }
    return '<g class="sl-core-eclipse sl-core-focal-monolith" aria-hidden="true">' +
      '<g class="sl-core-core-plinth">' + isoSlab(cx,cy + 3,16,14,3,'sl-core-stage') + '</g>' +
      face([upper[2],upper[3],lower[3],lower[2]], 'shade-deep') +
      face([upper[3],upper[4],lower[4],lower[3]], 'shade') +
      face([upper[4],upper[5],lower[5],lower[4]], 'lit-edge') +
      face([upper[5],upper[0],lower[0],lower[5]], 'shade-deep') +
      face([crown[3],crown[4],upper[4],upper[3]], 'lit-soft') +
      face([crown[4],crown[5],upper[5],upper[4]], 'lit') +
      face(crown,'crown') +
      '<path class="sl-core-monolith-inlay" d="' + polylinePath([
        [upper[4][0] - 0.55,upper[4][1] + 2],
        [lower[4][0] - 0.55,lower[4][1] - 2],
      ]) + '"/>' +
      '</g>';
  }

  function renderAgentHubPedestal(px, py, selected, key) {
    var width = key === 'sunless' ? 8 : key === 'grok-build' ? 7 : 6.3;
    return '<g class="sl-core-hub-base' + (selected ? ' sl-core-hub-base--selected' : '') + '" aria-hidden="true">' +
      isoSlab(px,py + 1,width + 1,5.9,3.7,'sl-core-hub') +
      isoSlab(px,py - 1.2,width,4.1,2.3,'sl-core-hub') + '</g>';
  }

  function graphAssignmentContext(delegations, connection, assignmentSignalActive, pulseToRole) {
    if (connection !== 'recent') return null;
    var latest = pickLatestDelegation(delegations);
    if (!latest) return null;
    var shadowName = resolveLocalShadowName(latest.toRole);
    if (!shadowName) return null;
    var geom = localShadowGraphPosition(latest.toRole);
    if (!geom) return null;
    var accentSignal =
      !!assignmentSignalActive && pulseToRole === latest.toRole;
    return {
      toRole: latest.toRole,
      shadowName: shadowName,
      geom: geom,
      accentSignal: accentSignal,
    };
  }

  function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatTime(at, includeSeconds) {
    if (at == null || at === '') return '';
    var d = new Date(at);
    if (Number.isNaN(d.getTime())) return escapeHtml(String(at));
    var options = { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' };
    if (includeSeconds) options.second = '2-digit';
    return d.toLocaleString(undefined, options);
  }

  function connectionLabel(connection) {
    if (connection === 'recent') return 'Bridge connected';
    if (connection === 'saved') return 'Saved snapshot';
    if (connection === 'unavailable') return 'Unavailable';
    return 'No bridge data';
  }

  function stateLabel(state) {
    if (state === 'unknown' || !KNOWN_STATES.includes(state)) return null;
    return state;
  }

  function agentStateDisplay(state) {
    var st = stateLabel(state);
    if (st) return st;
    if (state === 'unknown') return 'No observation';
    return '';
  }

  function normalizeDelegationRow(row) {
    if (!row || typeof row !== 'object') return null;
    if (row.classification !== DELEGATION_CLASSIFICATION) return null;
    if (row.fromRole !== DELEGATION_FROM_ROLE) return null;
    if (typeof row.toRole !== 'string' || !SHADOW_SLOT_RE.test(row.toRole)) return null;
    if (typeof row.opaque !== 'string' || !/^[0-9a-z]{1,7}$/.test(row.opaque)) return null;
    if (typeof row.at !== 'string' || !row.at) return null;
    var atMs = Date.parse(row.at);
    var now = Date.now();
    if (!Number.isFinite(atMs) || atMs > now || now - atMs > 15 * 60 * 1000) return null;
    return {
      at: row.at,
      toRole: row.toRole,
      opaque: row.opaque,
      classification: DELEGATION_CLASSIFICATION,
      fromRole: DELEGATION_FROM_ROLE,
    };
  }

  function normalizeDelegations(raw) {
    if (!Array.isArray(raw) || raw.length > 16) return [];
    var out = [];
    var keys = new Set();
    for (var i = 0; i < raw.length; i++) {
      var norm = normalizeDelegationRow(raw[i]);
      if (!norm) continue;
      var dk = delegationKey(norm);
      if (keys.has(dk)) continue;
      keys.add(dk);
      out.push(norm);
    }
    return out;
  }

  function delegationKey(row) {
    return [row.at, row.fromRole, row.toRole, row.opaque].join('~');
  }

  function resolveLocalShadowName(toRole) {
    var match = /^shadow-([0-5])$/.exec(toRole);
    if (!match) return null;
    var idx = parseInt(match[1], 10);
    var ui = global.SunlessUI;
    var list = ui && typeof ui.getAgents === 'function' ? ui.getAgents() : null;
    if (!Array.isArray(list) || !list[idx] || typeof list[idx].name !== 'string') return null;
    var name = String(list[idx].name).trim();
    return name || null;
  }

  function pickLatestDelegation(delegations) {
    if (!delegations || !delegations.length) return null;
    var sorted = delegations.slice().sort(function (a, b) {
      return String(b.at).localeCompare(String(a.at));
    });
    for (var i = 0; i < sorted.length; i++) {
      if (resolveLocalShadowName(sorted[i].toRole)) return sorted[i];
    }
    return null;
  }

  function isAssignmentPulseEligible(row, nowMs) {
    if (!row) return false;
    if (!SHADOW_SLOT_RE.test(row.toRole)) return false;
    if (!resolveLocalShadowName(row.toRole)) return false;
    var t = parseEventTimeMs(row.at);
    if (Number.isNaN(t)) return false;
    if (t > nowMs) return false;
    if (nowMs - t > MAX_EVENT_AGE_MS) return false;
    return true;
  }

  function normalizeAgentSdkHeartbeat(rawAgent, connection, nowMs) {
    if (!rawAgent || connection !== 'recent') return null;
    if (rawAgent.key !== 'grok-build' || rawAgent.state !== 'observed') return null;
    var raw = rawAgent.sdkHeartbeat;
    if (!raw || typeof raw !== 'object' || raw.kind !== SDK_HEARTBEAT_EVIDENCE_KIND) return null;
    if (typeof raw.at !== 'string' || !raw.at) return null;
    var t = Date.parse(raw.at);
    if (!Number.isFinite(t) || t > nowMs) return null;
    if (nowMs - t > SDK_HEARTBEAT_MS) return null;
    return { kind: SDK_HEARTBEAT_EVIDENCE_KIND, at: new Date(t).toISOString() };
  }

  function normalizeCoreState(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var connection = raw.connection;
    if (connection !== 'recent' && connection !== 'saved' && connection !== 'unavailable') {
      connection = 'unavailable';
    }
    var agents = Array.isArray(raw.agents) ? raw.agents : [];
    var counts = raw.counts && typeof raw.counts === 'object' ? raw.counts : {};
    var events = Array.isArray(raw.events) ? raw.events : [];
    var delegations =
      connection === 'recent' ? normalizeDelegations(raw.delegations) : [];
    var nowMs = Date.now();
    return {
      connection: connection,
      agents: agents.filter(function (a) {
        return a && typeof a.key === 'string';
      }).map(function (a) {
        var row = {
          key: a.key,
          name: typeof a.name === 'string' ? a.name : a.key,
          state: a.state,
        };
        if (a.detail != null && String(a.detail).trim() !== '') {
          row.detail = String(a.detail);
        }
        var hb = normalizeAgentSdkHeartbeat(a, connection, nowMs);
        if (hb) row.sdkHeartbeat = hb;
        return row;
      }),
      counts: {
        observedProviders: counts.observedProviders,
        reportedTasks: counts.reportedTasks,
        attention: counts.attention,
      },
      events: events.filter(function (e) {
        return e && e.key != null;
      }).map(function (e) {
        var row = {
          key: e.key,
          type: e.type,
          label: e.label,
          agent: e.agent,
          at: e.at,
        };
        if (e.actionable === true) row.actionable = true;
        return row;
      }),
      delegations: delegations,
    };
  }

  function parseEventTimeMs(at) {
    if (at == null || at === '') return NaN;
    if (typeof at === 'number' && Number.isFinite(at)) return at;
    var t = Date.parse(String(at));
    return Number.isFinite(t) ? t : NaN;
  }

  function isPulseEligibleEvent(ev, nowMs) {
    if (!ev || ev.key == null) return false;
    var type = ev.type != null ? String(ev.type).toLowerCase() : '';
    if (!PULSE_EVENT_TYPES[type]) return false;
    var agent = ev.agent;
    if (!agent || KNOWN_AGENT_KEYS.indexOf(agent) < 0) return false;
    var t = parseEventTimeMs(ev.at);
    if (Number.isNaN(t)) return false;
    if (t > nowMs + FUTURE_SKEW_MS) return false;
    if (nowMs - t > MAX_EVENT_AGE_MS) return false;
    return true;
  }

  function prefersReducedMotion() {
    if (typeof global.matchMedia !== 'function') return false;
    try {
      return global.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch (err) {
      return false;
    }
  }

  /**
   * Pure pulse planning for tests and ingest (does not mutate seen set).
   * @returns {{ pulse: boolean, clearSignal: boolean, seedLiveWithoutPulse: boolean, pulseEventKey: string|null }}
   */
  function planEventPulse(input) {
    var connection = input.connection;
    var priorConnection = input.priorConnection;
    var historicalLoaded = input.historicalLoaded;
    var events = input.events || [];
    var seen = input.seenEventKeys || new Set();
    var skipSignal = !!input.skipSignal;
    var nowMs = typeof input.nowMs === 'number' ? input.nowMs : Date.now();
    var reduced = !!input.prefersReducedMotion;

    var clearSignal = connection !== 'recent';
    if (clearSignal) {
      return {
        pulse: false,
        clearSignal: true,
        seedLiveWithoutPulse: false,
        pulseEventKey: null,
      };
    }

    if (!historicalLoaded) {
      return {
        pulse: false,
        clearSignal: false,
        seedLiveWithoutPulse: true,
        pulseEventKey: null,
      };
    }

    var seedLiveWithoutPulse = priorConnection !== 'recent';
    if (seedLiveWithoutPulse || skipSignal || reduced) {
      return {
        pulse: false,
        clearSignal: false,
        seedLiveWithoutPulse: seedLiveWithoutPulse,
        pulseEventKey: null,
      };
    }

    for (var i = 0; i < events.length; i++) {
      var ev = events[i];
      if (!isPulseEligibleEvent(ev, nowMs)) continue;
      var k = String(ev.key);
      if (seen.has(k)) continue;
      return {
        pulse: true,
        clearSignal: false,
        seedLiveWithoutPulse: false,
        pulseEventKey: k,
      };
    }

    return {
      pulse: false,
      clearSignal: false,
      seedLiveWithoutPulse: false,
      pulseEventKey: null,
    };
  }

  /**
   * Assignment receipts are distinct from ledger message delivery pulses.
   * @returns {{ pulse: boolean, clearSignal: boolean, seedLiveWithoutPulse: boolean, pulseDelegationKey: string|null, pulseToRole: string|null }}
   */
  function planAssignmentPulse(input) {
    var connection = input.connection;
    var priorConnection = input.priorConnection;
    var historicalLoaded = input.historicalLoaded;
    var delegations = input.delegations || [];
    var seen = input.seenDelegationKeys || new Set();
    var skipSignal = !!input.skipSignal;
    var nowMs = typeof input.nowMs === 'number' ? input.nowMs : Date.now();
    var reduced = !!input.prefersReducedMotion;
    var resolveName = input.resolveLocalShadowName || resolveLocalShadowName;

    var clearSignal = connection !== 'recent';
    if (clearSignal) {
      return {
        pulse: false,
        clearSignal: true,
        seedLiveWithoutPulse: false,
        pulseDelegationKey: null,
        pulseToRole: null,
      };
    }

    if (!historicalLoaded) {
      return {
        pulse: false,
        clearSignal: false,
        seedLiveWithoutPulse: true,
        pulseDelegationKey: null,
        pulseToRole: null,
      };
    }

    var seedLiveWithoutPulse = priorConnection !== 'recent';
    if (seedLiveWithoutPulse || skipSignal || reduced) {
      return {
        pulse: false,
        clearSignal: false,
        seedLiveWithoutPulse: seedLiveWithoutPulse,
        pulseDelegationKey: null,
        pulseToRole: null,
      };
    }

    var sorted = delegations.slice().sort(function (a, b) {
      return String(b.at).localeCompare(String(a.at));
    });
    for (var i = 0; i < sorted.length; i++) {
      var row = sorted[i];
      if (!isAssignmentPulseEligible(row, nowMs)) continue;
      if (!resolveName(row.toRole)) continue;
      var dk = delegationKey(row);
      if (seen.has(dk)) continue;
      return {
        pulse: true,
        clearSignal: false,
        seedLiveWithoutPulse: false,
        pulseDelegationKey: dk,
        pulseToRole: row.toRole,
      };
    }

    return {
      pulse: false,
      clearSignal: false,
      seedLiveWithoutPulse: false,
      pulseDelegationKey: null,
      pulseToRole: null,
    };
  }

  function rememberSeenKey(ms, key) {
    if (key == null) return;
    var k = String(key);
    if (ms.seenEventKeys.has(k)) return;
    ms.seenEventKeys.add(k);
    ms.seenEventKeysOrder.push(k);
    while (ms.seenEventKeysOrder.length > SEEN_KEY_CAP) {
      var old = ms.seenEventKeysOrder.shift();
      ms.seenEventKeys.delete(old);
    }
  }

  function markEventsSeen(ms, events) {
    if (!events) return;
    events.forEach(function (e) {
      if (e && e.key != null) rememberSeenKey(ms, String(e.key));
    });
  }

  function rememberSeenDelegation(ms, key) {
    rememberSeenKey(
      { seenEventKeys: ms.seenDelegationKeys, seenEventKeysOrder: ms.seenDelegationKeysOrder },
      key
    );
  }

  function markDelegationsSeen(ms, delegations) {
    if (!delegations) return;
    delegations.forEach(function (d) {
      if (d && d.opaque != null) rememberSeenDelegation(ms, delegationKey(d));
    });
  }

  function ledgerMotionPolicy(pendingBaseline, connection, ledgerReceipt) {
    if (connection !== 'recent') return { pending: true, mayPulse: false };
    if (!ledgerReceipt) return { pending: pendingBaseline, mayPulse: false };
    return { pending: false, mayPulse: !pendingBaseline };
  }

  function createMountState() {
    return {
      root: null,
      selectedAgentKey: null,
      selectedShadowRole: null,
      hasLiveShadowLedger: false,
      currentTaskAction: null,
      currentTaskUnavailable: false,
      coreState: null,
      seenEventKeys: new Set(),
      seenEventKeysOrder: [],
      seenDelegationKeys: new Set(),
      seenDelegationKeysOrder: [],
      historicalLoaded: false,
      pendingLedgerBaseline: true,
      priorConnection: null,
      signalActive: false,
      signalTimer: null,
      assignmentSignalActive: false,
      assignmentSignalTimer: null,
      assignmentPulseToRole: null,
      onCoreState: null,
      onLedgerState: null,
      onVisibilityChange: null,
      visibilityObserver: null,
      recordedTaskAction: null,
      renderPending: false,
      hasRendered: false,
      recordedTaskUnavailable: false,
      activeRoles: [],
      strikes: new Map(),
      ambientElapsed: 0,
      ambientFrame: null,
      ambientLast: null,
      ambientPaused: false,
      ambientParts: null,
      ambientPref: null,
      ambientLane: null,
    };
  }

  function renderConfiguredLocalShadowHub(cx, cy, rOrbit, connection, slots, activeRoles) {
    if (!slots.length) return '';
    var junction = [cx, cy + 2];
    var classes = 'sl-core-local-shadow-hub' + (connection === 'recent' ? '' : ' sl-core-local-shadow-hub--inactive');
    var parts = ['<g class="' + classes + '"><g aria-hidden="true">'];
    parts.push('<path class="sl-core-local-shadow-trunk" d="' + polylinePath([
      [cx, cy - rOrbit], junction,
    ]) + '"/>');
    slots.forEach(function (slot) {
      // A working receiver is electrically independent after handoff.
      if ((activeRoles || []).includes(slot.role)) return;
      parts.push('<line class="sl-core-local-shadow-stem" data-shadow-slot="' + slot.role.slice(-1) +
        '" x1="' + junction[0] + '" y1="' + junction[1] +
        '" x2="' + slot.x + '" y2="' + slot.y + '"/>');
    });
    parts.push('</g>');
    parts.push('</g>');
    return parts.join('');
  }

  function orbitTransform(point) {
    return 'translate(' + point.x.toFixed(3) + ' ' + point.y.toFixed(3) + ')';
  }

  function renderOrbitLayer(slots, assignment, front, activeRoles) {
    return '<g class="sl-core-orbit-' + (front ? 'front' : 'back') + '">' +
      slots.filter(function (slot) { return (slot.depth >= 0) === front; }).map(function (slot) {
        var focused = assignment?.toRole === slot.role;
        var label = escapeHtml(slot.name);
        return '<g class="sl-core-local-shadow-slot sl-core-shadow-orbit-slot' +
          (focused ? ' sl-core-local-shadow-slot--focused' : '') +
          ((activeRoles || []).includes(slot.role) ? ' sl-core-shadow-orbit-slot--assigned' : '') +
          '" data-shadow-slot="' + slot.role.slice(-1) + '" transform="' + orbitTransform(slot) +
          '" role="img" aria-label="' + label + ' · Sunless local slot"><title>' +
          label + ' · Sunless local slot</title>' +
          '<ellipse class="sl-core-shadow-footprint" cx="0" cy="0" rx="2.2" ry="0.9"/>' +
          '<path class="sl-core-shadow-shard sl-core-shadow-shard--lit" d="M 0 -5.8 L -1.9 -2.65 L 0 -1.65 Z"/>' +
          '<path class="sl-core-shadow-shard sl-core-shadow-shard--dark" d="M 0 -5.8 L 1.9 -2.65 L 0 -1.65 Z"/>' +
          '<circle class="sl-core-local-shadow-point" cx="0" cy="-2.55" r="0.01"/></g>';
      }).join('') + '</g>';
  }

  // Nameplates stay on a separate plane so the monolith never cuts a word in half.
  function orbitLabelOpacity(point) {
    if (point.depth >= 0) return '1';
    return (0.68 + 0.32 * Math.min(1, Math.abs(point.x - 50) / 17)).toFixed(3);
  }

  function renderOrbitLabels(slots) {
    return '<g aria-hidden="true">' + slots.map(function (slot) {
      return '<text class="sl-core-shadow-orbit-label" data-shadow-slot="' + slot.role.slice(-1) +
        '" transform="' + orbitTransform(slot) + '" opacity="' + orbitLabelOpacity(slot) +
        '" y="3.6">' + escapeHtml(slot.name) + '</text>';
    }).join('') + '</g>';
  }

  function chargePose(elapsed, key, echo) {
    // Steady, continuous travel around each shard. The shared ambient clock
    // already freezes on reduced motion, Pause and hidden or background views.
    var theta = (elapsed % 2400) / 2400 * 2 * Math.PI + Number(key) * .53 +
      (echo ? Math.PI : 0);
    return 'translate(' + (Math.cos(theta) * .65).toFixed(3) + ' ' +
      (Math.sin(theta) * .72).toFixed(3) + ')';
  }

  function renderShadowCharge(slot, elapsed, waitingForImpact) {
    var key = slot.role.slice(-1);
    return '<g class="sl-core-shadow-charge" aria-hidden="true"' + (waitingForImpact ? ' visibility="hidden"' : '') + ' data-shadow-slot="' + key +
      '" transform="' + orbitTransform(slot) + '">' +
      '<path class="sl-core-shadow-charge-rim" d="M -2.9 -1.8 L -3.25 -3.25 L -0.8 -7.1 M 2.9 -1.78 L 3.25 -3.25 L 0.8 -7.1"/>' +
      '<path class="sl-core-shadow-charge-arc" d="M -4.3 -3.0 L -3.0 -4.0 L -3.45 -4.65 L -1.66 -5.8" ' +
      'transform="' + chargePose(elapsed, key, false) + '"/>' +
      '<path class="sl-core-shadow-charge-arc sl-core-shadow-charge-arc--echo" d="M 1.28 -1.4 L 3.8 -2.2 L 3.24 -2.9 L 4.25 -4.0" ' +
      'transform="' + chargePose(elapsed, key, true) + '"/></g>';
  }

  // Trace real SVG geometry rather than a dash offset. The leader and the
  // extinguishing tail follow arc distance, even on a short or oblique strike.
  var STRIKE_IMPACT_MS = 350;
  var STRIKE_END_MS = 560;
  function strikeNow() { return global.performance?.now?.() ?? Date.now(); }
  function bounded(n) { return Math.max(0, Math.min(1, n)); }

  function traceSection(points, from, to) {
    var distance = [0];
    for (var i = 1; i < points.length; i++) {
      distance.push(distance[i-1] + Math.hypot(points[i][0]-points[i-1][0], points[i][1]-points[i-1][1]));
    }
    var total = distance[distance.length-1];
    function tip(fraction) {
      var d = fraction * total;
      for (var i = 1; i < points.length; i++) {
        if (d <= distance[i]) {
          var f = (d - distance[i-1]) / (distance[i] - distance[i-1] || 1);
          return [points[i-1][0] + (points[i][0]-points[i-1][0])*f,
            points[i-1][1] + (points[i][1]-points[i-1][1])*f];
        }
      }
      return points[points.length-1];
    }
    var segment = [tip(from)];
    for (var j = 1; j < points.length-1; j++) {
      if (distance[j] > from*total && distance[j] < to*total) segment.push(points[j]);
    }
    var head = tip(to);
    segment.push(head);
    return {path: polylinePath(segment), head: head, distances: distance, total: total};
  }

  function activeBoltGeometry(slot, age) {
    var dx = slot.x - 50, dy = slot.y - 2.55 - 12;
    var len = Math.hypot(dx, dy) || 1;
    var side = Number(slot.role.slice(-1)) % 2 ? -1 : 1;
    function at(f, w) {
      return [50 + dx*f + dy/len*w*side, 12 + dy*f - dx/len*w*side];
    }
    // Two decisively angular elbows, with one short, finer echo channel.
    var p = [at(0,0), at(.32,-.7), at(.29,1.15), at(.63,-.58),
      at(.58,1.88), at(.80,.53), at(1,0)];
    var advance = bounded(age / STRIKE_IMPACT_MS);
    var tail = bounded((age - STRIKE_IMPACT_MS - 18) / (STRIKE_END_MS - STRIKE_IMPACT_MS - 18));
    var channel = traceSection(p, tail, advance);
    var junction = channel.distances[3] / channel.total;
    var forkProgress = bounded((advance-junction) / .22);
    var fork = tail < junction && forkProgress > 0
      ? traceSection([p[3], at(.70,-2.6), at(.68,-2.12), at(.77,-3.6)], 0, forkProgress).path : '';
    return {path: channel.path, branch: fork, head: channel.head,
      opacity: (1 - tail*tail).toFixed(3)};
  }

  function renderActiveBolt(slot, age) {
    var g = activeBoltGeometry(slot, age ?? STRIKE_IMPACT_MS);
    return '<g class="sl-core-active-bolt" data-shadow-slot="' + slot.role.slice(-1) +
      '" aria-hidden="true" opacity="' + g.opacity + '">' +
      '<path class="sl-core-active-bolt-halo" d="' + g.path + '"/>' +
      '<path class="sl-core-active-bolt-body" d="' + g.path + '"/>' +
      '<path class="sl-core-active-bolt-branch" d="' + g.branch + '"/>' +
      '<path class="sl-core-active-bolt-highlight sl-core-active-bolt-spine" d="' + g.path + '"/>' +
      '<circle class="sl-core-strike-head" r=".58" cx="' + g.head[0].toFixed(3) +
      '" cy="' + g.head[1].toFixed(3) + '"/></g>';
  }

  function hoverTransform(elapsed, key) {
    var offset = key === 'dot' ? 0 : Math.PI * 0.75;
    var lift = 2.35 + Math.sin(elapsed / 4300 * 2 * Math.PI + offset) * 0.85;
    return 'translate(0 ' + (-lift).toFixed(3) + ')';
  }

  function nexusSvg(state, selectedKey, assignmentGraph, elapsed, activeRoles, strikes) {
    var cx = 50;
    var cy = 50;
    var rOrbit = 38;
    var agents = (state && state.agents) || [];
    var agentByKey = {};
    agents.forEach(function (a) {
      agentByKey[a.key] = a;
    });

    var parts = [];
    var localSlots = configuredLocalShadowSlots(cx, cy, elapsed);
    var graphLabel = 'Intelligence nexus graph';
    var activeNames = localSlots.filter(function (slot) {
      return (activeRoles || []).includes(slot.role);
    }).map(function (slot) { return slot.name; });
    if (activeNames.length) graphLabel += '. Active Sunless turns: ' + activeNames.join(', ');
    if (localSlots.length) graphLabel += '. Ambient orbit, not live task activity. Sunless local shadows: ' + localSlots.map(function (slot) { return slot.name; }).join(', ');
    parts.push(
      '<svg class="sl-core-graph" viewBox="0 0 100 100" role="img" aria-label="' + escapeHtml(graphLabel) + '">'
    );

    parts.push(
      '<defs>' +
      '<linearGradient id="sl-core-stage-top-grad" x1="16%" y1="4%" x2="78%" y2="100%">' +
        '<stop offset="0%" class="sl-core-grad-stop-top-a"/><stop offset="55%" class="sl-core-grad-stop-top-mid"/>' +
        '<stop offset="100%" class="sl-core-grad-stop-top-b"/>' +
      '</linearGradient>' +
      '<linearGradient id="sl-core-moon-crown" x1="4%" y1="9%" x2="98%" y2="91%">' +
        '<stop class="sl-core-moon-stop-silver"/><stop offset="100%" class="sl-core-moon-stop-slate"/>' +
      '</linearGradient>' +
      '<linearGradient id="sl-core-moon-face-key" x1="20%" y1="0%" x2="100%" y2="95%">' +
        '<stop class="sl-core-moon-stop-key"/><stop offset="60%" class="sl-core-moon-stop-blue"/>' +
        '<stop offset="100%" class="sl-core-moon-stop-indigo"/>' +
      '</linearGradient>' +
      '<linearGradient id="sl-core-moon-face-mid" x1="15%" y1="0%" x2="80%" y2="100%">' +
        '<stop class="sl-core-moon-stop-blue"/><stop offset="100%" class="sl-core-moon-stop-violet"/>' +
      '</linearGradient>' +
      '<linearGradient id="sl-core-moon-face-deep" x1="4%" y1="0%" x2="99%" y2="100%">' +
        '<stop class="sl-core-moon-stop-indigo"/><stop offset="100%" class="sl-core-moon-stop-deep"/>' +
      '</linearGradient>' +
      '<radialGradient id="sl-core-moon-floor-wash">' +
        '<stop class="sl-core-moon-stop-wash"/><stop offset="55%" class="sl-core-moon-stop-bounce"/>' +
        '<stop offset="100%" class="sl-core-moon-stop-bounce-edge"/>' +
      '</radialGradient>' +
      '</defs>' +
      '<ellipse aria-hidden="true" class="sl-core-ambient-wash" cx="49" cy="63" rx="49" ry="28" fill="url(#sl-core-moon-floor-wash)"/>'
    );

    parts.push(renderOperationsStage(cx, cy));

    var connection = state && state.connection ? state.connection : 'unavailable';
    parts.push(
      renderConfiguredLocalShadowHub(cx, cy, rOrbit, connection, localSlots, activeRoles)
    );

    parts.push(renderOrbitLayer(localSlots, assignmentGraph, false, activeRoles));
    parts.push(renderCentralMonolith(cx, cy));
    parts.push(renderOrbitLayer(localSlots, assignmentGraph, true, activeRoles));
    (activeRoles || []).forEach(function (role) {
      var slot = localSlots.find(function (entry) { return entry.role === role; });
      if (slot) {
        var start = strikes?.get(role);
        var age = start == null ? Infinity : Math.max(0, strikeNow() - start);
        if (age < STRIKE_END_MS) parts.push(renderActiveBolt(slot, age));
        parts.push(renderShadowCharge(slot, elapsed || 0, age < STRIKE_IMPACT_MS));
      }
    });
    parts.push(renderOrbitLabels(localSlots));
    parts.push('<path class="sl-core-signal-ring" d="M 42 55 L 49 59 L 59 54" aria-hidden="true"/>');

    KNOWN_AGENT_KEYS.forEach(function (key) {
      var layout = NODE_LAYOUT[key];
      var agent = agentByKey[key];
      var px = cx + Math.cos(layout.angle) * rOrbit;
      var py = cy + Math.sin(layout.angle) * rOrbit;
      var mx = cx + Math.cos(layout.angle + 0.12) * (rOrbit * 0.55);
      var my = cy + Math.sin(layout.angle + 0.12) * (rOrbit * 0.55);

      var savedGraph = state && state.connection === 'saved';
      var dim = !agent && !savedGraph;
      var selected = selectedKey === key;
      var st = agent ? stateLabel(agent.state) : null;
      var bodyClass = 'sl-core-node-body';
      if (dim) bodyClass += ' sl-core-node-body--dim';
      if (selected) bodyClass += ' sl-core-node-body--selected';

      var opacity = layout.intensity;
      if (!savedGraph && agent && st === 'stale') opacity *= 0.55;
      if (!savedGraph && agent && st === null) opacity *= 0.5;

      parts.push('<g data-agent-key="' + escapeHtml(key) + '">' +
        '<g class="sl-core-hub-material" opacity="' + opacity + '">');
      parts.push(renderAgentHubPedestal(px, py, selected, key));
      parts.push('<circle class="sl-core-node-ring" cx="' + px + '" cy="' + py + '" r="0.01" aria-hidden="true"/>');

      var hovers = key !== 'sunless';
      if (hovers) parts.push('<g class="sl-core-provider-hover-icon" data-hover-key="' + key +
        '" transform="' + hoverTransform(elapsed || 0, key) + '">');
      if (layout.shape === 'circle') {
        parts.push(
          '<circle class="' +
            bodyClass +
            '" cx="' +
            px +
            '" cy="' +
            py +
            '" r="2.8"/>'
        );
      } else if (layout.shape === 'diamond') {
        parts.push(
          '<polygon class="' +
            bodyClass +
            '" points="' +
            px +
            ',' +
            (py - 3.2) +
            ' ' +
            (px + 2.6) +
            ',' +
            py +
            ' ' +
            px +
            ',' +
            (py + 3.2) +
            ' ' +
            (px - 2.6) +
            ',' +
            py +
            '"/>'
        );
      } else {
        var h = 3;
        var w = 2.6;
        parts.push(
          '<polygon class="' +
            bodyClass +
            '" points="' +
            px +
            ',' +
            (py - h) +
            ' ' +
            (px + w) +
            ',' +
            (py - h * 0.5) +
            ' ' +
            (px + w) +
            ',' +
            (py + h * 0.5) +
            ' ' +
            px +
            ',' +
            (py + h) +
            ' ' +
            (px - w) +
            ',' +
            (py + h * 0.5) +
            ' ' +
            (px - w) +
            ',' +
            (py - h * 0.5) +
            '"/>'
        );
      }

      if (hovers) parts.push('</g>');
      parts.push('</g>');
      var name = agent && agent.name ? agent.name : ({sunless:'Sunless',dot:'Dot','grok-build':'Grok Build'})[key];
      var labelClass = dim ? 'sl-core-node-label sl-core-node-label--muted' : 'sl-core-node-label';
      parts.push('<text class="' + labelClass + '" x="' + px + '" y="' + (py + 7.3) +
        '">' + escapeHtml(name) + '</text>');
      parts.push('</g>');
    });

    parts.push('</svg>');
    return parts.join('');
  }

  function renderRecordedAssignment(
    delegations,
    connection,
    assignmentSignalActive,
    pulseToRole,
    graphAccentActive,
    recordedAction
  ) {
    if (connection !== 'recent') return '';
    var latest = pickLatestDelegation(delegations);
    if (!latest) return '';
    var shadowName = resolveLocalShadowName(latest.toRole);
    if (!shadowName) return '';
    var routeClass = 'sl-core-assignment-route';
    if (
      assignmentSignalActive &&
      pulseToRole === latest.toRole &&
      !graphAccentActive
    ) {
      routeClass += ' sl-core-assignment-route--signal';
    }
    var timeText = formatTime(latest.at);
    var viewBtn = recordedAction
      ? ' <button type="button" class="sl-core-recorded-task-btn">View recorded task</button>'
      : '';
    return (
      '<p class="sl-core-recorded-assignment">' +
      '<span class="sl-core-recorded-assignment-label">Recorded assignment</span> ' +
      '<span class="' +
      routeClass +
      '">' +
      '<span class="sl-core-assignment-from">Sunless</span> ' +
      '<span class="sl-core-assignment-arrow" aria-hidden="true">→</span> ' +
      '<span class="sl-core-assignment-to">' +
      escapeHtml(shadowName) +
      '</span>' +
      (timeText
        ? '<time class="sl-core-assignment-time" datetime="' +
          escapeHtml(String(latest.at)) +
          '">' +
          timeText +
          '</time>'
        : '') +
      '</span>' +
      viewBtn +
      '<span class="sl-core-assignment-note">Local shadow slot · not message delivery</span>' +
      '</p>'
    );
  }

  function renderSavedDisconnectNote(connection) {
    if (connection !== 'saved') return '';
    return (
      '<p class="sl-core-empty">The bridge cannot confirm current activity. Only saved history is shown.</p>'
    );
  }

  function renderCounts(counts, connection) {
    if (connection === 'unavailable' || connection === 'saved' || !counts) return '';
    var items = [];
    if (typeof counts.reportedTasks === 'number') {
      items.push('<div><dt>Reported work</dt><dd>' + counts.reportedTasks + '</dd></div>');
    }
    if (typeof counts.observedProviders === 'number') {
      items.push('<div><dt>SDK heartbeat</dt><dd>' + counts.observedProviders + '</dd></div>');
    }
    if (typeof counts.attention === 'number' && counts.attention > 0) {
      items.push(
        '<div><dt>Needs attention</dt><dd><button type="button" class="sl-core-attention-btn" aria-label="Open Command filtered to work that needs attention">' +
          counts.attention +
          '</button></dd></div>'
      );
    } else if (typeof counts.attention === 'number') {
      items.push('<div><dt>Attention</dt><dd>' + counts.attention + '</dd></div>');
    }
    if (!items.length) return '';
    return (
      '<dl class="sl-core-counts" aria-label="Bridge evidence counts">' +
      items.join('') +
      '</dl>' +
      '<p class="sl-core-counts-note">Bridge-reported work vs observed SDK heartbeat.</p>'
    );
  }

  function renderAgentButtons(agents, selectedKey, connection) {
    if (connection === 'unavailable') {
      return '<p class="sl-core-empty">Agents unavailable while disconnected.</p>';
    }
    if (!agents.length) {
      return '<p class="sl-core-empty">No agents reported.</p>';
    }
    return agents
      .map(function (a) {
        var stateText = connection === 'recent' ? agentStateDisplay(a.state) : '';
        var pressed = selectedKey === a.key ? 'true' : 'false';
        var label = a.name || a.key;
        return (
          '<button type="button" class="sl-core-agent-btn" data-agent-key="' +
          escapeHtml(a.key) +
          '" aria-pressed="' +
          pressed +
          '">' +
          escapeHtml(label) +
          (stateText
            ? '<span class="sl-core-agent-state">' + escapeHtml(stateText) + '</span>'
            : '') +
          '</button>'
        );
      })
      .join('');
  }

  function eventsForAgent(events, agentKey) {
    if (!agentKey || !Array.isArray(events)) return [];
    return events.filter(function (e) {
      return e.agent === agentKey;
    });
  }

  function renderSdkHeartbeatStatus(agent, connection, nowMs) {
    if (connection !== 'recent' || !agent || agent.key !== 'grok-build' || agent.state !== 'observed') {
      return '';
    }
    var norm = normalizeAgentSdkHeartbeat(agent, connection, nowMs);
    if (!norm) return '';
    var timeText = formatTime(norm.at, true);
    return (
      '<li><span class="sl-core-label">Last SDK heartbeat</span> ' +
      '<time datetime="' +
      escapeHtml(norm.at) +
      '">' +
      (timeText ? escapeHtml(timeText) : '') +
      '</time></li>'
    );
  }

  function renderDetail(agent, allEvents, connection) {
    if (connection === 'unavailable') {
      return (
        '<p class="sl-core-empty">Core state unavailable. Reconnect to inspect agents and history.</p>'
      );
    }
    if (!agent) {
      return '<p class="sl-core-empty">Select an agent to inspect its event history.</p>';
    }

    var evts = eventsForAgent(allEvents, agent.key);
    var historyHtml;
    if (!evts.length) {
      historyHtml = '<p class="sl-core-history-empty">No events for this agent.</p>';
    } else {
      historyHtml =
        '<ul class="sl-core-history" aria-label="Event history">' +
        evts
          .slice()
          .reverse()
          .map(function (e) {
            var lbl = e.label || e.type || 'Event';
            var t = formatTime(e.at);
            var body =
              '<span class="sl-core-history-label">' +
              escapeHtml(String(lbl)) +
              '</span>' +
              (t ? '<time datetime="' + escapeHtml(String(e.at)) + '">' + t + '</time>' : '');
            if (e.actionable === true && connection === 'recent' && /^[0-9A-Za-z._~:-]{1,140}$/.test(String(e.key))) {
              return (
                '<li><button type="button" class="sl-core-history-item" data-event-key="' +
                escapeHtml(String(e.key)) +
                '">' +
                body +
                '</button></li>'
              );
            }
            return '<li><div>' + body + '</div></li>';
          })
          .join('') +
        '</ul>';
    }

    if (connection === 'saved') {
      return '<h3>History</h3>' + historyHtml;
    }

    var statusItems = [];
    statusItems.push(
      '<li><span class="sl-core-label">Agent</span> ' + escapeHtml(agent.name || agent.key) + '</li>'
    );
    var stateDisplay = agentStateDisplay(agent.state);
    if (stateDisplay) {
      statusItems.push(
        '<li><span class="sl-core-label">State</span> ' + escapeHtml(stateDisplay) + '</li>'
      );
    }
    var heartbeatStatus = renderSdkHeartbeatStatus(agent, connection, Date.now());
    if (heartbeatStatus) statusItems.push(heartbeatStatus);
    if (agent.detail != null && String(agent.detail).trim() !== '') {
      statusItems.push(
        '<li><span class="sl-core-label">Detail</span> ' + escapeHtml(String(agent.detail)) + '</li>'
      );
    }

    return (
      '<h3 id="sl-core-detail-heading">Inspector</h3>' +
      '<ul class="sl-core-status-list" aria-labelledby="sl-core-detail-heading">' +
      statusItems.join('') +
      '</ul>' +
      '<h3>History</h3>' +
      historyHtml
    );
  }

  function renderAmbientToggle(ms) {
    var action = ms.ambientPaused ? 'Resume motion' : 'Pause motion';
    return '<button type="button" class="sl-core-ambient-toggle" aria-label="' + action +
      '" aria-pressed="' + ms.ambientPaused + '">' + action + '</button>';
  }

  function recordedActionFor(ms) {
    var state = ms.coreState;
    var latest = state?.connection === 'recent' && !ms.recordedTaskUnavailable
      ? pickLatestDelegation(state.delegations) : null;
    var opener = latest ? global.SunlessCoreEvents?.createRecordedTaskOpener?.(global, latest) : null;
    return opener ? { key: delegationKey(latest), opener: opener } : null;
  }

  function currentTaskActionFor(ms) {
    var role = ms.selectedShadowRole;
    if (!role || ms.currentTaskUnavailable || ms.coreState?.connection !== 'recent' || !ms.activeRoles.includes(role)) return null;
    var opener = activeLocalTurns?.createCurrentTaskOpener?.(global, role);
    return opener ? { role: role, opener: opener } : null;
  }

  function configuredShadows() {
    var entries = global.SunlessUI?.getAgents?.();
    if (!Array.isArray(entries)) return [];
    return entries.slice(0, LOCAL_SHADOW_SLOT_COUNT).flatMap(function (entry, index) {
      var name = typeof entry?.name === 'string' ? entry.name.trim() : '';
      var roleName = typeof entry?.role === 'string' ? entry.role.trim() : '';
      return name ? [{ role: 'shadow-' + index, name: name, roleName: roleName || 'Local shadow' }] : [];
    });
  }

  function renderLocalShadows(ms) {
    var shadows = configuredShadows();
    if (!shadows.length) return '';
    var buttons = shadows.map(function (shadow) {
      return '<button type="button" class="sl-core-shadow-btn" data-shadow-slot="' + shadow.role.slice(-1) +
        '" aria-label="Inspect ' + escapeHtml(shadow.name) + '" aria-pressed="' +
        String(ms.selectedShadowRole === shadow.role) + '">' + escapeHtml(shadow.name) + '</button>';
    }).join('');
    return '<div class="sl-core-shadow-section"><h3>Local shadows</h3>' +
      '<div class="sl-core-shadow-roster" role="group" aria-label="Local shadow selection">' + buttons + '</div></div>';
  }

  function canOpenShadowHistory(ms, role) {
    var connection = ms.coreState?.connection;
    return (connection === 'recent' || connection === 'saved') &&
      typeof global.SunlessLocalShadowActivity?.open === 'function' && !!resolveLocalShadowName(role);
  }

  function canOpenShadowWork(ms, role) {
    var connection = ms.coreState?.connection;
    return (connection === 'recent' || connection === 'saved') &&
      typeof global.SunlessCommand?.openLocalShadowWork === 'function' && !!resolveLocalShadowName(role);
  }

  function renderLocalShadowDetail(ms) {
    var selected = configuredShadows().find(function (shadow) { return shadow.role === ms.selectedShadowRole; });
    if (!selected) return '';
    var connection = ms.coreState?.connection;
    var status, detail;
    if (connection === 'saved') {
      status = 'Not confirmed · saved snapshot';
      detail = 'Saved history cannot confirm this shadow’s current work.';
    } else if (connection !== 'recent') {
      status = 'Not confirmed · unavailable';
      detail = 'Connect the local bridge to verify this shadow’s work.';
    } else if (ms.activeRoles.includes(selected.role)) {
      status = 'Working · verified';
      detail = 'Sunless has accepted local work for this shadow.';
    } else if (ms.hasLiveShadowLedger && ms.coreState.agents.some(function (agent) { return agent.key === 'sunless' && agent.state === 'ready'; })) {
      status = 'No verified active task';
      detail = 'This is a configured local shadow. No current work is confirmed on this connection.';
    } else {
      status = 'Not confirmed';
      detail = 'Waiting for the runtime and a current ledger receipt.';
    }
    return '<section class="sl-core-shadow-inspection" aria-label="Local shadow details">' +
      '<h3>' + escapeHtml(selected.name) + '</h3>' +
      '<dl><div><dt>Role</dt><dd>' + escapeHtml(selected.roleName) + '</dd></div>' +
      '<div><dt>Status</dt><dd>' + escapeHtml(status) + '</dd></div></dl>' +
      '<p>' + escapeHtml(detail) + '</p>' +
      '<div class="sl-core-shadow-actions">' +
      (ms.currentTaskAction ? '<button type="button" class="sl-core-current-task-btn">View current task in Command</button>' : '') +
      (canOpenShadowWork(ms, selected.role)
        ? '<button type="button" class="sl-core-shadow-work-btn" aria-controls="commandCenter">View assigned work</button>' : '') +
      (canOpenShadowHistory(ms, selected.role)
        ? '<button type="button" class="sl-core-shadow-history-btn" aria-controls="activityPanel">View recorded activity</button>' : '') +
      '</div>' +
      (ms.currentTaskUnavailable ? '<p class="sl-core-shadow-unavailable" role="status">Current task is no longer available.</p>' : '') +
      '</section>';
  }

  function redrawAfterReceipt(ms, changed, ledgerReceipt, checkShadow) {
    if (changed || !ms.hasRendered) { redraw(ms); return; }
    if ((ledgerReceipt || checkShadow) && ms.selectedShadowRole) {
      var current = ms.currentTaskAction;
      if (current ? !current.opener.stillValid() : !!currentTaskActionFor(ms)) { redraw(ms); return; }
    }
    if (!ledgerReceipt || !ms.coreState?.delegations?.length) return;
    // The public projection can stay identical while exact raw authority
    // changes. Preserve the read-only action's revocation even on an equal
    // visual snapshot, and never retain an obsolete witness.
    var candidate = recordedActionFor(ms);
    var shown = ms.recordedTaskAction;
    if (candidate?.key !== shown?.key || (shown && !shown.opener.stillValid())) redraw(ms);
  }

  function focusPinnedAssignment(ms, action, key) {
    var slot = ms.root?.querySelector('.sl-core-pin-slot');
    var target = ms.pinView?.key === key && (slot?.querySelector('[data-pin-action="' + action + '"]') ||
      slot?.querySelector('[data-pin-action="remove"]'));
    var fallback = ms.root?.ownerDocument?.getElementById('coreMount');
    var focus = target || fallback;
    focus?.focus({ preventScroll: true });
    return !!focus && ms.root.ownerDocument.activeElement === focus;
  }

  function returnToPinnedAssignment(ms, key) {
    var doc = ms.root?.ownerDocument;
    if (!ms.root?.isConnected || doc.hidden || doc.querySelector('dialog[open]')) return false;
    if (ms.ambientLane?.hidden) doc.getElementById('viewCore')?.click();
    if (isCoreHidden(ms)) return false;
    if (ms.renderPending) redraw(ms);
    syncPinnedAssignment(ms);
    return focusPinnedAssignment(ms, 'open', key);
  }

  function syncPinnedAssignment(ms) {
    if (!ms.root || isCoreHidden(ms)) return;
    var slot = ms.root.querySelector('.sl-core-pin-slot');
    if (!slot) return;
    var pin = global.SunlessCoreEvents?.currentAssignmentPin?.(global);
    var name = Number.isInteger(pin?.slot) ? resolveLocalShadowName('shadow-' + pin.slot) : null;
    var status = name ? pin.status : 'unavailable';
    var fingerprint = pin ? [status, name, name && pin.title].join('\0') : '';
    if (ms.pinView && slot === ms.pinView.slot && pin?.key === ms.pinView.key && fingerprint === ms.pinView.fingerprint) return;
    var focus = slot.contains(slot.ownerDocument.activeElement) ? slot.ownerDocument.activeElement.dataset.pinAction : null;
    var priorKey = ms.pinView?.key;
    ms.pinView = { slot: slot, key: pin?.key, fingerprint: fingerprint };
    slot.hidden = !pin;
    slot.innerHTML = !pin ? '' : '<h3>Pinned assignment</h3>' +
      (status === 'unavailable' ? '<p>This pin no longer confirms an exact assignment.</p>' :
        '<strong>' + escapeHtml(pin.title) + '</strong><p>' + escapeHtml(name) + ' · ' +
        (status === 'saved' ? 'Saved record, not live' : 'Recorded assignment') + '</p>') +
      '<div class="sl-core-pin-actions">' +
      (status === 'unavailable' ? '' : '<button type="button" data-pin-action="open" aria-controls="commandCenter">Inspect pinned assignment</button>') +
      '<button type="button" data-pin-action="remove">Unpin assignment</button></div>';
    if (pin) {
      slot.querySelector('[data-pin-action="open"]')?.addEventListener('click', function (event) {
        if (isCoreHidden(ms) || !slot.contains(event.currentTarget) || !ms.root?.contains(slot)) return;
        if (pin.open(function () { return returnToPinnedAssignment(ms, pin.key); })) return;
        syncPinnedAssignment(ms);
        focusPinnedAssignment(ms, 'open', pin.key);
      });
      slot.querySelector('[data-pin-action="remove"]')?.addEventListener('click', function (event) {
        if (isCoreHidden(ms) || !slot.contains(event.currentTarget) || !ms.root?.contains(slot)) return;
        if (pin.remove()) focusPinnedAssignment(ms, 'remove', pin.key);
      });
    }
    if (focus) focusPinnedAssignment(ms, focus, priorKey);
  }

  function renderRoot(ms) {
    var state = ms.coreState;
    ms.currentTaskAction = currentTaskActionFor(ms);
    var roster = renderLocalShadows(ms);
    var shadowDetail = renderLocalShadowDetail(ms);
    if (!state) {
      return (
        '<div class="sl-core-graph-wrap">' +
        nexusSvg(null, null, null, ms.ambientElapsed) + renderAmbientToggle(ms) +
        '</div>' +
        '<aside class="sl-core-inspector" aria-label="Intelligence inspector">' +
        '<div class="sl-core-inspector-header">' +
        '<h2 class="sl-core-inspector-title">Intelligence Core</h2>' +
        '<p class="sl-core-connection sl-core-connection--unavailable">No bridge data</p>' +
        '</div>' +
        '<section class="sl-core-pin-slot" aria-label="Pinned assignment" hidden></section>' +
        '<div class="sl-core-detail-panel" tabindex="-1">' +
        roster + (shadowDetail || '<p class="sl-core-empty">Waiting for bridge connection or saved snapshot.</p>') +
        '</div>' +
        '</aside>'
      );
    }

    var conn = state.connection;
    var connClass = 'sl-core-connection sl-core-connection--' + conn;
    var graphWrapClass =
      'sl-core-graph-wrap' + (ms.signalActive && !ms.assignmentSignalActive ? ' sl-core-signal-active' : '');
    var selected = ms.selectedAgentKey;
    var selectedAgent = null;
    if (selected) {
      selectedAgent = state.agents.find(function (a) {
        return a.key === selected;
      });
    }
    if (selected && !selectedAgent) {
      selectedAgent = { key: selected, name: selected, state: 'unknown' };
    }

    var assignmentGraph = graphAssignmentContext(
      state.delegations,
      conn,
      ms.assignmentSignalActive,
      ms.assignmentPulseToRole
    );

    ms.recordedTaskAction = recordedActionFor(ms);

    return (
      '<div class="' +
      graphWrapClass +
      '">' +
      nexusSvg(state, selected, assignmentGraph, ms.ambientElapsed, ms.activeRoles, ms.strikes) + renderAmbientToggle(ms) +
      '</div>' +
      '<aside class="sl-core-inspector" aria-label="Intelligence inspector">' +
      '<div class="sl-core-inspector-header">' +
      '<h2 class="sl-core-inspector-title">Intelligence Core</h2>' +
      '<p class="' +
      connClass +
      '">' +
      escapeHtml(connectionLabel(conn)) +
      '</p>' +
      '</div>' +
      renderSavedDisconnectNote(conn) +
      '<section class="sl-core-pin-slot" aria-label="Pinned assignment" hidden></section>' +
      renderCounts(state.counts, conn) +
      renderRecordedAssignment(
        state.delegations,
        conn,
        ms.assignmentSignalActive,
        ms.assignmentPulseToRole,
        assignmentGraph && assignmentGraph.accentSignal,
        ms.recordedTaskAction
      ) +
      (ms.recordedTaskUnavailable ? '<p class="sl-core-empty" role="status">Recorded task unavailable</p>' : '') +
      '<div class="sl-core-agents" role="toolbar" aria-label="Agent selection">' +
      renderAgentButtons(state.agents, selected, conn) +
      '</div>' +
      '<div class="sl-core-detail-panel" tabindex="-1">' +
      roster + (shadowDetail || renderDetail(selectedAgent, state.events, conn)) +
      '</div>' +
      '</aside>'
    );
  }

  function clearSignal(ms) {
    if (ms.signalTimer) {
      clearTimeout(ms.signalTimer);
      ms.signalTimer = null;
    }
    ms.signalActive = false;
  }

  function clearAssignmentSignal(ms) {
    if (ms.assignmentSignalTimer) {
      clearTimeout(ms.assignmentSignalTimer);
      ms.assignmentSignalTimer = null;
    }
    ms.assignmentSignalActive = false;
    ms.assignmentPulseToRole = null;
  }

  function triggerEventSignal(ms) {
    if (prefersReducedMotion()) return;
    if (ms.signalActive) return;
    if (ms.assignmentSignalActive) return;
    ms.signalActive = true;
    var wrap = ms.root && ms.root.querySelector('.sl-core-graph-wrap');
    if (wrap) wrap.classList.add('sl-core-signal-active');
    ms.signalTimer = setTimeout(function () {
      clearSignal(ms);
      if (ms.root) redraw(ms);
    }, 1900);
  }

  function triggerAssignmentSignal(ms, toRole) {
    if (prefersReducedMotion() || ms.assignmentSignalActive) return;
    clearSignal(ms);
    ms.assignmentPulseToRole = toRole || null;
    ms.assignmentSignalActive = true;
    ms.assignmentSignalTimer = setTimeout(function () {
      clearAssignmentSignal(ms);
      if (ms.root) redraw(ms);
    }, ASSIGNMENT_LIGHTNING_TOTAL_MS + 40);
  }

  function ingestCoreState(ms, raw, options) {
    options = options || {};
    var next = normalizeCoreState(raw);
    var presentationChanged = JSON.stringify(next) !== JSON.stringify(ms.coreState) || !!options.hadUnavailableNotice;
    var connection = next ? next.connection : 'unavailable';
    var nowMs = Date.now();
    var reduced = prefersReducedMotion();
    var ledgerReceipt = options.ledgerReceipt === true;
    var hasLiveShadowLedger = connection === 'recent' && sawLedgerOnConnection;
    if (ms.selectedShadowRole && ms.hasLiveShadowLedger !== hasLiveShadowLedger) presentationChanged = true;
    ms.hasLiveShadowLedger = hasLiveShadowLedger;
    var policy = ledgerMotionPolicy(ms.pendingLedgerBaseline, connection, ledgerReceipt);
    ms.pendingLedgerBaseline = policy.pending;

    var oldRoles = ms.activeRoles.join(',');
    ms.activeRoles = currentActiveRoles;
    var rolesChanged = oldRoles !== ms.activeRoles.join(',');
    // No acceptance receipt, no lightning. In particular a blocked turn can
    // return to working without becoming a newly accepted turn.
    ms.strikes.forEach(function (start, role) {
      if (!ms.activeRoles.includes(role) || strikeNow() - start >= STRIKE_END_MS) ms.strikes.delete(role);
    });
    var launched = false;
    if (ledgerReceipt && connection === 'recent' && ambientCanRun(ms) &&
        typeof global.requestAnimationFrame === 'function') {
      (options.admittedRoles || []).forEach(function (role) {
        if (ms.activeRoles.includes(role)) { ms.strikes.set(role, strikeNow()); launched = true; }
      });
    }

    var previousSignal = ms.signalActive;
    var previousAssignment = ms.assignmentSignalActive;
    var hidden = ms.root?.ownerDocument?.hidden || ms.root?.closest?.('#coreLane')?.hidden;
    if (connection !== 'recent' || hidden) {
      clearSignal(ms);
      clearAssignmentSignal(ms);
    }

    if (!ledgerReceipt || connection !== 'recent') {
      ms.priorConnection = connection;
      ms.coreState = next;
      redrawAfterReceipt(ms, presentationChanged || rolesChanged ||
        previousSignal !== ms.signalActive || previousAssignment !== ms.assignmentSignalActive, ledgerReceipt, options.checkShadow);
      return;
    }
    var skipSignal = !!options.skipSignal || !policy.mayPulse || hidden;

    var assignmentPlan = planAssignmentPulse({
      connection: connection,
      priorConnection: ms.priorConnection,
      historicalLoaded: ms.historicalLoaded,
      delegations: next ? next.delegations : [],
      seenDelegationKeys: ms.seenDelegationKeys,
      skipSignal: skipSignal,
      nowMs: nowMs,
      prefersReducedMotion: reduced,
    });

    var plan = planEventPulse({
      connection: connection,
      priorConnection: ms.priorConnection,
      historicalLoaded: ms.historicalLoaded,
      events: next ? next.events : [],
      seenEventKeys: ms.seenEventKeys,
      skipSignal: skipSignal || assignmentPlan.pulse,
      nowMs: nowMs,
      prefersReducedMotion: reduced,
    });

    if (!ms.historicalLoaded && next) {
      markEventsSeen(ms, next.events);
      markDelegationsSeen(ms, next.delegations);
      ms.historicalLoaded = true;
    } else if (plan.seedLiveWithoutPulse || assignmentPlan.seedLiveWithoutPulse) {
      if (next) {
        markEventsSeen(ms, next.events);
        markDelegationsSeen(ms, next.delegations);
      }
    } else if (assignmentPlan.pulse && assignmentPlan.pulseDelegationKey) {
      rememberSeenDelegation(ms, assignmentPlan.pulseDelegationKey);
      triggerAssignmentSignal(ms, assignmentPlan.pulseToRole);
    } else if (plan.pulse && plan.pulseEventKey) {
      rememberSeenKey(ms, plan.pulseEventKey);
      triggerEventSignal(ms);
    }

    if (next && next.events) {
      markEventsSeen(ms, next.events);
    }
    if (next && next.delegations) {
      markDelegationsSeen(ms, next.delegations);
    }

    ms.priorConnection = connection;
    ms.coreState = next;
    redrawAfterReceipt(ms, launched || presentationChanged || rolesChanged ||
      previousSignal !== ms.signalActive || previousAssignment !== ms.assignmentSignalActive, ledgerReceipt, options.checkShadow);
  }

  function restoreInspectorFocus(ms, focusAgentKey, focusEventKey, focusAttentionBtn, priorAction) {
    if (priorAction && ms.recordedTaskAction?.key === priorAction.key && priorAction.opener.stillValid()) {
      var recordedBtn = ms.root.querySelector('.sl-core-recorded-task-btn');
      if (recordedBtn) {
        recordedBtn.focus({ preventScroll: true });
        return;
      }
    }
    if (focusAttentionBtn) {
      var attn = ms.root.querySelector('.sl-core-attention-btn');
      if (attn) {
        attn.focus({ preventScroll: true });
        return;
      }
    }
    if (focusEventKey) {
      var hist = Array.from(ms.root.querySelectorAll('.sl-core-history-item')).find(function (item) {
        return item.getAttribute('data-event-key') === focusEventKey;
      });
      if (hist) {
        hist.focus({ preventScroll: true });
        return;
      }
    }
    if (focusAgentKey) {
      var button = Array.from(ms.root.querySelectorAll('.sl-core-agent-btn')).find(function (item) {
        return item.getAttribute('data-agent-key') === focusAgentKey;
      });
      if (button) {
        button.focus({ preventScroll: true });
        return;
      }
    }
    var panel = ms.root.querySelector('.sl-core-detail-panel');
    if (panel && typeof panel.focus === 'function') panel.focus({ preventScroll: true });
    else ms.root.parentElement?.focus?.({ preventScroll: true });
  }

  function syncAmbientParts(ms) {
    var graph = ms.root.querySelector?.('.sl-core-graph');
    if (!graph || !graph.querySelectorAll) return;
    var stems = new Map(Array.from(graph.querySelectorAll('.sl-core-local-shadow-stem'),
      function (el) { return [el.getAttribute('data-shadow-slot'), el]; }));
    var labels = new Map(Array.from(graph.querySelectorAll('.sl-core-shadow-orbit-label'),
      function (el) { return [el.getAttribute('data-shadow-slot'), el]; }));
    var bolts = new Map(Array.from(graph.querySelectorAll('.sl-core-active-bolt'), function (el) {
      return [el.getAttribute('data-shadow-slot'), {
        el: el,
        channels: Array.from(el.querySelectorAll('.sl-core-active-bolt-halo,.sl-core-active-bolt-body,.sl-core-active-bolt-spine')),
        head: el.querySelector('.sl-core-strike-head'),
        branch: el.querySelector('.sl-core-active-bolt-branch'),
      }];
    }));
    var charges = new Map(Array.from(graph.querySelectorAll('.sl-core-shadow-charge'), function (el) {
      return [el.getAttribute('data-shadow-slot'), { el:el, arcs:Array.from(el.querySelectorAll('.sl-core-shadow-charge-arc')) }];
    }));
    ms.ambientParts = {
      slots: Array.from(graph.querySelectorAll('.sl-core-shadow-orbit-slot'), function (el) {
        var key = el.getAttribute('data-shadow-slot');
        return { el: el, key: key, stem: stems.get(key), label: labels.get(key), bolt: bolts.get(key), charge: charges.get(key) };
      }),
      front: graph.querySelector('.sl-core-orbit-front'),
      back: graph.querySelector('.sl-core-orbit-back'),
      hovers: Array.from(graph.querySelectorAll('.sl-core-provider-hover-icon')),
    };
  }

  function finishStrike(slot) {
    slot.bolt?.el.remove();
    slot.bolt = null;
    slot.charge?.el.removeAttribute('visibility');
  }

  function paintAmbient(ms) {
    var parts = ms.ambientParts;
    if (!parts) return;
    var now = strikeNow();
    parts.slots.forEach(function (slot) {
      var point = shadowOrbitPoint(50, 50, 'shadow-' + slot.key, ms.ambientElapsed);
      var layer = point.depth >= 0 ? parts.front : parts.back;
      if (layer && slot.el.parentNode !== layer) layer.appendChild(slot.el);
      var transform = orbitTransform(point);
      slot.el.setAttribute('transform', transform);
      slot.label?.setAttribute('transform', transform);
      slot.label?.setAttribute('opacity', orbitLabelOpacity(point));
      slot.stem?.setAttribute('x2', point.x.toFixed(3));
      slot.stem?.setAttribute('y2', point.y.toFixed(3));
      if (slot.charge) {
        slot.charge.el.setAttribute('transform', transform);
        slot.charge.arcs.forEach(function (arc, index) {
          arc.setAttribute('transform', chargePose(ms.ambientElapsed, slot.key, index === 1));
        });
      }
      if (slot.bolt) {
        var role = 'shadow-' + slot.key;
        var start = ms.strikes.get(role);
        var age = start == null ? Infinity : Math.max(0, now - start);
        if (age >= STRIKE_END_MS) {
          ms.strikes.delete(role);
          finishStrike(slot);
        } else {
          if (age >= STRIKE_IMPACT_MS && slot.charge?.el.hasAttribute('visibility')) {
            slot.charge.el.removeAttribute('visibility');
          }
          var g = activeBoltGeometry({x:point.x,y:point.y,role:role}, age);
          slot.bolt.el.setAttribute('opacity', g.opacity);
          slot.bolt.channels.forEach(function (channel) { channel.setAttribute('d', g.path); });
          slot.bolt.branch.setAttribute('d', g.branch);
          slot.bolt.head.setAttribute('cx', g.head[0].toFixed(3));
          slot.bolt.head.setAttribute('cy', g.head[1].toFixed(3));
        }
      }
    });
    parts.hovers.forEach(function (el) {
      el.setAttribute('transform', hoverTransform(ms.ambientElapsed, el.getAttribute('data-hover-key')));
    });
  }

  function isCoreHidden(ms) {
    return !!(ms.root?.ownerDocument?.hidden || ms.ambientLane?.hidden);
  }

  function ambientCanRun(ms) {
    return !!ms.root && !ms.ambientPaused && !ms.ambientPref?.matches && !isCoreHidden(ms);
  }

  function discardStrikes(ms) {
    ms.strikes.clear();
    ms.ambientParts?.slots.forEach(function (slot) { if (slot.bolt) finishStrike(slot); });
  }

  function syncAmbientFrame(ms) {
    if (typeof global.requestAnimationFrame !== 'function') return;
    if (!ambientCanRun(ms)) {
      discardStrikes(ms);
      if (ms.ambientFrame !== null) global.cancelAnimationFrame?.(ms.ambientFrame);
      ms.ambientFrame = null;
      ms.ambientLast = null;
      return;
    }
    if (ms.ambientFrame !== null) return;
    function tick(now) {
      ms.ambientFrame = null;
      if (!ambientCanRun(ms)) { discardStrikes(ms); ms.ambientLast = null; return; }
      if (ms.ambientLast !== null) ms.ambientElapsed += Math.min(64, Math.max(0, now - ms.ambientLast));
      ms.ambientLast = now;
      paintAmbient(ms);
      ms.ambientFrame = global.requestAnimationFrame(tick);
    }
    ms.ambientFrame = global.requestAnimationFrame(tick);
  }

  function focusShadow(ms, slot, reveal) {
    var button = Array.from(ms.root.querySelectorAll('.sl-core-shadow-btn')).find(function (item) {
      return item.getAttribute('data-shadow-slot') === slot;
    });
    button?.focus({ preventScroll: !reveal });
    return !!button;
  }

  function focusShadowAction(ms, role, action, reveal) {
    var target = ms.selectedShadowRole === role && ms.root.querySelector(action);
    if (target) {
      target.focus({ preventScroll: !reveal });
      return true;
    }
    return focusShadow(ms, role.slice(-1), reveal);
  }

  function returnToShadowAction(ms, role, name, action) {
    var doc = ms.root?.ownerDocument;
    if (!ms.root?.isConnected || doc.hidden || doc.querySelector('dialog[open]')) return false;
    var coreNav = doc.getElementById('viewCore');
    if (ms.ambientLane?.hidden) coreNav?.click();
    if (isCoreHidden(ms)) return false;
    if (ms.renderPending) redraw(ms);
    if (resolveLocalShadowName(role) === name && focusShadowAction(ms, role, action, true)) return true;
    var fallback = doc.getElementById('coreMount') || coreNav;
    fallback?.focus({ preventScroll: true });
    return !!fallback && doc.activeElement === fallback;
  }

  function redraw(ms) {
    if (!ms.root) return;
    if (isCoreHidden(ms)) { ms.renderPending = true; return; }
    ms.renderPending = false;
    ms.hasRendered = true;
    var active = ms.root.ownerDocument?.activeElement;
    var inRoot = active && ms.root.contains?.(active);
    var focusAgentKey = inRoot && active.getAttribute?.('data-agent-key');
    var focusEventKey =
      inRoot && (active.classList?.contains('sl-core-history-item') || active.getAttribute?.('data-event-key'))
        ? active.getAttribute('data-event-key')
        : null;
    var focusAttentionBtn = inRoot && active.classList?.contains('sl-core-attention-btn');
    var focusAmbient = inRoot && active.classList?.contains('sl-core-ambient-toggle');
    var focusPin = inRoot && active.getAttribute?.('data-pin-action');
    var priorPin = ms.pinView?.key;
    var shadowSlot = inRoot && active.classList?.contains('sl-core-shadow-btn') ? active.getAttribute('data-shadow-slot') : null;
    var priorCurrentTask = inRoot && active.classList?.contains('sl-core-current-task-btn') ? ms.currentTaskAction : null;
    var priorShadowAction = inRoot && ['.sl-core-shadow-history-btn', '.sl-core-shadow-work-btn']
      .find(function (selector) { return active.matches?.(selector); });
    var detailScroll = ms.root.querySelector?.('.sl-core-detail-panel')?.scrollTop;
    var priorAction = inRoot && active.classList?.contains('sl-core-recorded-task-btn')
      ? ms.recordedTaskAction : null;
    ms.root.innerHTML = renderRoot(ms);
    bindUI(ms);
    syncPinnedAssignment(ms);
    syncAmbientParts(ms);
    syncAmbientFrame(ms);
    var detailPanel = ms.root.querySelector?.('.sl-core-detail-panel');
    if (detailPanel && Number.isFinite(detailScroll)) detailPanel.scrollTop = detailScroll;
    if (focusPin && focusPinnedAssignment(ms, focusPin, priorPin)) return;
    if (priorCurrentTask) {
      var currentBtn = ms.root.querySelector('.sl-core-current-task-btn');
      if (currentBtn && ms.currentTaskAction?.role === priorCurrentTask.role && priorCurrentTask.opener.stillValid()) {
        currentBtn.focus({ preventScroll: true });
        return;
      }
      if (focusShadow(ms, priorCurrentTask.role.slice(-1), true)) return;
    }
    if (priorShadowAction && ms.selectedShadowRole && focusShadowAction(ms, ms.selectedShadowRole, priorShadowAction)) return;
    if (shadowSlot !== null && focusShadow(ms, shadowSlot)) return;
    if (focusAmbient && ms.root.querySelector?.('.sl-core-ambient-toggle')) {
      ms.root.querySelector('.sl-core-ambient-toggle').focus({preventScroll: true});
      return;
    }
    if (!focusAgentKey && !focusEventKey && !focusAttentionBtn && !priorAction && !inRoot) return;
    restoreInspectorFocus(ms, focusAgentKey, focusEventKey, focusAttentionBtn, priorAction);
  }

  function openEventRecord(ms, eventKey) {
    if (!eventKey) return;
    var core = global.SunlessCoreEvents;
    var opened =
      core && typeof core.openRecordForEvent === 'function' && core.openRecordForEvent(global, eventKey);
    if (!opened) restoreInspectorFocus(ms, ms.selectedAgentKey, eventKey);
  }

  function bindUI(ms) {
    var ambientToggle = ms.root.querySelector?.('.sl-core-ambient-toggle');
    ambientToggle?.addEventListener('click', function () {
      ms.ambientPaused = !ms.ambientPaused;
      ambientToggle.setAttribute('aria-pressed', String(ms.ambientPaused));
      ambientToggle.textContent = ms.ambientPaused ? 'Resume motion' : 'Pause motion';
      ambientToggle.setAttribute('aria-label', ambientToggle.textContent);
      syncAmbientFrame(ms);
    });
    if (!ms.root) return;
    var buttons = ms.root.querySelectorAll('.sl-core-agent-btn');
    buttons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-agent-key');
        ms.selectedAgentKey = ms.selectedAgentKey === key ? null : key;
        ms.selectedShadowRole = null;
        ms.currentTaskUnavailable = false;
        clearSignal(ms);
        clearAssignmentSignal(ms);
        redraw(ms);
      });
    });
    ms.root.querySelectorAll('.sl-core-shadow-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var slot = btn.getAttribute('data-shadow-slot');
        var role = 'shadow-' + slot;
        if (isCoreHidden(ms) || !ms.root?.contains(btn) || !resolveLocalShadowName(role)) return;
        ms.selectedAgentKey = null;
        ms.selectedShadowRole = ms.selectedShadowRole === role ? null : role;
        ms.currentTaskUnavailable = false;
        redraw(ms);
        // WebKit may not give keyboard focus on pointer activation.
        focusShadow(ms, slot);
      });
    });
    var currentTaskBtn = ms.root.querySelector('.sl-core-current-task-btn');
    var currentTask = ms.currentTaskAction;
    if (currentTaskBtn && currentTask) {
      currentTaskBtn.addEventListener('click', function () {
        if (isCoreHidden(ms) || ms.currentTaskAction !== currentTask || !ms.root?.contains(currentTaskBtn) ||
            ms.root.ownerDocument?.querySelector?.('dialog[open]')) return;
        if (currentTask.opener.openInCommand()) return;
        ms.currentTaskUnavailable = true;
        redraw(ms);
        focusShadow(ms, currentTask.role.slice(-1), true);
      });
    }
    function bindShadowAction(selector, canOpen, open) {
      var button = ms.root.querySelector(selector);
      var role = ms.selectedShadowRole;
      if (!button || !role) return;
      var expectedName = resolveLocalShadowName(role);
      button.addEventListener('click', function () {
        var doc = ms.root?.ownerDocument;
        if (isCoreHidden(ms) || ms.selectedShadowRole !== role ||
            !ms.root?.contains(button) || doc?.querySelector('dialog[open]')) return;
        var name = resolveLocalShadowName(role);
        if (name && name === expectedName && canOpen(ms, role) &&
            open(Number(role.slice(-1)), function () { return returnToShadowAction(ms, role, name, selector); }) === true) return;
        redraw(ms);
        focusShadowAction(ms, role, selector, true);
      });
    }
    bindShadowAction('.sl-core-shadow-history-btn', canOpenShadowHistory,
      function (slot, back) { return global.SunlessLocalShadowActivity?.open(slot, back); });
    bindShadowAction('.sl-core-shadow-work-btn', canOpenShadowWork,
      function (slot, back) { return global.SunlessCommand?.openLocalShadowWork(slot, back); });
    var historyItems = ms.root.querySelectorAll('.sl-core-history-item');
    historyItems.forEach(function (btn) {
      btn.addEventListener('click', function () {
        openEventRecord(ms, btn.getAttribute('data-event-key'));
      });
    });
    var attentionBtn = ms.root.querySelector('.sl-core-attention-btn');
    if (attentionBtn) {
      attentionBtn.addEventListener('click', function () {
        var core = global.SunlessCoreEvents;
        var opened =
          core &&
          typeof core.openAttentionView === 'function' &&
          core.openAttentionView(global) === true;
        if (!opened) restoreInspectorFocus(ms, ms.selectedAgentKey, null, false);
      });
    }
    var recordedTaskBtn = ms.root.querySelector('.sl-core-recorded-task-btn');
    var action = ms.recordedTaskAction;
    if (recordedTaskBtn && action) {
      recordedTaskBtn.addEventListener('click', function () {
        if (ms.recordedTaskAction !== action || !ms.root?.contains(recordedTaskBtn)) return;
        if (action.opener.open()) return;
        ms.recordedTaskUnavailable = true;
        redraw(ms);
      });
    }
  }

  // Observe live ledger transitions regardless of the selected lane. Opening
  // Core can display a turn seen during this session, but never hydrate a saved turn.
  var activeLocalTurns = global.SunlessCoreDelegationReceipts?.createActiveLocalTurnTracker?.();
  var currentActiveRoles = [];
  // Associate admissions with this one live dispatch, never a cached snapshot
  // or a later mount. No execution identifiers reach the scene.
  var strikeAdmissions = new WeakMap();
  function readActiveTurns(ledgerReceipt) {
    var bridge = global.SunlessBridge;
    currentActiveRoles = activeLocalTurns?.update(
      {health:bridge?.health,runtime:bridge?.runtime,state:bridge?.lastState},
      Date.now(), ledgerReceipt
    ) || [];
    return ledgerReceipt ? activeLocalTurns?.takeNewlyAcceptedRoles?.() || [] : [];
  }
  global.addEventListener?.('sunless:state', function (event) {
    var admitted = readActiveTurns(true);
    if (event) strikeAdmissions.set(event, admitted);
  });
  global.addEventListener?.('sunless:core-state', function () { readActiveTurns(false); });
  global.addEventListener?.('sunless:runtime', function () { readActiveTurns(false); });
  global.addEventListener?.('sunless:runtime-cancelling', function (event) {
    currentActiveRoles = activeLocalTurns?.cancel(event?.detail?.requestId) || [];
  });

  // Track whether this connection has actually delivered a ledger, including
  // before the user first opens Core. A cached lastState is not that proof.
  var sawLedgerOnConnection = false;
  global.addEventListener?.('sunless:core-state', function (event) {
    if (event?.detail?.connection !== 'recent') sawLedgerOnConnection = false;
  });
  global.addEventListener?.('sunless:state', function () {
    sawLedgerOnConnection = global.SunlessCoreEvents?.current?.connection === 'recent';
  });

  function mount(target) {
    if (!target || typeof target !== 'object' || !target.appendChild) {
      throw new TypeError('SunlessIntelligenceCore.mount requires a DOM element target');
    }
    var existing = target.querySelector('.sl-intelligence-core');
    if (existing) return { unmount: function () {} };

    var ms = createMountState();
    var root = document.createElement('div');
    root.className = 'sl-intelligence-core';
    ms.root = root;
    target.appendChild(root);

    // Core projection is registered first. By the real state event its
    // current snapshot has been updated, even on an unchanged fingerprint.
    function current() {
      return global.SunlessCoreEvents?.current ?? null;
    }
    ms.onCoreState = function (ev) { ingestCoreState(ms, ev?.detail); };
    function onAssignmentPin() { syncPinnedAssignment(ms); }
    function onRuntime() { ingestCoreState(ms, current()); }
    function onCancelling() { ingestCoreState(ms, current(), { checkShadow: true }); }
    ms.onLedgerState = function (event) {
      var hadUnavailableNotice = ms.recordedTaskUnavailable || ms.currentTaskUnavailable;
      ms.recordedTaskUnavailable = false;
      ms.currentTaskUnavailable = false;
      ingestCoreState(ms, current(), { ledgerReceipt: true, admittedRoles: strikeAdmissions.get(event), hadUnavailableNotice: hadUnavailableNotice });
    };
    var doc = root.ownerDocument;
    var lane = target.closest?.('#coreLane');
    ms.ambientLane = lane;
    ms.ambientPref = global.matchMedia?.('(prefers-reduced-motion: reduce)') || null;
    function onAmbientPreference() {
      syncAmbientFrame(ms);
    }
    ms.ambientPref?.addEventListener?.('change', onAmbientPreference);
    ms.onVisibilityChange = function () {
      syncAmbientFrame(ms);
      if (!isCoreHidden(ms)) {
        if (ms.renderPending) redraw(ms);
        else syncPinnedAssignment(ms);
        return;
      }
      if (ms.signalActive || ms.assignmentSignalActive) {
        clearSignal(ms);
        clearAssignmentSignal(ms);
        redraw(ms);
      }
    };
    doc?.addEventListener?.('visibilitychange', ms.onVisibilityChange);
    if (lane && typeof global.MutationObserver === 'function') {
      ms.visibilityObserver = new global.MutationObserver(ms.onVisibilityChange);
      ms.visibilityObserver.observe(lane, { attributes: true, attributeFilter: ['hidden'] });
    }
    global.addEventListener('sunless:core-state', ms.onCoreState);
    global.addEventListener('sunless:state', ms.onLedgerState);
    global.addEventListener('sunless:runtime', onRuntime);
    global.addEventListener('sunless:runtime-cancelling', onCancelling);
    global.addEventListener('sunless:assignment-pin', onAssignmentPin);
    // A later mount can reuse a previously applied ledger, never a health-only
    // snapshot on first boot. Mounting itself never fires a signal.
    ingestCoreState(ms, current(), { ledgerReceipt: sawLedgerOnConnection, skipSignal: true });

    return {
      unmount: function () {
        clearSignal(ms);
        clearAssignmentSignal(ms);
        if (ms.onCoreState) {
          global.removeEventListener('sunless:core-state', ms.onCoreState);
        }
        global.removeEventListener('sunless:state', ms.onLedgerState);
        global.removeEventListener('sunless:runtime', onRuntime);
        global.removeEventListener('sunless:runtime-cancelling', onCancelling);
        global.removeEventListener('sunless:assignment-pin', onAssignmentPin);
        doc?.removeEventListener?.('visibilitychange', ms.onVisibilityChange);
        ms.visibilityObserver?.disconnect();
        if (root.parentNode) root.parentNode.removeChild(root);
        ms.ambientPref?.removeEventListener?.('change', onAmbientPreference);
        ms.root = null;
        ms.ambientParts = null;
        syncAmbientFrame(ms);
      },
    };
  }

  global.SunlessIntelligenceCore = {
    mount: mount,
    _internals: {
      normalizeCoreState: normalizeCoreState,
      renderActiveBolt: renderActiveBolt,
      renderShadowCharge: renderShadowCharge,
      chargePose: chargePose,
      ledgerMotionPolicy: ledgerMotionPolicy,
      normalizeAgentSdkHeartbeat: normalizeAgentSdkHeartbeat,
      renderSdkHeartbeatStatus: renderSdkHeartbeatStatus,
      stateLabel: stateLabel,
      SDK_HEARTBEAT_MS: SDK_HEARTBEAT_MS,
      KNOWN_AGENT_KEYS: KNOWN_AGENT_KEYS,
      SEEN_KEY_CAP: SEEN_KEY_CAP,
      MAX_EVENT_AGE_MS: MAX_EVENT_AGE_MS,
      PULSE_EVENT_TYPES: PULSE_EVENT_TYPES,
      parseEventTimeMs: parseEventTimeMs,
      isPulseEligibleEvent: isPulseEligibleEvent,
      planEventPulse: planEventPulse,
      planAssignmentPulse: planAssignmentPulse,
      rememberSeenKey: rememberSeenKey,
      normalizeDelegationRow: normalizeDelegationRow,
      normalizeDelegations: normalizeDelegations,
      delegationKey: delegationKey,
      pickLatestDelegation: pickLatestDelegation,
      resolveLocalShadowName: resolveLocalShadowName,
      isAssignmentPulseEligible: isAssignmentPulseEligible,
      SHADOW_SLOT_RE: SHADOW_SLOT_RE,
      localShadowGraphPosition: localShadowGraphPosition,
      shadowOrbitPoint: shadowOrbitPoint,
      hoverTransform: hoverTransform,
      graphAssignmentContext: graphAssignmentContext,
      configuredLocalShadowSlots: configuredLocalShadowSlots,
      renderConfiguredLocalShadowHub: renderConfiguredLocalShadowHub,
      isoPoint: isoPoint,
      renderOperationsStage: renderOperationsStage,
      renderCentralMonolith: renderCentralMonolith,
      ASSIGNMENT_LIGHTNING_TOTAL_MS: ASSIGNMENT_LIGHTNING_TOTAL_MS,
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
