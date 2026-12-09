'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const brief = require('../command-status-brief.js');
const core = require('../core-events.js');
const work = require('../work-model.js');
const ownership = require('../core-delegation-receipts.js');
const now = Date.parse('2026-08-21T12:00:00Z');
const at = (delta = 0) => new Date(now + delta).toISOString();
const base = {
  health: { bridgeReady: true, ledgerStatus: 'ready', lastReceiptAt: now - 500 },
  core, work, ownership,
};
const root = { id: 'secret-orchestrator', agent: 6, depth: 0, source: 'sunless-runtime',
  missionId: 'secret-mission', requestId: 'secret-request', status: 'working', createdAt: at(-24*60*60*1000), updatedAt: at() };
const child = (id, status, extras = {}) => ({
  ...root, id, parentTaskId: root.id, agent: 2, depth: 1, status,
  title: 'secret-title', detail: 'secret-detail', artifacts: ['/private/path.txt'], ...extras,
});
const event = (taskId, ms = -1500, kind = 'complete') => ({ kind, taskId, at: at(ms), detail: 'secret-event' });

test('brief projects fresh local updates and exact bounded recorded complete entries without payloads', () => {
  const state = {
    tasks: [root, child('fresh', 'working'), child('queued', 'queued'), child('future', 'claimed', { updatedAt: at(1) }),
      child('stale', 'working', { updatedAt: at(-work.staleAfter - 1) }), child('blocked', 'blocked'),
      child('failed', 'failed'), child('done', 'complete'), child('old', 'complete'),
      child('uncorroborated', 'complete'), child('before-create', 'complete', { createdAt: at(-1000) }),
      child('no-creation', 'complete', { createdAt: undefined }), child('invalid-creation', 'complete', { createdAt: 'bad-time' }),
      child('helper', 'working', { depth: 2 }), child('external', 'working', { source: 'dot' }),
      child('bad-lineage', 'queued', { missionId: 'other' }), child('duplicate', 'blocked'), child('duplicate', 'failed')],
    requests: [{ id: 'external', status: 'working' }],
    events: [event('done'), event('done'), event('old', -brief.COMPLETE_WINDOW - 1), event('before-create'),
      event('uncorroborated', 1), event('no-creation'), event('invalid-creation'), event('helper'), event('fresh'), event('external'), event('secret-orchestrator')],
  };
  const data = brief.project({ ...base, state }, now);
  assert.deepEqual(data, { connection: 'recent', freshUpdates: 1, queued: 1,
    blocked: 1, failed: 1, unconfirmed: 2, completed: 1, limitedEvents: false });
  const text = brief.format(data, now);
  assert.match(text, /Recent.*Captured/);
  assert.match(text, /Now: 1 fresh working\/claimed update; 1 queued/);
  assert.match(text, /1 assignment recorded as complete in the last 15 minutes/);
  assert.match(text, /do not confirm runtime origin or successful execution/);
  assert.doesNotMatch(text, /verified completions?|completion receipts?/i);
  assert.doesNotMatch(JSON.stringify(data) + text, /secret-|\/private\/path|bad-lineage/);
});

test('saved is historical; unavailable or oversized input cannot be read as zero', () => {
  const state = { tasks: [root, child('fresh', 'working'), child('queued', 'queued')], events: [] };
  const saved = brief.project({ ...base, health: { ...base.health, disconnected: true }, state }, now);
  const text = brief.format(saved, now);
  assert.match(text, /Saved.*Captured/);
  assert.match(text, /Now: No live confirmation. Saved ledger: 1 recorded as queued/);
  assert.doesNotMatch(text, /fresh working/);
  assert.equal(brief.project({ ...base, state: null }, now).connection, 'unavailable');
  const overflow = brief.project({ ...base, state: { ...state, tasks: Array(brief.TASK_LIMIT + 1).fill(root) } }, now);
  assert.equal(overflow.connection, 'unavailable');
  assert.match(brief.format(overflow, now), /Counts unavailable/);
});

test('recorded event coverage is explicit when entries are missing or capped', () => {
  const state = { tasks: [root, child('done', 'complete')], events: undefined };
  assert.equal(brief.project({ ...base, state }, now).completed, null);
  const events = [event('done'), ...Array.from({ length: brief.EVENT_LIMIT }, () => event('other'))];
  const capped = brief.project({ ...base, state: { ...state, events } }, now);
  assert.equal(capped.completed, 0);
  assert.equal(capped.limitedEvents, true);
  assert.match(brief.format(capped, now), /latest 512 ledger events; totals may be incomplete/);
});
