/**
 * Operator workstreams panel (independent from command-center.js).
 * Mounts after #connectionDetails inside #commandCenter when a sunless:mission-snapshot event arrives.
 */
(() => {
'use strict';

const SCHEMA_VERSION = 1;
const MAX_ROWS = 12;
const MAX_TASK_KEY = 200;
const MAX_OWNER = 120;
const MAX_LANE = 80;
const STALE_SNAPSHOT_MAX_AGE_MS = 120 * 1000;
const REFRESH_INTERVAL_MS = 30 * 1000;

const VALID_STATES = new Set(['queued', 'assigned', 'acknowledged', 'needs_review', 'blocked']);
const COUNT_KEYS = ['queued', 'assigned', 'acknowledged', 'needs_review', 'blocked'];
const STATE_LABELS = Object.freeze({
  queued: 'Queued',
  assigned: 'Awaiting acknowledgment',
  acknowledged: 'Acknowledged',
  needs_review: 'Needs review',
  blocked: 'Blocked',
});

function esc(text) {
  return String(text ?? '').replace(/[&<>"']/g, (c) => (
    {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]
  ));
}

function parseIso(value) {
  if (typeof value !== 'string' || !value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function isBridgeLive(health) {
  if (!health || typeof health !== 'object') return false;
  if (health.bridgeReady !== true) return false;
  if (health.disconnected === true || health.ledgerStatus === 'error') return false;
  return true;
}

function normalizeBoolean(value) {
  return value === true;
}

function normalizeAge(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.floor(value);
}

function validateCounts(counts) {
  if (!counts || typeof counts !== 'object' || Array.isArray(counts)) return null;
  const out = {};
  for (const key of COUNT_KEYS) {
    const n = counts[key];
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 0) return null;
    out[key] = n;
  }
  for (const key of Object.keys(counts)) {
    if (!COUNT_KEYS.includes(key)) return null;
  }
  return out;
}

function validateRow(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!VALID_STATES.has(raw.current_state)) return null;
  const task_key = typeof raw.task_key === 'string' ? raw.task_key.slice(0, MAX_TASK_KEY) : '';
  const owner = typeof raw.owner === 'string' ? raw.owner.slice(0, MAX_OWNER) : '';
  const lane = typeof raw.lane === 'string' ? raw.lane.slice(0, MAX_LANE) : '';
  if (!task_key) return null;
  return {
    task_key,
    owner,
    lane,
    current_state: raw.current_state,
    has_acknowledged_run: normalizeBoolean(raw.has_acknowledged_run),
    acknowledged_run_age_seconds: normalizeAge(raw.acknowledged_run_age_seconds),
    stalled: normalizeBoolean(raw.stalled),
    dispatch_unconfirmed: normalizeBoolean(raw.dispatch_unconfirmed),
    stateLabel: STATE_LABELS[raw.current_state],
  };
}

function rowDedupeKey(row) {
  return [
    row.task_key,
    row.owner,
    row.lane,
    row.current_state,
    row.has_acknowledged_run,
    row.dispatch_unconfirmed,
  ].join('\0');
}

/**
 * Pure validation for mission snapshot schema v1.
 */
function validateSnapshot(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (raw.version !== SCHEMA_VERSION) return null;
  if (typeof raw.available !== 'boolean') return null;
  const observedMs = parseIso(raw.observedAt);
  if (observedMs === null) return null;
  if (typeof raw.rowsTruncated !== 'boolean') return null;
  if (!Array.isArray(raw.rows)) return null;
  const counts = validateCounts(raw.counts);
  if (!counts) return null;
  const rows = [];
  const seen = new Set();
  for (let i = 0; i < raw.rows.length && rows.length < MAX_ROWS; i += 1) {
    const row = validateRow(raw.rows[i]);
    if (!row) return null;
    const dk = rowDedupeKey(row);
    if (seen.has(dk)) continue;
    seen.add(dk);
    rows.push(row);
  }
  return {
    version: SCHEMA_VERSION,
    available: raw.available,
    observedAt: raw.observedAt,
    observedMs,
    rows,
    counts,
    rowsTruncated: raw.rowsTruncated,
  };
}

function snapshotIsFuture(observedMs, nowMs) {
  return observedMs !== null && observedMs > nowMs;
}

function snapshotIsStale(observedMs, nowMs, bridgeLive) {
  if (!bridgeLive) return true;
  if (observedMs === null) return true;
  if (observedMs > nowMs) return true;
  return (nowMs - observedMs) > STALE_SNAPSHOT_MAX_AGE_MS;
}

/** Never infer live operator truth from assigned, unconfirmed, stale, future, absent, or disconnected signals. */
function allowsLiveInterpretation(snapshot, bridgeLive, nowMs) {
  if (!snapshot || !snapshot.available) return false;
  if (!bridgeLive) return false;
  if (snapshotIsFuture(snapshot.observedMs, nowMs)) return false;
  if (snapshotIsStale(snapshot.observedMs, nowMs, bridgeLive)) return false;
  return true;
}

function projectSnapshot(snapshot, nowMs, bridgeLive) {
  const valid = validateSnapshot(snapshot);
  if (!valid) {
    return {
      valid: false,
      visible: true,
      stale: true,
      liveInterpretation: false,
      observedAt: null,
      rows: [],
      counts: null,
      rowsTruncated: false,
      available: false,
    };
  }
  const stale = snapshotIsStale(valid.observedMs, nowMs, bridgeLive)
    || snapshotIsFuture(valid.observedMs, nowMs);
  const liveInterpretation = allowsLiveInterpretation(valid, bridgeLive, nowMs);
  return {
    valid: true,
    visible: true,
    stale,
    liveInterpretation,
    observedAt: valid.observedAt,
    rows: valid.rows,
    counts: valid.counts,
    rowsTruncated: valid.rowsTruncated,
    available: valid.available,
  };
}

function presentationFingerprint(view) {
  return JSON.stringify({
    valid: view.valid,
    stale: view.stale,
    liveInterpretation: view.liveInterpretation,
    available: view.available,
    observedAt: view.observedAt,
    rowsTruncated: view.rowsTruncated,
    counts: view.counts,
    rows: (view.rows || []).map((row) => [
      row.task_key,
      row.owner,
      row.lane,
      row.current_state,
      row.has_acknowledged_run,
      row.acknowledged_run_age_seconds,
      row.stalled,
      row.dispatch_unconfirmed,
    ]),
  });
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

function showAckRunBadge(row) {
  return row.current_state === 'acknowledged'
    && row.has_acknowledged_run === true
    && row.dispatch_unconfirmed !== true;
}

function renderCounts(counts, view) {
  if (!counts) return '';
  const historical = view.stale || !view.liveInterpretation;
  const countClass = historical ? 'omb-counts omb-counts--saved' : 'omb-counts';
  const aria = historical
    ? 'Historical saved counts from snapshot; not live execution'
    : 'Snapshot counts from recent exporter observation';
  const items = COUNT_KEYS.map((key) => {
    const label = STATE_LABELS[key];
    const valueClass = historical ? 'omb-count-value omb-count-value--saved' : 'omb-count-value';
    return `<span class="omb-count"><span class="omb-count-label">${esc(label)}</span> `
      + `<span class="${valueClass}">${counts[key]}</span></span>`;
  }).join('');
  return `<div class="${countClass}" aria-label="${esc(aria)}">${items}</div>`;
}

function rowsSummaryLabel(rowCount, rowsTruncated) {
  const n = typeof rowCount === 'number' && rowCount >= 0 ? rowCount : 0;
  const base = n === 1 ? '1 visible row in snapshot' : `${n} visible rows in snapshot`;
  if (rowsTruncated) return `${base} · global row list truncated in source`;
  return base;
}

function renderRows(rows, liveInterpretation) {
  if (!rows.length) {
    return '<p class="omb-empty">No workstream rows in this snapshot.</p>';
  }
  const rowClass = liveInterpretation ? 'omb-row' : 'omb-row omb-row--saved';
  const list = rows.map((row) => {
    const flags = [];
    if (row.stalled) flags.push('stalled');
    if (row.dispatch_unconfirmed) flags.push('dispatch unconfirmed');
    if (!liveInterpretation || row.current_state === 'assigned' || row.dispatch_unconfirmed) {
      if (!flags.includes('dispatch unconfirmed') && row.current_state === 'assigned') {
        flags.push('not verified live');
      }
    }
    const flagText = flags.length ? `<span class="omb-flags">${esc(flags.join(' · '))}</span>` : '';
    const ackAge = showAckRunBadge(row) && row.acknowledged_run_age_seconds !== null
      ? `<span class="omb-ack-age">ack age ${row.acknowledged_run_age_seconds}s</span>`
      : '';
    const ackBadge = showAckRunBadge(row)
      ? '<span class="omb-ack-badge">acknowledged run</span>'
      : '';
    const stateClass = liveInterpretation && row.current_state === 'acknowledged' && showAckRunBadge(row)
      ? 'omb-state'
      : 'omb-state omb-state--saved';
    return `<li class="${rowClass}" data-state="${esc(row.current_state)}" data-task-key="${esc(row.task_key)}">`
      + `<div class="omb-row-head">`
      + `<span class="omb-task">${esc(row.task_key)}</span>`
      + `<span class="${stateClass}">${esc(row.stateLabel)}</span>`
      + `</div>`
      + `<div class="omb-row-meta">`
      + `<span>${esc(row.owner)}</span>`
      + `<span>${esc(row.lane)}</span>`
      + ackBadge
      + ackAge
      + flagText
      + `</div>`
      + `</li>`;
  }).join('');
  return `<ul class="omb-list" role="list">${list}</ul>`;
}

function renderRowsDetails(rows, liveInterpretation, rowsTruncated) {
  const summary = esc(rowsSummaryLabel(rows.length, rowsTruncated));
  const body = renderRows(rows, liveInterpretation);
  return `<details id="ombRowsDetails" class="omb-rows-details">`
    + `<summary class="omb-rows-summary">${summary}</summary>`
    + body
    + `</details>`;
}

function captureOmbReading(section) {
  const center = document.getElementById('commandCenter');
  if (!center || !section?.isConnected) return null;
  const viewportTop = center.getBoundingClientRect().top;
  const viewportBottom = center.getBoundingClientRect().bottom;
  const anchor = [...section.querySelectorAll('.omb-row')].find((el) => {
    const box = el.getBoundingClientRect();
    return box.height > 0 && box.bottom > viewportTop + 8 && box.top < viewportBottom;
  });
  const detailsEl = section.querySelector('#ombRowsDetails');
  let focusTaskKey = null;
  let focusSummary = false;
  if (section.contains(document.activeElement)) {
    const active = document.activeElement;
    if (active.matches?.('.omb-rows-summary') || active.closest?.('#ombRowsDetails summary')) {
      focusSummary = true;
    } else {
      const row = active.closest?.('.omb-row');
      focusTaskKey = row?.dataset?.taskKey || null;
    }
  }
  return {
    scrollTop: center.scrollTop,
    anchorTaskKey: anchor?.dataset?.taskKey || null,
    offset: anchor ? anchor.getBoundingClientRect().top - viewportTop : 0,
    focusTaskKey,
    detailsOpen: detailsEl?.open === true,
    focusSummary,
  };
}

function restoreOmbReading(section, reading) {
  if (!reading) return;
  const center = document.getElementById('commandCenter');
  if (!center) return;
  center.scrollTop = reading.scrollTop;
  if (reading.anchorTaskKey) {
    const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(reading.anchorTaskKey)
      : String(reading.anchorTaskKey).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const anchor = section.querySelector(`.omb-row[data-task-key="${escaped}"]`);
    if (anchor) {
      center.scrollTop += anchor.getBoundingClientRect().top - center.getBoundingClientRect().top - reading.offset;
    }
  }
  const detailsEl = section.querySelector('#ombRowsDetails');
  if (detailsEl && reading.detailsOpen) detailsEl.open = true;
  if (reading.focusSummary) {
    const summary = detailsEl?.querySelector('.omb-rows-summary');
    if (summary && typeof summary.focus === 'function') {
      summary.focus({ preventScroll: true });
    }
  } else if (reading.focusTaskKey) {
    const escapedFocus = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(reading.focusTaskKey)
      : String(reading.focusTaskKey).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const row = section.querySelector(`.omb-row[data-task-key="${escapedFocus}"]`);
    const focusable = row?.querySelector('.omb-task');
    if (focusable && typeof focusable.focus === 'function') {
      focusable.setAttribute('tabindex', '-1');
      focusable.focus({ preventScroll: true });
    }
  }
}

function renderSection(section, view) {
  if (!section) return false;
  const fp = presentationFingerprint(view);
  if (section.dataset.presentationFingerprint === fp) return false;

  const reading = captureOmbReading(section);
  section.dataset.presentationFingerprint = fp;

  if (!view.visible || !view.valid) {
    section.hidden = true;
    section.replaceChildren();
    return true;
  }

  section.hidden = false;
  section.className = view.liveInterpretation
    ? 'operator-mission-board'
    : 'operator-mission-board operator-mission-board--saved';
  section.setAttribute('aria-labelledby', 'ombWorkstreamsHeading');

  const statusNote = !view.liveInterpretation
    ? '<p class="omb-note" role="status">Historical saved counts and rows from the last exporter snapshot. No current execution verified (acknowledgments are not a provider heartbeat).</p>'
    : '<p class="omb-note">Read-only workstream snapshot from the local exporter.</p>';
  const staleBanner = view.stale || !view.liveInterpretation
    ? `<p class="omb-stale">${esc(view.liveInterpretation ? 'Snapshot aging' : 'Saved snapshot · not live')}</p>`
    : '';

  let body;
  if (!view.available) {
    body = '<p class="omb-empty">Workstreams are not available in this snapshot.</p>';
  } else {
    const trunc = view.rowsTruncated
      ? '<p class="omb-truncated">Row list truncated in source snapshot.</p>'
      : '';
    body = `${renderCounts(view.counts, view)}`
      + `<p class="omb-observed">Observed ${esc(formatObserved(view.observedAt))}</p>`
      + trunc
      + renderRowsDetails(view.rows, view.liveInterpretation, view.rowsTruncated);
  }

  const html = `<h3 id="ombWorkstreamsHeading">Workstreams</h3>`
    + staleBanner
    + statusNote
    + body;
  if (section.innerHTML !== html) section.innerHTML = html;
  restoreOmbReading(section, reading);
  return true;
}

function ensureMount() {
  const center = document.getElementById('commandCenter');
  if (!center) return null;
  const conn = center.querySelector('#connectionDetails');
  if (!conn) return null;
  let section = center.querySelector('#operatorMissionWorkstreams');
  if (!section) {
    section = document.createElement('section');
    section.id = 'operatorMissionWorkstreams';
    section.hidden = true;
    section.setAttribute('aria-label', 'Workstreams');
    conn.insertAdjacentElement('afterend', section);
  }
  return section;
}

let hasReceivedEvent = false;
let lastSnapshotPayload = null;
let lastFingerprint = '';
function bridgeHealth() {
  return window.SunlessBridge?.health;
}

function refreshFromStoredSnapshot() {
  if (!hasReceivedEvent || lastSnapshotPayload === null) return;
  const section = ensureMount();
  if (!section) return;
  if (validateSnapshot(lastSnapshotPayload) === null) {
    section.hidden = true;
    section.replaceChildren();
    section.dataset.presentationFingerprint = '';
    lastFingerprint = '';
    return;
  }
  const view = projectSnapshot(lastSnapshotPayload, Date.now(), isBridgeLive(bridgeHealth()));
  const fp = presentationFingerprint(view);
  if (fp === lastFingerprint && section.dataset.presentationFingerprint === fp) return;
  lastFingerprint = fp;
  renderSection(section, view);
}

function acceptSnapshot(raw) {
  hasReceivedEvent = true;
  lastSnapshotPayload = raw;
  const section = ensureMount();
  if (!section) return;
  if (validateSnapshot(raw) === null) {
    section.hidden = true;
    section.replaceChildren();
    section.dataset.presentationFingerprint = '';
    lastFingerprint = '';
    return;
  }
  const view = projectSnapshot(raw, Date.now(), isBridgeLive(bridgeHealth()));
  const fp = presentationFingerprint(view);
  if (fp === lastFingerprint && section.dataset.presentationFingerprint === fp) return;
  lastFingerprint = fp;
  renderSection(section, view);
}

window.SunlessOperatorMissionBoard = Object.freeze({
  SCHEMA_VERSION,
  MAX_ROWS,
  STALE_SNAPSHOT_MAX_AGE_MS,
  REFRESH_INTERVAL_MS,
  VALID_STATES,
  COUNT_KEYS,
  STATE_LABELS,
  esc,
  parseIso,
  isBridgeLive,
  validateSnapshot,
  validateRow,
  validateCounts,
  snapshotIsStale,
  snapshotIsFuture,
  allowsLiveInterpretation,
  projectSnapshot,
  presentationFingerprint,
  renderSection,
  ensureMount,
  formatObserved,
  showAckRunBadge,
  rowsSummaryLabel,
  renderRowsDetails,
  rowDedupeKey,
  captureOmbReading,
  restoreOmbReading,
  get hasReceivedEvent() { return hasReceivedEvent; },
});

window.addEventListener('sunless:mission-snapshot', (event) => {
  acceptSnapshot(event.detail);
});

window.addEventListener('sunless:health', () => {
  if (!hasReceivedEvent || lastSnapshotPayload === null) return;
  refreshFromStoredSnapshot();
});

window.addEventListener('sunless:command-opened', () => {
  refreshFromStoredSnapshot();
});

setInterval(() => {
  refreshFromStoredSnapshot();
}, REFRESH_INTERVAL_MS);

})();