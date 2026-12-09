/* Operator-opened aggregate brief. No work actions, bridge writes, or remote services. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.SunlessCommandStatusBrief = api;
    api.attach(root);
  }
})(globalThis, () => {
  'use strict';
  const TASK_LIMIT = 256; // Exact ownership verifier refuses inputs above its 256-task envelope.
  const EVENT_LIMIT = 512;
  const MINUTE = 60 * 1000;
  const COMPLETE_WINDOW = 15 * MINUTE;
  const SCOPE = 'Verified local shadow assignments only. Excludes goals, orchestrators, helpers, and external providers.';
  const CONNECTION_LABELS = { recent: 'Recent', saved: 'Saved', unavailable: 'Unavailable' };

  function time(value) {
    return typeof value === 'string' && value ? Date.parse(value) : NaN;
  }

  function availability({ health, state, core, work, ownership }, now) {
    const connection = core?.connectionFromHealth?.(health, now);
    if ((connection !== 'recent' && connection !== 'saved') || !Array.isArray(state?.tasks) ||
        typeof work?.stale !== 'function' || typeof work?.category !== 'function' ||
        typeof ownership?.localShadowSlotForTask !== 'function') {
      return { connection: 'unavailable', reason: 'No verified local ledger snapshot is available.' };
    }
    if (state.tasks.length > TASK_LIMIT) {
      return { connection: 'unavailable', reason: 'The local ledger exceeds the brief’s verification limit. Counts are unavailable.' };
    }
    return { connection };
  }

  function project(input, now) {
    const { connection, reason } = availability(input, now);
    if (connection === 'unavailable') return { connection, reason };
    const { state, work, ownership } = input;
    const counts = { freshUpdates: 0, queued: 0, blocked: 0, failed: 0, unconfirmed: 0 };
    const completed = new Map();
    for (const item of state.tasks) {
      if (!item || item.source !== 'sunless-runtime' || item.depth !== 1) continue;
      const slot = ownership.localShadowSlotForTask(state, item.id);
      if (!Number.isInteger(slot) || slot < 0 || slot > 5 || slot !== item.agent) continue;
      const update = time(item.updatedAt || item.claimedAt || item.createdAt);
      const waitingForFreshness = item.status === 'working' || item.status === 'claimed';
      if (work.category(item, now) === 'attention') {
        if (item.status === 'blocked' || item.status === 'failed') counts[item.status]++;
        else if (work.stale(item, now)) counts.unconfirmed++;
      } else if (waitingForFreshness) {
        // The shared model treats an old/missing date as stale. Future dates
        // are also unsuitable as evidence of a recent local update.
        if (Number.isFinite(update) && update <= now) counts.freshUpdates++;
        else counts.unconfirmed++;
      } else if (item.status === 'queued') counts.queued++;
      else if (item.status === 'complete') completed.set(item.id, time(item.createdAt));
    }
    const events = Array.isArray(state.events) ? state.events : null;
    const matches = new Set();
    if (events) for (const event of events.slice(-EVENT_LIMIT)) {
      if (event?.kind !== 'complete' || !completed.has(event.taskId)) continue;
      const at = time(event.at);
      const createdAt = completed.get(event.taskId);
      // Generic ledger events do not attest the author's identity or runtime
      // execution. Match only after the canonical assignment actually existed.
      if (Number.isFinite(at) && Number.isFinite(createdAt) && createdAt > 0 &&
          at >= createdAt && at >= now - COMPLETE_WINDOW && at <= now) matches.add(event.taskId);
    }
    return {
      connection,
      ...counts,
      completed: events ? matches.size : null,
      limitedEvents: !!events && events.length > EVENT_LIMIT,
    };
  }

  function format(brief, capturedAt) {
    const title = CONNECTION_LABELS[brief.connection] || CONNECTION_LABELS.unavailable;
    const timestamp = new Date(capturedAt).toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
    const lines = ['Sunless status brief', `${title} · Captured ${timestamp}`];
    if (brief.connection === 'unavailable') {
      lines.push('', 'Now: Not confirmed.', 'Needs attention: Counts unavailable.',
        'Recently completed: Evidence unavailable.', '', brief.reason);
    } else {
      const { freshUpdates, queued, blocked, failed, unconfirmed, completed, limitedEvents } = brief;
      const updates = `${freshUpdates} fresh working/claimed ${freshUpdates === 1 ? 'update' : 'updates'}`;
      lines.push('', brief.connection === 'recent'
        ? `Now: ${updates}; ${queued} queued. Recorded updates do not confirm execution.`
        : `Now: No live confirmation. Saved ledger: ${queued} recorded as queued.`);
      lines.push(`Needs attention: ${blocked} blocked; ${failed} failed; ${unconfirmed} status unconfirmed.`);
      if (completed === null) lines.push('Recently completed: Recorded event history is unavailable.');
      else {
        const window = limitedEvents ? ` in the last 15 minutes among the latest ${EVENT_LIMIT} ledger events; totals may be incomplete.`
          : ' in the last 15 minutes.';
        lines.push(`Recently completed: ${completed} ${completed === 1 ? 'assignment' : 'assignments'} recorded as complete${window}`);
        lines.push('Recorded status and ledger entries do not confirm runtime origin or successful execution.');
      }
      if (brief.connection === 'saved') lines.push('', 'All counts are recorded from a saved snapshot, not live.');
    }
    lines.push('', SCOPE);
    return lines.join('\n');
  }

  function attach(win) {
    const doc = win?.document;
    const center = doc?.getElementById('commandCenter');
    const newGoal = doc?.getElementById('commandNew');
    if (!center || !newGoal || doc.getElementById('commandStatusBrief')) return;
    const dialog = doc.createElement('dialog');
    if (typeof dialog.showModal !== 'function') return;
    dialog.id = 'commandStatusBrief';
    dialog.setAttribute('aria-labelledby', 'commandBriefHeading');
    dialog.innerHTML =
      '<div class="command-brief-heading"><h2 id="commandBriefHeading">Status brief</h2>' +
      '<button type="button" class="command-brief-close">Close</button></div>' +
      '<p class="command-brief-connection" aria-live="polite"></p>' +
      '<textarea class="command-brief-text" aria-label="Selectable status brief" readonly rows="10" spellcheck="false"></textarea>' +
      '<div class="command-brief-footer"><p>Share only when you choose to copy it.</p><button type="button" class="command-brief-copy" hidden>Copy brief</button></div>' +
      '<p class="command-brief-feedback" role="status"></p>';
    doc.body.append(dialog);
    const trigger = doc.createElement('button');
    trigger.type = 'button';
    trigger.id = 'commandBriefTrigger';
    trigger.textContent = 'Status brief';
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-controls', dialog.id);
    newGoal.before(trigger);

    const txt = dialog.querySelector('textarea');
    const connectionLabel = dialog.querySelector('.command-brief-connection');
    const status = dialog.querySelector('.command-brief-feedback');
    const copy = dialog.querySelector('.command-brief-copy');
    let checkpoint = null;
    let approvalCheckpoint = null;
    let displayed = null;
    let captureVersion = 0;
    const eligible = () => !center.hidden && !center.hasAttribute('data-shadow-scope');
    const sources = () => ({
      health: win.SunlessBridge?.health, state: win.SunlessBridge?.lastState,
      core: win.SunlessCoreEvents, work: win.SunlessWork, ownership: win.SunlessCoreDelegationReceipts,
    });
    const writableClipboard = () => win.isSecureContext && typeof win.navigator?.clipboard?.writeText === 'function';

    function render(brief, now, preserveSelection = false) {
      const selection = preserveSelection ? [txt.selectionStart, txt.selectionEnd, txt.scrollTop] : null;
      displayed = brief;
      txt.value = format(brief, now);
      connectionLabel.textContent = CONNECTION_LABELS[brief.connection];
      connectionLabel.dataset.connection = brief.connection;
      if (selection) {
        txt.setSelectionRange(selection[0], selection[1]);
        txt.scrollTop = selection[2];
      } else txt.setSelectionRange(0, 0);
    }

    function updateTrust() {
      if (!dialog.open || !displayed || displayed.connection === 'unavailable') return;
      const now = Date.now();
      const input = sources();
      const latest = availability(input, now);
      // Do not replace content while the operator is reading, except to
      // visibly withdraw connection trust or evidence that is no longer usable.
      if (latest.connection === 'unavailable' || (displayed.connection === 'recent' && latest.connection === 'saved')) {
        render(project(input, now), now, true);
        captureVersion++;
        status.textContent = 'Ledger connection changed. The brief now reflects saved or unavailable evidence.';
      }
    }

    trigger.addEventListener('click', () => {
      if (!eligible() || doc.querySelector('dialog[open]')) return;
      checkpoint = { scroll: center.scrollTop, list: doc.getElementById('workList').scrollTop,
        filters: doc.getElementById('workFilters').scrollLeft };
      const now = Date.now();
      render(project(sources(), now), now);
      captureVersion++;
      copy.hidden = !writableClipboard();
      status.textContent = '';
      dialog.showModal();
      txt.focus({ preventScroll: true });
    });
    function restoreReading(position) {
      if (!position || !eligible() || doc.querySelector('dialog[open]')) return;
      center.scrollTop = position.scroll;
      doc.getElementById('workList').scrollTop = position.list;
      doc.getElementById('workFilters').scrollLeft = position.filters;
      trigger.focus({ preventScroll: true });
    }
    dialog.querySelector('.command-brief-close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('cancel', event => { event.preventDefault(); dialog.close(); });
    dialog.addEventListener('close', () => {
      captureVersion++;
      displayed = null;
      restoreReading(checkpoint);
      checkpoint = null;
    });
    copy.addEventListener('click', async event => {
      if (!event.isTrusted || !dialog.open || !eligible() || !writableClipboard()) return;
      const versionBefore = captureVersion;
      updateTrust();
      if (versionBefore !== captureVersion) return; // Copy only the text just reviewed.
      const value = txt.value;
      try {
        await win.navigator.clipboard.writeText(value);
        if (dialog.open && captureVersion === versionBefore) status.textContent = 'Brief copied.';
      } catch {
        if (dialog.open && captureVersion === versionBefore) {
          status.textContent = 'Clipboard unavailable here. The brief is selected for manual copy.';
          txt.focus({ preventScroll: true });
          txt.select();
        }
      }
    });
    win.addEventListener('sunless:approval', event => {
      const approval = doc.getElementById('runtimeApproval');
      if (!dialog.open || !approval?.open ||
          win.SunlessBridge?.approvals?.has(event.detail?.approvalId) !== true) return;
      // Command has already opened the real decision dialog. Yield without
      // changing its decision, default button, or already established focus.
      const active = doc.activeElement;
      approvalCheckpoint = checkpoint;
      checkpoint = null;
      dialog.close();
      if (approval.contains(active) && doc.activeElement !== active) active.focus({ preventScroll: true });
    });
    win.addEventListener('sunless:approvalResolved', () => {
      const approval = doc.getElementById('runtimeApproval');
      if (approval?.open || !approvalCheckpoint) return;
      const saved = approvalCheckpoint;
      approvalCheckpoint = null;
      const active = doc.activeElement;
      if (!active || active === doc.body || dialog.contains(active) || approval?.contains(active)) restoreReading(saved);
    });
    win.addEventListener('sunless:health', updateTrust);
    win.addEventListener('sunless:state', updateTrust);
    win.addEventListener('sunless:core-state', updateTrust);
    new win.MutationObserver(() => {
      if (dialog.open && !eligible()) dialog.close();
    }).observe(center, { attributes: true, attributeFilter: ['hidden', 'data-shadow-scope'] });
  }

  return Object.freeze({ TASK_LIMIT, EVENT_LIMIT, COMPLETE_WINDOW, project, format, attach });
});
