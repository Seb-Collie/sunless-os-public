// Async WKWebView body: tests/run_native.py run('native-redesign-status.js').
// Native execution requires --verify-ui and its disposable store. Syntax-check
// via stdin wrapped in an async function; top-level return is the harness contract.
// Only public SunlessWork pure APIs receive these local, frozen fixtures.
// No bridge calls, event dispatch, live DOM/state injection, storage, or runtime actions.
// The top-down scene APIs expose diagnostics, not detached status renderers;
// these checks cover their input model, not glyphs, motion, layout, or keyboard UI.
const assert = (value, message) => { if (!value) throw new Error(message); };
const model = window.SunlessWork;
assert(model, 'SunlessWork public API is unavailable');
for (const name of ['stale', 'category', 'statusLabel', 'records', 'linkedTasks', 'filter', 'agentStates']) {
  assert(typeof model[name] === 'function', `Missing public SunlessWork.${name}`);
}
const checks = [], findings = [];
const check = (name, action) => { action(); checks.push(name); };
const freeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
};
// Explicit time avoids races without changing the page clock.
const now = Date.parse('2026-12-07T12:00:00Z');
const stamp = offset => new Date(now + offset).toISOString();
const agents = freeze([{hub:1}, {hub:2}, {hub:5}, {hub:4}, {hub:3}, {hub:2}, {hub:0}]);
const task = (id, status, extra = {}) => freeze({
  id, title:`Status fixture ${id}`, agent:3, hub:4, depth:1,
  source:'sunless-runtime', status, phase:'waiting',
  createdAt:stamp(-60000), updatedAt:stamp(0), artifacts:[], ...extra
});
const fiend = tasks => model.agentStates(freeze(tasks), agents, now)[3];
const ids = items => items.map(item => item.id).sort().join(',');

check('Hook completion does not complete its unresolved goal', () => {
  const ended = task('ended-turn', 'complete', {source:'dot-hook', missionId:'turn'});
  const goal = freeze({id:'unresolved-goal', goal:'Result still unconfirmed', status:'working',
    updatedAt:stamp(-model.staleAfter - 1), taskIds:[ended.id], missionIds:['turn']});
  const state = freeze({requests:[goal], tasks:[ended], missions:[{id:'turn', taskIds:[ended.id]}], events:[]});
  const before = JSON.stringify(state), records = model.records(state);
  const goalRecord = records.find(item => item.kind === 'goal');
  const turnRecord = records.find(item => item.kind === 'task');
  assert(model.statusLabel(turnRecord, 'task', now) === 'Turn ended', 'Hook Stop became goal success');
  assert(model.statusLabel(goalRecord, 'goal', now) === 'Status unconfirmed', 'Unresolved goal became complete');
  assert(ids(model.linkedTasks(goal, state)) === ended.id, 'Overlapping mission/task links duplicate work');
  assert(ids(model.filter(records, {bucket:'finished'}, now)) === ended.id, 'Unresolved goal entered Finished');
  assert(ids(model.filter(records, {bucket:'attention'}, now)) === goal.id, 'Unresolved goal lost attention');
  assert(goalRecord.outcome === undefined && goalRecord.status === 'working', 'Outcome was invented');
  assert(JSON.stringify(state) === before, 'Interpreting hook completion mutated fixture input');
});

check('Explicit outcomes and terminal task labels remain distinct', () => {
  for (const [status, label, bucket] of [
    ['queued','Queued','queued'], ['working','Working','active'], ['claimed','Claimed','active'],
    ['blocked','Blocked','attention'], ['failed','Failed','attention'],
    ['complete','Complete','finished'], ['cancelled','Cancelled','finished']
  ]) {
    const record = task(`status-${status}`, status);
    assert(model.statusLabel(record, 'task', now) === label, `Incorrect label for ${status}`);
    assert(model.category(record, now) === bucket, `Incorrect category for ${status}`);
  }
  const goal = freeze({id:'confirmed-goal', goal:'Explicit result', status:'complete',
    outcome:{status:'complete', detail:'Verified fixture result'}, updatedAt:stamp(0)});
  const [record] = model.records(freeze({requests:[goal]}));
  assert(model.statusLabel(record, record.kind, now) === 'Complete', 'Explicit completion lost');
  assert(record.outcome.detail === goal.outcome.detail, 'Recorded outcome was replaced');
});

