// Core-to-Command regression using a loopback-only synthetic fixture.
// SUNLESS_PLAYWRIGHT_PATH=/path/to/playwright node sunless-os/tests/core-shadow-assigned-work.cjs
const {chromium}=require(process.env.SUNLESS_PLAYWRIGHT_PATH||'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const http=require('node:http');
const path=require('node:path');
const root=require('node:fs').realpathSync(path.resolve(__dirname,'..'));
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
async function setup(p){
 await p.evaluate(()=>{
  const at=new Date().toISOString();
  const p={id:'owner-fixture-parent',source:'sunless-runtime',agent:6,depth:0,status:'working',missionId:'owner-fixture-m',requestId:'owner-fixture-g',title:'Fixture orchestrator',updatedAt:at};
  const n={...p,id:'owner-fixture-night',agent:2,depth:1,parentTaskId:p.id,title:'Scoped Nightmare task',
   artifacts:['/tmp/sunless-fixture/output.txt'],
   resultCapture:{text:'[Fixture external reference](https://example.invalid/sunless) and [Fixture local document](/tmp/sunless-fixture/sample.md).',receivedAt:at}};
  const d={...n,id:'owner-fixture-dot',source:'dot',title:'Scoped Dot evidence'};
  const bad={...n,id:'owner-fixture-bad',missionId:'different',title:'Scoped not same mission'};
  const s={...n,id:'owner-fixture-saint',agent:0,title:'Scoped Saint task',status:'complete'};
  window.qaTasks=[p,n,d,bad,s];
  window.qaSends=[];SunlessBridge.send=m=>{qaSends.push(m);return false;};
  SunlessBridge.receive({type:'health',bridgeReady:true,ledgerStatus:'ready'});
  SunlessBridge.receive({type:'state',state:{revision:1,tasks:[p,n,d,bad,s],requests:[],missions:[],events:[]}});
 });
 await p.locator('#viewCommand').click();
 await p.evaluate(()=>SunlessExternalActivity.updateSnapshot({connected:false,items:[],readAt:new Date().toISOString()}));
}

async function suite(p,width){
 await setup(p);
 const search=p.locator('#workSearch'), owner=p.locator('#workShadow'), rows=p.locator('#workList .work-row');
 const command=p.locator('#commandCenter'), core=p.locator('#coreLane');
 const external=command.locator('[data-command-external-slot]');
 await external.waitFor({state:'visible'});
 await search.fill('Scoped Nightmare');
 await rows.getByText('Scoped Nightmare task').click();
 const generalReferences=await p.evaluate(()=>{
  const detail=document.querySelector('#workDetail');
  window.qaGeneralControls=[...detail.querySelectorAll('[data-output],.result-markdown a')];
  qaGeneralControls.forEach(control=>control.click());
  return qaSends.splice(0).map(message=>message.action).sort();
 });
 assert.deepEqual(generalReferences,['openArtifact','openArtifact','openResultLink']);
 await search.fill('Scoped Saint'); await owner.selectOption('0');
 await p.locator('#workKind').selectOption('task');
 await p.locator('[data-bucket="finished"]').click();assert.equal(await rows.count(),1);
 await rows.first().click(); assert.match(await p.locator('#workDetail h2').textContent(),/Saint task/);
 await p.locator('#connectionDetails').evaluate(e=>e.open=true);
 const reading=await command.evaluate(e=>{e.scrollTop=200;return e.scrollTop;});
 await p.locator('#viewCore').click();await core.waitFor({state:'visible'});
 const roster=core.locator('.sl-core-shadow-btn[data-shadow-slot="2"]');
 await roster.focus();await p.keyboard.press('Enter');
 const cta=core.getByRole('button',{name:'View assigned work'});
 await cta.focus();await p.keyboard.press('Enter');
 await core.waitFor({state:'hidden'});
 assert.match(await p.locator('#workShadowScopeTitle').textContent(),/Assigned work.*Nightmare/);
 assert.equal(await owner.inputValue(),'2');
 assert.equal(await search.inputValue(),'');
 assert.ok(await owner.isHidden());assert.ok(await p.locator('#commandNew').isHidden());
 assert.ok(await external.isHidden(),'Unrelated provider activity must stay out of scope');
 assert.equal(await p.evaluate(()=>document.activeElement.id),'workShadowScopeTitle');
 assert.equal(await rows.count(),1);assert.match(await rows.innerText(),/Scoped Nightmare task/);
 await rows.first().focus();
 await p.evaluate(()=>{
  const bridge=SunlessBridge, published=bridge.lastState;
  bridge.lastState={...published,tasks:published.tasks.map(task=>task.id==='owner-fixture-night'?{...task,parentTaskId:'missing-unpublished-parent'}:task)};
 });
 await p.keyboard.press('Enter');
 assert.equal(await rows.count(),0,'An old row cannot open after the raw owner witness changes');
 assert.doesNotMatch(await p.locator('#workDetail').textContent(),/Scoped Nightmare task/);
 assert.equal(await p.evaluate(()=>document.activeElement.id),'workShadowScopeTitle');
 await p.evaluate(()=>SunlessBridge.receive({type:'state',state:{revision:2,tasks:qaTasks,requests:[],missions:[],events:[]}}));
 assert.equal(await rows.count(),1);
 await rows.first().click(); assert.match(await p.locator('#workDetail h2').textContent(),/Nightmare task/);
 const scopedDetail=p.locator('#workDetail');
 assert.match(await scopedDetail.textContent(),/Fixture external reference.*Fixture local document/s);
 assert.match(await scopedDetail.textContent(),/output\.txt/);
 assert.equal(await scopedDetail.locator('[data-linked], [data-parent], .goal-actions, a, [data-output]').count(),0);
 assert.deepEqual(await p.evaluate(()=>{
  const stale=qaGeneralControls.every(control=>!control.isConnected);
  qaGeneralControls.forEach(control=>control.click());
  window.dispatchEvent(new CustomEvent('sunless:request-result',{detail:{type:'submitted'}}));
  window.dispatchEvent(new CustomEvent('sunless:runtime-result',{detail:{requestId:'other',detail:'Other workflow finished.'}}));
  return [stale,qaSends,document.querySelector('#commandNotice').textContent];
 }),[true,[],'']);
 await p.evaluate(()=>{
  document.querySelector('#workShadow').value='0';document.querySelector('#workShadow').dispatchEvent(new Event('change'));
  document.querySelector('#commandNew').click();
 });
 assert.equal(await owner.inputValue(),'2');assert.equal(await rows.count(),1);
 await p.evaluate(()=>SunlessBridge.receive({type:'health',bridgeReady:false,ledgerStatus:'error'}));
 assert.match(await p.locator('#workShadowScopeNote').textContent(),/Saved assignments.*Read-only.*not live/);
 assert.match(await p.locator('#workList').textContent(),/Recorded:/);
 assert.match(await p.locator('#workDetail > .work-status').textContent(),/Recorded:/);
 await p.evaluate(()=>{
  window.qaStaleRow=document.querySelector('#workList .work-row');
  SunlessBridge.receive({type:'state',state:{revision:3,tasks:qaTasks.map(x=>x.id==='owner-fixture-night'?{...x,missionId:'switched-mission'}:x),requests:[],missions:[],events:[]}});
  qaStaleRow.click();
 });
 assert.equal(await rows.count(),0);
 assert.doesNotMatch(await p.locator('#workDetail').innerText(),/Scoped Nightmare task/);
 assert.equal(await p.evaluate(()=>document.activeElement.id),'workShadowScopeTitle','Revocation must not restore focus to the removed detail');
 await search.focus();await p.keyboard.press('Escape');
 assert.ok(await command.isHidden());assert.ok(await core.isVisible());
 assert.equal(await roster.getAttribute('aria-pressed'),'true');
 assert.equal(await cta.evaluate(e=>document.activeElement===e),true);
 await p.locator('#viewCommand').click();
 assert.equal(await owner.inputValue(),'0');
 assert.equal(await search.inputValue(),'Scoped Saint');
 assert.ok(await external.isVisible(),'Normal Command still has provider activity');
 assert.deepEqual(await p.evaluate(()=>{qaGeneralControls.forEach(control=>control.click());return qaSends;}),[],
  'Detached controls also stay inert after leaving the scoped view');
 assert.equal(await p.locator('#workKind').inputValue(),'task');
 assert.equal(await p.locator('[data-bucket="finished"]').getAttribute('aria-pressed'),'true');
 assert.equal(await p.locator('#connectionDetails').evaluate(e=>e.open),true);
 assert.match(await p.locator('#workDetail h2').textContent(),/Saint task/);
 if(width===390)assert.ok(Math.abs(await command.evaluate(e=>e.scrollTop)-reading)<4,`General scroll stays near ${reading}`);
 await p.locator('#viewCore').click(); await cta.focus(); await p.keyboard.press('Enter');
 assert.ok(await command.isVisible(),'saved Core CTA enters recorded work');
 await p.locator('#workBackToCore').click();assert.ok(await core.isVisible());
 assert.equal(await cta.evaluate(e=>document.activeElement===e),true);
 assert.deepEqual(await p.evaluate(()=>{
  qaGeneralControls.forEach(control=>control.click());
  return [qaSends,SunlessCommand.openLocalShadowWork(8,()=>true),SunlessCommand.openLocalShadowWork('2',()=>true)];
 }),[[],false,false]);
}
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 // Use Playwright's Chromium if present; release fixtures can use installed Chrome.
 let browser;
 try{browser=await chromium.launch({headless:true});}
 catch(error){
  if(!/executable doesn.t exist/i.test(error.message))throw error;
  browser=await chromium.launch({channel:'chrome',headless:true});
 }
 try{for(const width of [390,1280]){
  const p=await browser.newPage({viewport:{width,height:850},reducedMotion:'reduce'});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  try{await p.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());await p.goto(origin);await suite(p,width);assert.deepEqual(errors,[]);console.log('PASS',width,'Core CTA; exact roster; read-only references; raw/published revocation; saved; Escape/Back; general checkpoint');}
  finally{await p.close();}
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
