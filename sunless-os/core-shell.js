/* Core UX lane — navigation shell; mounts Intelligence Core when available. */
(() => {
  'use strict';
  const $ = (s, root = document) => root.querySelector(s);

  let mountDone = false;
  let coreEscapeHandler = null;
  let leaveCaptureHandler = null;
  let workspaceLeaveHandler = null;

  const lane = document.createElement('section');
  lane.id = 'coreLane';
  lane.hidden = true;
  lane.setAttribute('aria-label', 'Core');
  lane.innerHTML =
    '<div class="core-lane-backdrop" aria-hidden="true"></div>' +
    '<div class="core-lane-mesh" aria-hidden="true"></div>' +
    '<div class="core-viewport">' +
    '<div id="coreMount" class="core-mount" tabindex="-1"></div>' +
    '</div>';
  $('#app')?.append(lane);

  function syncNavCurrent() {
    const viewCore = $('#viewCore');
    const viewCommand = $('#viewCommand');
    const viewRealm = $('#viewRealm');
    if (!viewCore || !viewCommand || !viewRealm) return;
    if (!lane.hidden) {
      viewCore.setAttribute('aria-current', 'page');
      viewCommand.removeAttribute('aria-current');
      viewRealm.removeAttribute('aria-current');
      return;
    }
    viewCore.removeAttribute('aria-current');
    if (document.body.classList.contains('command-open')) {
      viewCommand.setAttribute('aria-current', 'page');
      viewRealm.removeAttribute('aria-current');
    } else {
      viewCommand.removeAttribute('aria-current');
      viewRealm.setAttribute('aria-current', 'page');
    }
  }

  function ensureIntelligenceMount() {
    if (mountDone) return;
    const target = $('#coreMount', lane);
    if (!target) return;
    if (typeof window.SunlessIntelligenceCore?.mount === 'function') {
      window.SunlessIntelligenceCore.mount(target);
    } else {
      target.innerHTML = '<p class="core-unavailable">Intelligence Core unavailable</p>';
    }
    mountDone = true;
  }

  function bindCoreEscape() {
    if (coreEscapeHandler) return;
    coreEscapeHandler = (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
      if (lane.hidden) return;
      if (document.querySelector('dialog[open]')) return;
      event.preventDefault();
      event.stopPropagation();
      closeCore({ focusCore: true });
    };
    document.addEventListener('keydown', coreEscapeHandler, true);
  }

  function unbindCoreEscape() {
    if (!coreEscapeHandler) return;
    document.removeEventListener('keydown', coreEscapeHandler, true);
    coreEscapeHandler = null;
  }

  function openCore() {
    window.SunlessUI?.closePanel?.();
    window.SunlessCommand?.hide?.();
    lane.hidden = false;
    document.body.classList.add('core-lane-active');
    ensureIntelligenceMount();
    syncNavCurrent();
    bindCoreEscape();
    $('#coreMount', lane)?.focus({ preventScroll: true });
  }

  function closeCore({ focusCore = false } = {}) {
    if (lane.hidden) return;
    lane.hidden = true;
    document.body.classList.remove('core-lane-active');
    unbindCoreEscape();
    syncNavCurrent();
    if (focusCore) $('#viewCore')?.focus({ preventScroll: true });
  }

  function leaveCoreIfOpen() {
    if (!lane.hidden) closeCore({ focusCore: false });
  }

  function installNav() {
    const viewNav = $('#viewNav');
    if (!viewNav || $('#viewCore')) return false;

    const coreBtn = document.createElement('button');
    coreBtn.id = 'viewCore';
    coreBtn.type = 'button';
    coreBtn.textContent = 'Core';
    coreBtn.setAttribute('aria-controls', 'coreLane');
    viewNav.insertBefore(coreBtn, viewNav.firstChild);
    coreBtn.addEventListener('click', () => openCore());

    leaveCaptureHandler = leaveCoreIfOpen;
    for (const sel of ['#viewCommand', '#viewRealm', '#newGoal', '#viewActivity']) {
      const el = $(sel);
      if (el) el.addEventListener('click', leaveCaptureHandler, true);
    }

    const rail = $('#workspaceRail');
    if (rail) {
      rail.addEventListener('click', (event) => {
        if (event.target.closest('.rail-home, [data-room]')) leaveCoreIfOpen();
      }, true);
    }

    const quick = $('#compactWorkspaces');
    if (quick) {
      quick.addEventListener('click', (event) => {
        if (event.target.closest('[data-room]')) leaveCoreIfOpen();
      }, true);
    }

    workspaceLeaveHandler = leaveCoreIfOpen;
    window.addEventListener('sunless:workspace', workspaceLeaveHandler);
    // Command may also open from the keyboard finder or a stored receipt.
    const viewObserver = new MutationObserver(() => {
      if (document.body.classList.contains('command-open')) leaveCoreIfOpen();
    });
    viewObserver.observe(document.body, {attributes: true, attributeFilter: ['class']});


    const directory = $('#directory');
    if (directory) {
      directory.addEventListener('click', (event) => {
        if (event.target.closest('[data-hub]')) leaveCoreIfOpen();
      }, true);
    }

    return true;
  }

  function boot() {
    if (!installNav()) {
      // Core is optional: leave the legacy shell usable if its navigation is absent.
      return;
    }

    const previewCore = new URLSearchParams(window.location.search).get('view') === 'core';
    if (previewCore) openCore();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
