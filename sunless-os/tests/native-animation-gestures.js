// Async WKWebView body. Run against the EXISTING bundle with a disposable store:
// python3 -B -c 'import sys; sys.path.insert(0,"sunless-os/tests"); import run_native; run_native.run("native-animation-gestures.js")'
// No rebuild, runtime, bridge messages, task fixtures, storage, or ledger writes.
// Portrait fixtures exercise the public data-topdown-motion/status contract.
// This is CSS/portrait coverage, not proof that live tasks select the right phase.
// The native runner reads installed assets, NOT the edited source stylesheet.
const assert = (value, message) => { if (!value) throw new Error(message); };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const until = async (predicate, message) => {
  const deadline = performance.now() + 4000;
  while (performance.now() < deadline) {
    if (predicate()) return;
    await wait(25);
  }
  throw new Error(message);
};
await until(() => window.SunlessTopdownCharacters && document.querySelector('#pause') &&
  document.querySelector('#speed'), 'Bundled portrait API and motion controls unavailable');
assert(location.protocol === 'file:', 'Use the isolated native file-bundle harness');
assert(document.body.classList.contains('topdown'), 'Expected the top-down character theme');

const phases = ['reading', 'writing', 'executing', 'delegating', 'reviewing'];
const inactive = ['blocked', 'failed', 'stale', 'unknown', 'idle', 'queued', 'cancelled', 'complete'];
const checks = [], failures = [], deferred = [];
const check = (value, message) => (value ? checks : failures).push(message);
const pause = document.querySelector('#pause'), speed = document.querySelector('#speed');
const initiallyPaused = document.documentElement.classList.contains('realm-paused');
const initialSpeed = speed.textContent;
const reducedInitially = matchMedia('(prefers-reduced-motion: reduce)').matches;
const fixture = document.createElement('div');
fixture.setAttribute('aria-hidden', 'true');
fixture.style.cssText = 'position:fixed;left:8px;top:8px;display:flex;z-index:99999;pointer-events:none';
document.body.append(fixture);
const hosts = Array.from({length:7}, (_, id) => {
  const host = document.createElement('div');
  host.style.cssText = 'width:80px;height:80px';
  fixture.append(host);
  window.SunlessTopdownCharacters.mount(host, id);
  return host;
});
const parts = host => [...host.querySelectorAll('.td-character,[class^="td-"]')];
const animations = host => parts(host).flatMap(node => node.getAnimations());
const setState = (status, motion) => {
  for (const host of hosts) {
    host.dataset.topdownStatus = status;
    if (motion === null) delete host.dataset.topdownMotion;
    else host.dataset.topdownMotion = motion;
  }
  // Force WebKit to reconcile CSS animations before reading their effects.
  for (const host of hosts) getComputedStyle(host.querySelector('.td-core')).transform;
};
const pose = node => {
  const style = getComputedStyle(node);
  const matrix = new DOMMatrixReadOnly(style.transform === 'none' ? undefined : style.transform);
  // Quantize subpixel interpolation noise, but keep small restrained gestures.
  return [matrix.a, matrix.b, matrix.c, matrix.d].map(n => Math.round(n * 100) / 100)
    .concat([matrix.e, matrix.f].map(n => Math.round(n * 10) / 10), Math.round(Number(style.opacity) * 20) / 20);
};
function sample(host) {
  const nodes = parts(host), active = animations(host);
  const previous = active.map(animation => ({animation, time:animation.currentTime}));
  const frames = [];
  try {
    // Compare actual rendered pose trajectories. Renaming keyframes, or changing
    // only their duration, cannot make two otherwise identical gestures pass.
    for (const fraction of [0, .17, .34, .51, .68, .85]) {
      for (const animation of active) {
        const timing = animation.effect.getTiming();
        assert(typeof timing.duration === 'number' && timing.duration > 0, 'Expected finite gesture cycle duration');
        // Seek synchronously without pause()/play(): imperative play-state
        // overrides would prevent the later CSS Pause control from working.
        animation.currentTime = timing.delay + timing.duration * fraction;
      }
      frames.push(nodes.map(pose));
    }
    return frames;
  } finally {
    for (const {animation, time} of previous) {
      animation.currentTime = time;
    }
  }
}
const signatures = () => hosts.map(host => JSON.stringify(sample(host)));
const stateSignatures = (status, motion) => { setState(status, motion); return signatures(); };
const movingPose = frames => frames.some(frame => JSON.stringify(frame) !== JSON.stringify(frames[0]));
const named = id => window.SunlessTopdownCharacters.metadata[id].name;

