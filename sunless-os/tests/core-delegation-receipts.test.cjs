'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const v=require('../core-delegation-receipts.js');
const n=1700000000000, time=(s)=>new Date(n+s).toISOString();
const health={bridgeReady:true,lastReceiptAt:n-4,ledgerStatus:'ready',disconnected:false};
function fixture(){
 const parent={id:'raw-parent-sensitive',source:'sunless-runtime',agent:6,depth:0,requestId:'secret-request',missionId:'secret-mission'};
 const child={...parent,id:'raw-child-sensitive',agent:2,depth:1,parentTaskId:parent.id};
 return {health:{...health},state:{tasks:[parent,child],events:[{kind:'delegated',at:time(-350),taskId:child.id,detail:'secret title'}]}};
}
test('literal runtime-shaped orchestrator → shadow receipt does not disclose raw content',()=>{
 const f=fixture(), r=v.listRecordedDelegations(f,n);
 a.equal(r.length,1);
 a.deepEqual(Object.keys(r[0]).sort(),['at','classification','fromRole','opaque','toRole']);
 a.equal(r[0].fromRole,'orchestrator');a.equal(r[0].toRole,'shadow-2');
 a.doesNotMatch(JSON.stringify(r),/secret|raw-child|raw-parent/);
 a.equal(v.parentChildEdge,undefined);
});
test('saved, disconnected or malformed receipt cannot produce an edge',()=>{
 for(const patch of [{lastReceiptAt:n-8001},{lastReceiptAt:n+1},{lastReceiptAt:0},{ledgerStatus:'error'},{disconnected:true},{bridgeReady:false}]){
  const f=fixture();Object.assign(f.health,patch);a.deepEqual(v.listRecordedDelegations(f,n),[]);
 }
 const f=fixture();f.state.tasks={};a.deepEqual(v.listRecordedDelegations(f,n),[]);
});
test('wrong source, wrong owner, helpers or ambiguous association fail closed',()=>{
 for(const patch of [{source:'dot-hook'},{depth:2},{agent:6},{requestId:'other'},{missionId:'other'},{parentTaskId:'missing'}]){
  const f=fixture();Object.assign(f.state.tasks[1],patch);a.deepEqual(v.listRecordedDelegations(f,n),[]);
 }
 for(const index of [0,1]){const f=fixture();f.state.tasks.push({...f.state.tasks[index]});a.deepEqual(v.listRecordedDelegations(f,n),[]);}
});
test('old/future rows are ignored, exact duplicates deduplicated, and output capped',()=>{
 const f=fixture();const one=f.state.events[0];
 f.state.events.push(one,{...one,at:time(500)},{...one,at:time(-1000000)});
 a.equal(v.listRecordedDelegations(f,n).length,1);
 f.state.events=Array.from({length:20},(_,i)=>({...one,at:time(-100-i)}));
 a.equal(v.listRecordedDelegations(f,n).length,16);
 f.state.events=Array.from({length:2000},()=>one);
 a.deepEqual(v.listRecordedDelegations(f,n),[]);
});

test('recorded task opener captures one private witness and fails closed on changed binding', () => {
 const f = fixture();
 const original = v.listRecordedDelegations(f,n)[0];
 const opened=[];
 const win={SunlessBridge:{health:f.health,lastState:f.state},SunlessCommand:{open:(...args)=>opened.push(args)}};
 const action=v.createRecordedTaskOpener(win,original,()=>n);
 a.ok(action);
 a.deepEqual(Object.keys(action).sort(),['open','stillValid']);
 a.doesNotMatch(JSON.stringify(action),/raw|secret/);
 a.equal(action.open(),true);
 a.deepEqual(opened,[['task',f.state.tasks[1].id]]);
 for(const task of f.state.tasks)task.missionId='different-provenance';
 a.equal(action.stillValid(),false);
 a.equal(action.open(),false);
 a.equal(opened.length,1);
});

