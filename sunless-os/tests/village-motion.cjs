const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const motion = require('../village-motion.js');

const p = (x, y, z = 0) => ({ x, y, z });
const near = (actual, expected, tolerance = 1e-8) => assert(Math.abs(actual - expected) <= tolerance, `${actual} differs from ${expected}`);
const finitePose = pose => ['x', 'y', 'z', 'heading'].forEach(key => assert(Number.isFinite(pose[key]), key + ' must remain finite'));
const barrier = {
  bounds: { minX: 0, minY: 0, maxX: 100, maxY: 100 }, clearance: 5,
  obstacles: [{ minX: 40, minY: 20, maxX: 60, maxY: 80 }],
  nodes: [
    { id: 'tl', ...p(30, 10) }, { id: 'tr', ...p(70, 10) },
    { id: 'bl', ...p(30, 94) }, { id: 'br', ...p(70, 94) }
  ],
  edges: [['tl', 'tr'], ['bl', 'br'], ['tl', 'br']]
};

test('loads as CommonJS and as a browser global without DOM, timers or dependencies', () => {
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync(require.resolve('../village-motion.js'), 'utf8'), context);
  assert.equal(typeof context.SunlessVillageMotion.plan, 'function');
  assert.deepEqual(Object.keys(motion).sort(), ['advance', 'cancel', 'createTrack', 'plan', 'position', 'replan']);
});

test('clear direct routes preserve authored xyz and include three-dimensional length', () => {
  const from = p(0, 0), to = p(3, 4, 12);
  const result = motion.plan(from, to);
  assert.equal(result.reachable, true);
  assert.equal(result.reason, null);
  assert.deepEqual(result.route, [from, to]);
  assert.equal(result.distance, 13);
  from.x = 200; to.z = 200;
  assert.deepEqual(result.route, [p(0, 0), p(3, 4, 12)]);
});

test('shortest authored graph route avoids an obstacle and rejects a crossing shortcut', () => {
  const result = motion.plan(p(10, 50), p(90, 50), barrier);
  assert.equal(result.reachable, true);
  assert.deepEqual(result.route, [p(10, 50), p(30, 10), p(70, 10), p(90, 50)]);
  near(result.distance, 40 + 2 * Math.hypot(20, 40));
  for (let i = 1; i < result.route.length; i++) {
    assert.equal(motion.plan(result.route[i - 1], result.route[i], { bounds: barrier.bounds, obstacles: barrier.obstacles, clearance: barrier.clearance }).reachable, true);
  }
});

test('no usable authored graph path returns explicit failure without a teleport route', () => {
  const result = motion.plan(p(10, 50), p(90, 50), { ...barrier, edges: [['tl', 'br']] });
  assert.deepEqual(result, { reachable: false, route: [], distance: 0, reason: 'no-path' });
});

test('clearance inflates obstacles and insets the allowed bounds', () => {
  const options = { bounds: barrier.bounds, obstacles: barrier.obstacles };
  assert.equal(motion.plan(p(10, 19), p(90, 19), options).reachable, true);
  assert.equal(motion.plan(p(10, 19), p(90, 19), { ...options, clearance: 2 }).reason, 'no-path');
  assert.equal(motion.plan(p(1, 10), p(10, 10), { ...options, clearance: 2 }).reason, 'blocked-start');
  assert.equal(motion.plan(p(10, 10), p(99, 10), { ...options, clearance: 2 }).reason, 'blocked-target');
  assert.equal(motion.plan(p(10, 20), p(90, 20), options).reachable, false, 'touching an obstacle edge must not silently pass');
});

test('blocked endpoints and invalid authored data fail explicitly, including elevated crossings', () => {
  assert.equal(motion.plan(p(50, 50), p(90, 50), barrier).reason, 'blocked-start');
  assert.equal(motion.plan(p(10, 50), p(50, 50), barrier).reason, 'blocked-target');
  assert.equal(motion.plan(p(10, 50, 100), p(90, 50, 100), { obstacles: barrier.obstacles }).reason, 'no-path');
  assert.equal(motion.plan(p(NaN, 0), p(0, 0)).reason, 'invalid-point');
  assert.equal(motion.plan(p(0, 0), p(0, 0, Infinity)).reason, 'invalid-point');
  assert.equal(motion.plan(p(0, 0), p(2, 2), { clearance: -1 }).reason, 'invalid-world');
  assert.equal(motion.plan(p(10, 50), p(90, 50), { ...barrier, edges: [['missing', 'tr']] }).reason, 'invalid-graph');
  assert.equal(motion.plan(p(-Number.MAX_VALUE, 0), p(Number.MAX_VALUE, 0)).reachable, false);
});

test('directed authored edges are respected when an obstacle prevents direct movement', () => {
  const options = { ...barrier, nodes: barrier.nodes.slice(0, 2), edges: [{ from: 'tl', to: 'tr', directed: true }] };
  assert.equal(motion.plan(p(10, 50), p(90, 50), options).reachable, true);
  assert.equal(motion.plan(p(90, 50), p(10, 50), options).reachable, false);
});