try {
  if (initiallyPaused) pause.click();
  if (!reducedInitially) {
    const idle = stateSignatures('idle', 'idle');
    const walking = stateSignatures('working', 'walking');
    const observed = new Map();
    for (const phase of phases) {
      setState('working', phase);
      const frames = hosts.map(sample), signature = frames.map(value => JSON.stringify(value));
      observed.set(phase, signature);
      for (let id = 0; id < hosts.length; id++) {
        check(movingPose(frames[id]), `${named(id)} ${phase} changes rendered pose`);
        check(signature[id] !== idle[id], `${named(id)} ${phase} differs from idle`);
        check(signature[id] !== walking[id], `${named(id)} ${phase} differs from walking`);
      }
      const running = stateSignatures('running', phase);
      check(running.every((value, id) => value === signature[id]), `${phase}: running and working share the same gesture`);
    }
    for (let a = 0; a < phases.length; a++) for (let b = a + 1; b < phases.length; b++) {
      for (let id = 0; id < hosts.length; id++) check(observed.get(phases[a])[id] !== observed.get(phases[b])[id],
        `${named(id)} distinguishes ${phases[a]} from ${phases[b]} by rendered poses`);
    }
    const unphased = stateSignatures('working', null);
    const unknownPhase = stateSignatures('working', 'unrecognized-fixture-phase');
    check(unphased.every((value, id) => value === unknownPhase[id]), 'Missing and unknown phases share a neutral fallback');
    for (const phase of phases) check(unphased.every((value, id) => value !== observed.get(phase)[id]),
      `Unphased work does not impersonate ${phase}`);
    setState('working', 'walking');
    check(hosts.every(host => movingPose(sample(host))), 'Walking remains animated for all seven characters');
    check(stateSignatures('running', 'walking').every((value, id) => value === walking[id]), 'Walking survives running status');

    for (const status of inactive) {
      const neutral = stateSignatures(status, status);
      for (const phase of phases) {
        const residual = stateSignatures(status, phase);
        check(residual.every((value, id) => value === neutral[id]), `${status} overrides leftover ${phase} motion`);
        check(neutral.every((value, id) => value !== observed.get(phase)[id]), `${status} does not impersonate ${phase}`);
      }
      // A hammer may move with the breathing body, but must not swing itself
      // while idle, blocked, stale, failed, or otherwise without actual work.
      setState(status, status);
      const hammer = hosts[3].querySelector('.td-fiend-hammer');
      assert(hammer, 'Fiend hammer artwork missing');
      const index = parts(hosts[3]).indexOf(hammer), frames = sample(hosts[3]);
      check(frames.every(frame => JSON.stringify(frame[index].slice(0, 6)) === JSON.stringify(frames[0][index].slice(0, 6))),
        `${status}: Fiend does not swing the idle hammer`);
    }

    for (const phase of [...phases, 'walking']) {
      setState('working', phase);
      await wait(30);
      const active = hosts.flatMap(animations);
      check(active.length > 0, `${phase}: animations exist before pause`);
      pause.click();
      await wait(40);
      const frozen = hosts.map(host => parts(host).map(pose));
      const times = active.map(animation => animation.currentTime);
      await wait(100);
      check(document.documentElement.classList.contains('realm-paused') &&
        active.every((animation, index) => animation.playState === 'paused' &&
          Math.abs(animation.currentTime - times[index]) < 1) &&
        JSON.stringify(hosts.map(host => parts(host).map(pose))) === JSON.stringify(frozen),
      `${phase}: Pause freezes every portrait animation clock and rendered pose`);
      pause.click();
      await wait(60);
      check(active.some((animation, index) => animation.playState === 'running' && animation.currentTime > times[index] + 10),
        `${phase}: Resume advances animation clocks`);
    }

    // Compare actual effect durations; no hardcoded animation names or timings.
    for (let tries = 0; parseFloat(speed.textContent) !== 1 && tries < 3; tries++) speed.click();
    await wait(30);
    for (const phase of phases) {
      setState('working', phase);
      const active = hosts.flatMap(animations), durations = active.map(animation => animation.effect.getTiming().duration);
      speed.click();
      await wait(30);
      check(parseFloat(speed.textContent) === 2 && active.length > 0 && active.every((animation, index) =>
        Math.abs(animation.effect.getTiming().duration * 2 - durations[index]) < 1 && animation.playbackRate === 1),
      `${phase}: 2x control halves durations exactly once`);
      speed.click(); speed.click();
      await wait(30);
    }
  } else {
    deferred.push('Active gesture distinctions, walking, pause/resume and speed require a second native run with OS Reduce Motion off.');
  }

  // WKWebView has no preference-emulation API here, and file stylesheets reject
  // CSSOM access. Do not rewrite styles or stub matchMedia to manufacture a pass.
  // Run the SAME test again with macOS Reduce Motion enabled to cover this branch.
  if (reducedInitially) {
    for (const motion of [...phases, 'walking', ...inactive]) {
      setState(motion === 'walking' || phases.includes(motion) ? 'working' : motion, motion);
      const before = hosts.map(host => parts(host).map(pose));
      await wait(60);
      check(hosts.every(host => parts(host).every(node => {
        const style = getComputedStyle(node);
        return style.animationName.split(',').every(name => name.trim() === 'none') &&
          style.transitionDuration.split(',').every(duration => parseFloat(duration) === 0);
      })) && JSON.stringify(before) === JSON.stringify(hosts.map(host => parts(host).map(pose))),
      `${motion}: native reduced motion removes character animations and transitions`);
    }
  } else {
    deferred.push('Native reduced-motion checks require a second run with macOS Reduce Motion enabled; no preference or styles were changed.');
  }
  const report = {
    ok:failures.length === 0, checks, failures, deferred,
    assets:'Existing installed native bundle; no edited source CSS injected',
    reducedMotion:reducedInitially ? 'Actual native OS preference active' : 'Off: reduced-motion branch not executed',
    fixture:'Seven disposable public-API portraits; no work records', ledgerWrites:0,
    limitations:['Pose sampling covers transforms and opacity, not human visual judgement or live task-to-phase routing.']
  };
  assert(report.ok, 'GESTURE_CONTRACT_FAILURE ' + JSON.stringify({failures, passedChecks:checks.length, deferred, assets:report.assets}));
  return report;
} finally {
  fixture.remove();
  if (document.documentElement.classList.contains('realm-paused') !== initiallyPaused) pause.click();
  for (let tries = 0; speed.textContent !== initialSpeed && tries < 3; tries++) speed.click();
}
