const assert=(value,message)=>{if(!value)throw new Error(message);};
const until=async(predicate,message)=>{const end=Date.now()+6000;while(Date.now()<end){if(predicate())return;await new Promise(r=>setTimeout(r,35));}throw new Error(message);};
const checks=[];
let scope;
const submit=goal=>window.SunlessBridge.send({action:'submitGoal',id:(() => {
  const bytes=crypto.getRandomValues(new Uint8Array(16));
  bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
  const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
 })(),
 spireScope:scope,goal,hubs:[4]});
let response;
window.addEventListener('sunless:request-result',event=>{response=event.detail;});
await until(()=>window.SunlessBridge.health?.ledgerStatus==='ready','Seed state not connected');
scope=window.SunlessBridge.health.spireScope;
for(const scenario of ['revision','same-revision','tasks','missions','requests']) {
  submit('rollback-checkpoint-'+scenario);
  await until(()=>window.SunlessBridge.health.ledgerStatus==='error',scenario+' replacement was accepted');
  const reason=scenario==='revision'?'moved backwards':scenario==='same-revision'?'without a new revision':'lost saved '+scenario;
  assert(window.SunlessBridge.health.message.includes(reason),'Unexpected rejection for '+scenario+': '+window.SunlessBridge.health.message);
  const state=window.SunlessBridge.lastState;
  assert(state.tasks.some(record=>record.id==='health-fixture'),'Accepted task disappeared');
  assert(state.missions.some(record=>record.id==='preserved-mission'),'Accepted mission disappeared');
  assert(state.requests.some(record=>record.id==='preserved-request'),'Accepted request disappeared');
  const acceptedRevision=state.revision;
  window.SunlessBridge.send({action:'ready'});
  response=null;
  submit('must-not-write-'+scenario);
  await until(()=>response?.type==='error',scenario+' replacement permitted native write');
  assert(window.SunlessBridge.lastState.revision===acceptedRevision,'Ready cleared the accepted revision');
  assert(window.SunlessBridge.lastState.tasks.some(record=>record.id==='health-fixture'),'Ready cleared accepted records');
  await until(()=>window.SunlessBridge.health.ledgerStatus==='ready',scenario+' did not recover');
  checks.push(scenario+' rejected; cache retained through ready; writes blocked; recovery accepted');
}
return {ok:true,checks};
