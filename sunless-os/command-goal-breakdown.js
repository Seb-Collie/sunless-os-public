/* Read-only projection of exact direct assignments in a locally accepted goal. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SunlessGoalBreakdown = api;
})(globalThis, () => {
  'use strict';
  const SOURCE = 'sunless-runtime';
  const MAX_TASKS = 256; // Same upper bound as the shared local shadow proof.
  const MAX_RECORDS = 2048;
  const MAX_HISTORY = 512;
  const LABELS = Object.freeze({
    all: 'All assignments', queued: 'Queued', recent: 'Recent update', blocked: 'Blocked',
    failed: 'Failed', unconfirmed: 'Status unconfirmed', complete: 'Recorded complete', cancelled: 'Recorded cancelled',
  });

  function utc(value) {
    const match = typeof value === 'string' && value.trim() === value &&
      value.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(?:Z|\+00:00)$/);
    const seconds = match && Date.parse(match[1] + 'Z');
    if (!match || !Number.isFinite(seconds) || seconds <= 0 ||
        new Date(seconds).toISOString().slice(0, 19) !== match[1]) return null;
    return match[1] + '.' + (match[2] || '').padEnd(6, '0') + 'Z';
  }

  function validId(id) { return typeof id === 'string' && id.trim() === id && id.length > 0 && id.length <= 200; }
  function index(records) {
    const result = new Map();
    for (const row of records) {
      if (!validId(row?.id)) continue;
      result.set(row.id, result.has(row.id) ? null : row);
    }
    return result;
  }
  function validIds(values) {
    return Array.isArray(values) && values.length <= MAX_TASKS &&
      values.every(validId) && values.length === new Set(values).size;
  }
  function sourceMatches(row, requestId, missionId) {
    return row?.source === SOURCE && row.requestId === requestId && row.missionId === missionId;
  }
  function reasonFor(task, work, now, latest) {
    if (task.status === 'queued' || task.status === 'blocked' || task.status === 'failed' ||
        task.status === 'complete' || task.status === 'cancelled') return task.status;
    if (task.status !== 'working' && task.status !== 'claimed') return 'unconfirmed';
    const update = utc(task.updatedAt || task.claimedAt);
    return !update || update > latest || update < utc(task.createdAt) || work.stale(task, now) ? 'unconfirmed' : 'recent';
  }

  function acceptanceMap(history) {
    const claims = new Map();
    // The runtime appends both identities immediately before snapshotting
    // runtime-claimed. Earlier attempts remain in the arrays after retry.
    for (const entry of history) {
      if (entry?.action !== 'runtime-claimed' || entry.owner !== SOURCE || entry.status !== 'working' ||
          !validIds(entry.missionIds) || !validIds(entry.taskIds) ||
          !entry.missionIds.length || !entry.taskIds.length) continue;
      const missionId = entry.missionIds.at(-1);
      // A real retry creates another mission. Even a different claimed root
      // for the same mission makes the acceptance ambiguous.
      claims.set(missionId, claims.has(missionId) ? null : { rootId: entry.taskIds.at(-1), at: utc(entry.at) });
    }
    return claims;
  }

  function project({ state, requestId, core, health, work, ownership }, now) {
    const unavailable = { availability: 'unavailable', assignments: [], limited: false };
    const connection = core?.connectionFromHealth?.(health, now);
    if (!validId(requestId) || (connection !== 'recent' && connection !== 'saved') ||
        !Number.isFinite(now) || now <= 0 || typeof work?.stale !== 'function' ||
        typeof ownership?.localShadowSlotForTask !== 'function' ||
        !Array.isArray(state?.tasks) || state.tasks.length > MAX_TASKS ||
        !Array.isArray(state.missions) || state.missions.length > MAX_RECORDS ||
        !Array.isArray(state.requests) || state.requests.length > MAX_RECORDS) return unavailable;
    const latest = utc(new Date(now).toISOString());
    const request = index(state.requests).get(requestId);
    const requestAt = utc(request?.createdAt);
    if (request?.source !== SOURCE || !requestAt || requestAt > latest ||
        !validIds(request.missionIds) || !validIds(request.taskIds) ||
        !Array.isArray(request.history) || request.history.length > MAX_HISTORY) return unavailable;

    const tasks = index(state.tasks);
    const missions = index(state.missions);
    const requestTaskIds = new Set(request.taskIds);
    const claims = acceptanceMap(request.history);
    const assignments = [];
    let acceptedMissions = 0;
    let limited = false;

    for (const missionId of request.missionIds) {
      const mission = missions.get(missionId);
      const missionAt = utc(mission?.createdAt);
      if (mission?.source !== SOURCE || mission.requestId !== requestId || !missionAt ||
          missionAt < requestAt || missionAt > latest || !validIds(mission.taskIds)) {
        limited = true; continue;
      }

      const roots = mission.taskIds.map(id => tasks.get(id)).filter(task => sourceMatches(task, requestId, missionId) &&
        task.depth === 0 && task.agent === 6 && task.parentTaskId == null && requestTaskIds.has(task.id));
      const root = roots[0];
      const rootAt = utc(root?.createdAt);
      if (roots.length !== 1 || !rootAt || rootAt < missionAt || rootAt > latest) {
        limited = true; continue;
      }
      const claim = claims.get(missionId);
      const claimAt = claim?.at;
      if (claim?.rootId !== root.id || !claimAt || claimAt < rootAt || claimAt > latest) {
        limited = true; continue;
      }
      acceptedMissions++;
      const missionTaskIds = new Set(mission.taskIds);
      // Check both linkage lists and raw direct-child candidates. A malformed
      // sibling cannot stand in for an assignment or hide the valid siblings.
      const ids = new Set([...missionTaskIds,
        ...state.tasks.filter(task => task?.parentTaskId === root.id ||
          (sourceMatches(task, requestId, missionId) && task.depth === 1)).map(task => task.id)]);
      ids.delete(root.id);
      for (const taskId of ids) {
        const task = tasks.get(taskId);
        if (task && task.depth >= 2 && task.parentTaskId !== root.id) continue; // Helpers are out of scope.
        const childAt = utc(task?.createdAt);
        if (!sourceMatches(task, requestId, missionId) || task.depth !== 1 || task.parentTaskId !== root.id ||
            !requestTaskIds.has(taskId) || !missionTaskIds.has(taskId) || !childAt ||
            childAt < claimAt || childAt > latest || typeof task.title !== 'string' || !task.title.trim()) {
          limited = true; continue;
        }
        const slot = ownership.localShadowSlotForTask(state, taskId);
        if (!Number.isInteger(slot) || slot < 0 || slot > 5 || slot !== task.agent) {
          limited = true; continue;
        }
        assignments.push({
          taskId, slot, title: task.title.trim().replace(/\s+/g, ' ').slice(0, 200),
          reason: reasonFor(task, work, now, latest),
          witness: JSON.stringify([requestId, requestAt, missionId, missionAt, root.id, rootAt, claimAt, taskId, childAt, slot]),
        });
      }
    }

    if (!acceptedMissions) return unavailable;
    return { availability: connection === 'saved' ? 'saved' : 'recorded', assignments, limited };
  }

  return Object.freeze({ LABELS, project });
});
