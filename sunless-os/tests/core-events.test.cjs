'use strict';
const test=require('node:test'), a=require('node:assert/strict'), v=require('../core-events.js');
const n=1700000000000;
const is=(delta)=>new Date(n+delta).toISOString();
const h={bridgeReady:true,ledgerStatus:'ready',lastReceiptAt:n-100,disconnected:false};
test('connection requires a bounded, present positive receipt',()=>{
 for (const x of [{bridgeReady:true},{...h,lastReceiptAt:n+1},{...h,lastReceiptAt:0}]) a.equal(v.connectionFromHealth(x,n),'unavailable');
 for (const x of [{...h,disconnected:true},{...h,lastReceiptAt:n-8001},{...h,ledgerStatus:'error'}]) a.equal(v.connectionFromHealth(x,n),'saved');
 a.equal(v.connectionFromHealth(h,n),'recent');
});
const sdk={source:'sdk',state:'running',taskId:'fixture-sdk-secret-id',label:'fixture-sdk-secret-title',observedAt:is(-600),heartbeatAt:is(-700)};
test('only valid SDK + native link heartbeat can be observed',()=>{
 const calculate=(row,health=h,connected=true)=>v.computeCoreState({health,external:{connected,items:[row]}},n).counts.observedProviders;
 a.equal(calculate(sdk),1);
 for(const row of [{...sdk,source:'grok-bot'},{...sdk,observedAt:is(5)},{...sdk,heartbeatAt:is(5)},{...sdk,heartbeatAt:is(-45001)},{...sdk,taskId:''},{...sdk,label:''}]) a.equal(calculate(row),0);
 a.equal(calculate(sdk,{...h,disconnected:true}),0);
 a.equal(calculate(sdk,h,false),0);
});

const extCtx=(items,connected=true)=>({health:h,runtime:{status:'ready'},external:{connected,items}});

test('latest live SDK heartbeat ignores mixed sources order and terminal rows',()=>{
 const older={...sdk,taskId:'sdk-run-older',label:'older run',heartbeatAt:is(-8000)};
 const newer={...sdk,taskId:'sdk-run-newer',label:'newer run',heartbeatAt:is(-500)};
 const terminal={...sdk,state:'completed',taskId:'sdk-done',label:'done run',heartbeatAt:is(-50)};
 const bot={source:'grok-bot',state:'running',taskId:'x',label:'x',observedAt:is(-100),heartbeatAt:is(-100)};
 a.equal(v.pickLatestLiveSdkHeartbeatAt([older,newer],n,true),is(-500));
 a.equal(v.pickLatestLiveSdkHeartbeatAt([newer,older],n,true),is(-500));
 a.equal(v.pickLatestLiveSdkHeartbeatAt([newer,terminal],n,true),is(-500));
 a.equal(v.pickLatestLiveSdkHeartbeatAt([terminal,bot,newer],n,true),is(-500));
 a.equal(v.pickLatestLiveSdkHeartbeatAt([{...sdk,heartbeatAt:is(-45000)}],n,true),is(-45000));
 a.equal(v.pickLatestLiveSdkHeartbeatAt([{...sdk,heartbeatAt:is(-45001)}],n,true),null);
 a.equal(v.pickLatestLiveSdkHeartbeatAt([sdk],n,false),null);
});

test('grok-build observed exposes sdk heartbeat evidence only on live recent bridge',()=>{
 const snap=v.computeCoreState(extCtx([sdk]),n);
 const grok=snap.agents.find((a)=>a.key==='grok-build');
 a.equal(grok.state,'observed');
 a.deepEqual(grok.sdkHeartbeat,{kind:v.SDK_HEARTBEAT_EVIDENCE_KIND,at:is(-700)});
 a.doesNotMatch(JSON.stringify(snap.agents),/fixture-sdk-secret/);
 const saved=v.computeCoreState({...extCtx([sdk]),health:{...h,lastReceiptAt:n-9000}},n);
 a.equal(saved.agents.find((a)=>a.key==='grok-build').sdkHeartbeat,undefined);
 const disconnected=v.computeCoreState(extCtx([sdk],false),n);
 a.equal(disconnected.agents.find((a)=>a.key==='grok-build').state,'unknown');
 a.equal(disconnected.agents.find((a)=>a.key==='grok-build').sdkHeartbeat,undefined);
});

