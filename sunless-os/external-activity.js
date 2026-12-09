/**
 * External activity Command section (independent from command-center.js).
 * Mounts inside #commandCenter when the command overlay is open.
 */
(() => {
'use strict';

const SDK_HEARTBEAT_MS = 45 * 1000;
const BOT_REPORT_TTL_MS = 15 * 60 * 1000;
// Native polls every second, sends changes immediately, and confirms a
// successful unchanged read every 12s. Allow two receipts plus delivery slack.
const OBSERVATION_READ_TTL_MS = 30 * 1000;
const BRIDGE_RECEIPT_TTL_MS = 8 * 1000;
const MAX_ITEMS = 32;
const MAX_SDK_WITNESSES = MAX_ITEMS * 4;
const TERMINAL_STATES = new Set(['completed', 'failed', 'cancelled']);
const VALID_SOURCES = new Set(['sdk', 'grok-bot']);
const VALID_STATES = new Set(['queued', 'running', 'completed', 'failed', 'cancelled']);

function esc(text) {
  return String(text).replace(/[&<>"']/g, (c) => (
    {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]
  ));
}

function parseIso(value) {
  if (typeof value !== 'string' || !value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function sourceTitle(source) {
  return source === 'sdk' ? 'Grok Build SDK' : source === 'grok-bot' ? 'Grok Bot report' : 'External';
}

function formatObserved(iso) {
  const ms = parseIso(iso);
  if (ms === null) return 'unknown time';
  try {
    return new Date(ms).toLocaleString();
  } catch {
    return 'unknown time';
  }
}

/**
 * Pure view-model: SDK running requires recent heartbeat; Bot items are always reported and age out.
 */
function projectObservation(entry, nowMs) {
  if (!entry || typeof entry !== 'object') return null;
  const source = entry.source;
  const state = entry.state;
  if (!VALID_SOURCES.has(source) || !VALID_STATES.has(state)) return null;
  const taskId = typeof entry.taskId === 'string' ? entry.taskId.slice(0, 200) : '';
  const label = typeof entry.label === 'string' ? entry.label.slice(0, 120) : '';
  const observedMs = parseIso(entry.observedAt);
  let heartbeatMs = parseIso(entry.heartbeatAt);
  if (heartbeatMs !== null && heartbeatMs > nowMs) heartbeatMs = null;
  if (observedMs !== null && observedMs > nowMs) return null;
  if (!taskId || !label || observedMs === null) return null;

  let presentation = 'reported';
  let displayState = state;
  let note = '';

  if (source === 'sdk') {
    const liveHeartbeat = state === 'running'
      && heartbeatMs !== null
      && heartbeatMs <= nowMs
      && (nowMs - heartbeatMs) <= SDK_HEARTBEAT_MS;
    if (state === 'running') {
      if (liveHeartbeat) {
        presentation = 'live';
        displayState = 'running';
      } else {
        presentation = 'stale';
        displayState = 'last seen';
        note = `Running status expired (no recent SDK heartbeat). Observed ${formatObserved(entry.observedAt)}.`;
      }
    } else if (TERMINAL_STATES.has(state)) {
      presentation = 'terminal';
      displayState = state;
    } else {
      presentation = 'queued';
      displayState = state;
    }
  } else if (source === 'grok-bot') {
    presentation = 'reported';
    const age = nowMs - observedMs;
    if (age > BOT_REPORT_TTL_MS) {
      presentation = 'stale';
      displayState = 'last seen';
      note = `Reported observation is stale; not live telemetry. Observed ${formatObserved(entry.observedAt)}.`;
    } else {
      displayState = state;
      note = 'Reported locally; not live telemetry.';
    }
  }

  return {
    source,
    taskId,
    label,
    state,
    displayState,
    presentation,
    note,
    observedAt: entry.observedAt,
    heartbeatAt: entry.heartbeatAt || null,
    sourceTitle: sourceTitle(source),
    observedLabel: formatObserved(entry.observedAt),
  };
}

/** Basic transport compatibility used by static projections; not proof of a fresh read. */
function isEffectivelyConnected(snapshot) {
  if (snapshot?.connected !== true) return false;
  const h = window.SunlessBridge?.health;
  if (h && (h.bridgeReady === false || h.disconnected === true || h.ledgerStatus === 'error')) return false;
  return true;
}

/** When the link is down, do not infer live SDK runs from cached rows. */
function applyLinkPolicy(item, linkLive, reason = 'Connection unavailable') {
  if (!item || linkLive || item.source !== 'sdk') return item;
  if (item.presentation !== 'live') return item;
  return {
    source: item.source,
    taskId: item.taskId,
    label: item.label,
    state: item.state,
    displayState: 'last seen',
    presentation: 'stale',
    note: `${reason}; last observed state may be outdated. Observed ${item.observedLabel}.`,
    observedAt: item.observedAt,
    heartbeatAt: item.heartbeatAt,
    sourceTitle: item.sourceTitle,
    observedLabel: item.observedLabel,
  };
}

function itemFingerprint(item) {
  return JSON.stringify({
    heartbeatAt: item.heartbeatAt ?? null,
    label: item.label,
    observedAt: item.observedAt,
    source: item.source,
    state: item.state,
    taskId: item.taskId,
  });
}

function fingerprint(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.items)) return String(snapshot?.connected);
  const keys = snapshot.items.map(itemFingerprint).sort();
  return String(snapshot.connected) + ':' + keys.join('\n');
}

function parseReadAt(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)) return null;
  const ms = parseIso(value);
  if (ms === null || new Date(ms).toISOString().slice(0,19) !== value.slice(0,19)) return null;
  return ms;
}