test('authored entry and exit nodes force shared lane traversal even with clear direct sight', () => {
  const from = p(10, 50), to = p(90, 50);
  const lanes = {
    nodes: [{ id: 'entry', ...p(20, 50) }, { id: 'nw', ...p(20, 10) }, { id: 'ne', ...p(80, 10) }, { id: 'exit', ...p(80, 50) }],
    edges: [['entry', 'nw'], ['nw', 'ne'], ['ne', 'exit']]
  };
  assert.deepEqual(motion.plan(from, to, lanes).route, [from, to], 'Default direct behavior must remain unchanged');
  const result = motion.plan(from, to, { ...lanes, startNode: 'entry', endNode: 'exit' });
  assert.equal(result.reachable, true);
  assert.deepEqual(result.route, [from, p(20, 50), p(20, 10), p(80, 10), p(80, 50), to]);
  assert.equal(result.distance, 160);
  assert.equal(motion.plan(from, to, { ...lanes, edges: [], startNode: 'entry', endNode: 'exit' }).reason, 'no-path');
});

test('graph preference skips direct sight and never falls back through disconnected anchored lanes', () => {
  const lanes = { nodes: [{ id: 'a', ...p(20, 20) }, { id: 'b', ...p(80, 20) }], edges: [['a', 'b']] };
  for (const preference of [{ allowDirect: false }, { preferGraph: true }]) {
    const result = motion.plan(p(10, 50), p(90, 50), { ...lanes, ...preference });
    assert(result.reachable && result.route.length >= 3);
    assert.equal(motion.plan(p(10, 50), p(90, 50), preference).reason, 'no-path');
  }
  assert.equal(motion.plan(p(10, 50), p(90, 50), { ...lanes, startNode: 'missing', endNode: 'b' }).reason, 'invalid-graph');
  const directed = { ...lanes, edges: [{ from: 'a', to: 'b', directed: true }], startNode: 'b', endNode: 'a' };
  assert.equal(motion.plan(p(90, 50), p(10, 50), directed).reason, 'no-path');
});

test('forced endpoint connectors are collision-checked instead of bypassed by visible alternate nodes', () => {
  const lanes = {
    nodes: [{ id: 'entry', ...p(30, 50) }, { id: 'exit', ...p(80, 50) }, { id: 'shortcut', ...p(10, 10) }],
    edges: [['entry', 'exit'], ['shortcut', 'exit']],
    obstacles: [{ minX: 18, minY: 40, maxX: 22, maxY: 60 }],
    startNode: 'entry', endNode: 'exit'
  };
  assert.equal(motion.plan(p(10, 50), p(90, 50), lanes).reason, 'no-path');
});

test('literal corners are preserved rather than rounded through geometry', () => {
  const track = motion.createTrack([p(0, 0), p(10, 0), p(10, 10)], { speed: 10, easeDuration: 0 });
  let pose = motion.advance(track, 1);
  assert.equal(pose.x, 10); assert.equal(pose.y, 0);
  pose = motion.advance(track, 0.5);
  assert.equal(pose.x, 10); assert.equal(pose.y, 5);
  pose = motion.advance(track, 5);
  assert.equal(pose.x, 10); assert.equal(pose.y, 10); assert(pose.done && !pose.moving);
});

test('animated samples along a planned detour remain inside clearance-safe space', () => {
  const result = motion.plan(p(10, 50), p(90, 50), barrier);
  const track = motion.createTrack(result.route, { speed: 40 });
  let pose;
  for (let i = 0; i < 500; i++) {
    pose = motion.advance(track, 0.01); finitePose(pose);
    assert.equal(motion.plan(pose, pose, { bounds: barrier.bounds, obstacles: barrier.obstacles, clearance: barrier.clearance }).reachable, true);
    if (pose.done) break;
  }
  assert(pose.done); assert.deepEqual({ x: pose.x, y: pose.y, z: pose.z }, p(90, 50));
});

test('cosine speed ramps ease both departure and arrival without changing cruise speed', () => {
  const route = [p(0, 0), p(100, 0)], options = { speed: 100, easeDuration: 0.25 };
  const at = time => motion.advance(motion.createTrack(route, options), time).x;
  const early = at(0.05), cruise = at(0.7) - at(0.65), late = at(1.25) - at(1.2);
  assert(early > 0 && early < cruise / 5);
  near(cruise, 5); near(early, late);
  assert.equal(at(1.25), 100);
});

test('elapsed-time partitioning gives equivalent position and turns across multiple corners', () => {
  const route = [p(0, 0), p(50, 0, 10), p(50, 50, 20), p(100, 50, 30)];
  const options = { speed: 70, easeDuration: 0.2, heading: 0.9, turnRate: 8 };
  const once = motion.createTrack(route, options), many = motion.createTrack(route, options);
  const expected = motion.advance(once, 2);
  let actual;
  for (let i = 0; i < 40; i++) actual = motion.advance(many, 0.05);
  for (const field of ['x', 'y', 'z', 'heading']) near(actual[field], expected[field]);
  assert.equal(actual.done, expected.done);
});

