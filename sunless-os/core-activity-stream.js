/**
 * Collapsed "Recorded Core events" disclosure on #activityPanel (work events, not agent comms).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    api.attach(typeof document !== 'undefined' ? document : null);
    root.SunlessCoreActivityStream = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  'use strict';

  const DISPLAY_TYPES = ['queued', 'delegated', 'started', 'complete', 'failed'];
  const TYPE_LABELS = {
    queued: 'Queued',
    delegated: 'Delegated',
    started: 'Started',
    complete: 'Complete',
    failed: 'Failed',
    updated: 'Updated',
    blocked: 'Blocked',
  };
  const SOURCE_KEYS = ['sunless', 'dot', 'grok-build'];
  const SOURCE_LABELS = { sunless: 'Sunless', dot: 'Dot', 'grok-build': 'Grok Build' };
  const CONNECTION_LABELS = { recent: 'Local bridge connected', saved: 'Saved', unavailable: 'No link' };
  const MAX_ROWS = 16;
  const MAX_NAMED_TRACE_WITNESSES = 64;

  const MAX_EVIDENCE_KEYS = 64;
  const EVIDENCE_TYPES = new Set(['started', 'delegated', 'complete', 'failed']);
  const EVIDENCE_TERMINAL_TYPES = new Set(['complete', 'failed']);

  function publicFields(event) {
    if (!event || typeof event !== 'object' || !Object.hasOwn(TYPE_LABELS, event.type) ||
        !SOURCE_KEYS.includes(event.agent) || !/^[0-9A-Za-z._~:-]{1,140}$/.test(event.key || '') ||
        typeof event.at !== 'string' || !Number.isFinite(Date.parse(event.at))) return null;
    const row = {
      type: event.type,
      label: TYPE_LABELS[event.type],
      agent: event.agent,
      at: event.at,
      actionable: event.actionable === true,
      key: typeof event.key === 'string' ? event.key : '',
    };
    if (event.agent === 'sunless' && Number.isInteger(event.shadowSlot) &&
        event.shadowSlot >= 0 && event.shadowSlot <= 5) row.shadowSlot = event.shadowSlot;
    return row;
  }

  function createEvidenceState() {
    return { watermark: 0, keys: new Set() };
  }

  function observeLedgerEvidence(state, events, now, freshness, allowMotion) {
    const before = state.watermark;
    let latest = null;
    for (const raw of Array.isArray(events) ? events : []) {
      const row = publicFields(raw);
      if (!row || !EVIDENCE_TYPES.has(row.type)) continue;
      const at = Date.parse(row.at);
      if (at <= 0 || at > now) continue;
      const seen = state.keys.has(row.key);
      state.keys.add(row.key);
      if (state.keys.size > MAX_EVIDENCE_KEYS) state.keys.delete(state.keys.values().next().value);
      state.watermark = Math.max(state.watermark, at);
      if (at <= before) continue;
      if (!latest || at > latest.at) latest = { at, type: row.type, ambiguous: seen };
      else if (at === latest.at) latest.ambiguous = true;
    }
    if (!allowMotion || !latest || latest.ambiguous || !Number.isFinite(freshness) ||
        freshness <= 0 || now - latest.at > freshness) return null;
    return EVIDENCE_TERMINAL_TYPES.has(latest.type) ? 'terminal' : 'progress';
  }

  function filterEvents(events, filters) {
    const list = Array.isArray(events) ? events : [];
    const source = filters?.source;
    const type = filters?.type;
    const shadowSlot = filters?.shadowSlot;
    const out = [];
    const seen = new Set();
    for (const raw of list) {
      const row = publicFields(raw);
      if (!row || !row.label || !row.at) continue;
      if (source && row.agent !== source) continue;
      if (type && row.type !== type) continue;
      if (shadowSlot !== undefined && row.shadowSlot !== shadowSlot) continue;
      const dedupe = row.key;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      out.push(row);
      if (out.length >= MAX_ROWS) break;
    }
    return out;
  }

  function shouldShowTrace(event, connection) {
    return connection === 'recent' && event?.actionable === true && typeof event.key === 'string' && /^[0-9A-Za-z._~:-]{1,140}$/.test(event.key);
  }

  function formatTime(iso, seconds = false) {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return '—';
    return new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}) });
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function hasBridgeState(win) {
    const state = win?.SunlessBridge?.lastState;
    return state && typeof state === 'object';
  }

  function readSnapshot(win) {
    const core = win?.SunlessCoreEvents;
    if (!core) return null;
    return core.current || null;
  }

  function activityIsBeingRead(doc, panel) {
    if (doc.activeElement?.closest?.('#activityFeed [data-task], .cas-list .cas-trace')) return true;
    const selection = doc.getSelection?.();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return false;
    try {
      const range = selection.getRangeAt(0);
      return Array.from(panel.querySelectorAll('#activityFeed, .cas-list'))
        .some((feed) => range.intersectsNode(feed));
    } catch {
      return true;
    }
  }

  function focusedTraceKey(activeElement, list) {
    const trace = activeElement?.closest?.('button.cas-trace[data-event-key]');
    return trace && list.contains(trace) ? trace.dataset.eventKey || null : null;
  }

  function countNewProjectedKeys(projectedRows, renderedKeys) {
    return new Set(projectedRows.filter((row) => !renderedKeys.has(row.key)).map((row) => row.key)).size;
  }

  function restoreTraceFocus(key, { panel, details, filters, list, source, summary }, allowExact = true) {
    if (!key || panel.hidden) return;
    if (details.open && allowExact) {
      const exact = Array.from(list.querySelectorAll('button.cas-trace[data-event-key]'))
        .find((button) => button.dataset.eventKey === key);
      if (exact) {
        exact.focus({ preventScroll: true });
        return;
      }
    }
    (details.open && !filters.hidden ? source : summary)?.focus({ preventScroll: true });
  }

  function attach(doc) {
    if (!doc || typeof doc.getElementById !== 'function') return;
    const panel = doc.getElementById('activityPanel');
    if (!panel || panel.dataset.coreActivityStream === '1') return;

    const details = doc.createElement('details');
    details.id = 'coreActivityStream';
    details.className = 'core-activity-stream';
    details.innerHTML =
      '<summary><span class="cas-title">Recorded Core events</span>'
      + '<span class="cas-hint">Work events</span>'
      + '<span class="cas-evidence-marker" aria-hidden="true"></span>'
      + '<span class="cas-connection" hidden></span></summary>'
      + '<p class="cas-preview-note" hidden>Connect the native app to load recorded work events.</p>'
      + '<div class="cas-filters" hidden>'
      + '<label>Source <select class="cas-source" aria-label="Filter by source"><option value="">All</option></select></label>'
      + '<label>Type <select class="cas-type" aria-label="Filter by event type"><option value="">All</option></select></label>'
      + '<label class="cas-shadow-filter">Shadow <select class="cas-shadow" aria-label="Filter by local shadow"><option value="">All</option></select></label>'
      + '</div>'
      + '<ul class="cas-list" aria-label="Recorded Core work events"></ul>'
      + '<div class="cas-updates"><button type="button" class="cas-show-latest" hidden></button></div>';

    const announcement = doc.getElementById('activityAnnouncement');
    if (announcement) panel.insertBefore(details, announcement);
    else panel.appendChild(details);

    panel.dataset.coreActivityStream = '1';

    const win = doc.defaultView;
    const summaryConn = details.querySelector('.cas-connection');
    const previewNote = details.querySelector('.cas-preview-note');
    const filtersWrap = details.querySelector('.cas-filters');
    const sourceSelect = details.querySelector('.cas-source');
    const typeSelect = details.querySelector('.cas-type');
    const shadowSelect = details.querySelector('.cas-shadow');
    const shadowNames = new Map();
    const list = details.querySelector('.cas-list');
    const scopeNote = doc.createElement('p');
    scopeNote.className = 'cas-scope-note';
    scopeNote.hidden = true;
    filtersWrap.before(scopeNote);
    const showLatestBtn = details.querySelector('.cas-show-latest');
    const evidenceMarker = details.querySelector('.cas-evidence-marker');

    SOURCE_KEYS.forEach((key) => {
      const opt = doc.createElement('option');
      opt.value = key;
      opt.textContent = SOURCE_LABELS[key] || key;
      sourceSelect.appendChild(opt);
    });
    DISPLAY_TYPES.forEach((t) => {
      const opt = doc.createElement('option');
      opt.value = t;
      opt.textContent = TYPE_LABELS[t] || t;
      typeSelect.appendChild(opt);
    });
    const roster = win?.SunlessUI?.getAgents?.();
    if (Array.isArray(roster)) roster.slice(0, 6).forEach((shadow, slot) => {
      const name = typeof shadow?.name === 'string' ? shadow.name.trim() : '';
      if (!name) return;
      const opt = doc.createElement('option');
      opt.value = String(slot);
      opt.textContent = name;
      shadowSelect.appendChild(opt);
      shadowNames.set(slot, name);
    });
    if (!shadowNames.size) shadowSelect.closest('label').hidden = true;

    let renderStamp = '';
    let shadowScope = null, generalScroll = null;
    const closeActivity = panel.querySelector('#closeActivity');
    const generalCloseLabel = closeActivity?.getAttribute('aria-label') || 'Close activity';
    let filterStamp = '';
    let renderedRows = [];
    let namedTraceGuards = new Map();
    // A retained event key cannot quietly upgrade to another private lineage
    // after its action is revoked, even if the public slot and row are equal.
    const namedTraceWitnesses = new Map();
    const evidenceState = createEvidenceState();
    let ledgerBaselinePending = true;
    let previousConnection = 'unavailable';
    const motionPreference = win?.matchMedia?.('(prefers-reduced-motion: reduce)');

    const focusContext = {
      panel, details, filters: filtersWrap, list, source: sourceSelect,
      summary: details.querySelector('summary'),
    };

    function restoreGeneralScroll() {
      if (!generalScroll || panel.hidden) return;
      panel.scrollTop = generalScroll.panel;
      if (details.open) {
        list.scrollTop = generalScroll.list;
        generalScroll = null;
      } else if (!generalScroll.wasOpen) {
        generalScroll = null;
      }
    }

    function leaveShadowScope(returnToCore) {
      const scope = shadowScope;
      if (!scope) return false;
      shadowScope = null;
      delete panel.dataset.activityScope;
      scopeNote.hidden = true;
      scopeNote.textContent = '';
      shadowSelect.disabled = false;
      closeActivity?.setAttribute('aria-label', generalCloseLabel);
      sourceSelect.value = scope.source;
      typeSelect.value = scope.type;
      shadowSelect.value = scope.shadow;
      details.open = scope.detailsOpen;
      generalScroll = { panel: scope.panelScroll, list: scope.listScroll, wasOpen: scope.detailsOpen };
      render(true);
      restoreGeneralScroll();
      return returnToCore && scope.returnFocus() === true;
    }

    function openShadowHistory(slot, returnFocus) {
      const connection = readSnapshot(win)?.connection;
      const shell = win?.SunlessActivityShell;
      if (!Number.isInteger(slot) || !shadowNames.has(slot) ||
          !['recent','saved'].includes(connection) || typeof returnFocus !== 'function' ||
          !panel.isConnected || doc.querySelector('dialog[open]') || typeof shell?.show !== 'function') return false;
      if (shadowScope) leaveShadowScope(false);
      shadowScope = {
        slot, returnFocus,
        source:sourceSelect.value, type:typeSelect.value, shadow:shadowSelect.value,
        detailsOpen:details.open,
        panelScroll:generalScroll?.panel ?? panel.scrollTop,
        listScroll:generalScroll?.list ?? list.scrollTop,
      };
      generalScroll = null;
      sourceSelect.value = 'sunless';
      typeSelect.value = '';
      shadowSelect.value = String(slot);
      shadowSelect.disabled = true;
      panel.dataset.activityScope = 'shadow';
      scopeNote.textContent = 'Recorded activity for ' + shadowNames.get(slot) + '. History does not confirm current work.';
      scopeNote.hidden = false;
      closeActivity?.setAttribute('aria-label','Back to Core shadow');
      details.open = true;
      if (!shell.show()) { leaveShadowScope(false); return false; }
      panel.scrollTop = 0;
      render(true);
      return true;
    }

    panel.addEventListener('sunless:activity-dismiss', event => {
      if (leaveShadowScope(true)) event.preventDefault();
    });
    panel.addEventListener('sunless:activity-general', () => { leaveShadowScope(false); });
    if (win) win.SunlessLocalShadowActivity = Object.freeze({open:openShadowHistory});

    function selectedFilters() {
      return {
        source: sourceSelect.value || undefined,
        type: typeSelect.value || undefined,
        shadowSlot: shadowScope?.slot ?? (/^[0-5]$/.test(shadowSelect.value) ? Number(shadowSelect.value) : undefined),
      };
    }

    function captureTracePosition(button) {
      return {
        source: sourceSelect.value, type: typeSelect.value, shadow: shadowSelect.value, key: button.dataset.eventKey,
        scroll: list.scrollTop, panelScroll: panel.scrollTop, scope: shadowScope,
        offset: button.closest('.cas-row').getBoundingClientRect().top - list.getBoundingClientRect().top,
      };
    }

    function returnToTrace(position, stillTrusted) {
      if (!panel.isConnected || doc.querySelector('dialog[open]')) return false;
      if (position.scope && position.scope !== shadowScope) return false;
      sourceSelect.value = position.source;
      typeSelect.value = position.type;
      shadowSelect.value = position.shadow;
      details.open = true;
      if (panel.hidden) {
        if (position.scope) win?.SunlessActivityShell?.show?.();
        else doc.getElementById('viewActivity')?.click();
      }
      if (panel.hidden) return false;
      const core = win?.SunlessCoreEvents;
      const snapshot = core?.recompute?.(win) ?? readSnapshot(win);
      // Even a still-trusted event can fall off the bounded, filtered list.
      // Do not restore a buffered button outside the current result set.
      const filtered = filterEvents(snapshot?.events, selectedFilters());
      const inCurrentList = filtered.some(row => row.key === position.key && shouldShowTrace(row, snapshot?.connection));
      const returnToExact = stillTrusted && inCurrentList;
      render(!returnToExact);
      panel.scrollTop = position.panelScroll;
      list.scrollTop = position.scroll;
      const target = returnToExact
        ? Array.from(list.querySelectorAll('button.cas-trace[data-event-key]'))
          .find(button => button.dataset.eventKey === position.key)
        : null;
      if (target) {
        const row = target.closest('.cas-row');
        list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top - position.offset;
        target.focus({ preventScroll: true });
      } else {
        (filtersWrap.hidden ? focusContext.summary : sourceSelect).focus({ preventScroll: true });
      }
      return true;
    }

    function cancelEvidenceAnimation() {
      evidenceMarker.removeAttribute('data-evidence-cue');
    }

    function syncConnection() {
      const connection = readSnapshot(win)?.connection;
      if (connection !== 'recent' || previousConnection !== 'recent') {
        ledgerBaselinePending = true;
        cancelEvidenceAnimation();
      }
      previousConnection = connection;
      return connection;
    }

    // Only the event list's own viewport counts. Scrolling the surrounding
    // Activity panel (or simply having many rows) is not a reading position.
    function scrolledIntoHistory() {
      return list.scrollTop > 1;
    }

    function canAnimate() {
      return !shadowScope && !doc.hidden && !panel.hidden && details.open &&
        motionPreference?.matches === false && !scrolledIntoHistory() && !activityIsBeingRead(doc, panel) &&
        doc.activeElement !== showLatestBtn;
    }

    function acceptLedgerForMotion() {
      const snapshot = readSnapshot(win);
      const connection = syncConnection();
      const variant = observeLedgerEvidence(evidenceState, snapshot?.events, Date.now(),
        win?.SunlessCoreEvents?.RECEIPT_RECENT_MS,
        connection === 'recent' && !ledgerBaselinePending && canAnimate());
      if (connection === 'recent') ledgerBaselinePending = false;
      // Consume bursts immediately; one cue at a time, never queue motion.
      if (variant && !evidenceMarker.hasAttribute('data-evidence-cue')) {
        evidenceMarker.setAttribute('data-evidence-cue', variant);
      }
    }

    function updateDeferredControl(count, expanded) {
      if (count > 0) {
        const text = `${count} new ${count === 1 ? 'event' : 'events'} · Show latest`;
        if (showLatestBtn.textContent !== text) showLatestBtn.textContent = text;
        showLatestBtn.hidden = false;
      } else {
        const ownedFocus = doc.activeElement === showLatestBtn;
        showLatestBtn.hidden = true;
        if (ownedFocus && expanded) (filtersWrap.hidden ? focusContext.summary : sourceSelect)
          .focus({ preventScroll: true });
      }
    }

    function isReadingRecordedList() {
      if (scrolledIntoHistory() || focusedTraceKey(doc.activeElement, list) || doc.activeElement === showLatestBtn) return true;
      const selection = doc.getSelection?.();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) return false;
      try { return selection.getRangeAt(0).intersectsNode(list); }
      catch { return true; }
    }

    // A trust change can force a refresh even while someone is reading. Track
    // the first visible surviving receipt, not a row index or a pixel total.
    function captureScrollAnchor(nextRows) {
      if (!scrolledIntoHistory()) return null;
      const keys = new Set(nextRows.map(row => row.key));
      const viewport = list.getBoundingClientRect();
      for (let i = 0; i < list.children.length; i++) {
        const key = renderedRows[i]?.key;
        const bounds = list.children[i].getBoundingClientRect();
        if (bounds.top >= viewport.bottom) break;
        if (bounds.bottom > viewport.top && keys.has(key)) return { key, offset: bounds.top - viewport.top };
      }
      return null;
    }

    function replaceRows(fragment, revokedKeys) {
      const key = focusedTraceKey(doc.activeElement, list);
      if (fragment) list.replaceChildren(fragment);
      else { list.replaceChildren(); namedTraceGuards.clear(); }
      restoreTraceFocus(key, focusContext, !revokedKeys?.has(key));
    }

    function render(showLatest = false) {
      const expanded = details.open && !panel.hidden;
      const core = win?.SunlessCoreEvents;
      const connected = hasBridgeState(win);

      if (!core) {
        summaryConn.hidden = true;
        previewNote.hidden = false;
        previewNote.textContent = 'Core event stream is unavailable in this view.';
        filtersWrap.hidden = true;
        updateDeferredControl(0,expanded);
        if (expanded) { replaceRows(); renderStamp = ''; renderedRows = []; filterStamp = ''; }
        cancelEvidenceAnimation();
        return;
      }

      if (!connected) {
        summaryConn.hidden = true;
        previewNote.hidden = false;
        previewNote.textContent = 'Connect the native app to load recorded work events.';
        filtersWrap.hidden = true;
        updateDeferredControl(0,expanded);
        if (expanded) { replaceRows(); renderStamp = ''; renderedRows = []; filterStamp = ''; }
        return;
      }

      previewNote.hidden = true;
      filtersWrap.hidden = !expanded;

      const snapshot = readSnapshot(win);
      const connection = snapshot?.connection || 'unavailable';
      const currentRows = new Map((snapshot?.events || []).map(row => publicFields(row)).filter(Boolean).map(row => [row.key, row]));
      const canVerifyNamed = connection === 'recent' &&
        core.connectionFromHealth?.(win.SunlessBridge?.health, Date.now()) === 'recent';
      if (canVerifyNamed) {
        for (const [key, witness] of namedTraceWitnesses) {
          const latest = currentRows.get(key);
          if (!latest) {
            witness.revoked = true;
            namedTraceWitnesses.delete(key);
          } else if (latest.shadowSlot !== witness.slot || !witness.guard.stillValid()) {
            if (core.connectionFromHealth?.(win.SunlessBridge?.health, Date.now()) === 'recent') witness.revoked = true;
          }
        }
      }
      summaryConn.hidden = false;
      summaryConn.textContent = CONNECTION_LABELS[connection] || CONNECTION_LABELS.unavailable;

      if (!expanded) {
        updateDeferredControl(0,false);
        restoreGeneralScroll();
        return;
      }

      const filter = selectedFilters();
      const nextFilterStamp = JSON.stringify(filter);
      const rows = filterEvents(snapshot?.events, filter);
      const nextStamp = JSON.stringify([connection, rows]);
      const filterChanged = nextFilterStamp !== filterStamp;
      const newKeyCount = countNewProjectedKeys(rows, new Set(renderedRows.map((row) => row.key)));
      // A Trace that has fallen outside trusted Core evidence cannot be retained
      // just because its row is being read. Reconcile immediately in that case.
      const revokedNamedKeys = new Set();
      for (const [key, prior] of namedTraceGuards) {
        if (prior.revoked || !canVerifyNamed || !currentRows.has(key)) revokedNamedKeys.add(key);
      }
      const losesEvidence = revokedNamedKeys.size > 0 || renderedRows.some(row => {
        const latest = currentRows.get(row.key);
        return (row.actionable && !shouldShowTrace(latest, connection)) ||
          (row.shadowSlot !== undefined && latest?.shadowSlot !== row.shadowSlot);
      });
      if (!showLatest && !filterChanged && connection === 'recent' && newKeyCount > 0 &&
          !losesEvidence && isReadingRecordedList()) {
        updateDeferredControl(newKeyCount,true);
        return;
      }

      updateDeferredControl(0,true);
      if (showLatest || filterChanged) list.scrollTop = 0;
      const missingNamedWitness = rows.some(row => {
        if (!canVerifyNamed || row.shadowSlot === undefined || !shouldShowTrace(row, connection) ||
            namedTraceGuards.has(row.key)) return false;
        const known = namedTraceWitnesses.get(row.key);
        return !known || (!known.revoked && known.slot === row.shadowSlot);
      });
      if (nextStamp === renderStamp && !filterChanged && !revokedNamedKeys.size && !missingNamedWitness) {
        restoreGeneralScroll();
        return;
      }
      const anchor = captureScrollAnchor(rows);
      renderStamp = nextStamp;
      filterStamp = nextFilterStamp;
      renderedRows = rows;
      const frag = doc.createDocumentFragment();
      const nextNamedTraceGuards = new Map();
      if (!rows.length) {
        const empty = doc.createElement('li');
        empty.className = 'cas-empty';
        empty.textContent = connection === 'saved' ? 'No matching saved work events.' : 'No matching work events.';
        frag.appendChild(empty);
      } else {
        const traceNames = new Map();
        const traceButtons = new Set();
        const attribution = event => {
          const source = SOURCE_LABELS[event.agent];
          const shadow = shadowNames.get(event.shadowSlot);
          return shadow ? `${source} · ${shadow}` : source;
        };
        const traceName = event => `Trace ${event.label} · ${attribution(event)} · ${formatTime(event.at, true)}`;
        for (const event of rows) {
          if (!shouldShowTrace(event, connection)) continue;
          if (event.shadowSlot !== undefined) {
            if (!canVerifyNamed) continue;
            let witness = namedTraceWitnesses.get(event.key);
            if (!witness) {
              const guard = core.createNamedShadowTraceGuard?.(win, event.key, event.shadowSlot);
              if (!guard) continue;
              witness = { slot: event.shadowSlot, guard };
              namedTraceWitnesses.set(event.key, witness);
              if (namedTraceWitnesses.size > MAX_NAMED_TRACE_WITNESSES) {
                const olderKey = namedTraceWitnesses.keys().next().value;
                namedTraceWitnesses.get(olderKey).revoked = true;
                namedTraceWitnesses.delete(olderKey);
              }
            }
            if (witness.revoked || witness.slot !== event.shadowSlot) continue;
            nextNamedTraceGuards.set(event.key, witness);
          }
          traceButtons.add(event.key);
          const name = traceName(event);
          traceNames.set(name, (traceNames.get(name) || 0) + 1);
        }
        for (const [index, event] of rows.entries()) {
          const li = doc.createElement('li');
          li.className = 'cas-row';
          const sourceName = attribution(event);
          const trace = traceButtons.has(event.key);
          const name = trace ? traceName(event) : '';
          const accessibleName = traceNames.get(name) > 1 ? `${name} · Recorded row ${index + 1}` : name;
          li.innerHTML =
            `<span class="cas-label">${esc(event.label)}</span>`
            + `<span class="cas-meta"><time datetime="${esc(event.at)}">${esc(formatTime(event.at))}</time>`
            + ` · ${esc(sourceName)}</span>`
            + (trace
              ? `<button type="button" class="cas-trace" data-event-key="${esc(event.key)}" aria-label="${esc(accessibleName)}">Trace</button>`
              : '');
          if (trace) {
            const traceBtn = li.querySelector('.cas-trace');
            const namedWitness = nextNamedTraceGuards.get(event.key);
            const namedTraceStillValid = () => !namedWitness || (!namedWitness.revoked && namedWitness.guard.stillValid());
            traceBtn.addEventListener('click', (e) => {
              e.preventDefault();
              if (panel.hidden || !details.open || !list.contains(traceBtn) ||
                  win.getComputedStyle(panel).visibility !== 'visible' || doc.querySelector('dialog[open]')) return;
              const position = captureTracePosition(traceBtn);
              const opened = namedTraceStillValid() && core.openRecordForEvent?.(win, position.key,
                stillTrusted => returnToTrace(position, stillTrusted && namedTraceStillValid()), event.shadowSlot);
              if (opened && !panel.hidden) {
                if (position.scope) win?.SunlessActivityShell?.hide?.();
                else doc.getElementById('viewActivity')?.click();
              }
              else if (!opened) {
                win?.SunlessCoreEvents?.recompute?.(win);
                render();
              }
            });
          }
          frag.appendChild(li);
        }
      }
      namedTraceGuards = nextNamedTraceGuards;
      replaceRows(frag, revokedNamedKeys);
      restoreGeneralScroll();
      if (anchor) {
        const row = list.children[rows.findIndex(row => row.key === anchor.key)];
        if (row) list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top - anchor.offset;
      }
    }

    details.addEventListener('toggle', () => {
      if (!details.open) cancelEvidenceAnimation();
      render();
    });
    sourceSelect.addEventListener('change', () => { if (details.open) render(); });
    typeSelect.addEventListener('change', () => { if (details.open) render(); });
    shadowSelect.addEventListener('change', () => { if (details.open) render(); });
    showLatestBtn.addEventListener('click', (e) => {
      e.preventDefault();
      render(true);
    });
    const cancelWhenUnavailable = () => { if (!canAnimate()) cancelEvidenceAnimation(); };
    evidenceMarker.addEventListener('animationend', cancelEvidenceAnimation);
    win?.addEventListener('sunless:core-state', () => { syncConnection(); render(); });
    win?.addEventListener('sunless:state', () => { acceptLedgerForMotion(); render(); });
    new win.MutationObserver(() => { cancelWhenUnavailable(); render(); })
      .observe(panel, { attributes: true, attributeFilter: ['hidden'] });
    motionPreference?.addEventListener?.('change', cancelWhenUnavailable);
    const onFocusOrSelection = () => {
      cancelWhenUnavailable();
      if (!showLatestBtn.hidden && !isReadingRecordedList()) render();
    };
    list.addEventListener('scroll', onFocusOrSelection, { passive: true });
    doc.addEventListener('focusin', onFocusOrSelection, true);
    doc.addEventListener('selectionchange', onFocusOrSelection);
    doc.addEventListener('visibilitychange', cancelWhenUnavailable);

    render();
  }

  return {
    DISPLAY_TYPES,
    TYPE_LABELS,
    SOURCE_KEYS,
    SOURCE_LABELS,
    CONNECTION_LABELS,
    MAX_ROWS,
    publicFields,
    createEvidenceState,
    observeLedgerEvidence,
    filterEvents,
    shouldShowTrace,
    formatTime,
    hasBridgeState,
    readSnapshot,
    focusedTraceKey,
    restoreTraceFocus,
    countNewProjectedKeys,
    attach,
  };
});
