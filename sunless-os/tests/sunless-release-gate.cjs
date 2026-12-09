#!/usr/bin/env node
/* One fail-closed local gate for the browser lane. No native app or providers. */
'use strict';

const {spawn} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const WIDTHS = ['390', '1280'];
const OUTPUT_CAP = 512 * 1024;
const BROWSER_TIMEOUT_MS = 90_000;
const PREFLIGHT_TIMEOUT_MS = 20_000;
let activeChild = null;

function childEnv() {
  // Don't inherit preview overrides, report-only flags, or provider credentials.
  const allowed = ['PATH', 'HOME', 'TMPDIR', 'TMP', 'TEMP', 'SystemRoot', 'SYSTEMROOT',
    'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'XDG_CACHE_HOME', 'XDG_RUNTIME_DIR', 'LANG', 'LC_ALL',
    'LC_CTYPE', 'DISPLAY', 'WAYLAND_DISPLAY', 'DBUS_SESSION_BUS_ADDRESS'];
  return Object.fromEntries(allowed.filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]]));
}

function killChild(child, signal) {
  if (!child?.pid) return;
  try {
    if (process.platform === 'win32') child.kill(signal);
    else process.kill(-child.pid, signal);
  } catch { /* The child can close between a timeout and the signal. */ }
}

for (const [signal, code] of [['SIGINT',130], ['SIGTERM',143]]) {
  process.once(signal, () => {
    killChild(activeChild, 'SIGKILL');
    console.error('Sunless browser gate interrupted.');
    process.exit(code);
  });
}

function run(args, env, timeoutMs) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, args, {
      cwd: ROOT, env, shell: false, detached: process.platform !== 'win32',
      windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
    activeChild = child;
    const output = [];
    let bytes = 0, failure, done = false;
    const stop = reason => {
      if (failure) return;
      failure = reason;
      killChild(child, 'SIGKILL');
    };
    const collect = (chunk, retain) => {
      bytes += chunk.length;
      if (bytes > OUTPUT_CAP) stop('diagnostic output exceeded its cap');
      else if (retain) output.push(chunk);
    };
    child.stdout.on('data', chunk => collect(chunk, true));
    child.stderr.on('data', chunk => collect(chunk, false));
    child.once('error', () => { failure = 'could not launch the Node child'; });
    const timer = setTimeout(() => stop(`timed out after ${timeoutMs / 1_000}s`), timeoutMs);
    const fallback = setTimeout(() => finish(null, 'did not close after timeout'), timeoutMs + 1_500);
    function finish(code, detail) {
      if (done) return;
      done = true;
      clearTimeout(timer);clearTimeout(fallback);
      if (activeChild === child) activeChild = null;
      resolve({
        ok: !failure && code === 0,
        text: Buffer.concat(output).toString('utf8'),
        failure: failure || (code !== 0 ? (detail || `exit ${code}`) : ''),
        code,
      });
    }
    child.once('close', (code, signal) => finish(code, signal ? `signal ${signal}` : ''));
  });
}

function requireProof(condition) {
  if (!condition) throw new Error('expected coverage proof was missing or incomplete');
}
function cases(text, regex, expected) {
  const seen = new Set([...text.matchAll(regex)].map(match => match.slice(1).join(':')));
  requireProof(expected.every(key => seen.has(key)));
}
function counters(text) {
  const end = text.trim().split(/\r?\n/).at(-1);
  try { return JSON.parse(end); } catch { return null; }
}
function perWidth(text, minima) {
  const passLines = [...text.matchAll(/^PASS (390|1280) [^\r\n]+$/gm)];
  const summary = counters(text);
  requireProof(summary?.isolatedBrowser === true && Array.isArray(summary.failed) && !summary.failed.length &&
    summary.passed === passLines.length && WIDTHS.every(width => passLines.filter(match => match[1] === width).length >= minima));
  return summary.passed;
}

function unitProof(text, fileCount) {
  const n = key => {
    const match = [...text.matchAll(new RegExp(`^# ${key} (\\d+)$`, 'gm'))].at(-1);
    return match ? Number(match[1]) : NaN;
  };
  const total = n('tests');
  requireProof(total >= fileCount && n('pass') === total &&
    ['fail','cancelled','skipped','todo'].every(key => n(key) === 0));
  return `${total} tests across ${fileCount} files; zero skipped`;
}

const browserSuites = [
  {
    file: 'command-native-motion.cjs', title: 'Command motion',
    proof(text) {
      cases(text, /^PASS (390|1280) (motion|reduced)$/gm, WIDTHS.flatMap(width => ['motion','reduced'].map(mode => `${width}:${mode}`)));
      return '4 scenarios; 390/1280 px, normal/reduced, no motion replay on refresh';
    },
  },
  {
    file: 'activity-reader-buffer.cjs', title: 'Activity reading',
    proof: text => `${perWidth(text,7)} checks; 390/1280 px, filtering, Show latest, anchor and focus`,
  },
  {
    file: 'activity-semantic-motion.cjs', title: 'Activity evidence motion',
    proof(text) {
      const count = perWidth(text,10);
      cases(text, /^PASS (390|1280) (normal|reduced) [^\r\n]+$/gm, WIDTHS.flatMap(width => ['normal','reduced'].map(mode => `${width}:${mode}`)));
      return `${count} checks; 390/1280 px, reconnect/duplicate/reduced motion gates`;
    },
  },
  {
    file: 'activity-trace-return.cjs', title: 'Activity Trace return',
    proof(text) {
      cases(text, /^PASS (390|1280) (live|saved|evicted)$/gm, WIDTHS.flatMap(width => ['live','saved','evicted'].map(mode => `${width}:${mode}`)));
      return '6 scenarios; 390/1280 px, exact / saved / evicted return';
    },
  },
  {
    file: 'global-quick-find.cjs', title: 'Global Quick Find',
    proof(text) {
      cases(text, /^PASS (390|1280) [^\r\n]+$/gm, WIDTHS);
      return '390/1280 px; Village, Core, Command, Activity; keyboard and pointer';
    },
  },
  {
    file: 'core-always-open-motion.cjs', title: 'Always-open Core',
    proof(text) {
      let report;
      try { report = JSON.parse(text); } catch { throw new Error('expected measurement report was missing'); }
      const rows = report?.results;
      const row = name => rows?.find(item => item.window === name);
      const active = row('visible accepted local work'), hidden = row('hidden under Command');
      const completion = row('hidden, genuine receipt completes work'), returned = row('visible return after completion');
      const paused = row('visible paused, accepted local work');
      requireProof(active?.chargeChangedFrames > 0 && [hidden, completion, paused].every(window => window?.svgAttributeWrites === 0) &&
        completion.graphReplacements === 0 && completion.inspectorReplacements === 0 &&
        returned?.graphReplacements <= 1 && returned.inspectorReplacements <= 1 &&
        returned.strikeSeenFrames === 0 && report.outgoing?.length === 0 && report.equivalentReceiptChurn?.length === 0);
      return '1280 px; zero hidden/paused SVG attribute writes, duplicate redraws, and replayed strikes';
    },
  },
];