check('Stale working and claimed records become unconfirmed without invented outcomes', () => {
  assert(model.staleAfter === 15 * 60 * 1000, 'Review stale threshold against UI copy');
  for (const status of ['working', 'claimed']) {
    const boundary = task(`boundary-${status}`, status, {updatedAt:stamp(-model.staleAfter)});
    assert(!model.stale(boundary, now), 'Exact freshness boundary became stale too soon');
    for (const updatedAt of [stamp(-model.staleAfter - 1), 'invalid-event-time']) {
      const record = task(`stale-${status}`, status, {updatedAt, phase:'executing'});
      assert(model.stale(record, now), `${status} with missing freshness stayed fresh`);
      assert(model.statusLabel(record, 'task', now) === 'Status unconfirmed', 'Stale label claims certainty');
      assert(model.category(record, now) === 'attention', 'Stale record remains Active');
      const visual = fiend([record]);
      assert(visual.status === 'unknown' && visual.phase === 'waiting', 'Stale leader still implies activity');
      assert(record.status === status && !record.outcome, 'Staleness invented a terminal outcome');
    }
  }
  const missing = task('no-time', 'working', {updatedAt:undefined, createdAt:undefined});
  assert(model.stale(missing, now), 'Undated work claims freshness');
  const fallback = task('claim-time', 'claimed', {updatedAt:undefined, createdAt:undefined, claimedAt:stamp(0)});
  assert(!model.stale(fallback, now), 'Recorded claim time was ignored');
  for (const status of ['queued','blocked','failed','complete','cancelled']) {
    assert(!model.stale(task(`old-${status}`, status, {updatedAt:stamp(-86400000)}), now), `${status} reclassified solely by age`);
  }
});

check('Leader identity and independent nested helper statuses survive projection', () => {
  const leader = task('leader', 'working', {phase:'delegating', updatedAt:stamp(-1000)});
  const child = (id, status, extra = {}) => task(id, status, {depth:2, parentTaskId:leader.id, ...extra});
  const active = child('active-child', 'working', {phase:'writing'});
  const blocked = child('blocked-child', 'blocked');
  const unrelated = task('other-child', 'complete', {depth:2, parentTaskId:'other-parent'});
  const inputs = freeze([leader, active, blocked, unrelated]), before = JSON.stringify(inputs);
  const visual = fiend(inputs);
  assert(visual.taskId === leader.id && visual.phase === 'delegating' && visual.status === 'working', 'Helper displaced or halted its leader');
  assert(ids(visual.children) === ids([active, blocked]), 'Nested ownership omitted a child or invented one');
  assert(visual.children.find(item => item.id === active.id).phase === 'writing', 'Helper activity phase lost');
  assert(visual.children.find(item => item.id === blocked.id).status === 'blocked', 'Blocked helper looks active');
  const staleChild = child('stale-child', 'working', {updatedAt:stamp(-model.staleAfter - 1)});
  const nested = fiend([leader, staleChild, blocked]);
  assert(nested.children.find(item => item.id === staleChild.id).status === 'unknown', 'Stale helper still works');
  assert(nested.status === 'working' && nested.attentionCount === 2, 'Helper attention lost or spread to fresh leader');
  assert(staleChild.status === 'working', 'Stale helper input was rewritten');
  for (const status of ['queued','failed','complete','cancelled','unknown']) {
    const result = fiend([leader, child(`child-${status}`, status)]);
    assert(result.children.length === 1 && result.children[0].status === status, `Helper ${status} changed`);
    assert(result.status === 'working', `Helper ${status} changed leader status`);
  }
  assert(fiend([leader]).children.length === 0, 'Removed records leave synthetic helpers');
  assert(JSON.stringify(inputs) === before, 'Nested interpretation mutated fixture records');
});

check('Current work outranks old failure and stale work without inventing activity', () => {
  const oldFailure = task('old-failure', 'failed', {updatedAt:stamp(-86400000)});
  const stale = task('stale-leader', 'working', {updatedAt:stamp(-model.staleAfter - 1)});
  const queued = task('queued-leader', 'queued');
  assert(fiend([oldFailure, stale, queued]).status === 'queued', 'Old work obscures current queue');
  for (const status of ['complete','cancelled','failed']) {
    const visual = fiend([task(`terminal-${status}`, status)]);
    assert(visual.status === status && visual.taskCount === 0 && visual.children.length === 0, 'Terminal task invents active work/helpers');
  }
  const empty = fiend([]);
  assert(empty.status === 'idle' && empty.taskId === null && empty.children.length === 0, 'Empty workspace invents work');
  const unknown = task('explicit-unknown', 'unknown');
  assert(fiend([unknown]).status === 'unknown' && fiend([unknown]).phase === 'waiting', 'Unknown leader became active');
  // Findings are observations, not assertions that these semantics are correct.
  const category = model.category(unknown, now), label = model.statusLabel(unknown, 'task', now);
  if (category === 'active') findings.push('Explicit unknown records enter the Active filter; stale working/claimed records correctly enter Needs attention.');
  if (label === 'Unknown') findings.push('Explicit unknown records use Unknown in command labels; stale records use Status unconfirmed.');
});

return {
  ok:true,
  scope:'Public SunlessWork model only; frozen local fixtures with an explicit clock',
  checks,
  findings,
  limitations:[
    'No DOM status rendering, helper glyphs, motion, computed CSS, layout, or keyboard assertions.',
    'SunlessCinema and SunlessAtlas expose no detached status renderer; their live event listeners receive no fixtures.',
    'Task counts include unresolved records and are not asserted to mean active workers.',
    'Explicit unknown filter classification is a finding, not a passing truthfulness guarantee.',
    'This harness does not execute runtime work or establish that any real goal succeeded.'
  ]
};
