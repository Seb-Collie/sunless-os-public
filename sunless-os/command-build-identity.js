/* Read-only identity of staged Mac web resources. Not release or runtime status. */
(() => {
  'use strict';
  const connection = document.getElementById('connectionDetails');
  if (!connection) return;

  const panel = document.createElement('section');
  panel.id = 'commandBuildIdentity';
  panel.setAttribute('aria-labelledby', 'commandBuildIdentityHeading');
  panel.dataset.buildIdentity = 'unavailable';
  panel.innerHTML = `
    <h3 id="commandBuildIdentityHeading">Build identity</h3>
    <p id="commandBuildIdentityUnavailable" class="muted">Build identity unavailable in this preview or package.</p>
    <div id="commandBuildIdentityValue" hidden>
      <div class="build-identity-line"><span>Packaged web files</span><code id="commandBuildIdentityShort"></code></div>
      <details class="build-identity-full"><summary>Full SHA-256 fingerprint</summary>
        <label class="build-identity-label" for="commandBuildIdentityDigest">Select all to copy the fingerprint.</label>
        <input id="commandBuildIdentityDigest" type="text" readonly spellcheck="false"
          aria-label="Full packaged web files SHA-256 fingerprint" inputmode="none">
      </details>
    </div>`;
  document.getElementById('connectionBody').before(panel);

  // Serve ordinary previews without attempting any metadata request. In a
  // file-backed package the generated sibling emits one data-only receipt.
  if (window.location.protocol !== 'file:' || !window.webkit?.messageHandlers?.sunless) return;
  const script = document.createElement('script');
  script.src = 'build-identity.generated.js';
  let fingerprint = null;
  script.addEventListener('sunless:packaged-build-identity', event => {
    const data = event.detail;
    if (data && typeof data === 'object' && !Array.isArray(data) && Object.keys(data).length === 3 &&
        data.version === 1 && data.algorithm === 'sha256' &&
        typeof data.fingerprint === 'string' && /^[0-9a-f]{64}$/.test(data.fingerprint)) {
      fingerprint = data.fingerprint;
    }
  }, { once: true });
  script.addEventListener('load', () => {
    if (!fingerprint) return;
    panel.querySelector('#commandBuildIdentityShort').textContent = fingerprint.slice(0, 16);
    const full = panel.querySelector('#commandBuildIdentityDigest');
    full.value = fingerprint;
    full.addEventListener('focus', () => full.select());
    panel.querySelector('#commandBuildIdentityUnavailable').hidden = true;
    panel.querySelector('#commandBuildIdentityValue').hidden = false;
    panel.dataset.buildIdentity = 'packaged';
  }, { once: true });
  document.head.append(script);
})();
