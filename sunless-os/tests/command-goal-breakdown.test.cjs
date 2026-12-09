'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const breakdown = require('../command-goal-breakdown.js');
const core = require('../core-events.js');
const work = require('../work-model.js');
const ownership = require('../core-delegation-receipts.js');
const now = Date.parse('2026-08-02T09:30:00Z');
const at = ms => new Date(now + ms).toISOString();
const runtime = 'sunless-runtime';
const root = { id:'root-a', source:runtime, depth:0, agent:6, parentTaskId:null, missionId:'mission-a',
  requestId:'request-a', createdAt:at(-2000000), title:'Parent' };
const child = (id, status, extras={}) => ({
  id, status, source:runtime, depth:1, agent:2, parentTaskId:root.id, missionId:'mission-a',
  requestId:'request-a', title:'Assignment ' + id, createdAt:at(-1900000), updatedAt:at(-1000), ...extras,
});
const accepted = { action:'runtime-claimed',owner:runtime,status:'working',
  at:at(-1999999),taskIds:[root.id],missionIds:['mission-a'] };
function stateFor(children, extras={}){
 const taskIds=[root.id,...children.map(row=>row.id)];
 return { tasks:[root,...children],missions:[{id:'mission-a',source:runtime,requestId:'request-a',
  createdAt:at(-2000010),taskIds:[...taskIds]}],
  requests:[{id:'request-a',source:runtime,createdAt:at(-2100000),taskIds:[...taskIds],missionIds:['mission-a'],history:[accepted]}],...extras };
}
const fixture = { core, ownership, work, requestId:'request-a',
  health:{bridgeReady:true,ledgerStatus:'ready',lastReceiptAt:now-100} };
const project=(state,extras={})=>breakdown.project({...fixture,state,...extras},now);

test('projects exact local first-level rows and classifies recorded status without running claims',()=>{
 const state=stateFor([
  child('q','queued'),child('r','working'),child('b','blocked'),
  child('f','failed'),child('c','complete',{artifacts:['/private/example']}),
  child('s','working',{updatedAt:at(-work.staleAfter-1)}),child('t','claimed',{updatedAt:'bad-date'}),
  child('u','working',{updatedAt:at(1000)}),child('v','working',{updatedAt:at(-1950000)}),
  child('no-update','working',{updatedAt:undefined,createdAt:at(-500)}),
  child('x','cancelled'),child('h','complete',{depth:2,parentTaskId:'q'}),
 ]);
 const data=project(state);
 assert.equal(data.availability,'recorded');
 assert.equal(data.limited,false);
 assert.deepEqual(data.assignments.map(x=>x.reason),['queued','recent','blocked','failed','complete',
   'unconfirmed','unconfirmed','unconfirmed','unconfirmed','unconfirmed','cancelled']);
 assert.doesNotMatch(JSON.stringify(data),/private\/example|running|artifacts/);
 assert.equal(project(state,{health:{...fixture.health,disconnected:true}}).availability,'saved');
});

test('reciprocal request, mission, root and per-attempt acceptance checks fail closed',()=>{
 const original=stateFor([child('one','queued')]);
 const mutations=[
  s=>delete s.requests[0].history,
  s=>s.requests[0].history[0]={...accepted,taskIds:['other-root']},
  s=>s.requests[0].history.push({...accepted}),
  s=>s.requests[0].history.push({...accepted,taskIds:['contradictory-root'],at:at(-1900000)}),
  s=>s.requests[0].history[0]={...accepted,at:at(-2000100)},
  s=>s.missions[0].requestId='other-goal',
  s=>s.requests[0].taskIds.shift(),
  s=>s.tasks[0]={...root,parentTaskId:'foreign-root'},
  s=>s.tasks.push({...root})
 ];
 for(const mutate of mutations){
  const state=structuredClone(original);mutate(state);
  assert.deepEqual(project(state),{availability:'unavailable',assignments:[],limited:false});
 }
 assert.deepEqual(project(stateFor([])),{availability:'recorded',assignments:[],limited:false});
});

test('malformed siblings and absent reciprocal links cannot add, replace or hide verified assignments',()=>{
 const good=child('good','queued');
 const state=stateFor([good,child('one','queued',{source:'dot'}),child('two','complete',{missionId:'other'}),
  child('three','failed',{createdAt:at(-2000000)}),child('duplicate','blocked')]);
 state.tasks.push(child('duplicate','working'));
 state.requests[0].taskIds=state.requests[0].taskIds.filter(id=>id!=='two');
 const got=project(state);
 assert.equal(got.limited,true);
 assert.deepEqual(got.assignments.map(row=>row.taskId),['good']);
 const changed=structuredClone(state);changed.tasks[1].createdAt=at(-1800000);
 assert.notEqual(project(changed).assignments[0].witness,got.assignments[0].witness);
});


test('each retained retry requires its own exact acceptance rather than reusing an earlier claim',()=>{
 const state=stateFor([child('old','complete')]);
 const newRoot={...root,id:'root-b',missionId:'mission-b',createdAt:at(-100000)};
 const newChild=child('new','queued',{parentTaskId:newRoot.id,missionId:'mission-b',createdAt:at(-80000)});
 state.tasks.push(newRoot,newChild);
 state.missions.push({id:'mission-b',source:runtime,requestId:'request-a',createdAt:at(-100100),taskIds:[newRoot.id,newChild.id]});
 state.requests[0].missionIds.push('mission-b');
 state.requests[0].taskIds.push(newRoot.id,newChild.id);
 let result=project(state);
 assert.deepEqual(result.assignments.map(row=>row.taskId),['old']);
 assert.equal(result.limited,true);
 state.requests[0].history.push({...accepted,at:at(-99900),missionIds:['mission-a','mission-b'],taskIds:[root.id,'old',newRoot.id]});
 result=project(state);
 assert.deepEqual(result.assignments.map(row=>row.taskId),['old','new']);
 assert.equal(result.limited,false);
});