function readIsFresh(readMs, nowMs) {
  return readMs !== null && readMs > 0 && readMs <= nowMs && nowMs - readMs <= OBSERVATION_READ_TTL_MS;
}

function staticFeed(snapshot, nowMs) {
  const link = isEffectivelyConnected(snapshot);
  const readAt = parseReadAt(snapshot?.readAt);
  const goodAt = snapshot?.connected === true && readAt !== null ? snapshot.readAt : null;
  return {
    status: !snapshot || !link ? 'unavailable' : readIsFresh(readAt, nowMs) ? 'fresh' : 'delayed',
    reason: !snapshot || !link ? 'Connection unavailable' : 'Local read not confirmed',
    goodAt, readAt: readAt !== null ? snapshot.readAt : null, items: snapshot?.items || [],
    sdkAfter: 0,
  };
}

function projectFeedItems(feed, nowMs) {
  return feed.items
    .map(entry => projectObservation(entry, nowMs))
    .filter(Boolean)
    .map(item => applyLinkPolicy(item, feed.status === 'fresh' && parseIso(item.heartbeatAt) > feed.sdkAfter,
      feed.status === 'fresh' ? 'A newer SDK heartbeat is needed' : feed.reason));
}

function presentationFingerprint(snapshot, nowMs) {
  const feed = staticFeed(snapshot, nowMs);
  const items = projectFeedItems(feed, nowMs);
  return JSON.stringify([feed.status, items.map(item => [item.presentation, item.displayState, item.observedAt])]);
}

/**
 * Counts from already-projected rows only. No counts when the sidecar or native link is offline.
 */
function summarizeProjectedActivity(items, connected) {
  if (!connected) {
    return { showCounts: false, liveSdk: 0, recentBotReports: 0, staleTotal: 0 };
  }
  let liveSdk = 0;
  let recentBotReports = 0;
  let staleTotal = 0;
  for (const item of items) {
    if (item.source === 'sdk' && item.presentation === 'live') liveSdk += 1;
    else if (item.source === 'grok-bot' && item.presentation === 'reported') recentBotReports += 1;
    else if (item.presentation === 'stale') staleTotal += 1;
  }
  return { showCounts: true, liveSdk, recentBotReports, staleTotal };
}

