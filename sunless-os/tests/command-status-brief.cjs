// Status brief regression using a loopback-only synthetic fixture.
// SUNLESS_PLAYWRIGHT_PATH=/path/to/playwright node sunless-os/tests/command-status-brief.cjs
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

async function suite(page,width,clipboard){
 await page.addInitScript(clipboard=>{
  window.qaCopies=[];
  if(clipboard==='missing')Object.defineProperty(navigator,'clipboard',{configurable:true,value:undefined});
  else Object.defineProperty(navigator,'clipboard',{configurable:true,value:{async writeText(value){
   qaCopies.push(value);
   if(clipboard==='denied')throw new Error('Fixture clipboard denied');
  }}});
 },clipboard);
 const errors=[];page.on('pageerror',err=>errors.push(err.message));
 const nav=page.locator('#viewCommand'), trigger=page.getByRole('button',{name:'Status brief',exact:true});
 const panel=page.locator('#commandCenter'), dialog=page.getByRole('dialog',{name:'Status brief'});
 const textarea=dialog.getByRole('textbox',{name:'Selectable status brief'});
 const copy=dialog.getByRole('button',{name:'Copy brief'});
 const feedback=dialog.locator('.command-brief-feedback');
 const open=async()=>{await trigger.focus();await page.keyboard.press('Enter');assert.ok(await dialog.isVisible());};
 const close=async()=>{
  await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
  await trigger.evaluate(e=>new Promise(resolve=>requestAnimationFrame(()=>resolve())));
  assert.equal(await trigger.evaluate(e=>e===document.activeElement),true);
  assert.ok(await panel.isVisible(),'Escape closes only the brief');
 };
 await page.route('**/*',r=>r.request().url().startsWith(windowOrigin+'/')?r.continue():r.abort());
 await page.goto(windowOrigin);
 await nav.focus();await page.keyboard.press('Enter');
 await open();
 assert.match(await textarea.inputValue(),/Unavailable.*Counts unavailable/s);
 assert.match(await textarea.inputValue(),/Recently completed: Evidence unavailable/);
 assert.equal(await textarea.evaluate(e=>e.readOnly&&document.activeElement===e),true);
 assert.equal(await copy.isHidden(),clipboard==='missing');
 const frame=await dialog.boundingBox();assert.ok(frame.x>=0&&frame.x+frame.width<=width+1);
 await close();

 await page.evaluate(()=>{
  const at=Date.now(), date=ms=>new Date(at+ms).toISOString();
  const root={id:'private-root',agent:6,depth:0,source:'sunless-runtime',missionId:'private-mission',requestId:'private-request',title:'Private test orchestrator',status:'working',createdAt:date(-120000),updatedAt:date(-100)};
  const child=(id,status,overrides={})=>({...root,id,agent:2,depth:1,parentTaskId:root.id,status,
   title:'Do not include this title',detail:'PRIVATE_PROMPT_AND_RESULT',artifacts:['/private/user/artifact.txt'],...overrides});
  const tasks=[root,child('private-fresh','working'),child('private-claimed','claimed'),child('private-queued','queued'),
   child('private-stale','working',{updatedAt:date(-20*60*1000)}),
   child('private-future','working',{updatedAt:date(30000)}),
   child('private-blocked','blocked'),child('private-failed','failed'),child('private-done','complete'),
   child('private-other','working',{source:'dot'}),child('private-helper','working',{depth:2}),
   child('private-unverified','working',{parentTaskId:'unknown-parent'})];
  const events=[{kind:'complete',taskId:'private-done',at:date(-500),detail:'private raw receipt'},
   {kind:'complete',taskId:'private-done',at:date(-400),detail:'private other receipt'},
   {kind:'complete',taskId:'private-other',at:date(-300)}];
  window.qaSends=[];
  SunlessBridge.send=message=>{qaSends.push(message);return false;};
  SunlessBridge.receive({type:'health',bridgeReady:true,ledgerStatus:'ready'});
  SunlessBridge.receive({type:'state',state:{revision:1,tasks,requests:[],events,missions:[]}});
 });
 const briefBox=await trigger.boundingBox();
 const heading=await page.locator('#commandCenter .command-heading h1').boundingBox();
 const goal=await page.locator('#commandNew').boundingBox();
 const overlaps=(a,b)=>a.x<b.x+b.width&&b.x<a.x+a.width&&a.y<b.y+b.height&&b.y<a.y+a.height;
 assert.ok(briefBox&&heading&&!overlaps(heading,briefBox)&&(!goal||!overlaps(goal,briefBox))&&briefBox.height>=44);
 await page.locator('#workSearch').fill('Do not include');
 await trigger.focus();
 const before=await panel.evaluate(e=>{e.scrollTop=20;return e.scrollTop;});
 await page.keyboard.press('Enter');
 const recent=await textarea.inputValue();
 assert.match(recent,/Recent · Captured/);
 assert.match(recent,/Now: 2 fresh working\/claimed updates; 1 queued/);
 assert.match(recent,/1 blocked; 1 failed; 2 status unconfirmed/);
 assert.match(recent,/1 assignment recorded as complete in the last 15 minutes/);
 assert.match(recent,/do not confirm runtime origin or successful execution/);
 assert.doesNotMatch(recent,/verified completions?|completion receipts?/i);
 assert.doesNotMatch(recent,/private-|PRIVATE_|artifact\.txt|Do not include/);
 if(clipboard!=='missing'){
  await copy.evaluate(e=>e.click());
  assert.deepEqual(await page.evaluate(()=>qaCopies),[],'Scripted clicking never initiates clipboard access');
  await copy.click();
  assert.deepEqual(await page.evaluate(()=>qaCopies),[recent]);
  if(clipboard==='denied'){
   assert.match(await feedback.textContent(),/manual copy/);
   assert.equal(await textarea.evaluate(e=>e.selectionStart===0&&e.selectionEnd===e.value.length),true);
  }else assert.equal(await feedback.textContent(),'Brief copied.');
 }
 await page.evaluate(()=>SunlessBridge.receive({type:'health',bridgeReady:false,ledgerStatus:'error'}));
 assert.match(await textarea.inputValue(),/Saved · Captured.*Now: No live confirmation/s);
 assert.doesNotMatch(await textarea.inputValue(),/fresh working/);
 await close();
 assert.equal(await page.locator('#workSearch').inputValue(),'Do not include');
 assert.ok(Math.abs(await panel.evaluate(e=>e.scrollTop)-before)<2,'Return keeps the previous position');

 await open();
 await page.evaluate(()=>SunlessBridge.receive({type:'approval',approvalId:'fixture-review',kind:'Synthetic action',description:'Fixture only'}));
 assert.ok(await dialog.isHidden(),'A real decision dialog displaces the brief');
 const decision=page.locator('#runtimeApproval');
 assert.ok(await decision.isVisible());
 assert.equal(await page.evaluate(()=>document.activeElement.id),'approvalDecline');
 assert.deepEqual(await page.evaluate(()=>qaSends),[],'The brief never responds to or dismisses the decision');
 await page.evaluate(()=>SunlessBridge.receive({type:'approvalResolved',approvalId:'fixture-review'}));
 assert.ok(await decision.isHidden());
 assert.equal(await trigger.evaluate(e=>e===document.activeElement),true);

 await page.locator('#viewCore').click();
 await page.locator('.sl-core-shadow-btn[data-shadow-slot="2"]').click();
 await page.getByRole('button',{name:'View assigned work'}).click();
 assert.equal(await trigger.isHidden(),true);
 await page.locator('#commandBriefTrigger').evaluate(e=>e.click());
 assert.equal(await dialog.isVisible(),false,'No general account aggregation from the fixed shadow scope');
 assert.deepEqual(await page.evaluate(()=>qaSends),[]);
 assert.deepEqual(errors,[]);
}
let windowOrigin;
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 windowOrigin='http://127.0.0.1:'+server.address().port;
 let browser;
 try{browser=await chromium.launch({headless:true});}
 catch(error){if(!/executable doesn.t exist/i.test(error.message))throw error;browser=await chromium.launch({channel:'chrome',headless:true});}
 try{for(const [width,clipboard] of [[390,'denied'],[1280,'works'],[390,'missing']]){
  const page=await browser.newPage({viewport:{width,height:850},reducedMotion:'reduce'});
  try{
   await suite(page,width,clipboard);
   console.log('PASS',width,clipboard,'operator-only brief, clipped/saved evidence, exact focus and scope exclusion');
  }finally{await page.close();}
 }}finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
