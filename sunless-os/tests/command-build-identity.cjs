// SUNLESS_PLAYWRIGHT_PATH=/path/to/playwright node sunless-os/tests/command-build-identity.cjs
// Optionally set SUNLESS_BUILD_IDENTITY_WEB to an isolated signed export's Contents/Resources/web.
const { chromium } = require(process.env.SUNLESS_PLAYWRIGHT_PATH || 'playwright');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const SOURCE = path.resolve(__dirname, '..');
const ID_FILE = 'build-identity.generated.js';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.json': 'application/json' };

function sha256() { return crypto.createHash('sha256'); }
async function packageDigest(root) {
  const walk = async (dir) => (await Promise.all((await fs.readdir(dir, { withFileTypes: true })).map(item => {
    const file = path.join(dir, item.name);
    return item.isDirectory() ? walk(file) : item.isFile() ? file : [];
  }))).flat();
  const files = (await walk(root)).filter(file => file !== path.join(root, ID_FILE));
  const entries = files.map(file => ({ file, name: Buffer.from(path.relative(root, file).split(path.sep).join('/')) }))
    .sort((a,b) => Buffer.compare(a.name,b.name));
  const digest = sha256().update('Sunless OS web payload\0v1\0');
  for (const { file, name } of entries) {
    const frame = Buffer.alloc(8);
    frame.writeBigUInt64BE(BigInt(name.length));
    digest.update(frame).update(name).update(sha256().update(await fs.readFile(file)).digest());
  }
  return digest.digest('hex');
}
function metadataScript(metadata) {
  return "document.currentScript.dispatchEvent(new CustomEvent('sunless:packaged-build-identity',{detail:" +
    JSON.stringify(metadata) + '}));\n';
}
async function copyInterface(from, to) {
  await fs.mkdir(to);
  for (const file of await fs.readdir(from, { withFileTypes: true })) {
    if (file.isFile() && file.name !== ID_FILE && /\.(js|css|html)$/.test(file.name)) {
      await fs.copyFile(path.join(from, file.name), path.join(to, file.name));
    }
  }
}

async function inspect(page, location, expected, { requestsIdentity, width, native }) {
  const identityRequests = [], bridgeCalls = [], errors = [];
  page.on('request', req => { if (req.url().endsWith('/' + ID_FILE)) identityRequests.push(req.url()); });
  page.on('pageerror', error => errors.push(error.message));
  if (native) {
    await page.exposeFunction('__recordTestSunlessPost', value => bridgeCalls.push(value));
    await page.addInitScript(() => {
      window.webkit = { messageHandlers: { sunless: { postMessage: value => window.__recordTestSunlessPost(value) } } };
    });
  }
  await page.goto(location, { waitUntil: 'load' });
  await page.locator('#viewCommand').click();
  const top = page.locator('#connectionDetails > summary');
  await top.focus();
  await page.keyboard.press('Enter');
  const panel = page.locator('#commandBuildIdentity');
  assert.ok(await panel.isVisible());
  assert.equal(await panel.getAttribute('data-build-identity'), expected ? 'packaged' : 'unavailable');
  if (expected) {
    assert.equal(await panel.locator('code').textContent(), expected.slice(0, 16));
    assert.doesNotMatch(await panel.innerText(), /installed|latest|connected|live|\/(?:users|private|tmp)\//i);
    const summary = panel.locator('.build-identity-full > summary');
    await summary.focus();
    await page.keyboard.press('Enter');
    const input = panel.getByRole('textbox', { name: 'Full packaged web files SHA-256 fingerprint' });
    assert.ok(await input.isVisible());
    assert.equal(await input.inputValue(), expected);
    assert.equal(await input.getAttribute('readonly'), '');
    await page.keyboard.press('Tab');
    assert.deepEqual(await input.evaluate(el => [document.activeElement === el, el.selectionStart, el.selectionEnd]), [true, 0, 64]);
    assert.ok(await input.evaluate(el => el.getBoundingClientRect().right <= el.closest('section').getBoundingClientRect().right + 1));
    if (width === 390) assert.ok((await summary.boundingBox()).height >= 44);
  } else {
    assert.match(await panel.innerText(), /Build identity unavailable/);
    assert.ok(await panel.locator('code').isHidden());
  }
  assert.equal(identityRequests.length, requestsIdentity ? 1 : 0);
  assert.deepEqual(errors, []);
  assert.ok(bridgeCalls.every(value => value.action === 'ready'), 'The build label must never call the bridge');
}
async function launch() {
  try { return await chromium.launch({ headless: true }); }
  catch (error) {
    if (!/executable doesn.t exist/i.test(error.message)) throw error;
    return await chromium.launch({ channel: 'chrome', headless: true });
  }
}
async function main() {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'sunless-build-identity-test-'));
  let browser, server;
  try {
    const external = process.env.SUNLESS_BUILD_IDENTITY_WEB;
    const good = external ? await fs.realpath(external) : path.join(temp, 'packaged-fixture');
    const missing = path.join(temp, 'missing-fixture'), malformed = path.join(temp, 'malformed-fixture');
    if (!external) await copyInterface(SOURCE, good);
    await copyInterface(SOURCE, missing);
    await copyInterface(SOURCE, malformed);
    const fingerprint = await packageDigest(good);
    const valid = { version: 1, algorithm: 'sha256', fingerprint };
    if (!external) await fs.writeFile(path.join(good, ID_FILE), metadataScript(valid));
    else assert.equal(await fs.readFile(path.join(good, ID_FILE), 'utf8'), metadataScript(valid), 'Independent hash matches the signed export');
    await fs.writeFile(path.join(malformed, ID_FILE), metadataScript({ ...valid, fingerprint: '<img src=x>' }));
    server = http.createServer(async (req,res) => {
      try {
        assert.ok(req.method === 'GET' || req.method === 'HEAD');
        const url = new URL(req.url, 'http://127.0.0.1');
        const target = await fs.realpath(path.resolve(good, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname))));
        assert.ok(target.startsWith(good + path.sep));
        assert.ok(TYPES[path.extname(target)]);
        res.writeHead(200, { 'Content-Type': TYPES[path.extname(target)], 'Cache-Control': 'no-store' });
        res.end(await fs.readFile(target));
      } catch { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = 'http://127.0.0.1:' + server.address().port;
    browser = await launch();
    for (const [label, dir, width, native, expected, request] of [
      ['ordinary HTTP preview', null, 1280, true, null, false],
      ['ordinary file preview', good, 1280, false, null, false],
      ['missing package marker', missing, 390, true, null, true],
      ['malformed package marker', malformed, 1280, true, null, true],
      ['packaged view', good, 390, true, fingerprint, true],
      ['packaged view', good, 1280, true, fingerprint, true],
    ]) {
      const page = await browser.newPage({ viewport: { width, height: 850 }, reducedMotion: 'reduce' });
      try {
        await page.route(/^https?:\/\//, route => route.request().url().startsWith(address + '/') ? route.continue() : route.abort());
        await inspect(page, dir ? pathToFileURL(path.join(dir, 'index.html')).href : address, expected,
          { width, native, requestsIdentity: request });
        console.log('PASS', width, label);
      } finally { await page.close(); }
    }
    if (external) console.log('PASS independent SHA-256 of signed exported web payload');
  } finally {
    if (browser) await browser.close();
    if (server) await new Promise(resolve => server.close(resolve));
    await fs.rm(temp, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
