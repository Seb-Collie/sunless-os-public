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
async function arrange(p){
 await p.evaluate(()=>{
  window.qaWorkSends=[]; SunlessBridge.send=m=>{qaWorkSends.push(m);return false;};
  let revision=0;const now=Date.now();
  const parent={id:'private-parent',source:'sunless-runtime',agent:6,depth:0,status:'working',missionId:'private-mission',requestId:'private-goal',title:'Synthetic umbrella',updatedAt:new Date(now).toISOString()};
  window.qaShadow=(status='queued',extra=false)=>{
   const child={...parent,id:'private-child',parentTaskId:parent.id,depth:1,agent:2,status,turnId:status==='queued'?null:'private-turn',title:'Only the verified shadow task',updatedAt:new Date().toISOString()};
   const competitor={...child,id:'private-competitor',turnId:'private-other-turn',title:'Uncertain competing task'};
   const started={kind:'delegated',taskId:child.id,at:new Date(now-120).toISOString()};
   SunlessBridge.receive({type:'state',state:{revision:++revision,requests:[],missions:[],tasks:[parent,child,...(extra?[competitor]:[])],events:[started,...(extra?[{...started,taskId:competitor.id}]:[])]}});
  };
  SunlessBridge.receive({type:'runtime',status:'ready'});
  SunlessBridge.receive({type:'health',bridgeReady:true,ledgerStatus:'ready'});
  qaShadow();
 });
 await p.locator('#viewCore').click();
}
async function suite(p,mode){
 await arrange(p);
 const roster=p.locator('.sl-core-shadow-roster button[data-shadow-slot]');
 assert.equal(await roster.count(),6);
 const target=roster.filter({hasText:'Nightmare'});
 await target.focus();await p.keyboard.press('Enter');
 const inspector=p.locator('.sl-core-shadow-inspection');
 await inspector.waitFor({state:'visible'});
 assert.match(await inspector.innerText(),/Nightmare/);
 const open=p.locator('.sl-core-current-task-btn');
 assert.equal(await open.isVisible(),false,'queued work has no current task link');
 await p.evaluate(()=>qaShadow('working'));
 await open.waitFor({state:'visible'});
 assert.match(await inspector.innerText(),/(active|working)/i);
 if(mode==='ambiguous')await p.evaluate(()=>qaShadow('working',true));
 if(mode==='saved')await p.evaluate(()=>SunlessBridge.receive({type:'health',bridgeReady:false,ledgerStatus:'error'}));
 if(mode==='live'){
  await open.focus();await p.keyboard.press('Enter');
  await p.locator('#commandCenter').waitFor({state:'visible'});
  assert.match(await p.locator('#workDetail h2').textContent(),/Only the verified shadow task/);
 }else{
  assert.equal(await open.isVisible(),false,'lost or multiple current witnesses cannot be opened');
  assert.equal(await p.locator('#commandCenter').isHidden(),true);
  if(mode==='saved')assert.match(await inspector.innerText(),/(unknown|unavailable|not confirmed|saved)/i);
 }
 assert.doesNotMatch(await p.locator('#coreLane').innerHTML(),/private-(parent|child|mission|goal|turn|competitor)/);
 assert.deepEqual(await p.evaluate(()=>qaWorkSends),[]);
}
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port, browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  for(const width of [390,1280])for(const mode of ['live','ambiguous','saved']){
   const p=await browser.newPage({viewport:{width,height:850},reducedMotion:'reduce'});
   try{
    await p.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
    await p.goto(origin);await suite(p,mode);
    console.log('PASS',width,mode);
   }finally{await p.close();}
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