test('projectObservation gates observed heartbeat evidence',()=>{
 const prev=globalThis.SunlessExternalActivity;
 globalThis.SunlessExternalActivity={projectObservation(entry){return entry.pick==='live'?{source:'sdk',presentation:'live'}:{source:'sdk',presentation:'stale'};}};
 try{
  const live={...sdk,pick:'live'};
  const stale={...sdk,taskId:'sdk-stale',label:'stale',pick:'stale',heartbeatAt:is(-1000)};
  a.equal(v.pickLatestLiveSdkHeartbeatAt([stale,live],n,true),is(-700));
  a.equal(v.pickLatestLiveSdkHeartbeatAt([stale],n,true),null);
  a.equal(v.pickLatestLiveSdkHeartbeatAt([{...live,heartbeatAt:is(-45001)}],n,true),null);
  a.equal(v.pickLatestLiveSdkHeartbeatAt([{...live,state:'completed'}],n,true),null);
 } finally { if(prev===undefined) delete globalThis.SunlessExternalActivity; else globalThis.SunlessExternalActivity=prev; }
});
test('known runtime delegation is attributable, bounded, deduped and has no raw payload',()=>{
 const e=(taskId,kind='delegated',at=is(-1000))=>({taskId,kind,at,detail:'keep-private-fixture-text'});
 const state={tasks:[{id:'fixture-task-one',source:'sunless-runtime'},{id:'fixture-task-two',source:'sunless-runtime'},{id:'fixture-task-unknown',source:'grok-bot'}],requests:[{id:'fixture-goal'}],events:[
 e('fixture-task-two'),e('fixture-task-one'),e('fixture-task-one'),e('fixture-task-unknown'),e('fixture-goal','request'),e('fixture-task-one','complete',is(-1001)),e('fixture-task-one','complete',is(100))]};
 const result=v.computeCoreState({health:h,state},n);
 a.equal(result.events.filter(x=>x.type==='delegated').length,2);
 a.equal(result.events.filter(x=>x.type==='queued').length,1);
 a.equal(result.events.filter(x=>x.type==='complete').length,1);
 a.equal(new Set(result.events.map(x=>x.key)).size,4);
 a.doesNotMatch(JSON.stringify(result),/fixture-task|keep-private|fixture-goal/);
 a.deepEqual(v.computeCoreState({health:h,state:{events:{},tasks:{},requests:{}}},n).events,[]);
});

function ledgerState(){
 const e=(taskId,kind,at)=>({taskId,kind,at});
 return {
   tasks:[{id:'fixture-task-open',source:'sunless-runtime'}],
   requests:[{id:'fixture-goal-open'}],
   missions:[{id:'fixture-mission-only'}],
   events:[
     e('fixture-task-open','delegated',is(-2000)),
     e('fixture-goal-open','request',is(-1900)),
     e('fixture-mission-only','mission',is(-1800)),
   ],
 };
}

test('actionable only on recent live bridge for openable task and goal not mission',()=>{
 const state=ledgerState();
 const recent=v.computeCoreState({health:h,state},n);
 const saved=v.computeCoreState({health:{...h,lastReceiptAt:n-9000},state},n);
 const task=recent.events.find((x)=>x.type==='delegated');
 const goal=recent.events.find((x)=>x.type==='queued');
 const mission=recent.events.find((x)=>x.type==='updated'&&x.label==='Mission recorded');
 a.equal(task.actionable,true);
 a.equal(goal.actionable,true);
 a.ok(!mission.actionable);
 a.ok(saved.events.some((x)=>x.key===task.key));
 a.ok(!saved.events.find((x)=>x.key===task.key).actionable);
 a.doesNotMatch(JSON.stringify(recent.events),/fixture-task-open|fixture-goal-open|fixture-mission/);
});

function makeWin(state,health=h){
 const opens=[];
 const win={
   SunlessBridge:{health,runtime:{status:'ready'},lastState:state},
   SunlessCommand:{open(kind,id){opens.push({kind,id});}},
   SunlessExternalActivity:{lastSnapshot:{connected:true}},
 };
 return {win,opens};
}

test('openRecordForEvent opens exact local task or goal once per success',(t)=>{
 t.mock.method(Date,'now',()=>n);
 const state=ledgerState();
 const {win,opens}=makeWin(state);
 const snap=v.computeCoreState({health:h,state},n);
 const taskKey=snap.events.find((e)=>e.actionable&&e.type==='delegated').key;
 const goalKey=snap.events.find((e)=>e.actionable&&e.type==='queued').key;
 a.equal(v.openRecordForEvent(win,taskKey),true);
 a.deepEqual(opens,[{kind:'task',id:'fixture-task-open'}]);
 a.equal(v.openRecordForEvent(win,goalKey),true);
 a.deepEqual(opens[1],{kind:'goal',id:'fixture-goal-open'});
});

test('openRecordForEvent rejects stale disconnected invalid key deleted and older records',(t)=>{
 t.mock.method(Date,'now',()=>n);
 const state=ledgerState();
 const snap=v.computeCoreState({health:h,state},n);
 const taskKey=snap.events.find((e)=>e.type==='delegated').key;
 const staleWin=makeWin(state,{...h,lastReceiptAt:n-9000}).win;
 a.equal(v.openRecordForEvent(staleWin,taskKey),false);
 const disconnectedWin=makeWin(state,{...h,disconnected:true}).win;
 a.equal(v.openRecordForEvent(disconnectedWin,taskKey),false);
 a.equal(v.openRecordForEvent(makeWin(state).win,'not-a-real-event-key'),false);
 const deleted=ledgerState();
 deleted.tasks=[];
 const {win,opens}=makeWin(deleted);
 a.equal(v.openRecordForEvent(win,taskKey),false);
 a.equal(opens.length,0);
 const aged=ledgerState();
 aged.events=[{taskId:'fixture-task-open',kind:'delegated',at:is(-(15*60*1000+5000))}];
 const agedSnap=v.computeCoreState({health:h,state:aged},n);
 a.equal(agedSnap.events.length,0);
 a.equal(v.openRecordForEvent(makeWin(aged).win,taskKey),false);
});