function renderActivitySummary(summary) {
  if (!summary.showCounts) return '';
  const stalePart = summary.staleTotal > 0
    ? `<span class="external-activity-summary-stale">Stale observations: ${summary.staleTotal}</span>`
    : '';
  return `<div class="external-activity-summary" aria-label="${esc(
    `Live Grok Build SDK runs observed: ${summary.liveSdk}. Recent Grok Bot reports only, not live telemetry: ${summary.recentBotReports}.${
      summary.staleTotal > 0 ? ` Stale observations: ${summary.staleTotal}.` : ''
    }`,
  )}">`
    + `<span class="external-activity-summary-item">`
    + `<span class="external-activity-summary-label">Live SDK runs observed</span> `
    + `<span class="external-activity-summary-value">${summary.liveSdk}</span>`
    + `</span>`
    + `<span class="external-activity-summary-sep" aria-hidden="true">·</span>`
    + `<span class="external-activity-summary-item">`
    + `<span class="external-activity-summary-label">Grok Bot reports only</span> `
    + `<span class="external-activity-summary-value">${summary.recentBotReports}</span>`
    + `</span>`
    + stalePart
    + `</div>`;
}

function ensureCommandMount() {
  if (!document.body.classList.contains('command-open')) return null;
  const center = document.getElementById('commandCenter');
  if (!center) return null;
  let slot = center.querySelector('[data-command-external-slot]');
  if (!slot) {
    slot = document.createElement('div');
    slot.setAttribute('data-command-external-slot', '');
    center.appendChild(slot);
  }
  return slot;
}

const previousRenders = new WeakMap();
function displayHash(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(36);
}

