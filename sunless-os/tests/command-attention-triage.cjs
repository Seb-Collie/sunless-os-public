// Command ledger triage regression using a loopback-only synthetic fixture.
// SUNLESS_PLAYWRIGHT_PATH=/path/to/playwright node sunless-os/tests/command-attention-triage.cjs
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
  const at=Date.now(), fresh=new Date(at).toISOString(), stale=new Date(at-16*60*1000).toISOString();
  const parent={id:'triage-root',source:'sunless-runtime',agent:6,depth:0,status:'working',missionId:'triage-mission',requestId:'triage-request',title:'Fixture orchestrator',updatedAt:fresh};
  const child=(id,status,title,updatedAt=fresh,extra={})=>({...parent,id,agent:2,depth:1,parentTaskId:parent.id,status,title,updatedAt,...extra});
  const items=[
   parent,
   child('triage-blocked','blocked','Nightmare project · blocked',stale),
   child('triage-failed','failed','Nightmare project · failed',stale),
   child('triage-aging','working','Nightmare project · missing recent update',stale),
   child('triage-missing','claimed','Nightmare project · missing timestamp',''),
   child('triage-fresh','working','Nightmare project · healthy'),
   child('triage-cancelled','cancelled','Nightmare project · cancelled',stale),
   child('triage-other','blocked','Saint project · blocked',fresh,{agent:0}),
   child('triage-dot','blocked','Nightmare project · Dot evidence',fresh,{source:'dot'})
  ];
  const requests=[{id:'triage-goal',goal:'Synthetic failed goal',status:'failed',createdAt:stale}];
  let revision=0;
  window.qaTriageSends=[];SunlessBridge.send=value=>{qaTriageSends.push(value);return false;};
  window.qaTriagePublish=(recovered=false)=>{
   const tasks=items.map(row=>recovered&&row.id==='triage-aging'?{...row,updatedAt:new Date().toISOString()}:row);
   SunlessBridge.receive({type:'state',state:{revision:++revision,tasks,requests,missions:[],events:[]}});
  };
  SunlessBridge.receive({type:'runtime',status:'ready'});
  SunlessBridge.receive({type:'health',bridgeReady:true,ledgerStatus:'ready'});
  qaTriagePublish();
 });
}
async function suite(p,width){
 await setup(p);
 const nav=p.locator('#viewCommand'), command=p.locator('#commandCenter'), triage=p.locator('#workTriage'), rows=p.locator('#workList .work-row');
 const status=p.locator('[data-bucket="attention"]'), all=p.locator('#workReason-all'), blocked=p.locator('#workReason-blocked');
 const failed=p.locator('#workReason-failed'), unconfirmed=p.locator('#workReason-unconfirmed');
 const kind=p.locator('#workKind'), owner=p.locator('#workShadow'), search=p.locator('#workSearch');
 const ids=()=>rows.evaluateAll(elements=>elements.map(e=>e.dataset.id).sort());
 const counts=()=>triage.locator('button span').allTextContents().then(values=>values.map(Number));
 await nav.focus();await p.keyboard.press('Enter');
 assert.equal(await triage.isHidden(),true);
 await status.focus();await p.keyboard.press('Enter');await triage.waitFor({state:'visible'});
 assert.deepEqual(await counts(),[7,3,2,2]);
 assert.equal(await all.getAttribute('aria-pressed'),'true');
 assert.equal(await rows.count(),7);
 await blocked.focus();await p.keyboard.press('Enter');
 assert.deepEqual(await ids(),['triage-blocked','triage-dot','triage-other']);
 assert.deepEqual(await counts(),[7,3,2,2],'facet counts never narrow to the selected reason');
 assert.equal(await blocked.evaluate(e=>e===document.activeElement),true);
 await kind.selectOption('goal');
 assert.deepEqual(await counts(),[1,0,1,0]);assert.equal(await rows.count(),0);
 assert.match(await p.locator('#workList').textContent(),/No matching work for this attention reason/i);
 await failed.click();
 assert.deepEqual(await ids(),['triage-goal']);
 await kind.selectOption('task');await owner.selectOption('2');await search.fill('Nightmare project');
 assert.deepEqual(await counts(),[4,1,1,2]);
 assert.deepEqual(await ids(),['triage-failed']);
 await unconfirmed.focus();await p.keyboard.press('Enter');
 assert.deepEqual(await ids(),['triage-aging','triage-missing']);
 assert.match(await p.locator('#workTriageHint').textContent(),/does not mean work stopped/i);
 const bounds=await unconfirmed.boundingBox();assert.ok(bounds.x>=0&&bounds.x+bounds.width<=width+1&&bounds.height>=44);
 assert.equal(await command.evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
 await rows.filter({hasText:'missing recent update'}).click();
 const detail=p.locator('#workDetail'), parent=detail.getByRole('button',{name:/Fixture orchestrator/});
 await parent.focus();
 const anchor=await parent.evaluate(e=>e.getBoundingClientRect().top-e.closest('#commandCenter').getBoundingClientRect().top);
 await p.keyboard.press('Enter');
 assert.match(await detail.locator('h2').textContent(),/Fixture orchestrator/);
 await p.locator('#workBack').click();
 assert.equal(await unconfirmed.getAttribute('aria-pressed'),'true');
 assert.equal(await search.inputValue(),'Nightmare project'); assert.equal(await owner.inputValue(),'2');assert.equal(await kind.inputValue(),'task');
 assert.equal(await parent.evaluate(e=>e===document.activeElement),true);
 const returnedAnchor=await parent.evaluate(e=>e.getBoundingClientRect().top-e.closest('#commandCenter').getBoundingClientRect().top);
 assert.ok(Math.abs(anchor-returnedAnchor)<3,`Reading anchor changed: ${anchor} to ${returnedAnchor}`);
 await parent.focus();
 // A legitimate Core attention action opens all reasons, while its Back restores
 // the exact prior filtered view. No dependency on the app remembering a live task.
 await p.locator('#viewCore').click();
 await p.locator('.sl-core-attention-btn').click();
 assert.equal(await all.getAttribute('aria-pressed'),'true');
 assert.deepEqual(await counts(),[7,3,2,2]);
 await p.locator('#workBack').click();
 assert.equal(await unconfirmed.getAttribute('aria-pressed'),'true');
 assert.deepEqual(await counts(),[4,1,1,2]);
 assert.equal(await owner.inputValue(),'2');
 await rows.filter({hasText:'missing recent update'}).focus();
 await p.evaluate(()=>qaTriagePublish(true));
 assert.deepEqual(await ids(),['triage-missing']);
 assert.equal(await unconfirmed.evaluate(e=>e===document.activeElement),true,'Reason control is safe focus when the old row stops needing attention');
 assert.deepEqual(await counts(),[3,1,1,1]);
 await p.evaluate(()=>SunlessBridge.receive({type:'health',bridgeReady:false,ledgerStatus:'error'}));
 assert.deepEqual(await counts(),[3,1,1,1],'disconnect does not turn a fresh record into a triage reason');
 assert.match(await p.locator('#workTriageHint').textContent(),/recorded, not live/i);
 assert.match(await p.locator('#workCount').textContent(),/1 recorded item/i);
 assert.match(await p.locator('#workList .work-status').textContent(),/Recorded: Status unconfirmed/);
 await owner.selectOption('');await search.fill('');await kind.selectOption('goal');await failed.click();await rows.first().click();
 assert.match(await detail.locator('.work-status').textContent(),/Recorded: Failed/);
 assert.equal(await detail.locator('#retryGoal').isDisabled(),true);
 assert.equal(await command.evaluate(e=>e.getAnimations({subtree:true}).some(a=>a.id.startsWith('sunless-command'))),false);
 assert.deepEqual(await p.evaluate(()=>qaTriageSends),[]);
}
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 let browser;
 try{browser=await chromium.launch({headless:true});}
 catch(error){if(!/executable doesn.t exist/i.test(error.message))throw error;browser=await chromium.launch({channel:'chrome',headless:true});}
 try{for(const width of [390,1280]){
  const p=await browser.newPage({viewport:{width,height:850},reducedMotion:'reduce'});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  try{
   await p.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
   await p.goto(origin);await suite(p,width);assert.deepEqual(errors,[]);
   console.log('PASS',width,'reason counts and composition, Core and record Back, status changes, saved without native sends');
  }finally{await p.close();}
 }}finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
