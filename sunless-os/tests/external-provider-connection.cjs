/* Isolated Chromium receipts through SunlessBridge.receive. No native bridge or dispatch. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'), http=require('node:http'), path=require('node:path');
const {chromium}=require(process.env.SUNLESS_PLAYWRIGHT_PATH||'playwright');
const root=path.resolve(__dirname,'..');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.json':'application/json','.woff2':'font/woff2'};
const server=http.createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://127.0.0.1');
  const file=await fs.realpath(path.resolve(root,'.'+(url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname))));
  const type=mime[path.extname(file)];
  assert.ok(['GET','HEAD'].includes(req.method)&&type&&file.startsWith(root+path.sep)&&
    !file.slice(root.length).split('/').some(s=>s.startsWith('.')||s==='bridge'||s==='native'));
  res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'});
  res.end(req.method==='HEAD'?undefined:await fs.readFile(file));
 }catch{res.writeHead(404);res.end();}
});
const section=p=>p.locator('#externalActivitySection');
const status=p=>section(p).getAttribute('data-observation-status');
const sdk=p=>section(p).locator('.external-activity-item[data-presentation="live"]');
const observedInCore=p=>p.evaluate(()=>SunlessCoreEvents.current.agents.find(agent=>agent.key==='grok-build')?.state==='observed');
const health=(p,ready=true)=>p.evaluate(ready=>SunlessBridge.receive({
 type:'health',bridgeReady:ready,ledgerStatus:ready?'ready':'error',
}),ready);
async function at(p,options={}) {
 return p.evaluate(({offset=0,kind='rows',beat,remember=false,useRemembered=false,reReadRemembered=false,run='fixture-sdk-private'})=>{
  if(useRemembered){SunlessBridge.receive(window.fixtureReceipt);return;}
  const now=Date.now(),t=n=>new Date(n).toISOString();
  if(reReadRemembered){SunlessBridge.receive({...window.fixtureReceipt,readAt:t(now)});return;}
  const sdk={source:'sdk',taskId:run,label:'Synthetic SDK work',
   state:'running',observedAt:t(now-5_000),heartbeatAt:beat||t(now-100)};
  const bot={source:'grok-bot',taskId:'fixture-bot-private',label:'Synthetic Bot report',
   state:'running',observedAt:t(now-10_000)};
  const terminal={...sdk,taskId:'fixture-terminal-private',label:'Synthetic finished work',
   state:'completed',heartbeatAt:null};
  const items=kind==='empty'||kind==='missing'?[]:kind==='conflicting'
   ?[sdk,{...sdk,state:'failed'},bot]
   :kind==='same-terminal'?[{...sdk,state:'completed',observedAt:t(now-20),heartbeatAt:null},bot]:[sdk,bot,terminal];
  const msg={type:'externalActivity',connected:kind!=='missing',items,readAt:t(now+offset)};
  if(remember) window.fixtureReceipt=msg;
  SunlessBridge.receive(msg);
  return {at:msg.readAt,beat:sdk.heartbeatAt};
 },options);
}

async function setup(p) {
 await p.evaluate(()=>{
  if(window.webkit?.messageHandlers?.sunless)throw Error('Expected isolated browser');
  window.outgoing=[];
  SunlessBridge.send=message=>{outgoing.push(message?.action||'unknown');return false;};
 });
 await p.locator('#viewCommand').click();
 await section(p).waitFor();
 assert.equal(await status(p),'unavailable');
}
async function evidence(p) {
 await setup(p);
 await health(p);
 const first=await at(p,{remember:true});
 assert.equal(await status(p),'fresh');
 assert.equal(await sdk(p).count(),1);
 assert.equal(await observedInCore(p),true);
 assert.match(await section(p).textContent(),/Grok Bot entries are local reports, not live telemetry/i);
 assert.doesNotMatch(await section(p).innerHTML(),/fixture-(?:sdk|bot|terminal)-private/);
 const liveSection=await section(p).locator('.external-activity-list').elementHandle();

 // Same receipt replay and older negative/future positive envelopes are inert.
 await at(p,{useRemembered:true}); await at(p,{offset:-500,kind:'missing'});await at(p,{offset:100_000,kind:'empty'});
 assert.equal(await status(p),'fresh');
 assert.ok(await liveSection.evaluate(node=>node===document.querySelector('.external-activity-list')));

 // Keep the native bridge current, but deliver no more sidecar reads.
 for(let i=0;i<4;i++){await p.clock.fastForward(7_000);await health(p);}
 assert.equal(await status(p),'fresh');
 await p.clock.fastForward(3_000);await health(p);
 assert.equal(await status(p),'delayed');
 assert.equal(await sdk(p).count(),0);
 assert.equal(await observedInCore(p),false);
 assert.equal(await section(p).locator('.external-activity-summary').count(),0);
 assert.match(await section(p).textContent(),/Synthetic finished work/);
 assert.match(await section(p).textContent(),/Synthetic Bot report/);
 await at(p,{useRemembered:true});
 assert.equal(await status(p),'delayed');

 // A newer read can restore its own channel, not a pre-expiry heartbeat.
 await p.clock.fastForward(100);
 await at(p,{beat:first.beat});
 assert.equal(await status(p),'fresh');
 assert.equal(await sdk(p).count(),0);
 assert.equal(await observedInCore(p),false);
 await p.clock.fastForward(150);
 const renewed=await at(p);
 assert.equal(await sdk(p).count(),1);
 assert.equal(await observedInCore(p),true);

 // Changed/failed read goes down immediately and preserves readable history.
 await p.clock.fastForward(150);await at(p,{kind:'missing'});
 assert.equal(await status(p),'unavailable');
 assert.match(await section(p).textContent(),/Synthetic finished work/);
 await health(p);
 assert.equal(await status(p),'unavailable');
 await p.clock.fastForward(100);await at(p,{beat:renewed.beat});
 assert.equal(await status(p),'fresh');
 assert.equal(await sdk(p).count(),0);

 // A fresh empty read and identical later successful read are not provider idle.
 await p.clock.fastForward(100);await at(p,{kind:'empty'});
 assert.equal(await status(p),'fresh');
 assert.match(await section(p).textContent(),/No observations in the latest read. Provider status is not confirmed/);
 const emptyList=await section(p).locator('.external-activity-list').elementHandle();
 for(let i=0;i<2;i++){await p.clock.fastForward(6_000);await health(p);}
 const empty=await at(p,{kind:'empty'});
 assert.equal(await status(p),'fresh');
 assert.equal(await section(p).locator('.external-observation-time time').getAttribute('datetime'),empty.at);
 assert.equal(await section(p).locator('.external-observation-time time').evaluate(time=>!!time.closest('[role="status"],[aria-live]')),false);
 assert.ok(await emptyList.evaluate(node=>node===document.querySelector('.external-activity-list')));

 await p.clock.fastForward(100);await at(p,{kind:'conflicting'});
 assert.equal(await status(p),'fresh');
 assert.equal(await sdk(p).count(),0,'conflicting rows for the same identity cannot show live');
 assert.deepEqual(await p.evaluate(()=>outgoing),[]);
}
async function independentBridge(p) {
 await setup(p);
 await health(p);const original=await at(p,{remember:true});
 const receipt=await p.evaluate(()=>SunlessBridge.health.lastReceiptAt);
 await p.clock.fastForward(5_000);
 await at(p,{beat:original.beat});
 assert.equal(await status(p),'fresh');
 assert.equal(await p.evaluate(()=>SunlessBridge.health.lastReceiptAt),receipt,'sidecar receipt cannot renew ledger');
 await p.clock.fastForward(5_000);
 assert.equal(await status(p),'unavailable');
 assert.equal(await observedInCore(p),false);
 await health(p);
 assert.equal(await status(p),'delayed');
 await at(p,{useRemembered:true});
 assert.equal(await status(p),'delayed');
 // A later arriving message stamped before recovery cannot re-open the feed.
 await at(p,{offset:-1_000});
 assert.equal(await status(p),'delayed');
 await p.clock.fastForward(150);
 await at(p,{beat:original.beat});
 assert.equal(await status(p),'fresh');
 assert.equal(await sdk(p).count(),0);
 await p.clock.fastForward(150);
 await at(p);
 assert.equal(await sdk(p).count(),1);
 assert.equal(await observedInCore(p),true);
 assert.deepEqual(await p.evaluate(()=>outgoing),[]);
}
async function individualHeartbeatDeadline(p) {
 await setup(p);
 await health(p);
 const original=await at(p);
 assert.equal(await sdk(p).count(),1);
 for(let i=0;i<6;i++){
  await p.clock.fastForward(7_000);await health(p);
  if(i%2===1)await at(p,{beat:original.beat});
 }
 assert.equal(await status(p),'fresh');
 assert.equal(await sdk(p).count(),1);
 await p.clock.fastForward(4_000);await health(p);await at(p,{beat:original.beat});
 assert.equal(await status(p),'fresh','fresh file reads do not expire solely because a provider is quiet');
 assert.equal(await sdk(p).count(),0,'fresh read does not extend the 45s heartbeat deadline');
 assert.equal(await observedInCore(p),false);
 assert.deepEqual(await p.evaluate(()=>outgoing),[]);
}
async function rolledBackObservations(p) {
 await setup(p);await health(p);
 await at(p,{remember:true});
 assert.equal(await sdk(p).count(),1);
 await p.clock.fastForward(500);await at(p,{kind:'same-terminal'});
 assert.equal(await sdk(p).count(),0);
 assert.equal(await section(p).locator('[data-presentation="terminal"]').count(),1);
 await p.clock.fastForward(500);await at(p,{reReadRemembered:true});
 assert.equal(await status(p),'fresh','a fresh read is distinct from replayed SDK evidence');
 assert.equal(await sdk(p).count(),0,'terminal run cannot be revived by rollback');
 assert.equal(await section(p).locator('[data-presentation="terminal"]').count(),2,
   'last trusted terminal result plus a separate recorded fixture survive rollback');

 const second='fixture-sdk-distinct-private';
 await p.clock.fastForward(500);await at(p,{run:second,remember:true});
 assert.equal(await sdk(p).count(),1,'a different real run can have live evidence');
 await p.clock.fastForward(500);await at(p,{kind:'empty'});
 assert.equal(await sdk(p).count(),0);
 await p.clock.fastForward(500);await at(p,{reReadRemembered:true});
 assert.equal(await status(p),'fresh');
 assert.equal(await sdk(p).count(),0,'read-only rollback cannot revive a disappeared heartbeat');
 assert.equal(await observedInCore(p),false);
 await p.clock.fastForward(500);await at(p,{run:second});
 assert.equal(await sdk(p).count(),1,'an advancing heartbeat for the second run is accepted');
 assert.equal(await observedInCore(p),true);
 assert.deepEqual(await p.evaluate(()=>outgoing),[]);
}
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  for(const width of [390,1280])for(const [name,suite] of [['observations',evidence],['independent-bridge',independentBridge],['heartbeat-deadline',individualHeartbeatDeadline],['rollback',rolledBackObservations]]){
   const p=await browser.newPage({viewport:{width,height:850},reducedMotion:'reduce'});
   try{
    const errors=[];p.on('pageerror',error=>errors.push(error.message));
    await p.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
    await p.clock.install({time:new Date('2026-01-01T00:00:00.000Z')});
    await p.goto(origin);
    await suite(p);
    assert.deepEqual(errors,[]);
    console.log('PASS',width,name);
   }finally{await p.close();}
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