function renderSection(container, snapshot, observation) {
  if (!container) return;
  const host = container.querySelector('[data-external-activity-root]') || container;
  const nowMs = Date.now();
  const feed = observation || staticFeed(snapshot, nowMs);
  const linkLive = feed.status === 'fresh';
  const items = projectFeedItems(feed, nowMs);
  let section = host.querySelector('#externalActivitySection');
  if (!section) {
    section = document.createElement('section');
    section.id = 'externalActivitySection';
    section.className = 'external-activity';
    section.setAttribute('aria-labelledby', 'externalActivityHeading');
    host.appendChild(section);
  }

  const readableAt = feed.goodAt && parseIso(feed.goodAt) !== null
    ? `<time datetime="${esc(feed.goodAt)}">${esc(formatObserved(feed.goodAt))}</time>` : '';
  const statusLabel = {
    fresh: 'Fresh local read',
    delayed: 'Read not confirmed',
    unavailable: 'Observation feed unavailable',
  }[feed.status];
  const statusDetail = {
    fresh: 'Sunless read the local observation file recently. This does not confirm that a provider is available or ready to dispatch.',
    delayed: 'Waiting for a newer successful local read. Any observations below are last known.',
    unavailable: 'Sunless is not connected to a readable observation feed. Any observations below are last known. Open the native app and check its local external-activity.json source.',
  }[feed.status];
  const evidenceIntro = 'Grok Build SDK activity needs a recent heartbeat. Grok Bot entries are local reports, not live telemetry.';
  const listHtml = items.length
    ? items.map(item => {
      const badge = item.presentation === 'live' ? 'Live SDK'
        : item.presentation === 'reported' ? 'Reported'
          : item.presentation === 'stale' ? 'Stale'
            : item.presentation === 'terminal' ? 'Recorded' : 'Queued';
      return `<li class="external-activity-item" data-presentation="${esc(item.presentation)}">`
        + `<div class="external-activity-row"><span class="external-activity-label">${esc(item.label)}</span>`
        + `<span class="external-activity-badge">${esc(badge)}</span></div>`
        + `<div class="external-activity-meta"><span>${esc(item.sourceTitle)}</span>`
        + `<span>${esc(item.displayState)}</span><time datetime="${esc(item.observedAt)}">${esc(item.observedLabel)}</time></div>`
        + (item.note ? `<p class="external-activity-note">${esc(item.note)}</p>` : '')
        + '</li>';
    }).join('')
    : `<li class="external-activity-empty"><p>${linkLive
      ? 'No observations in the latest read. Provider status is not confirmed.'
      : 'No prior observations to show.'}</p></li>`;

  const summary = summarizeProjectedActivity(items, linkLive);
  const prior = previousRenders.get(section);
  const renderFp = fingerprint({connected: linkLive, items: feed.items});
  const presentationFp = JSON.stringify([feed.status, feed.reason, Boolean(readableAt), items.map(item =>
    [item.presentation, item.displayState, item.note]), summary.showCounts ? summary : null]);
  if (prior?.renderFp === renderFp && prior.presentationFp === presentationFp) {
    if (prior.goodAt !== feed.goodAt) {
      const time = section.querySelector('.external-observation-time time');
      if (time && readableAt) {
        time.dateTime = feed.goodAt;
        time.textContent = formatObserved(feed.goodAt);
      }
      prior.goodAt = feed.goodAt;
    }
    return;
  }
  previousRenders.set(section, {renderFp,presentationFp,goodAt:feed.goodAt});
  // Public DOM metadata does not carry raw task IDs from the fingerprint.
  section.dataset.presentationFingerprint = displayHash(presentationFp);
  section.dataset.renderFingerprint = displayHash(renderFp) + ':' + String(linkLive);
  section.dataset.observationStatus = feed.status;
  section.innerHTML = '<h3 id="externalActivityHeading">Provider observations</h3>'
    + '<div class="external-observation-status">'
    + `<p class="external-observation-label" role="status">${statusLabel}</p>`
    + `<p class="external-observation-detail">${statusDetail}</p>`
    + (readableAt ? `<p class="external-observation-time">Last readable snapshot: ${readableAt}</p>` : '')
    + '</div>'
    + `<p class="external-activity-intro">${evidenceIntro}</p>`
    + renderActivitySummary(summary)
    + `<ul class="external-activity-list" role="list">${listHtml}</ul>`;
}

let lastRead = null;
let lastGood = null;
let confirmedReadMs = null;
let lastBridgeReceipt = null;
let bridgeWasReady = false;
let transportInterrupted = false;
let requireReadAt = 0;
let sdkAfter = 0;
let lastProjectionKey = null;
const sdkWitnesses = new Map();
let sdkEvictedBefore = 0;

function invalidateConfirmation(cutoff) {
  if (confirmedReadMs !== null) sdkAfter = Math.max(sdkAfter, cutoff);
  confirmedReadMs = null;
}

function observeBridge(nowMs) {
  const h = window.SunlessBridge?.health;
  const received = Number.isFinite(h?.lastReceiptAt) && h.lastReceiptAt > 0 && h.lastReceiptAt <= nowMs
    ? h.lastReceiptAt : null;
  const ready = h?.bridgeReady === true && h?.disconnected !== true && h?.ledgerStatus !== 'error' &&
    received !== null && nowMs - received <= BRIDGE_RECEIPT_TTL_MS;
  const newReceiptAfterGap = received !== null && lastBridgeReceipt !== null &&
    received - lastBridgeReceipt > BRIDGE_RECEIPT_TTL_MS;
  if ((bridgeWasReady && !ready) || newReceiptAfterGap) {
    transportInterrupted = true;
    invalidateConfirmation(newReceiptAfterGap ? lastBridgeReceipt + BRIDGE_RECEIPT_TTL_MS : nowMs);
  }
  if (ready && transportInterrupted) {
    // New native reads carry fractional ISO timestamps. An older bundle's
    // whole-second read may conservatively wait for the next evidence receipt.
    requireReadAt = nowMs;
    transportInterrupted = false;
  }
  if (received !== null) lastBridgeReceipt = received;
  bridgeWasReady = ready;
  return ready;
}

