// SUNLESS_PLAYWRIGHT_PATH=/path/to/playwright node sunless-os/tests/core-pinned-assignment.cjs
const { chromium } = require(process.env.SUNLESS_PLAYWRIGHT_PATH || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const root = require('node:fs').realpathSync(path.resolve(__dirname, '..'));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.json': 'application/json', '.woff2': 'font/woff2' };
const server = http.createServer(async (req,res) => {
  try {
    assert.ok(req.method === 'GET' || req.method === 'HEAD');
    const url = new URL(req.url, 'http://127.0.0.1');
    const target = await fs.realpath(path.resolve(root, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname))));
    assert.ok(target.startsWith(root + path.sep) && !target.slice(root.length).split('/').some(part => part.startsWith('.') || part === 'bridge' || part === 'native'));
    assert.ok(types[path.extname(target)]);
    res.writeHead(200, { 'Content-Type': types[path.extname(target)], 'Cache-Control': 'no-store' });
    res.end(await fs.readFile(target));
  } catch { res.writeHead(404); res.end(); }
});
async function seed(page) {
  await page.evaluate(() => {
    const now = Date.now(), at = delta => new Date(now + delta).toISOString();
    const parent = { id: 'pin-fixture-parent', source: 'sunless-runtime', agent: 6, depth: 0, status: 'working',
      missionId: 'pin-fixture-mission', requestId: 'pin-fixture-request', title: 'Parent fixture', createdAt: at(-63000), updatedAt: at(-2000) };
    const first = { ...parent, id: 'pin-fixture-first', agent: 2, depth: 1, parentTaskId: parent.id, title: 'Review scoring logic',
      createdAt: at(-62000), detail: 'Exact pinned task detail', artifacts: ['/private/fixture/pin-artifact.txt'],
      resultCapture: { text: '[Example result reference](https://example.invalid/pin)', receivedAt: at(-3000) } };
    const second = { ...first, id: 'pin-fixture-second', title: 'Review documentation /tmp/hidden-fixture.pin', detail: 'Second exact task detail' };
    const dot = { ...first, id: 'pin-fixture-dot', source: 'dot', title: 'Reported work fixture' };
    const tasks = [parent, first, second, dot];
    let revision = 0;
    window.qaPinFixture = { at, parent, first, second, dot, tasks, sends: [],
      publish(records = tasks, freshness = true) {
        const envelope = { type: 'state', state: { revision: ++revision, tasks: records, requests: [], missions: [], events: [] } };
        if (freshness !== null) envelope.ledgerFresh = freshness;
        SunlessBridge.receive(envelope);
      } };
    window.addEventListener('sunless:state', event => {
      if (SunlessBridge.isFreshLedgerReceipt(event)) qaPinFixture.lastFreshEvent = event;
    });
    SunlessBridge.send = message => { qaPinFixture.sends.push(message); return false; };
    SunlessBridge.receive({ type:'health',bridgeReady:true,ledgerStatus:'ready' });
    qaPinFixture.publish();
  });
}

