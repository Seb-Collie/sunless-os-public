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
async function setup(p,saved){
 await p.evaluate(saved=>{
  const t=Date.now(), at=i=>new Date(t-500+i).toISOString();
  const root={id:'private-root-fixture',agent:6,depth:0,source:'sunless-runtime',title:'Synthetic umbrella',status:'working',requestId:'private-goal-fixture',missionId:'private-mission-fixture',updatedAt:at(0)};
  const night={...root,id:'private-night-fixture',agent:2,depth:1,parentTaskId:root.id,title:'Exact Nightmare recorded task'};
  const dot={...night,id:'private-dot-fixture',source:'dot',title:'Synthetic generic history'};
  SunlessBridge.receive({type:'runtime',status:'ready'});
  SunlessBridge.receive({type:'health',bridgeReady:true,ledgerStatus:'ready'});
  window.qaSends=[];SunlessBridge.send=m=>{qaSends.push(m);return false;};
  SunlessBridge.receive({type:'state',state:{revision:1,tasks:[root,night,dot],requests:[],missions:[],events:[night,dot].map((task,i)=>({kind:'started',taskId:task.id,at:at(i+1)}))}});
  if(saved)SunlessBridge.receive({type:'health',bridgeReady:false,ledgerStatus:'error'});
 },saved);
}
async function run(p,saved){
 await setup(p,saved);
 const activity=p.locator('#activityPanel'), core=p.locator('#coreLane');
 const section=activity.locator('#coreActivityStream');
 await p.locator('#viewActivity').click();
 await section.locator('summary').press('Enter');
 await section.locator('.cas-source').selectOption('dot');
 await section.locator('.cas-type').selectOption('started');
 await p.locator('#viewCore').click();
 await core.locator('.sl-core-shadow-roster button[data-shadow-slot="2"]').click();
 const history=core.locator('.sl-core-shadow-history-btn');
 await history.focus();await p.keyboard.press('Enter');
 await activity.waitFor({state:'visible'});
 assert.equal(await core.isHidden(),true,'explicit targeted route leaves Core');
 assert.equal(await activity.getAttribute('data-activity-scope'),'shadow');
 assert.equal(await section.locator('.cas-shadow').inputValue(),'2');
 assert.ok(await section.locator('.cas-shadow').isDisabled());
 assert.equal(await section.locator('.cas-source').inputValue(),'sunless');
 assert.match(await section.locator('.cas-scope-note').textContent(),/Nightmare/);
 assert.equal(await section.locator('.cas-row').count(),1);
 assert.equal(await activity.locator('#activityFeed').isVisible(),false);
 if(!saved) await p.evaluate(()=>{
  const s=SunlessBridge.lastState, now=new Date().toISOString();
  const unrelated={id:'private-other-fixture',agent:4,source:'dot',status:'working',title:'Unrelated update must not be announced',updatedAt:now};
  SunlessBridge.receive({type:'state',state:{...s,revision:s.revision+1,tasks:[...s.tasks,unrelated],events:[...s.events,{kind:'started',taskId:unrelated.id,at:now}]}});
 });
 assert.equal(await activity.locator('#activityAnnouncement').textContent(),'','scoped history never announces unrelated generic work');
 assert.equal(await section.locator('.cas-evidence-marker').getAttribute('data-evidence-cue'),null,'scoped historical view does not animate a generic cue');
 if(saved){
  assert.equal(await section.locator('.cas-trace').count(),0,'saved filter cannot open a live Trace');
 }else{
  const trace=section.locator('.cas-trace');
  await trace.focus();await p.keyboard.press('Enter');await p.locator('#commandCenter').waitFor({state:'visible'});
  assert.match(await p.locator('#workDetail h2').textContent(),/Exact Nightmare recorded task/);
  assert.equal(await activity.isHidden(),true);
  await p.locator('#workBackToActivity').click();await activity.waitFor({state:'visible'});
  assert.equal(await activity.getAttribute('data-activity-scope'),'shadow');
  assert.equal(await section.locator('.cas-shadow').inputValue(),'2');
  assert.equal(await trace.evaluate(t=>t===document.activeElement),true);
 }
 await activity.locator('#closeActivity').focus();await p.keyboard.press('Escape');
 await core.waitFor({state:'visible'});
 assert.equal(await activity.isHidden(),true);
 assert.equal(await history.evaluate(h=>h===document.activeElement),true,'same Core shadow history control regains focus');
 assert.equal(await core.locator('.sl-core-shadow-roster button[data-shadow-slot="2"]').getAttribute('aria-pressed'),'true');
 await p.locator('#viewActivity').click();await activity.waitFor({state:'visible'});
 assert.equal(await activity.getAttribute('data-activity-scope'),null);
 assert.equal(await section.locator('.cas-source').inputValue(),'dot');
 assert.equal(await section.locator('.cas-type').inputValue(),'started');
 assert.equal(await section.locator('.cas-shadow').inputValue(),'');
 assert.equal(await section.locator('.cas-shadow').isDisabled(),false);
 assert.equal(await activity.locator('#activityFeed').isVisible(),true);
 assert.deepEqual(await p.evaluate(()=>qaSends),[]);
}
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port, browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  for(const width of [390,1280])for(const saved of [false,true]){
   const p=await browser.newPage({viewport:{width,height:850},reducedMotion:'reduce'});
   try{
    await p.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
    await p.goto(origin);await run(p,saved);
    console.log('PASS',width,saved?'saved':'live');
   }finally{await p.close();}
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
