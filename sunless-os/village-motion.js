/* Pure world-space routing and caller-driven motion. No rendering or task state. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SunlessVillageMotion = api;
})(globalThis, () => {
  'use strict';
  const tracks = new WeakMap();
  const finite = value => typeof value === 'number' && Number.isFinite(value);
  const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  const angle = value => Math.atan2(Math.sin(value), Math.cos(value));
  function point(value) {
    if (!value || !finite(value.x) || !finite(value.y) || (value.z !== undefined && !finite(value.z))) throw new TypeError('Expected finite world coordinates');
    return { x: value.x, y: value.y, z: value.z ?? 0 };
  }
  function rectangle(value) {
    if (!value || !['minX', 'minY', 'maxX', 'maxY'].every(key => finite(value[key])) || value.minX > value.maxX || value.minY > value.maxY) throw new TypeError('Expected finite ordered rectangle bounds');
    return { minX: value.minX, minY: value.minY, maxX: value.maxX, maxY: value.maxY };
  }
  function world(options) {
    const clearance = options.clearance ?? 0;
    if (!finite(clearance) || clearance < 0 || !Array.isArray(options.obstacles ?? [])) throw new TypeError('Invalid clearance or obstacles');
    const obstacles = (options.obstacles || []).map(value => {
      const box = rectangle(value);
      return rectangle({ minX: box.minX - clearance, minY: box.minY - clearance, maxX: box.maxX + clearance, maxY: box.maxY + clearance });
    });
    const rawBounds = options.bounds == null ? null : rectangle(options.bounds);
    const bounds = rawBounds && rectangle({ minX: rawBounds.minX + clearance, minY: rawBounds.minY + clearance, maxX: rawBounds.maxX - clearance, maxY: rawBounds.maxY - clearance });
    return { obstacles, bounds };
  }
  function safe(p, space) {
    const b = space.bounds;
    if (b && (p.x < b.minX || p.x > b.maxX || p.y < b.minY || p.y > b.maxY)) return false;
    return !space.obstacles.some(o => p.x >= o.minX && p.x <= o.maxX && p.y >= o.minY && p.y <= o.maxY);
  }
  function intersects(a, b, box) {
    let low = 0, high = 1;
    for (const [axis, min, max] of [['x', box.minX, box.maxX], ['y', box.minY, box.maxY]]) {
      const delta = b[axis] - a[axis];
      if (delta === 0) {
        if (a[axis] < min || a[axis] > max) return false;
      } else {
        const first = (min - a[axis]) / delta, second = (max - a[axis]) / delta;
        low = Math.max(low, Math.min(first, second));
        high = Math.min(high, Math.max(first, second));
        if (low > high) return false;
      }
    }
    // Closed rectangles deliberately reject grazing an obstacle/clearance edge.
    return low <= high;
  }
  const clear = (a, b, space) => safe(a, space) && safe(b, space) && Number.isFinite(distance(a, b)) && !space.obstacles.some(box => intersects(a, b, box));
  const failure = reason => ({ reachable: false, route: [], distance: 0, reason });
  const success = (route, length) => ({ reachable: true, route, distance: length, reason: null });

  function plan(from, to, options = {}) {
    let start, end, space;
    try { start = point(from); end = point(to); } catch { return failure('invalid-point'); }
    try { space = world(options); } catch { return failure('invalid-world'); }
    if (!safe(start, space)) return failure('blocked-start');
    if (!safe(end, space)) return failure('blocked-target');
    const anchored = options.startNode !== undefined || options.endNode !== undefined;
    const graphOnly = anchored || options.allowDirect === false || options.preferGraph === true;
    if ((!graphOnly || distance(start, end) === 0) && clear(start, end, space)) {
      const length = distance(start, end);
      return success(length === 0 ? [start] : [start, end], length);
    }
    if (!Number.isFinite(distance(start, end))) return failure('invalid-point');
    const points = [start, end], ids = new Map(), adjacency = [[], []];
    try {
      if (!Array.isArray(options.nodes ?? []) || !Array.isArray(options.edges ?? [])) throw new TypeError('Invalid graph');
      (options.nodes || []).forEach((node, index) => {
        const p = point(node), id = node.id ?? index;
        if (!(typeof id === 'string' || finite(id)) || ids.has(id)) throw new TypeError('Invalid node id');
        ids.set(id, points.length); points.push(p); adjacency.push([]);
      });
      const connect = (a, b, directed = false) => {
        if (a === b || !clear(points[a], points[b], space)) return;
        const length = distance(points[a], points[b]);
        adjacency[a].push({ to: b, length });
        if (!directed) adjacency[b].push({ to: a, length });
      };
      for (const edge of options.edges || []) {
        const a = Array.isArray(edge) ? edge[0] : edge?.from;
        const b = Array.isArray(edge) ? edge[1] : edge?.to;
        if (!ids.has(a) || !ids.has(b)) throw new TypeError('Unknown edge node');
        connect(ids.get(a), ids.get(b), !Array.isArray(edge) && edge.directed === true);
      }
      // Authored endpoint IDs restrict connectors to district entries/exits.
      // Without them, any visible node may attach to the corresponding end.
      // Intermediate travel always uses authored graph edges.
      for (const id of [options.startNode, options.endNode]) if (id !== undefined && !ids.has(id)) throw new TypeError('Unknown endpoint node');
      for (let i = 2; i < points.length; i++) {
        if (options.startNode === undefined || ids.get(options.startNode) === i) connect(0, i, true);
        if (options.endNode === undefined || ids.get(options.endNode) === i) connect(i, 1, true);
      }
    } catch { return failure('invalid-graph'); }
    const costs = points.map(() => Infinity), previous = points.map(() => -1), visited = new Set();
    costs[0] = 0;
    for (let step = 0; step < points.length; step++) {
      let current = -1;
      for (let i = 0; i < points.length; i++) if (!visited.has(i) && (current < 0 || costs[i] < costs[current])) current = i;
      if (current < 0 || !Number.isFinite(costs[current])) break;
      if (current === 1) {
        const route = [];
        for (let i = current; i >= 0; i = previous[i]) route.push({ ...points[i] });
        return success(route.reverse(), costs[1]);
      }
      visited.add(current);
      for (const edge of adjacency[current]) {
        const next = costs[current] + edge.length;
        if (!visited.has(edge.to) && next < costs[edge.to]) { costs[edge.to] = next; previous[edge.to] = current; }
      }
    }
    return failure('no-path');
  }

  function distanceAt(state, time) {
    if (time <= 0) return 0;
    if (time >= state.duration) return state.length;
    const ramp = state.ramp, speed = state.speed;
    if (!ramp) return speed * time;
    const rampDistance = t => speed * (t - ramp / Math.PI * Math.sin(Math.PI * t / ramp)) / 2;
    if (time < ramp) return rampDistance(time);
    if (time > state.duration - ramp) return state.length - rampDistance(state.duration - time);
    return speed * ramp / 2 + speed * (time - ramp);
  }
  function timeAt(state, target) {
    if (target <= 0) return 0;
    if (target >= state.length) return state.duration;
    let low = 0, high = state.duration;
    for (let i = 0; i < 56; i++) {
      const middle = (low + high) / 2;
      if (distanceAt(state, middle) < target) low = middle; else high = middle;
    }
    return (low + high) / 2;
  }
  function trackState(track) {
    const state = tracks.get(track);
    if (!state) throw new TypeError('Use a track returned by createTrack');
    return state;
  }
  function snapshot(state) {
    return { ...state.position, heading: state.heading, done: state.elapsed >= state.duration, moving: !state.cancelled && state.elapsed < state.duration, cancelled: state.cancelled };
  }
  function createTrack(route, options = {}) {
    if (!Array.isArray(route) || route.length === 0) throw new TypeError('A reachable route needs at least one point');
    const points = route.map(point).filter((p, index, all) => index === 0 || distance(all[index - 1], p) !== 0);
    const speed = options.speed ?? 120, easeDuration = options.easeDuration ?? 0.25, turnRate = options.turnRate ?? 12;
    if (!finite(speed) || speed <= 0 || !finite(easeDuration) || easeDuration < 0 || !finite(turnRate) || turnRate < 0 || (options.heading !== undefined && !finite(options.heading))) throw new RangeError('Motion options must be finite; speed must be positive');
    const firstDirection = points.slice(1).find(p => p.x !== points[0].x || p.y !== points[0].y);
    let heading = options.heading ?? (firstDirection ? Math.atan2(firstDirection.y - points[0].y, firstDirection.x - points[0].x) : 0);
    const state = { points, speed, easeDuration, turnRate, heading: angle(heading), position: { ...points[0] }, elapsed: 0, cancelled: false, length: 0, legs: [] };
    for (let i = 1; i < points.length; i++) {
      const from = points[i - 1], to = points[i], length = distance(from, to);
      if (from.x !== to.x || from.y !== to.y) heading = Math.atan2(to.y - from.y, to.x - from.x);
      state.legs.push({ from, to, length, start: state.length, end: state.length + length, heading });
      state.length += length;
    }
    state.ramp = Math.min(easeDuration, state.length / speed);
    state.duration = state.length / speed + state.ramp;
    if (!Number.isFinite(state.length) || !Number.isFinite(state.duration) || (state.length > 0 && state.duration === 0)) throw new RangeError('Route magnitude or duration is not representable');
    for (const leg of state.legs) { leg.beginTime = timeAt(state, leg.start); leg.endTime = timeAt(state, leg.end); }
    const track = Object.freeze({}); tracks.set(track, state); return track;
  }
  function position(track) { return snapshot(trackState(track)); }
  function advance(track, dt) {
    const state = trackState(track);
    if (!finite(dt) || dt < 0) throw new RangeError('dt must be finite nonnegative seconds');
    if (dt === 0 || state.cancelled || state.elapsed >= state.duration) return snapshot(state);
    const before = state.elapsed, after = Math.min(state.duration, before + dt);
    // Integrate orientation on each exact route segment interval. A large frame
    // and several small frames take the same shortest-angle turns at corners.
    for (const leg of state.legs) {
      const overlap = Math.min(after, leg.endTime) - Math.max(before, leg.beginTime);
      if (overlap > 0) state.heading = angle(state.heading + angle(leg.heading - state.heading) * (1 - Math.exp(-state.turnRate * overlap)));
    }
    state.elapsed = after;
    const travelled = distanceAt(state, after);
    if (after === state.duration) state.position = { ...state.points[state.points.length - 1] };
    else {
      const leg = state.legs.find(value => travelled <= value.end) || state.legs[state.legs.length - 1];
      const fraction = Math.max(0, Math.min(1, (travelled - leg.start) / leg.length));
      state.position = { x: leg.from.x + (leg.to.x - leg.from.x) * fraction, y: leg.from.y + (leg.to.y - leg.from.y) * fraction, z: leg.from.z + (leg.to.z - leg.from.z) * fraction };
    }
    return snapshot(state);
  }
  function cancel(track) { const state = trackState(track); state.cancelled = true; return snapshot(state); }
  function replan(track, to, worldOptions = {}, motionOptions = {}) {
    const state = trackState(track), current = position(track), result = plan(current, to, worldOptions);
    const next = result.reachable ? createTrack(result.route, { speed: state.speed, easeDuration: state.easeDuration, turnRate: state.turnRate, ...motionOptions, heading: current.heading }) : null;
    cancel(track);
    return { ...result, track: next, position: position(next || track) };
  }
  return Object.freeze({ plan, createTrack, advance, position, cancel, replan });
});