function currentFeed(nowMs = Date.now()) {
  const ready = observeBridge(nowMs);
  if (confirmedReadMs !== null && !readIsFresh(confirmedReadMs, nowMs)) {
    invalidateConfirmation(Math.min(nowMs, confirmedReadMs + OBSERVATION_READ_TTL_MS));
  }
  const unavailable = !ready || !lastRead || lastRead.connected !== true;
  const status = unavailable ? 'unavailable' : confirmedReadMs === lastRead.ms ? 'fresh' : 'delayed';
  return {
    status, sdkAfter, readAt: lastRead?.at || null, goodAt: lastGood?.at || null, items: lastGood?.items || [],
    reason: unavailable ? 'Connection unavailable' : 'Local read not confirmed',
  };
}

function acceptRows(snapshot, nowMs, readMs) {
  const rows = new Map();
  // Older bundles timestamp readAt to whole seconds. Allow only its rounding
  // interval, never observations from our future or beyond that actual read.
  const ceiling = Math.min(nowMs, readMs + (snapshot.readAt.includes('.') ? 0 : 999));
  for (const entry of snapshot.items) {
    const projected = projectObservation(entry, ceiling);
    if (!projected || projected.taskId !== entry.taskId || projected.label !== entry.label) continue;
    const key = JSON.stringify([projected.source,projected.taskId]);
    const heartbeat = parseIso(entry.heartbeatAt);
    const accepted = {
      source: projected.source, taskId: projected.taskId, label: projected.label, state: projected.state,
      observedAt: projected.observedAt, heartbeatAt: heartbeat !== null && heartbeat <= ceiling ? entry.heartbeatAt : null,
    };
    if (!rows.has(key)) rows.set(key, accepted);
    else if (!rows.get(key) || itemFingerprint(rows.get(key)) !== itemFingerprint(accepted)) rows.set(key, null);
  }
  const accepted = [...rows.values()].filter(Boolean);
  const visibleSdk = new Set(accepted.filter(row => row.source === 'sdk').map(row => row.taskId));
  for (const [key, witness] of sdkWitnesses) {
    if (!visibleSdk.has(key)) witness.waitingForBeat = true;
  }
  return accepted.map(row => row.source === 'sdk' ? applySdkWitness(row, readMs) : row);
}

function applySdkWitness(row, readMs) {
  const beat = parseIso(row.heartbeatAt) || 0;
  const observed = parseIso(row.observedAt);
  let witness = sdkWitnesses.get(row.taskId);
  if (!witness) {
    witness = {row, observed, beat, lastBeat:beat, waitingForBeat:beat <= sdkEvictedBefore};
  } else {
    const priorTerminal = TERMINAL_STATES.has(witness.row.state);
    const nextTerminal = TERMINAL_STATES.has(row.state);
    const rollsBack = observed < witness.observed ||
      (observed === witness.observed && beat < witness.beat && !nextTerminal);
    if (rollsBack || (priorTerminal && !nextTerminal)) {
      // Reading a rolled-back file is not proof that an existing run restarted.
      // Keep the earlier trusted record (especially a terminal one), without live credit.
      witness.waitingForBeat = true;
    } else {
      if (row.state !== 'running' || !beat) witness.waitingForBeat = true;
      else if (beat > witness.lastBeat) witness.waitingForBeat = false;
      witness.lastBeat = Math.max(witness.lastBeat, beat);
      witness.row = row;
      witness.observed = observed;
      witness.beat = beat;
    }
  }
  sdkWitnesses.delete(row.taskId);
  sdkWitnesses.set(row.taskId, witness);
  if (sdkWitnesses.size > MAX_SDK_WITNESSES) {
    sdkWitnesses.delete(sdkWitnesses.keys().next().value);
    // Untracked evidence predating eviction now needs a genuinely newer beat.
    sdkEvictedBefore = Math.max(sdkEvictedBefore, readMs);
  }
  return witness.waitingForBeat && witness.row.state === 'running'
    ? {...witness.row, heartbeatAt:null} : witness.row;
}