test('heading interpolates across the pi boundary by the shortest angle', () => {
  const degrees = Math.PI / 180;
  const track = motion.createTrack([p(0, 0), p(Math.cos(-179 * degrees) * 100, Math.sin(-179 * degrees) * 100)], { heading: 179 * degrees, turnRate: 5 });
  const pose = motion.advance(track, 0.1);
  const change = Math.atan2(Math.sin(pose.heading - 179 * degrees), Math.cos(pose.heading - 179 * degrees));
  assert(change > 0 && change < 2 * degrees);
  assert(Math.abs(pose.heading) > 170 * degrees);
});

test('zero dt is an exact freeze, and invalid dt does not corrupt the track', () => {
  const track = motion.createTrack([p(10, 20, 5), p(90, 80, 10)]);
  motion.advance(track, 0.2);
  const before = motion.position(track);
  for (let i = 0; i < 100; i++) assert.deepEqual(motion.advance(track, 0), before);
  for (const dt of [-1, Infinity, NaN, '0.1']) assert.throws(() => motion.advance(track, dt), RangeError);
  assert.deepEqual(motion.position(track), before);
});

test('z interpolates continuously and exact route endpoints settle once', () => {
  const track = motion.createTrack([p(0, 0), p(3, 4, 12)], { speed: 13, easeDuration: 0 });
  const middle = motion.advance(track, 0.5);
  assert.equal(middle.x, 1.5); assert.equal(middle.y, 2); assert.equal(middle.z, 6);
  const done = motion.advance(track, 50);
  assert.deepEqual({ x: done.x, y: done.y, z: done.z }, p(3, 4, 12));
  assert(done.done && !done.moving && !done.cancelled);
  assert.deepEqual(motion.advance(track, 50), done);
});

test('cancellation freezes the visible pose without falsely declaring arrival', () => {
  const track = motion.createTrack([p(0, 0), p(100, 0)], { speed: 10 });
  const before = motion.advance(track, 2), stopped = motion.cancel(track);
  for (const field of ['x', 'y', 'z', 'heading']) assert.equal(stopped[field], before[field]);
  assert(stopped.cancelled && !stopped.moving && !stopped.done);
  assert.deepEqual(motion.advance(track, 100), stopped);
});

test('replanning begins at the visible pose and heading, never the old origin', () => {
  const old = motion.createTrack([p(0, 0), p(100, 0)], { speed: 10 });
  const before = motion.advance(old, 2);
  const result = motion.replan(old, p(before.x, 50, 20), {}, { speed: 20 });
  assert(result.reachable && result.track);
  assert.deepEqual(result.route[0], p(before.x, before.y, before.z));
  const next = motion.advance(result.track, 0);
  for (const field of ['x', 'y', 'z', 'heading']) assert.equal(next[field], before[field]);
  assert(motion.position(old).cancelled);
  const moved = motion.advance(result.track, 0.5);
  near(moved.x, before.x); assert(moved.y > 0 && moved.z > 0);
});

test('an unreachable replan cancels in place instead of crossing or teleporting', () => {
  const track = motion.createTrack([p(10, 50), p(30, 50)], { speed: 10 });
  const before = motion.advance(track, 0.4);
  const result = motion.replan(track, p(50, 50), barrier);
  assert.equal(result.reachable, false); assert.equal(result.reason, 'blocked-target'); assert.equal(result.track, null);
  assert.equal(result.position.moving, false); assert.equal(result.position.cancelled, true);
  const stopped = motion.advance(track, 100);
  for (const field of ['x', 'y', 'z', 'heading']) assert.equal(stopped[field], before[field]);
  assert(stopped.cancelled && !stopped.done);
});

test('stationary, vertical and repeated-point routes stay finite and inputs remain independent', () => {
  const same = motion.createTrack([p(2, 3, 4), p(2, 3, 4)]);
  assert(motion.position(same).done); finitePose(motion.advance(same, 1));
  const route = [p(0, 0), p(0, 0), p(0, 0, 10)];
  const vertical = motion.createTrack(route, { speed: 10, easeDuration: 0, heading: 1.25 });
  route[2].z = 999;
  const pose = motion.advance(vertical, 0.5);
  assert.equal(pose.z, 5); near(pose.heading, 1.25); finitePose(pose);
  for (const bad of [[], [p(NaN, 0)], [p(0, 0), p(Infinity, 1)]]) assert.throws(() => motion.createTrack(bad), TypeError);
  for (const options of [{ speed: 0 }, { speed: Infinity }, { easeDuration: -1 }, { heading: NaN }, { turnRate: -1 }]) assert.throws(() => motion.createTrack([p(0, 0), p(1, 1)], options), RangeError);
  assert.throws(() => motion.createTrack([p(0, 0), p(Number.MIN_VALUE, 0)], { speed: Number.MAX_VALUE }), RangeError);
  assert.throws(() => motion.advance({}, 0), TypeError);
});
