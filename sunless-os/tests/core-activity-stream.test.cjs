'use strict';
const test=require('node:test'),a=require('node:assert/strict'),v=require('../core-activity-stream.js');
const now=new Date().toISOString();
const event={key:'opaque-1',agent:'dot',type:'complete',label:'raw fixture should never show',at:now,actionable:true,detail:'private fixture'};
test('stable public event fields omit arbitrary label, details and source',()=>{
 a.equal(v.publicFields(event).label,'Complete');
 a.doesNotMatch(JSON.stringify(v.publicFields(event)),/fixture/);
 for(const e of [{...event,agent:'grok-bot'},{...event,type:'__proto__'},{...event,key:'unsafe<value>'},{...event,at:'unknown'}]) a.equal(v.publicFields(e),null);
});
test('filter honors typed selection, dedupes exact event keys and keeps distinct same-time events',()=>{
 const rows=[event,event,{...event,key:'opaque-2'},{...event,key:'opaque-3',agent:'sunless'}];
 a.equal(v.filterEvents(rows,{source:'dot',type:'complete'}).length,2);
 a.equal(v.filterEvents(rows,{source:'dot',type:'failed'}).length,0);
 a.equal(v.filterEvents(Array.from({length:25},(_,i)=>({...event,key:'opaque-'+i})),{}).length,16);
});
test('trace is recent-only and exact shaped; no bridge is unavailable',()=>{
 a.equal(v.shouldShowTrace(event,'recent'),true);
 a.equal(v.shouldShowTrace(event,'saved'),false);
 a.equal(v.shouldShowTrace({...event,key:'bad key'},'recent'),false);
 a.equal(v.readSnapshot({}),null);
});
test('only a focused Trace inside the recorded list is captured', () => {
 const trace = {dataset:{eventKey:'exact'}};
 const list = {contains:node=>node===trace};
 a.equal(v.focusedTraceKey({closest:()=>trace},list),'exact');
 a.equal(v.focusedTraceKey({closest:()=>({dataset:{eventKey:'outside'}})},list),null);
 a.equal(v.focusedTraceKey({closest:()=>null},list),null);
});
test('focus preserves the exact visible Trace, otherwise source then summary, without scrolling', () => {
 const calls=[];
 const target=(key)=>({dataset:{eventKey:key},focus:options=>calls.push([key,options])});
 const exact=target('exact');
 const state={panel:{hidden:false},details:{open:true},filters:{hidden:false},
   list:{querySelectorAll:()=>[target('other'),exact]},source:target('source'),summary:target('summary')};
 v.restoreTraceFocus('exact',state);
 v.restoreTraceFocus('gone',state);
 state.filters.hidden=true;
 v.restoreTraceFocus('gone',state);
 state.details.open=false;
 v.restoreTraceFocus('exact',state);
 state.panel.hidden=true;
 v.restoreTraceFocus('exact',state);
 state.panel.hidden=false;
 v.restoreTraceFocus(null,state);
 a.deepEqual(calls,['exact','source','summary','summary'].map(key=>[key,{preventScroll:true}]));
});

const at = (ms) => new Date(ms).toISOString();
const pulse = (key, ms, type='complete') => ({...event, key, at:at(ms), type});
test('motion consumes baselines, picks newest single evidence, and never replays', () => {
 const state = v.createEvidenceState();
 const baseline = pulse('initial',19000);
 const progress = pulse('progress',19500,'started');
 const newFailure = pulse('failure',19700,'failed');
 a.equal(v.observeLedgerEvidence(state,[baseline],20000,8000,false),null);
 a.equal(v.observeLedgerEvidence(state,[baseline,progress,newFailure],20000,8000,true),'terminal');
 a.equal(v.observeLedgerEvidence(state,[progress,newFailure],20000,8000,true),null);
 a.equal(v.observeLedgerEvidence(state,[pulse('late',19200)],20000,8000,true),null);
 a.equal(v.observeLedgerEvidence(state,[pulse('failure',19900)],20000,8000,true),null);
 const after = pulse('after',19990,'delegated');
 a.equal(v.observeLedgerEvidence(state,[after],20000,8000,true),'progress');
});
test('future and stale evidence, timestamp ties and suppressed work are static only', () => {
 const state = v.createEvidenceState();
 a.equal(v.observeLedgerEvidence(state,[pulse('old',1000),pulse('future',30000)],20000,8000,true),null);
 a.equal(v.observeLedgerEvidence(state,[pulse('tie-a',19900),pulse('tie-b',19900)],20000,8000,true),null);
 const suppressed = pulse('hidden',19990);
 a.equal(v.observeLedgerEvidence(state,[suppressed],20000,8000,false),null);
 a.equal(v.observeLedgerEvidence(state,[suppressed],20000,8000,true),null);
 a.equal(v.observeLedgerEvidence(state,[pulse('no-window',19995)],20000,null,true),null);
 a.equal(v.observeLedgerEvidence(state,[pulse('next',19999)],20000,8000,true),'terminal');
});

test('Show latest counts only distinct projected row keys not already displayed', () => {
 const old = new Set(['seen']);
 a.equal(v.countNewProjectedKeys([
   {key:'seen'}, {key:'new'}, {key:'new'}, {key:'latest'}
 ],old),2);
 a.equal(v.countNewProjectedKeys([{key:'seen'}],old),0);
});