const preflightSource = `
  (async () => {
    let browser;
    try {
      const {chromium} = require(process.env.SUNLESS_PLAYWRIGHT_PATH);
      if (typeof chromium?.launch !== 'function') { process.exitCode = 2; return; }
      try { browser = await chromium.launch({channel:'chrome',headless:true,timeout:12000}); }
      catch { process.exitCode = 3; }
    } catch { process.exitCode = 2; }
    finally { if (browser) await browser.close(); }
  })().catch(() => { process.exitCode = 4; });
`;

async function main() {
  if (process.argv.length > 2) {
    if (process.argv.length === 3 && process.argv[2] === '--help') {
      console.log('Usage: node sunless-os/tests/sunless-release-gate.cjs\nRequires Node 22+, Playwright and Google Chrome. See sunless-os/tests/RELEASE_GATE.md.');
      return 0;
    }
    console.error('Unknown argument. Run the browser gate without arguments, or use --help.');
    return 1;
  }
  if (Number(process.versions.node.split('.')[0]) < 22) {
    console.error('FAIL preflight: Node.js 22 or newer is required.');
    return 1;
  }
  const env = childEnv();
  const units = fs.readdirSync(__dirname).filter(name => name.endsWith('.test.cjs')).sort();
  if (!units.length) {
    console.error('FAIL preflight: no Unit test files were found.');
    return 1;
  }
  const relativePath = file => path.join('sunless-os','tests',file);
  const unit = {
    title:'Unit', args:['--test','--test-reporter=tap',...units.map(relativePath)],
    timeoutMs:30_000, proof: text => unitProof(text,units.length), hint:'node --test sunless-os/tests/*.test.cjs',
  };
  const browserSteps = browserSuites.map(suite => ({
    ...suite, args:[relativePath(suite.file)], timeoutMs:BROWSER_TIMEOUT_MS, hint:`node sunless-os/tests/${suite.file}`,
  }));
  const total = 1 + browserSteps.length;
  const started = Date.now();
  let passed = 0;
  async function runStep(step) {
    console.log(`RUN ${step.title}`);
    const result = await run(step.args, env, step.timeoutMs);
    let proof, failure = result.failure;
    if (result.ok) {
      try { proof = step.proof(result.text); }
      catch { failure = 'expected coverage proof was missing or incomplete'; }
    }
    if (!proof) {
      console.error(`FAIL ${step.title} · ${failure}. ${passed}/${total} required suites passed; ${total-passed-1} not run.`);
      console.error(`To diagnose locally: ${step.hint}`);
      return false;
    }
    console.log(`PASS ${step.title} · ${proof}`);
    passed++;
    return true;
  }
  if (!await runStep(unit)) return 1;

  console.log('RUN Preflight · Playwright and headless Google Chrome');
  const missing = browserSuites.find(suite => !fs.existsSync(path.join(__dirname, suite.file)));
  if (missing) {
    console.error(`FAIL Preflight · smoke fixture ${missing.file} is missing. No browser suites ran.`);
    return 1;
  }
  try {
    const given = process.env.SUNLESS_PLAYWRIGHT_PATH;
    env.SUNLESS_PLAYWRIGHT_PATH = require.resolve(given ? path.resolve(given) : 'playwright');
  } catch {
    console.error('FAIL Preflight · Playwright was not found. Install it in a test workspace or set SUNLESS_PLAYWRIGHT_PATH. No browser suites ran.');
    return 1;
  }
  const preflight = await run(['-e',preflightSource], env, PREFLIGHT_TIMEOUT_MS);
  if (!preflight.ok) {
    const detail = preflight.code === 2 ? 'the resolved Playwright dependency cannot load Chromium' :
      preflight.code === 3 ? 'Google Chrome could not launch; install stable Chrome and allow an isolated headless test process' : preflight.failure;
    console.error(`FAIL Preflight · ${detail}. No browser suites ran.`);
    return 1;
  }
  console.log('PASS Preflight · browser started and closed in isolation');

  for (const step of browserSteps) {
    if (!await runStep(step)) return 1;
  }
  console.log(`PASS Sunless browser gate · ${passed}/${total} required suites in ${Math.round((Date.now()-started)/1_000)}s. Native packaging not checked.`);
  return 0;
}

main().then(code => { process.exitCode = code; }).catch(() => {
  console.error('FAIL Sunless browser gate · could not complete the local gate.');
  process.exitCode = 1;
});
