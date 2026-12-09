// Actual Chromium frames using a local, read-only synthetic preview.
const {chromium}=require(process.env.SUNLESS_PLAYWRIGHT_PATH||'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const http=require('node:http');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.json':'application/json','.woff2':'font/woff2'};
const server=http.createServer(async(req,res)=>{
 try{
  assert.ok(req.method==='GET'||req.method==='HEAD');
  const url=new URL(req.url,'http://127.0.0.1');
  const target=await fs.realpath(path.resolve(root,'.'+(url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname))));
  assert.ok(target.startsWith(root+path.sep)&&!target.slice(root.length).split('/').some(s=>s.startsWith('.')||s==='bridge'||s==='native'));
  const type=mime[path.extname(target)];assert.ok(type);
  res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'});res.end(await fs.readFile(target));
 }catch{res.writeHead(404);res.end();}
});
const slots=p=>p.locator('.cas-shadow');
const stream=p=>p.locator('#coreActivityStream');
const rows=p=>stream(p).locator('.cas-row');
async function setup(p){
 await p.evaluate(()=>{
  const now=Date.now(),at=i=>new Date(now-1000+i).toISOString();
  const root={id:'fixture-root-private',agent:6,depth:0,source:'sunless-runtime',title:'Synthetic root',status:'working',requestId:'fixture-request-private',missionId:'fixture-mission-private',updatedAt:at(0)};
  const child=(id,agent,title)=>({...root,id,agent,depth:1,parentTaskId:root.id,title});
  const night=child('fixture-night-private',2,'Exact Nightmare work');
  const saint=child('fixture-saint-private',0,'Exact Saint work');
  const mismatch={...child('fixture-wrong-private',2,'Unrelated task'),missionId:'wrong-fixture-mission'};
  const external={...child('fixture-external-private',2,'Unverified external report'),source:'dot'};
  const events=[night, saint, mismatch, external].map((task,i)=>({kind:'started',taskId:task.id,at:at(i+1),detail:'Synthetic raw fixture text'}));
  SunlessBridge.receive({type:'health',bridgeReady:true,ledgerStatus:'ready'});
  window.qaSends=[];SunlessBridge.send=payload=>{qaSends.push(payload);return false;};
  SunlessBridge.receive({type:'state',state:{revision:1,tasks:[root,night,saint,mismatch,external],requests:[],missions:[],events}});
 });
 await p.locator('#viewActivity').click();await stream(p).locator('summary').press('Enter');
 assert.deepEqual(await slots(p).locator('option').evaluateAll(opts=>opts.map(o=>o.value)),['','0','1','2','3','4','5']);
 assert.equal(await rows(p).count(),4);
 await slots(p).selectOption('2');
 assert.equal(await rows(p).count(),1,'wrong lineage and external task cannot be attributed to Nightmare');
 assert.match(await rows(p).first().innerText(),/Nightmare/);
 await stream(p).locator('.cas-type').selectOption('failed');
 assert.match(await stream(p).locator('.cas-list').innerText(),/No matching/i);
 await stream(p).locator('.cas-type').selectOption('started');
 assert.equal(await rows(p).count(),1);
}
async function suite(p,mode){
 await setup(p);
 const trace=rows(p).locator('.cas-trace');
 assert.match(await trace.getAttribute('aria-label'),/Nightmare/);
 if(mode==='changed'||mode==='replaced'){
  await p.evaluate(mode=>{
   const state=SunlessBridge.lastState;
   const child=state.tasks.find(t=>t.id==='fixture-night-private');
   if(mode==='changed')child.missionId='fixture-replaced';
   else {
    const root=state.tasks.find(t=>t.id==='fixture-root-private');
    Object.assign(root,{id:'replacement-root',missionId:'replacement-mission',requestId:'replacement-request'});
    Object.assign(child,{parentTaskId:root.id,missionId:root.missionId,requestId:root.requestId});
   }
  },mode);
  await trace.click();
  assert.equal(await p.locator('#commandCenter').isHidden(),true,'old named Trace cannot open changed lineage, including a valid same-slot replacement');
  if(mode==='changed')assert.equal(await trace.count(),0);
 }else if(mode==='saved'){
  await p.evaluate(()=>SunlessBridge.receive({type:'health',bridgeReady:false,ledgerStatus:'error'}));
  assert.equal(await rows(p).count(),1,'saved recorded attribution remains');
  assert.match(await rows(p).innerText(),/Nightmare/);
  assert.equal(await trace.count(),0,'no saved Trace');
 }else{
  await trace.focus();const key=await trace.getAttribute('data-event-key');
  await p.keyboard.press('Enter');await p.locator('#commandCenter').waitFor({state:'visible'});
  assert.match(await p.locator('#workDetail h2').textContent(),/Exact Nightmare work/);
  await p.locator('#workBackToActivity').click();
  await p.waitForFunction(key=>document.activeElement?.dataset?.eventKey===key,key);
  assert.equal(await slots(p).inputValue(),'2');
  assert.equal(await stream(p).locator('.cas-type').inputValue(),'started');
  await stream(p).locator('.cas-source').selectOption('dot');
  assert.match(await stream(p).locator('.cas-list').innerText(),/No matching/i,'source and shadow filters intersect');
 }
 assert.doesNotMatch(await stream(p).innerHTML(),/fixture-(?:root|night|wrong|external|request|mission)-private/);
 assert.deepEqual(await p.evaluate(()=>qaSends),[]);
}
(async()=>{await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port, browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  for(const width of [390,1280])for(const mode of ['returned','changed','replaced','saved']){
   const p=await browser.newPage({viewport:{width,height:850},reducedMotion:'reduce'});
   try{await p.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
    await p.goto(origin); await suite(p,mode); console.log('PASS',width,mode);
   }finally{await p.close();}
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