async function suite(page, width) {
  await seed(page);
  const command = page.locator('#commandCenter'), core = page.locator('#coreLane');
  const pinButton = page.getByRole('button', { name: 'Pin to Core', exact: true });
  const card = core.locator('.sl-core-pin-slot');
  const inspect = card.getByRole('button', { name: 'Inspect pinned assignment', exact: true });
  const unpin = card.getByRole('button', { name: 'Unpin assignment', exact: true });
  const title = page.locator('#workDetail .work-detail-title');
  const search = command.locator('#workSearch');
  const row = text => command.locator('#workList .work-row').getByText(text, { exact: true });
  const goCommand = () => page.locator('#viewCommand').click();
  const goCore = async () => {
    await page.locator('#viewCore').click();
    await core.waitFor({ state: 'visible' });
  };
  await goCommand();
  await row('Reported work fixture').click();
  assert.equal(await pinButton.count(), 0);
  await search.fill('Review');
  await row('Review scoring logic').click();
  assert.equal(await pinButton.getAttribute('aria-pressed'), 'false');
  await pinButton.focus();
  await page.evaluate(() => {
    const p = qaPinFixture;
    SunlessBridge.lastState = { ...SunlessBridge.lastState,
      tasks: p.tasks.map(task => task.id === p.first.id ? { ...task, createdAt: p.at(-61000) } : task) };
  });
  await page.keyboard.press('Enter');
  assert.equal(await pinButton.count(), 0, 'A stale Command button cannot pin an unseen new incarnation');
  await page.evaluate(() => qaPinFixture.publish());
  await row('Review scoring logic').click();
  await pinButton.focus();
  await page.keyboard.press('Space');
  assert.equal(await pinButton.getAttribute('aria-pressed'), 'true');
  assert.equal(await pinButton.evaluate(el => document.activeElement === el), true);
  await page.evaluate(() => { qaPinFixture.generalReference = document.querySelector('#workDetail [data-output]'); });
  await goCore();
  assert.match(await card.innerText(), /Review scoring logic.*Nightmare.*Recorded assignment/s);
  assert.equal(await inspect.count(), 1);
  await inspect.focus();
  await page.keyboard.press('Enter');
  await core.waitFor({ state: 'hidden' });
  assert.ok(await command.isVisible());
  assert.equal(await command.getAttribute('data-pinned-scope'), '1');
  assert.equal(await title.textContent(), 'Review scoring logic');
  assert.match(await page.locator('#workShadowScopeNote').textContent(), /Recorded assignment.*Read-only.*not live/);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'workShadowScopeTitle');
  assert.equal(await search.isHidden(), true);
  assert.equal(await command.locator('.work-row,[data-output],#workDetail a,[data-linked],.goal-actions,#pinAssignmentToCore').count(), 0);
  assert.doesNotMatch(await page.locator('#workDetail').evaluate(el => el.outerHTML), /pin-fixture-first|https:\/\/example.invalid/);
  assert.deepEqual(await page.evaluate(() => { qaPinFixture.generalReference.click(); return qaPinFixture.sends; }), []);
  await page.keyboard.press('Escape');
  assert.ok(await core.isVisible());
  assert.equal(await inspect.evaluate(el => document.activeElement === el), true);
  await goCommand();
  assert.equal(await search.inputValue(), 'Review');
  assert.equal(await title.textContent(), 'Review scoring logic');

  // One session pin only; changing tasks intentionally replaces it.
  await row('Review documentation /tmp/hidden-fixture.pin').click();
  await pinButton.click();
  await goCore();
  assert.match(await card.innerText(), /Review documentation/);
  assert.doesNotMatch(await card.evaluate(el => el.outerHTML), /hidden-fixture|pin-fixture/);
  await page.evaluate(() => SunlessBridge.receive({ type: 'health', bridgeReady: false, ledgerStatus: 'error' }));
  assert.match(await card.innerText(), /Saved record, not live/);
  await page.evaluate(() => SunlessBridge.receive({ type: 'health', bridgeReady: true, ledgerStatus: 'ready' }));
  assert.match(await card.innerText(), /Saved record, not live/, 'Pure health cannot promote saved pin evidence');
  await page.evaluate(() => qaPinFixture.publish(qaPinFixture.tasks, false));
  assert.match(await card.innerText(), /Saved record, not live/, 'A native cached repaint cannot promote saved evidence');
  await page.evaluate(() => qaPinFixture.publish(qaPinFixture.tasks, null));
  assert.match(await card.innerText(), /Saved record, not live/, 'Legacy envelopes without explicit freshness cannot promote');
  await page.evaluate(() => {
    const state = SunlessBridge.lastState;
    window.dispatchEvent(new CustomEvent('sunless:state', { detail: state }));
    window.dispatchEvent(qaPinFixture.lastFreshEvent);
  });
  assert.match(await card.innerText(), /Saved record, not live/, 'Synthetic and replayed browser events cannot promote');
  await inspect.click();
  await core.waitFor({ state: 'hidden' });
  assert.match(await page.locator('#workShadowScopeNote').textContent(), /Saved assignment.*Read-only.*not live/);
  assert.match(await title.textContent(), /Review documentation/);
  assert.equal(await command.locator('.work-row,[data-output],#workDetail a,[data-linked],.goal-actions').count(), 0);
  await page.locator('#assignmentTrailToggle').click();
  assert.equal(await page.locator('#assignmentTrailBody [data-trail-status]').getAttribute('data-trail-status'), 'saved');
  await page.locator('#workBackToCore').click();
  assert.ok(await core.isVisible());
  await page.evaluate(() => qaPinFixture.publish());
  assert.match(await card.innerText(), /Recorded assignment/);
  await page.evaluate(() => {
    const originalNow = Date.now;
    // Skip the expiry timer as when a Mac sleeps. A bare bridge health event
    // arrives after the old receipt would have expired, with no ledger read.
    Date.now = () => originalNow() + 8500;
    try { SunlessBridge.receive({ type: 'health', bridgeReady: true, ledgerStatus: 'ready' }); }
    finally { Date.now = originalNow; }
  });
  assert.match(await card.innerText(), /Saved record, not live/, 'A healthy wake without a new ledger read cannot promote');
  await page.evaluate(() => qaPinFixture.publish());
  assert.match(await card.innerText(), /Recorded assignment/);

  // A stale button may not navigate after unpublished reuse changes exact
  // parentage, even when slot, source and task ID are identical.
  await inspect.focus();
  await page.evaluate(() => {
    const p = qaPinFixture, replacement = { ...p.parent, id: 'pin-fixture-other-parent' };
    SunlessBridge.lastState = { ...SunlessBridge.lastState,
      tasks: [p.parent, p.first, replacement, { ...p.second, parentTaskId: replacement.id }, p.dot] };
  });
  await page.keyboard.press('Enter');
  assert.equal(await inspect.count(), 0);
  assert.match(await card.innerText(), /no longer confirms/);
  assert.equal(await unpin.evaluate(el => document.activeElement === el), true);
  assert.ok(await command.isHidden());
  await page.evaluate(() => qaPinFixture.publish());
  assert.equal(await inspect.count(), 0, 'A rolled-back identity cannot revive an invalidated pin');
  if (width === 390) {
    assert.ok((await unpin.boundingBox()).height >= 44);
    assert.ok(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  }
  await page.keyboard.press('Enter');
  assert.ok(await card.isHidden());
  assert.equal(await page.evaluate(() => document.activeElement.id), 'coreMount');

  await goCommand();
  await row('Review scoring logic').click();
  await pinButton.click();
  await goCore();
  await inspect.click();
  await core.waitFor({ state: 'hidden' });
  await page.locator('#assignmentTrailToggle').focus();
  await page.evaluate(() => {
    const p = qaPinFixture;
    p.publish([...p.tasks, { ...p.first }]);
  });
  assert.match(await page.locator('#workDetail').innerText(), /Pinned assignment unavailable/);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'workBackToCore');
  await page.locator('#workBackToCore').click();
  assert.equal(await inspect.count(), 0);
  assert.equal(await unpin.evaluate(el => document.activeElement === el), true);
  await page.evaluate(() => qaPinFixture.publish());
  assert.equal(await inspect.count(), 0);
  assert.deepEqual(await page.evaluate(() => qaPinFixture.sends), []);
  await page.reload();
  await seed(page);
  await goCore();
  assert.ok(await card.isHidden(), 'Pins are not persisted across sessions');
}

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  let browser;
  try { browser = await chromium.launch({ headless: true }); }
  catch (error) {
    if (!/executable doesn.t exist/i.test(error.message)) throw error;
    browser = await chromium.launch({ channel: 'chrome', headless: true });
  }
  try {
    for (const width of [390,1280]) {
      const page = await browser.newPage({ viewport: { width, height: 850 }, reducedMotion: 'reduce' });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      try {
        await page.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
        await page.goto(origin);
        await suite(page, width);
        assert.deepEqual(errors, []);
        console.log('PASS', width, 'Exact session pin, keyboard Core round trip, saved/cached/explicit reconnect, duplicate/reparent revoke, no sends');
      } finally { await page.close(); }
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => server.close());