test('duplicate evidence or lost bridge cannot open a recorded task', () => {
 const f=fixture();
 const original=v.listRecordedDelegations(f,n)[0];
 const win={SunlessBridge:{health:f.health,lastState:f.state},SunlessCommand:{open:()=>a.fail('must not open')}};
 const action=v.createRecordedTaskOpener(win,original,()=>n);
 a.ok(action);
 f.state.events.push({...f.state.events[0]});
 a.equal(v.listRecordedDelegations(f,n).length,1);
 a.equal(v.createRecordedTaskOpener(win,original,()=>n),null);
 a.equal(action.open(),false);
 f.state.events.pop();
 win.SunlessBridge.health.disconnected=true;
 a.equal(action.open(),false);
});

test('persistent local turn needs newly accepted evidence, survives repeats, and clears on stop', () => {
 const track=v.createActiveLocalTurnTracker(),f=fixture();
 f.runtime={status:'ready'};
 const [parent,child]=f.state.tasks;
 parent.status='working';child.status='queued';
 const update=(offset,ledger=true)=>{
  f.health.lastReceiptAt=n+offset;
  return track.update(f,n+offset,ledger);
 };
 a.deepEqual(update(0),[]);
 child.status='working'; child.updatedAt=time(20);
 a.deepEqual(update(30),[],'working without accepted turn');
 child.turnId='raw-accepted-model-turn';
 a.deepEqual(update(40,false),[],'health-only');
 a.deepEqual(update(40),['shadow-2']);
 f.state.events=[];
 a.deepEqual(update(360000),['shadow-2'],'continues without short event window or visual timer');
 child.status='blocked';a.deepEqual(update(360001),[]);
 child.status='working';a.deepEqual(update(360002),['shadow-2'],'confirmed turn resumes');
 child.status='complete';a.deepEqual(update(360003),[]);
 child.status='working';a.deepEqual(update(360004),[],'terminal turn cannot reappear');
});

test('hydration, lost runtime, mismatched lineage and cancelled goal fail closed',()=>{
 const track=v.createActiveLocalTurnTracker(),f=fixture();f.runtime={status:'ready'};
 const [parent,child]=f.state.tasks;parent.status='working';
 child.status='working';child.turnId='old-turn';child.updatedAt=time(-50);
 a.deepEqual(track.update(f,n,true),[]);
 child.updatedAt=time(50); a.deepEqual(track.update(f,n+60,true),[],'same hydrated turn cannot become live');
 child.turnId='fresh';child.requestId='unrelated';
 a.deepEqual(track.update(f,n+80,true),[]);
 child.requestId=parent.requestId;
 a.deepEqual(track.update(f,n+90,true),['shadow-2']);
 a.deepEqual(track.cancel('another-goal'),['shadow-2']);
 a.deepEqual(track.cancel(parent.requestId),[]);
 a.deepEqual(track.update(f,n+100,true),[]);
 f.runtime.status='error';a.deepEqual(track.update(f,n+110,false),[]);
 f.runtime.status='ready';a.deepEqual(track.update(f,n+120,false),[]);
 a.deepEqual(track.update(f,n+130,true),[],'first ledger on recovery remains a baseline');
});

test('renderers can consume a new live acceptance once without replay on resume or recovery',()=>{
 const track=v.createActiveLocalTurnTracker(),f=fixture();f.runtime={status:'ready'};
 const [parent,child]=f.state.tasks;parent.status='working';
 const publish=(delta,ledger=true)=>{
  let at=n+delta; f.health.lastReceiptAt=at;
  return track.update(f,at,ledger);
 };
 child.status='queued';publish(0);
 a.deepEqual(track.takeNewlyAcceptedRoles(),[]);
 child.status='working';child.turnId='secret-new-turn';child.updatedAt=time(15);
 a.deepEqual(publish(20),['shadow-2']);
 a.deepEqual(track.takeNewlyAcceptedRoles(),['shadow-2']);
 a.deepEqual(track.takeNewlyAcceptedRoles(),[]);
 publish(25);a.deepEqual(track.takeNewlyAcceptedRoles(),[]);
 child.status='blocked';publish(30);
 child.status='working';a.deepEqual(publish(35),['shadow-2']);
 a.deepEqual(track.takeNewlyAcceptedRoles(),[],'same accepted work resumed, not a new strike');
 f.runtime.status='error';publish(40,false);f.runtime.status='ready';publish(41);
 a.deepEqual(track.takeNewlyAcceptedRoles(),[],'cached working does not replay after recovery');
 child.turnId='secret-distinct-accepted-turn';child.updatedAt=time(42);publish(45);
 a.deepEqual(track.takeNewlyAcceptedRoles(),['shadow-2'],'distinct fresh acceptance strikes the same slot again');
});