function snapshotForCore() {
  const feed = currentFeed();
  if (!lastRead) return null;
  return {
    connected: feed.status === 'fresh',
    readAt: feed.readAt,
    items: feed.items.map(item => item.source === 'sdk' && parseIso(item.heartbeatAt) <= feed.sdkAfter
      ? {...item, heartbeatAt:null} : {...item}),
  };
}

function refreshView() {
  const nowMs = Date.now();
  const feed = currentFeed(nowMs);
  // Avoid per-tick redraws, but expire SDK evidence in Core as well as Command,
  // even when only unchanged read receipts arrive and the producer has stopped.
  const coreProjectionKey = JSON.stringify([feed.status === 'fresh', feed.status === 'fresh'
    ? feed.items.filter(item => item.source === 'sdk' && item.state === 'running').map(item => {
      const hb = parseIso(item.heartbeatAt);
      return [item.taskId, hb > feed.sdkAfter && nowMs - hb <= SDK_HEARTBEAT_MS];
    }) : []]);
  if (coreProjectionKey !== lastProjectionKey) {
    lastProjectionKey = coreProjectionKey;
    window.SunlessCoreEvents?.recompute?.(window);
  }
  const mount = ensureCommandMount();
  if (mount) renderSection(mount, null, feed);
}

function renderFingerprint(snapshot) {
  return fingerprint(snapshot) + ':' + String(isEffectivelyConnected(snapshot));
}

function updateSnapshot(snapshot) {
  const nowMs = Date.now();
  currentFeed(nowMs);
  const readMs = parseReadAt(snapshot?.readAt);
  if (typeof snapshot?.connected !== 'boolean' || !Array.isArray(snapshot.items) ||
      snapshot.items.length > MAX_ITEMS || readMs === null || readMs <= 0 || readMs > nowMs ||
      (lastRead && (readMs < lastRead.ms ||
        (readMs === lastRead.ms && !(lastRead.connected && !snapshot.connected))))) {
    refreshView();
    return false;
  }
  lastRead = {ms:readMs, at:snapshot.readAt, connected:snapshot.connected};
  if (snapshot.connected) {
    lastGood = {at:snapshot.readAt, items:acceptRows(snapshot, nowMs, readMs)};
    if (bridgeWasReady && readMs >= requireReadAt && readIsFresh(readMs, nowMs)) confirmedReadMs = readMs;
    else invalidateConfirmation(nowMs);
  } else {
    invalidateConfirmation(readMs);
  }
  refreshView();
  return true;
}

window.SunlessExternalActivity = Object.freeze({
  SDK_HEARTBEAT_MS, BOT_REPORT_TTL_MS, OBSERVATION_READ_TTL_MS, VALID_SOURCES, VALID_STATES,
  projectObservation, applyLinkPolicy, isEffectivelyConnected, summarizeProjectedActivity,
  presentationFingerprint, fingerprint, renderFingerprint, renderSection, updateSnapshot, ensureCommandMount,
  get lastSnapshot() { return snapshotForCore(); },
});

window.addEventListener('sunless:external-activity', event => updateSnapshot(event.detail));
window.addEventListener('sunless:health', refreshView);
window.addEventListener('sunless:command-opened', refreshView);
const commandObserver = new MutationObserver(refreshView);
commandObserver.observe(document.body, {attributes:true, attributeFilter:['class']});
if (document.documentElement) {
  // The Command mount is added synchronously; don't watch every scene DOM
  // mutation throughout the app merely to refresh a read-only status pane.
  commandObserver.observe(document.getElementById('app') || document.documentElement, {childList:true});
}
document.addEventListener?.('visibilitychange', refreshView);
setInterval(refreshView, 1000);

})();
