// Async WKWebView body; run ONLY in the disposable native --verify-ui harness:
// python3 -B -c 'import sys; sys.path.insert(0,"sunless-os/tests"); import run_native; run_native.run("native-helper-travel.js")'
// This runner loads the EXISTING installed bundle, not edited project assets.
// No rebuild/install/restart, native messages, bridge mutations or disk fixtures.
// Local task objects enter the public visual-state event only. Never use this
// script in the user's active app. Reduced motion uses the real OS preference;
// run separately with that preference enabled to cover its native branch.
const assert = (value, message) => { if (!value) throw new Error(message); };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const until = async (predicate, message, timeout = 4500) => {
  const deadline = performance.now() + timeout;
  while (performance.now() < deadline) {
    if (predicate()) return;
    await wait(25);
  }
  throw new Error(message + '; scene=' + JSON.stringify(window.SunlessCinema?.diagnostics) +
    '; artworkError=' + (document.querySelector('.film-load-error')?.textContent || 'none'));
};
const checks = new Set(), failures = new Set(), deferred = [], observations = {};
const check = (value, message) => (value ? checks : failures).add(message);
const $ = selector => document.querySelector(selector);
await until(() => window.SunlessCinema && window.SunlessWork && window.SunlessUI,
  'Native scene and public work model unavailable');
