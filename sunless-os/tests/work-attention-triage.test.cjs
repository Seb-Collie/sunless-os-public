'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const work=require('../work-model.js');
const now=Date.parse('2026-01-08T12:00:00Z');
const ago=ms=>new Date(now-ms).toISOString();

test('exact recorded attention reasons do not promote terminal, unknown or recently updated work',()=>{
 const cases=[
  [{status:'blocked',updatedAt:ago(10*work.staleAfter)},'blocked'],
  [{status:'failed',updatedAt:ago(10*work.staleAfter)},'failed'],
  [{status:'working',updatedAt:ago(work.staleAfter+1)},'unconfirmed'],
  [{status:'claimed',claimedAt:ago(work.staleAfter+1)},'unconfirmed'],
  [{status:'claimed'},'unconfirmed'],
  [{status:'working',updatedAt:'unparseable'},'unconfirmed'],
  [{status:'working',updatedAt:ago(work.staleAfter)},null],
  [{status:'claimed',claimedAt:ago(work.staleAfter-1)},null],
  [{status:'complete',updatedAt:ago(10*work.staleAfter)},null],
  [{status:'cancelled'},null],
  [{status:'queued'},null],
  [{status:'unknown'},null]
 ];
 for(const [item,reason] of cases){
  assert.equal(work.attentionReason(item,now),reason,JSON.stringify(item));
  assert.equal(work.category(item,now)==='attention',reason!==null,JSON.stringify(item));
 }
});

test('reason is exact and composes with kind/search only inside Needs attention',()=>{
 const items=[
  {id:'one',status:'blocked',kind:'task',title:'Needle'},
  {id:'two',status:'failed',kind:'goal',title:'Needle'},
  {id:'three',status:'working',kind:'task',title:'Needle',updatedAt:ago(work.staleAfter+1)},
  {id:'four',status:'blocked',kind:'task',title:'Haystack'},
  {id:'five',status:'working',kind:'task',title:'Needle',updatedAt:ago(100)}
 ];
 const find=filters=>work.filter(items,filters,now).map(item=>item.id);
 assert.deepEqual(find({bucket:'attention',reason:'blocked',kind:'task',query:'needle'}),['one']);
 assert.deepEqual(find({bucket:'attention',reason:'unconfirmed',kind:'task',query:'needle'}),['three']);
 assert.deepEqual(find({bucket:'attention',reason:'failed',kind:'task',query:'needle'}),[]);
 assert.deepEqual(find({bucket:'attention',reason:'unknown'}),[]);
 assert.deepEqual(find({bucket:'attention',kind:'task',query:'needle'}),['one','three']);
 assert.deepEqual(find({bucket:'all',reason:'unconfirmed',kind:'task',query:'needle'}),['one','three','five']);
});