test('the current shadow task opener binds one admitted raw working turn and exposes no identifiers',()=>{
 const track=v.createActiveLocalTurnTracker(),f=fixture();f.runtime={status:'ready'};
 const [parent,child]=f.state.tasks;parent.status='working';
 const opened=[];
 const win={SunlessBridge:{health:f.health,runtime:f.runtime,lastState:f.state},SunlessCommand:{open:(...x)=>opened.push(x)}};
 child.status='queued';track.update(f,n,true);
 a.equal(track.createCurrentTaskOpener(win,'shadow-2',()=>n),null);
 child.status='working';child.turnId='secret-turn';child.updatedAt=time(5);track.update(f,n+8,true);
 const opener=track.createCurrentTaskOpener(win,'shadow-2',()=>n+8);a.ok(opener);
 a.deepEqual(Object.keys(opener).sort(),['openInCommand','stillValid']);
 a.doesNotMatch(JSON.stringify(opener),/secret|raw/);
 a.equal(opener.openInCommand(),true);
 a.deepEqual(opened,[['task',child.id]]);
 a.equal(track.createCurrentTaskOpener(win,'shadow-0',()=>n+8),null);
 f.state.tasks.push({...child,id:'second-turn-task'});
 a.equal(opener.stillValid(),false);a.equal(opener.openInCommand(),false);
 a.equal(track.createCurrentTaskOpener(win,'shadow-2',()=>n+8),null);
 f.state.tasks.pop();
 child.turnId='other-witness';a.equal(opener.openInCommand(),false);
 child.turnId='secret-turn';child.status='blocked';a.equal(opener.openInCommand(),false);
 child.status='working';f.health.disconnected=true;a.equal(opener.openInCommand(),false);
 f.health.disconnected=false;track.cancel(parent.requestId);a.equal(opener.openInCommand(),false);
 a.equal(opened.length,1);
});

test('recorded shadow attribution uses the unique same-goal parent-child edge only',()=>{
 const f=fixture();
 const [parent,child]=f.state.tasks;
 a.equal(v.localShadowSlotForTask(f.state,child.id),2);
 a.equal(v.localShadowSlotForTask(f.state,parent.id),null);
 a.equal(v.localShadowSlotForTask(f.state,'invented'),null);
 for(const patch of [{source:'dot-hook'},{depth:2},{missionId:'other'},{requestId:'other'},{parentTaskId:child.id},{agent:6}]){
  const invalid={tasks:[parent,{...child,...patch}]};
  a.equal(v.localShadowSlotForTask(invalid,child.id),null);
 }
 a.equal(v.localShadowSlotForTask({tasks:[parent,{...parent},child]},child.id),null);
 a.equal(v.localShadowSlotForTask({tasks:[parent,child,{...child}]},child.id),null);
 a.equal(v.localShadowSlotForTask({tasks:Array.from({length:257},()=>child)},child.id),null);
 a.equal(v.localShadowSlotForTask(null,child.id),null);
});

test('rendered named history refuses a replacement lineage even for the same valid child ID and role',()=>{
 const f=fixture(), [parent,child]=f.state.tasks;
 const win={SunlessBridge:{health:f.health,lastState:f.state}};
 const show=v.createLocalShadowWitness(win,child.id,2,()=>n);
 a.ok(show&&show.stillValid());
 const other={...parent,id:'other-parent',missionId:'other-mission',requestId:'other-request'};
 f.state.tasks=[other,{...child,parentTaskId:other.id,missionId:other.missionId,requestId:other.requestId}];
 a.equal(v.localShadowSlotForTask(f.state,child.id),2,'new valid lineage still has same display slot');
 a.equal(show.stillValid(),false,'old rendered binding must not survive lineage swap');
 a.doesNotMatch(JSON.stringify(show),/secret|raw|other/);
});