assert(location.protocol === 'file:' && document.body.classList.contains('topdown'),
  'Use the disposable native file-bundle harness with the top-down theme');

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const pause = $('#pause'), speed = $('#speed');
const originalPause = document.documentElement.classList.contains('realm-paused');
const originalSpeed = speed.textContent, originalRoom = SunlessUI.getWorkspace();
const originalStates = window.SunlessBridge?.agentStates || [];
const parentID = 'fixture-travel-parent', alphaID = 'fixture-travel-alpha', betaID = 'fixture-travel-beta';
const identities = [alphaID, betaID];
const child = (id, status = 'queued', phase = 'waiting', extra = {}) => ({id, status, phase, ...extra});
let children = identities.map(id => child(id)), parentPhase = 'delegating';
let stampSequence = 0;
function emit(next = children, phase = parentPhase) {
  children = next; parentPhase = phase;
  const now = Date.now(), stamp = new Date(now).toISOString();
  const common = {agent:3, hub:4, source:'sunless-runtime', artifacts:[], createdAt:stamp, updatedAt:stamp};
  const tasks = [{...common, id:parentID, title:'Disposable travel parent', depth:1,
    status:'working', phase}, ...children.map((item, index) => ({...common,
    parentTaskId:parentID, depth:2, title:`Disposable helper ${item.id}`,
    // Deliberately vary recency; row order must not become worker identity.
    updatedAt:new Date(now - index - (++stampSequence % 2)).toISOString(), ...item}))];
  const states = SunlessWork.agentStates(tasks, SunlessUI.getAgents(), now);
  window.dispatchEvent(new CustomEvent('sunless:agent-states', {detail:states}));
  return states.find(state => state.agent === 3);
}
const node = id => document.querySelector(`.film-helper[data-task-id="${id}"]`);
const point = element => ({x:parseFloat(element.style.left), y:parseFloat(element.style.top)});
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const leader = () => $('.film-actor[data-agent="3"]');
const details = () => SunlessCinema.diagnostics.actors.find(actor => actor.agent === 3);
const stationary = (a, b) => distance(a, b) <= .5;
const overlap = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
function bounded(element) {
  const room = $('.film-room').getBoundingClientRect(), rect = element.getBoundingClientRect();
  check(Number.isFinite(point(element).x) && Number.isFinite(point(element).y), 'Helper anchors remain finite');
  check(rect.left >= room.left - 1 && rect.right <= room.right + 1 &&
    rect.top >= room.top - 1 && rect.bottom <= room.bottom + 1,
  'Helper hit targets stay within the room');
  const labels = [...document.querySelectorAll('.film-station-label,.film-actor-name,.film-actor-status')];
  check(labels.every(label => !overlap(rect, label.getBoundingClientRect())),
    'Travelling and docked helpers leave station and parent labels clear');
}
async function settle(element, label) {
  let previous = point(element), quiet = 0;
  const start = performance.now();
  while (performance.now() - start < 1600) {
    await wait(50);
    const current = point(element);
    bounded(element);
    quiet = stationary(previous, current) ? quiet + 1 : 0;
    previous = current;
    // Wait through initial easing before accepting a stationary destination.
    if (performance.now() - start >= 300 && quiet >= 4) return current;
  }
  check(false, `${label}: helper reaches a stable destination at 4× speed`);
  return point(element);
}
async function frozen(element, label, duration = 160) {
  const before = point(element);
  await wait(duration);
  check(stationary(before, point(element)), label);
}
function onlyExpected(ids) {
  const actual = [...document.querySelectorAll('.film-helper')].map(item => item.dataset.taskId).sort();
  check(JSON.stringify(actual) === JSON.stringify([...ids].sort()), 'Only supplied nested task identities are rendered');
}
try {
  if (originalPause) pause.click();
  for (let attempt = 0; speed.textContent !== '4×' && attempt < 3; attempt++) speed.click();
  assert(speed.textContent === '4×', 'Realm speed control unavailable');
  emit(); SunlessUI.enterWorkspace(4);
  await until(() => SunlessCinema.diagnostics.ready && !SunlessCinema.diagnostics.transitioning,
    'Godgrave did not become ready');
  onlyExpected(identities);
  const alpha = node(alphaID), beta = node(betaID);
  assert(alpha && beta, 'Both actual nested fixtures must appear');
  check([alpha, beta].every(item => item.getAttribute('aria-label').includes(item.dataset.taskId)),
    'Helper accessible names identify their own tasks');
  await frozen(alpha, 'Queued helper waits without invented travel');
  const queued = point(alpha);

  // Observe endpoints and intermediate rendered positions, without requiring a
  // particular route object, easing equation, slot allocator or diagnostic API.
  const endpoints = {};
  for (const [phase, station] of [['reading',2], ['writing',0], ['executing',1], ['delegating',0], ['reviewing',1]]) {
    const before = point(alpha);
    emit([child(alphaID, 'working', phase), child(betaID)]);
    if (!reduced) {
      check(stationary(before, point(alpha)), `${phase}: phase update does not teleport the helper`);
      await wait(160);
      const middle = point(alpha);
      bounded(alpha);
      const end = await settle(alpha, phase);
      check(distance(before, middle) > 1 && distance(middle, end) > 1,
        `${phase}: visible intermediate travel precedes arrival`);
      endpoints[phase] = end;
    } else {
      endpoints[phase] = await settle(alpha, phase);
      check(!SunlessCinema.diagnostics.animationRunning, `${phase}: reduced motion does not start a travel loop`);
      check([alpha, ...alpha.querySelectorAll('*')].every(element =>
        element.getAnimations().every(animation => animation.playState !== 'running')),
      `${phase}: reduced motion suppresses helper artwork animation`);
      await frozen(alpha, `${phase}: reduced-motion placement stays settled`, 60);
    }
    const target = point($(`.film-station[data-index="${station}"]`));
    check(distance(endpoints[phase], target) < $('.film-composition').getBoundingClientRect().width * .28,
      `${phase}: helper docks near the appropriate Godgrave workstation`);
    check(alpha.dataset.phase === phase && alpha.dataset.status === 'working', `${phase}: individual activity remains accurate`);
    check(node(alphaID) === alpha && node(betaID) === beta, 'Phase changes preserve each helper DOM identity');
  }
  observations.endpoints = endpoints;
  check(endpoints.writing.x > endpoints.reading.x + 20 && endpoints.executing.x < endpoints.reading.x - 20,
    'Reading, writing and executing use visibly distinct work areas');
  check(distance(queued, endpoints.reading) > 5, 'Queued placement is distinct from an active workstation');
  if (!reduced) {
    check(details().station === 0 && !details().travelling,
      'Helper phase changes preserve the parent delegating destination');
  }

  // Reorder siblings and refresh identical activity: neither may reassign an
  // existing helper's position or restart a completed journey.
  const stable = point(alpha), betaStable = point(beta);
  emit([child(betaID), child(alphaID, 'working', 'reviewing')]);
  check(node(alphaID) === alpha && node(betaID) === beta, 'Sibling reorder preserves task nodes');
  check(stationary(stable, point(alpha)) && stationary(betaStable, point(beta)),
    'Sibling reorder does not jump existing helpers');
  await frozen(alpha, 'Sibling reorder does not start unnecessary travel');
  emit();
  await frozen(alpha, 'Identical activity refresh does not restart a route');

  // Interrupt actual travel with every unproductive attention state, including
  // a stale timestamp projected by the public work model into uncertainty.
  for (const [index, status] of ['blocked','failed','stale','unknown','aged-working'].entries()) {
    emit([child(alphaID, 'working', index % 2 ? 'executing' : 'writing'), child(betaID)]);
    if (!reduced) {
      const departure = point(alpha);
      await wait(100);
      check(distance(departure, point(alpha)) > .5, `${status}: interruption exercises a moving helper`);
    }
    const interrupted = point(alpha);
    const input = status === 'aged-working'
      ? child(alphaID, 'working', 'executing', {updatedAt:new Date(Date.now() - 16 * 60 * 1000).toISOString()})
      : child(alphaID, status, 'executing');
    const state = emit([input, child(betaID)]);
    const expected = status === 'aged-working' ? 'unknown' : status;
    check(alpha.dataset.status === expected, `${status}: helper exposes its individual attention state`);
    check(stationary(interrupted, point(alpha)), `${status}: route stops without jumping to another station`);
    await frozen(alpha, `${status}: interrupted route stays stopped`);
    check(!['working','running'].includes($('.film-station[data-index="1"]').dataset.workStatus),
      `${status}: inactive helper releases productive workstation occupancy`);
    check(state.status === 'working' && leader().dataset.status === 'working',
      `${status}: helper attention does not halt the parent`);
    const label = alpha.getAttribute('aria-label');
    check(!/Running tools|Writing|Reading/.test(label), `${status}: accessible label does not imply productive work`);
  }

  // Pause freezes both an in-flight route and phase changes delivered while
  // paused. Resume must honor the latest phase without replaying stale routes.
  emit([child(alphaID, 'working', 'executing'), child(betaID)], 'reading');
  if (!reduced) await wait(100);
  pause.click();
  await until(() => !SunlessCinema.diagnostics.animationRunning, 'Pause failed to suspend the room');
  const pausedPoint = point(alpha), parentPoint = point(leader());
  await frozen(alpha, 'Pause freezes helper travel');
  emit([child(alphaID, 'working', 'reading'), child(betaID)], 'writing');
  if (!reduced) {
    check(stationary(pausedPoint, point(alpha)), 'A phase update while paused does not jump the helper');
    check(stationary(parentPoint, point(leader())), 'A phase update while paused preserves parent position');
  }
  await frozen(alpha, 'Paused phase changes do not advance helper routes');
  pause.click();
  const resumed = await settle(alpha, 'Resume');
  check(distance(resumed, endpoints.reading) < 12, 'Resume reaches the latest helper phase destination');
  check(details().station === 0, 'Parent independently follows its latest writing phase');

  // Remove while travelling, retain a DOM reference, and watch for detached
  // updates. Reinsertion must create exactly one fresh representation.
  emit([child(alphaID, 'working', 'executing'), child(betaID)]);
  if (!reduced) await wait(80);
  emit([child(betaID)]);
  const removed = point(alpha);
  check(!alpha.isConnected && !node(alphaID), 'Removed helper is detached immediately');
  onlyExpected([betaID]);
  await wait(160);
  check(stationary(removed, point(alpha)), 'Removed helper route stops updating its detached node');
  emit([child(alphaID, 'working', 'writing'), child(betaID)]);
  const replacement = node(alphaID);
  check(replacement && replacement !== alpha, 'Reinserted task gets one fresh helper without reviving a removed node');
  onlyExpected(identities);

  SunlessUI.enterWorkspace(1);
  await until(() => SunlessCinema.diagnostics.ready && !SunlessCinema.diagnostics.transitioning,
    'Room switch failed');
  check(!replacement.isConnected && !document.querySelector('.film-helper'), 'Room switch removes old helpers and routes');
  const abandoned = point(replacement);
  await wait(160);
  check(stationary(abandoned, point(replacement)), 'Old-room helper routes cannot update detached nodes');
  emit([], 'delegating');
  SunlessUI.enterWorkspace(4);
  await until(() => SunlessCinema.diagnostics.ready && !SunlessCinema.diagnostics.transitioning,
    'Returning to Godgrave failed');
  onlyExpected([]);
  emit([child(alphaID, 'working', 'executing')]);
  const lastHelper = node(alphaID);
  SunlessUI.leaveWorkspace();
  check(!SunlessCinema.diagnostics.active && !SunlessCinema.diagnostics.animationRunning && !lastHelper.isConnected,
    'Leaving the workspace disposes helpers and the animation loop');
  if (!reduced) deferred.push('Reduced-motion branch requires a separate native run with macOS Reduce Motion enabled; preferences were not changed.');
  else deferred.push('Smooth travel and paused in-flight retargeting require a separate run with Reduce Motion disabled.');
} finally {
  SunlessUI.leaveWorkspace();
  window.dispatchEvent(new CustomEvent('sunless:agent-states', {detail:originalStates}));
  if (document.documentElement.classList.contains('realm-paused') !== originalPause) pause.click();
  for (let attempt = 0; speed.textContent !== originalSpeed && attempt < 3; attempt++) speed.click();
  if (originalRoom !== null) SunlessUI.enterWorkspace(originalRoom);
}
const report = {ok:failures.size === 0, target:'existing installed native bundle (not edited source)',
  fixtureScope:'in-page visual states only; disposable --verify-ui process required', ledgerWrites:0,
  reducedMotion:reduced, checks:[...checks], failures:[...failures], deferred, observations};
// The native harness requires ok:true for success. Preserve all failed
// contracts in its error output rather than reporting a false passing result.
if (!report.ok) throw new Error('NATIVE_HELPER_TRAVEL_RESULT: ' + JSON.stringify(report));
return report;
