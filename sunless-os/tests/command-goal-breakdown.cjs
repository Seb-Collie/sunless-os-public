// Command goal breakdown regression using a loopback-only synthetic fixture.
// SUNLESS_PLAYWRIGHT_PATH=/path/to/playwright node sunless-os/tests/command-goal-breakdown.cjs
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


async function suite(page,origin,width){
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
 await page.goto(origin);
 await page.evaluate(()=>{
  const now=Date.now(), at=delta=>new Date(now+delta).toISOString(), runtime='sunless-runtime';
  const build=(tag,goal,withChildren,malformed=false)=>{
   const mid='secret-mission-'+tag,rid='fixture-goal-'+tag,rootId='secret-orchestrator-'+tag;
   const root={id:rootId,source:runtime,taskIds:[],missionId:mid,requestId:rid,agent:6,depth:0,
    title:'Orchestrator',status:'working',createdAt:at(-2000000),updatedAt:at(-1000)};
   const child=(id,title,status,extra={})=>({...root,id:'secret-'+id,agent:2,depth:1,source:runtime,
    parentTaskId:rootId,createdAt:at(-1900000),updatedAt:at(-1000),title,status,detail:'SECRET_RAW_DETAIL',
    artifacts:['/private/paths/private.raw'],...extra});
   const children=withChildren?[
    child('queued','Workspace queued','queued'),
    child('fresh','Workspace fresh','working'),
    child('failed','Workspace failed','failed'),
    child('blocked','Workspace blocked','blocked'),
    child('stale','Workspace stale','working',{updatedAt:at(-workMinute())}),
    child('done','Workspace complete','complete'),
    child('helper','Forbidden helper','working',{agent:2,depth:2,parentTaskId:'secret-queued'}),
    child('wrong','Forbidden wrong lineage','working',{requestId:'other-workspace'}),
    child('foreign','Forbidden foreign assignment','working',{source:'dot'}),
    child('outside','Forbidden one-sided link','queued'),
   ]:[];
   function workMinute(){return 17*60*1000;}
   const taskIds=[rootId,...children.map(row=>row.id)];
   const request={id:rid,goal,source:runtime,owner:runtime,status:'working',createdAt:at(-2100000),
    taskIds:taskIds.filter(id=>id!=='secret-outside'),missionIds:[mid],history:malformed?[]:[
     {action:'runtime-claimed',status:'working',owner:runtime,at:at(-1999999),missionIds:[mid],taskIds:[rootId]}]};
   const mission={id:mid,source:runtime,requestId:rid,createdAt:at(-2000010),taskIds};
   const events=withChildren?[{taskId:'secret-failed',kind:'failed',at:at(-500),detail:'SECRET_RAW_EVENT',
    assignmentTrail:{version:1,source:runtime,slot:2,stage:'failed',recordedAt:at(-500),
     taskId:'secret-failed',parentTaskId:rootId,missionId:mid,requestId:rid,taskCreatedAt:at(-1900000),parentCreatedAt:at(-2000000)}}]:[];
   return {tasks:[root,...children],request,mission,events};
  };
  const sets=[build('main','Accepted isolated goal',true),build('empty','Accepted empty goal',false),build('bad','Unconfirmed origin goal',false,true)];
  let revision=0;
  window.qaActions=[];SunlessBridge.send=message=>{qaActions.push(message);return false;};
  window.qaPublish=(patch=(s=>s))=>{
   const state={revision:++revision,version:1,tasks:sets.flatMap(s=>s.tasks),requests:sets.map(s=>s.request),
    missions:sets.map(s=>s.mission),events:sets.flatMap(s=>s.events)};
   SunlessBridge.receive({type:'state',state:patch(state)});
  };
  SunlessBridge.receive({type:'health',bridgeReady:true,ledgerStatus:'ready'});
  qaPublish();
 });
 const command=page.locator('#commandCenter'), toggle=page.locator('#goalAssignmentBreakdownToggle');
 const body=page.locator('#goalAssignmentBreakdownBody'), detail=page.locator('#workDetail');
 const rows=body.locator('[data-breakdown-row]'), categories=body.locator('[data-breakdown-category]');
 const category=reason=>body.locator('[data-breakdown-category="'+reason+'"]');
 const pick=async id=>{await page.locator('[data-record="goal:fixture-goal-'+id+'"]').click();};
 await page.locator('#viewCommand').focus();await page.keyboard.press('Enter');
 await pick('main');
 assert.equal(await toggle.getAttribute('aria-expanded'),'false');
 await toggle.focus();await page.keyboard.press('Enter');
 assert.ok(await body.isVisible());
 assert.equal(await rows.count(),6);
 assert.doesNotMatch(await body.innerText(),/Forbidden|SECRET_RAW|private.raw|running/i);
 assert.match(await body.innerText(),/Some links could not be verified/);
 const failed=category('failed');
 assert.match(await failed.textContent(),/Failed.*1/);
 await failed.focus();await page.keyboard.press('Space');
 assert.equal(await failed.getAttribute('aria-pressed'),'true');
 assert.equal(await rows.count(),1);
 let row=rows.first();
 assert.match(await row.innerText(),/Workspace failed/);
 const box=await failed.boundingBox();
 assert.ok(box.x>=0&&box.x+box.width<=width+1&&box.height>=44);
 await row.focus();
 const anchor=await row.evaluate(e=>e.getBoundingClientRect().top-e.closest('#commandCenter').getBoundingClientRect().top);
 await page.keyboard.press('Enter');
 assert.match(await detail.locator('h2').textContent(),/Workspace failed/);
 assert.match(await detail.innerText(),/ASSIGNMENT · READ-ONLY/i);
 assert.doesNotMatch(await detail.innerText(),/SECRET_RAW|private.raw|Provider|Outputs/);
 assert.equal(await detail.locator('[data-output], a, .goal-actions').count(),0);
 assert.ok(await detail.locator('#assignmentTrailToggle').isVisible());
 await detail.locator('#assignmentTrailToggle').click();
 assert.match(await detail.locator('#assignmentTrailBody').textContent(),/Failure recorded/);
 assert.doesNotMatch(await detail.locator('#assignmentTrailBody').textContent(),/SECRET_RAW/);
 await page.locator('#workBack').click();
 assert.equal(await failed.getAttribute('aria-pressed'),'true');
 assert.equal(await toggle.getAttribute('aria-expanded'),'true');
 assert.equal(await row.evaluate(e=>e===document.activeElement),true);
 const restored=await row.evaluate(e=>e.getBoundingClientRect().top-e.closest('#commandCenter').getBoundingClientRect().top);
 assert.ok(Math.abs(anchor-restored)<3,`Assignment row anchor moved: ${anchor} to ${restored}`);
 await row.focus();
 await page.evaluate(()=>{
  const state=SunlessBridge.lastState;
  SunlessBridge.lastState={...state,tasks:state.tasks.map(t=>t.id==='secret-failed'?{...t,missionId:'fresh-unpublished-invalid'}:t)};
 });
 await page.keyboard.press('Enter');
 assert.match(await detail.locator('h2').textContent(),/Accepted isolated goal/);
 assert.equal(await rows.count(),0,'A stale row cannot open when its raw ledger lineage already changed');
 await page.evaluate(()=>qaPublish());
 assert.equal(await rows.count(),1);
 await page.evaluate(()=>SunlessBridge.receive({type:'health',bridgeReady:false,ledgerStatus:'error'}));
 assert.match(await body.textContent(),/Saved assignments · Not live progress/);
 await row.click();
 assert.match(await detail.innerText(),/From the saved ledger/);
 await page.evaluate(()=>{
  const state=SunlessBridge.lastState;
  SunlessBridge.lastState={...state,missions:state.missions.map(m=>m.id==='secret-mission-main'
   ?{...m,taskIds:m.taskIds.filter(id=>id!=='secret-failed')}:m)};
 });
 await detail.locator('#assignmentTrailToggle').click();
 assert.match(await detail.locator('h2').textContent(),/Assignment no longer verified/);
 assert.equal(await detail.locator('#assignmentTrailBody').count(),0,'Reciprocal goal proof must precede a retained trail read');
 assert.equal(await page.locator('#workBack').evaluate(e=>e===document.activeElement),true);
 await page.locator('#workBack').click();
 await page.evaluate(()=>qaPublish());
 await row.click();
 await page.evaluate(()=>qaPublish(state=>({...state,tasks:state.tasks.map(t=>t.id==='secret-failed'?{...t,parentTaskId:'invalid'}:t)})));
 assert.match(await detail.locator('h2').textContent(),/Assignment no longer verified/);
 assert.equal(await page.locator('#workBack').evaluate(e=>e===document.activeElement),true);
 await page.locator('#workBack').click();
 assert.equal(await failed.getAttribute('aria-pressed'),'true');
 assert.equal(await failed.evaluate(e=>e===document.activeElement),true);
 await pick('empty');await toggle.click();
 assert.match(await body.textContent(),/No direct assignments have been recorded for this accepted goal/);
 await pick('bad');await toggle.click();
 assert.match(await body.textContent(),/Assignment breakdown unavailable/);
 assert.ok(await command.isVisible());
 assert.deepEqual(await page.evaluate(()=>qaActions),[]);
 assert.deepEqual(errors,[]);
}
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 let browser;
 try{browser=await chromium.launch({headless:true});}
 catch(error){if(!/executable doesn.t exist/i.test(error.message))throw error;browser=await chromium.launch({channel:'chrome',headless:true});}
 try{for(const width of [390,1280]){
  const page=await browser.newPage({viewport:{width,height:850},reducedMotion:'reduce'});
  page.setDefaultTimeout(8000);
  try{await suite(page,origin,width);console.log('PASS',width,'exact goal scope, category, keyboard/Back, saved, revoked and empty evidence, no bridge writes');}
  finally{await page.close();}
 }}finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