test('repeated ledger events share one actionable projection key',()=>{
 const state=ledgerState();
 state.events.push({taskId:'fixture-task-open',kind:'delegated',at:is(-2000)});
 const snap=v.computeCoreState({health:h,state},n);
 const delegated=snap.events.filter((e)=>e.type==='delegated');
 a.equal(delegated.length,1);
 a.equal(delegated[0].actionable,true);
});

test('openableCommandKind excludes mission-only destinations',()=>{
 const state=ledgerState();
 a.equal(v.openableCommandKind(state,'fixture-mission-only','mission'),null);
 a.equal(v.openableCommandKind(state,'fixture-goal-open','request'),'goal');
 a.equal(v.openableCommandKind(state,'fixture-task-open','delegated'),'task');
});

function fixtureWork(rows){
 const categoryByKey=Object.create(null);
 for(const row of rows)categoryByKey[`${row.kind}:${row.id}`]=row.bucket;
 return {
  records:()=>rows.map(({kind,id,internalActivity,title})=>({kind,id,internalActivity,title:title||id})),
  category:(r)=>categoryByKey[`${r.kind}:${r.id}`]||'active',
  filter(items,{bucket,kind,query}){
   let out=items;
   if(kind&&kind!=='all')out=out.filter(r=>r.kind===kind);
   if(query)out=out.filter(r=>String(r.title||'').includes(query));
   if(bucket&&bucket!=='all')out=out.filter(r=>categoryByKey[`${r.kind}:${r.id}`]===bucket);
   return out;
  },
 };
}

test('attentionCount matches default-visible Command attention scope',()=>{
 const work=fixtureWork([
  {kind:'goal',id:'visible-attn',bucket:'attention'},
  {kind:'task',id:'internal-attn',bucket:'attention',internalActivity:true},
  {kind:'goal',id:'visible-active',bucket:'active'},
  {kind:'task',id:'stale-attn',bucket:'finished'},
 ]);
 const state={tasks:[],requests:[]};
 a.equal(v.attentionCount(state,work,n),1);
 a.equal(v.attentionCount(state,null,n),0);
 a.equal(v.defaultVisibleWorkRecords(state,work).length,3);
});

test('attentionCount and openAttentionView gate offline zero and missing model',(t)=>{
 t.mock.method(Date,'now',()=>n);
 const work=fixtureWork([{kind:'goal',id:'a',bucket:'attention'}]);
 const state={tasks:[],requests:[]};
 const h={bridgeReady:true,ledgerStatus:'ready',lastReceiptAt:n-100,disconnected:false};
 const opens=[];
 const win={
   SunlessBridge:{health:h,runtime:{status:'ready'},lastState:state},
   SunlessWork:work,
   SunlessCommand:{openAttentionView(){opens.push('route');return true;}},
 };
 a.equal(v.openAttentionView(win),true);
 a.deepEqual(opens,['route']);
 a.equal(v.openAttentionView({...win,SunlessWork:null}),false);
 a.equal(v.openAttentionView({...win,SunlessCommand:{}}),false);
 const stale={...win,SunlessBridge:{...win.SunlessBridge,health:{...h,lastReceiptAt:n-9000}}};
 a.equal(v.openAttentionView(stale),false);
 const zeroWork=fixtureWork([{kind:'goal',id:'b',bucket:'active'}]);
 a.equal(v.openAttentionView({...win,SunlessWork:zeroWork}),false);
 a.equal(v.computeCoreState({health:h,state,work:zeroWork},n).counts.attention,0);
});

 test('ambiguous opaque-key collisions never open either record', (t) => {
 t.mock.method(Date,'now',()=>n);
 const ids=['costarring','liquid']; // Same 32-bit fixture digest, different local records.
 a.equal(v.opaqueRecordDigest(ids[0]),v.opaqueRecordDigest(ids[1]));
 const state={requests:[],tasks:ids.map(id=>({id,source:'sunless-runtime'})),events:ids.map(taskId=>({taskId,kind:'complete',at:is(-1000)}))};
 const {win,opens}=makeWin(state);
 const snap=v.computeCoreState({health:h,state},n);
 a.equal(snap.events.length,1);
 a.ok(!snap.events[0].actionable);
 a.equal(v.openRecordForEvent(win,snap.events[0].key),false);
 a.deepEqual(opens,[]);
 a.doesNotMatch(JSON.stringify(v.buildEvents(state,n,{connection:'recent'})),/costarring|liquid/);
});
