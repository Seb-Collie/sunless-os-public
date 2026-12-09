// SUNLESS_PLAYWRIGHT_PATH=/path/to/playwright node sunless-os/tests/command-assignment-trail.cjs
const { chromium } = require(process.env.SUNLESS_PLAYWRIGHT_PATH || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const root = require('node:fs').realpathSync(path.resolve(__dirname, '..'));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.json': 'application/json', '.woff2': 'font/woff2' };
const server = http.createServer(async (request, response) => {
  try {
    assert.ok(request.method === 'GET' || request.method === 'HEAD');
    const url = new URL(request.url, 'http://127.0.0.1');
    const target = await fs.realpath(path.resolve(root, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname))));
    assert.ok(target.startsWith(root + path.sep) && !target.slice(root.length).split('/').some(s => s.startsWith('.') || s === 'bridge' || s === 'native'));
    assert.ok(types[path.extname(target)]);
    response.writeHead(200, { 'Content-Type': types[path.extname(target)], 'Cache-Control': 'no-store' });
    response.end(await fs.readFile(target));
  } catch { response.writeHead(404); response.end(); }
});

async function seed(page) {
  await page.evaluate(() => {
    const t = Date.now(), at = delta => new Date(t + delta).toISOString();
    const parent = { id: 'private-fixture-parent', source: 'sunless-runtime', agent: 6, depth: 0, status: 'working',
      missionId: 'private-fixture-mission', requestId: 'private-fixture-request', title: 'Orchestration fixture', createdAt: at(-31 * 60_000), updatedAt: at(-9000) };
    const shadow = { ...parent, id: 'private-fixture-child', agent: 2, depth: 1, parentTaskId: parent.id, title: 'Nightmare assignment fixture',
      createdAt: at(-30 * 60_000), detail: 'Safe displayed description' };
    const other = { ...shadow, id: 'private-fixture-neighbor', title: 'Legacy assignment fixture', agent: 1 };
    const dot = { ...shadow, id: 'private-fixture-dot', title: 'Reported work fixture', source: 'dot' };
    const event = (kind, stage, delta, child = shadow, owner = parent, patch = {}) => ({
      taskId: child.id, at: at(delta), kind, detail: 'private-fixture-raw /fixture/private/files.js',
      assignmentTrail: { version: 1, source: 'sunless-runtime', taskId: child.id, parentTaskId: owner.id,
        slot: child.agent, taskCreatedAt: child.createdAt, parentCreatedAt: owner.createdAt,
        missionId: child.missionId, requestId: child.requestId, recordedAt: at(delta), stage, ...patch },
    });
    const delegated = event('delegated', 'delegated', -29 * 60_000);
    const started = event('runtime-event', 'started', -28 * 60_000);
    const initial = [started, delegated, started, { ...started, at: at(-23 * 60_000) },
      event('blocked', 'blocked', -20003, shadow, parent, { source: 'dot' }),
      event('blocked', 'blocked', -20004, shadow, parent, { parentTaskId: 'not-this-parent' }),
      event('blocked', 'blocked', -20005, shadow, parent, { requestId: 'not-this-request' }),
      event('blocked', 'blocked', -20006, shadow, parent, { taskCreatedAt: at(-35 * 60_000) }),
      event('blocked', 'blocked', -20007, shadow, parent, { parentCreatedAt: at(-35 * 60_000) }),
      event('blocked', 'blocked', -20008, shadow, parent, { missionId: 'not-this-mission' }),
      event('blocked', 'blocked', -20009, shadow, parent, { version: 2 }),
      event('failed', 'failed', -31 * 60_000), event('failed', 'failed', 61_000), event('failed', 'complete', -25000),
      event('complete', 'complete', -20001, dot), { ...event('failed', 'failed', -20000), assignmentTrail: undefined },
      { ...event('delegated', 'delegated', -20000, other), assignmentTrail: undefined }];
    const nextParent = { ...parent, id: 'new-private-fixture-parent', missionId: 'new-private-fixture-mission', requestId: 'new-private-fixture-request',
      title: 'Replacement parent fixture', createdAt: at(-1000) };
    const nextShadow = { ...shadow, parentTaskId: nextParent.id, missionId: nextParent.missionId, requestId: nextParent.requestId, createdAt: at(-950) };
    const finish = [event('blocked', 'blocked', -9000), event('failed', 'failed', -8000), event('complete', 'complete', -7000)];
    window.fixture = { initial, finish, nextParent, nextShadow, event, shadow, parent, tasks: [parent, shadow, other, dot] };
    window.fixtureSends = [];
    SunlessBridge.send = value => { fixtureSends.push(value); return false; };
    let revision = 0;
    window.fixturePublish = (tasks, events) => SunlessBridge.receive({ type: 'state', state: { revision: ++revision, tasks, requests: [], missions: [], events } });
    SunlessBridge.receive({ type: 'health', bridgeReady: true, ledgerStatus: 'ready' });
    fixturePublish(fixture.tasks, initial);
  });
  await page.locator('#viewCommand').click();
}
const labels = p => p.locator('#assignmentTrailBody li strong').allTextContents();
const status = p => p.locator('#assignmentTrailBody [data-trail-status]');
async function suite(page, width) {
  await seed(page);
  const select = (title) => page.locator('#workList').getByText(title, { exact: true }).click();
  await select('Reported work fixture');
  assert.equal(await page.locator('#assignmentTrailToggle').count(), 0);
  await select('Legacy assignment fixture');
  const toggle = page.getByRole('button', { name: 'View assignment trail', exact: true });
  await toggle.focus();
  await page.keyboard.press('Enter');
  const body = page.locator('#assignmentTrailBody');
  assert.match(await body.innerText(), /No verified assignment events are retained/);
  assert.deepEqual(await labels(page), []);
  await select('Nightmare assignment fixture');
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  await toggle.focus();
  await page.keyboard.press('Space');
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(await toggle.evaluate(el => el === document.activeElement), true);
  assert.equal(await status(page).getAttribute('data-trail-status'), 'recorded');
  assert.deepEqual(await labels(page), ['Assignment recorded', 'Execution request accepted']);
  assert.equal(await body.locator('time[datetime]').count(), 2);
  assert.doesNotMatch(await body.evaluate(el => el.outerHTML), /private-fixture|\/fixture\/|https?:/);
  await page.evaluate(() => fixturePublish(fixture.tasks, [...fixture.initial, ...fixture.finish]));
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(await toggle.evaluate(el => el === document.activeElement), true);
  assert.deepEqual(await labels(page), ['Assignment recorded', 'Execution request accepted', 'Work blocked', 'Failure recorded', 'Completion recorded']);
  await page.evaluate(() => {
    // Distinct stamped occurrences of the one-time ACK are ambiguous, even
    // while other verified events remain available.
    const duplicate = fixture.event('runtime-event', 'started', -17 * 60_000, fixture.shadow, fixture.parent);
    fixturePublish(fixture.tasks, [...fixture.initial, ...fixture.finish, duplicate]);
  });
  assert.deepEqual(await labels(page), ['Assignment recorded', 'Work blocked', 'Failure recorded', 'Completion recorded']);
  await page.evaluate(() => fixturePublish(fixture.tasks, [...fixture.initial, ...fixture.finish]));
  await page.evaluate(() => SunlessBridge.receive({ type: 'health', bridgeReady: false, ledgerStatus: 'error' }));
  assert.equal(await status(page).getAttribute('data-trail-status'), 'saved');
  assert.match(await status(page).textContent(), /Not live progress/);
  assert.equal(await body.locator('time').count(), 5);
  await page.keyboard.press('Enter');
  assert.ok(await body.isHidden());
  await toggle.click(); // pointer/touch-sized button
  assert.equal(await status(page).getAttribute('data-trail-status'), 'saved');
  if (width === 390) {
    assert.ok((await toggle.boundingBox()).height >= 44);
    assert.equal(await body.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
  }
  await page.evaluate(() => {
    const duplicate = [...fixture.tasks, { ...fixture.tasks[1] }];
    fixturePublish(duplicate, fixture.initial);
  });
  assert.equal(await status(page).getAttribute('data-trail-status'), 'unavailable');
  assert.deepEqual(await labels(page), []);
  await page.evaluate(() => fixturePublish(fixture.tasks, fixture.initial));
  assert.equal(await status(page).getAttribute('data-trail-status'), 'unavailable', 'A revoked selection must not revive');
  await select('Nightmare assignment fixture');
  await toggle.click();
  assert.deepEqual(await labels(page), ['Assignment recorded', 'Execution request accepted']);
  await page.keyboard.press('Enter');
  await page.evaluate(() => {
    // Simulate a newer raw accepted snapshot before UI observers render. A
    // previously rendered disclosure must never reveal the replacement.
    const { nextParent, nextShadow } = fixture;
    const incoming = fixture.event('delegated', 'delegated', -700, nextShadow, nextParent);
    SunlessBridge.lastState = { ...SunlessBridge.lastState, tasks: [nextParent, nextShadow], events: [...fixture.initial, incoming] };
  });
  await page.keyboard.press('Enter');
  assert.equal(await status(page).getAttribute('data-trail-status'), 'unavailable');
  assert.deepEqual(await labels(page), []);
  await page.evaluate(() => fixturePublish(SunlessBridge.lastState.tasks, SunlessBridge.lastState.events));
  assert.equal(await status(page).getAttribute('data-trail-status'), 'unavailable');
  await select('Nightmare assignment fixture');
  await toggle.click();
  assert.deepEqual(await labels(page), ['Assignment recorded'], 'An intentional new selection reads new witnesses, never the same-ID old history');
  assert.doesNotMatch(await body.evaluate(el => el.outerHTML), /private-fixture|\/fixture\//);
  assert.deepEqual(await page.evaluate(() => fixtureSends), []);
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
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 850 }, reducedMotion: 'reduce' });
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      try {
        await page.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
        await page.goto(origin);
        await suite(page, width);
        assert.deepEqual(errors, []);
        console.log('PASS', width, 'Command assignment trail: old/new evidence, saved, replay/reparented/fail-closed, accessible disclosure, zero sends');
      } finally { await page.close(); }
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => server.close());
