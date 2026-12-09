'use strict';
const test=require('node:test'),a=require('node:assert/strict'), v=require('../core-events.js'), d=require('../core-delegation-receipts.js');
const n=1700000000000, stamp=(t)=>new Date(n+t).toISOString();
const health={bridgeReady:true,lastReceiptAt:n-50,ledgerStatus:'ready'};
const parent={id:'source-parent-private',agent:6,depth:0,source:'sunless-runtime',requestId:'private-request',missionId:'private-mission'};
const child={...parent,id:'source-child-private',agent:3,depth:1,parentTaskId:parent.id};
const state={tasks:[parent,child],events:[{kind:'delegated',taskId:child.id,at:stamp(-400),detail:'Do not forward raw detail'}]};
const fx={health,state};
const injected={listRecordedDelegations:d.listRecordedDelegations};
test('legacy snapshot is additive and absent helper is safely empty',()=>{
 const s=v.computeCoreState(fx,n);
 a.deepEqual(s.delegations,[]);a.equal(s.events.length,1);
});
test('trusted helper reproduces only exact local role endpoints',()=>{
 const s=v.computeCoreState(fx,n,injected), r=s.delegations[0];
 a.deepEqual(Object.keys(r).sort(),['at','classification','fromRole','opaque','toRole']);
 a.equal(r.fromRole,'orchestrator');a.equal(r.toRole,'shadow-3');
 a.equal(r.classification,'recorded-delegation');
 a.equal(s.events.length,1);
 a.doesNotMatch(JSON.stringify(s),/source-parent-private|source-child-private|Do not forward|private-request/);
});
test('projection independently fails closed for saved, stale, unavailable and malformed output',()=>{
 const row=v.computeCoreState(fx,n,injected).delegations[0];
 const withRows=(rows)=>({listRecordedDelegations:()=>rows});
 for(const p of [{disconnected:true},{lastReceiptAt:n-9000},{lastReceiptAt:n+1},{bridgeReady:false}]){
  a.deepEqual(v.computeCoreState({...fx,health:{...health,...p}},n,withRows([row])).delegations,[]);
 }
 for(const x of [{toRole:'grok-bot'},{opaque:'raw id'},{at:stamp(1)},{at:stamp(-1000000)}]){
  a.deepEqual(v.computeCoreState(fx,n,withRows([{...row,...x}])).delegations,[]);
 }
 a.deepEqual(v.computeCoreState(fx,n,withRows(Array.from({length:17},()=>row))).delegations,[]);
 a.equal(v.computeCoreState(fx,n,withRows([row,row])).delegations.length,1);
 a.deepEqual(v.computeCoreState(fx,n,{listRecordedDelegations(){throw Error('private error');}}).delegations,[]);
});
