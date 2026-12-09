#!/usr/bin/env node
/* Independent Sunless Core test. Starts a loopback-only static server; never runs providers. */
const {chromium}=require(process.env.SUNLESS_PLAYWRIGHT_PATH||'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const http=require('node:http');
const path=require('node:path');
const root=path.resolve(path.join(__dirname,'..'));
const checks=[];
const ok=(name)=>{checks.push(name);process.stdout.write('PASS '+name+'\n');};
const guard=(test,label)=>assert.ok(test,label);
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer(async(req,res)=>{
  try{
    if (!['GET','HEAD'].includes(req.method)) throw Error('Read-only fixture');
    const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
    const file=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
    if(!file.startsWith(root+path.sep)||/\/(?:\.|bridge\/|native\/)/.test(file.slice(root.length))) throw Error('Outside fixture');
    const extension=path.extname(file);
    if(!mime[extension]) throw Error('Unexpected file type');
    const contents=await fs.readFile(file);
    res.writeHead(200,{'content-type':mime[extension],'cache-control':'no-store'});res.end(contents);
  }catch{res.writeHead(404);res.end();}
});
const add=(p,type,ago=0,id='qa-task')=>p.evaluate(({type,ago,id})=>window.qaLedger.push({kind:type,taskId:id,at:new Date(Date.now()-ago).toISOString(),detail:'QA PRIVATE NO DOM'}),{type,ago,id});
const feed=(p,{title='Synthetic task',status='working',events=true}={})=>p.evaluate(({title,status,events})=>SunlessBridge.receive({type:'state',state:{revision:++window.qaRevision,tasks:[{id:'qa-task',agent:0,title,status,source:'dot',updatedAt:new Date().toISOString()}],requests:[],missions:[],events:events?structuredClone(window.qaLedger):[]}}),{title,status,events});
const state=(p)=>p.evaluate(()=>({connection:SunlessCoreEvents.current.connection,events:SunlessCoreEvents.current.events.map(({type,key})=>({type,key})),pulses:window.qaPulse.slice(),active:document.activeElement.id,rendered:document.getElementById('coreActivityStream').innerText}));
const noPulse=async(p,n)=>assert.equal((await state(p)).pulses.length,n);
const waitPulse=async(p,n)=>{for(let i=0;i<12;i++){if((await state(p)).pulses.length>=n)break;await new Promise(r=>setTimeout(r,60));}await noPulse(p,n);};
const settle=async()=>new Promise(r=>setTimeout(r,260));
const step=async()=>new Promise(r=>setTimeout(r,8));
async function suite(p,origin,width,reduced){
 await p.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
 await p.goto(origin);
 await p.evaluate(()=>{window.qaRevision=0;window.qaLedger=[];window.qaPulse=[];document.getElementById('activityPanel').addEventListener('animationstart',e=>{
  if(/^sunless-activity-evidence(?:-|$)/.test(e.animationName))qaPulse.push({name:e.animationName,tag:e.target.tagName,contained:!!e.target.closest('#coreActivityStream'),hidden:e.target.getAttribute('aria-hidden')==='true'});
 },true);});
 const stream=p.locator('#coreActivityStream'),summary=stream.locator('summary'),close=p.locator('#closeActivity');
 const change=async(kind,opts)=>{await step();await add(p,kind);await feed(p,opts);};
 const connect=async(open)=>p.evaluate(open=>SunlessBridge.receive({type:'health',bridgeReady:open,ledgerStatus:open?'ready':'error'}),open);
 const expected=(n)=>reduced?0:n;
 const check=async n=>{await waitPulse(p,expected(n));await settle();await noPulse(p,expected(n));};
 await connect(true);await add(p,'started',700);await feed(p);
 await p.locator('#viewActivity').click();await summary.press('Enter');await close.focus();
 await check(0);ok(width+' '+(reduced?'reduced':'normal')+' initial history silent');
 await change('complete',{status:'complete'});
 const printed=await state(p);assert.ok(printed.events.some(e=>e.type==='complete'));assert.match(printed.rendered,/complete/i);assert.doesNotMatch(printed.rendered,/QA PRIVATE/);
 await check(1);ok(width+' '+(reduced?'reduced':'normal')+' positive '+'motion gate');
 if(reduced)return;
 assert.deepEqual((await state(p)).pulses.map(x=>[x.contained,x.hidden]),[[true,true]],'cue occurs once on aria-hidden evidence marker');
 await feed(p,{status:'complete'});await feed(p,{title:'Changed title only',status:'complete'});
 await add(p,'failed',3000);await feed(p,{status:'complete'});
 await check(1);ok(width+' duplicate/task-only/older semantic receipts silent');
 await close.click();await change('failed',{status:'failed'});await p.locator('#viewActivity').click();
 await check(1);ok(width+' hidden receipt never replays');
 await connect(false);await connect(true);await change('started');
 await check(1);ok(width+' first post-reconnect ledger catch-up silent');
 await change('started');await check(2);ok(width+' later post-reconnect receipt can animate');
 const row=p.locator('#activityFeed [data-task="qa-task"]');
 await row.focus();await row.evaluate(e=>window.qaReader=e);
 await change('complete',{status:'complete'});await check(2);
 assert.equal(await row.evaluate(e=>document.activeElement===e&&window.qaReader===e),true);
 await close.focus();await row.evaluate(e=>{const t=e.querySelector('.signal-title').firstChild;window.qaSelection=t;getSelection().setBaseAndExtent(t,0,t,7);});
 await change('failed',{status:'failed'});await check(2);
 assert.equal(await row.evaluate(()=>getSelection().anchorNode===window.qaSelection&&getSelection().toString()==='Synthet'),true);
 await p.evaluate(()=>getSelection().removeAllRanges());
 await stream.locator('.cas-trace').first().focus();const key=await stream.locator('.cas-trace').first().getAttribute('data-event-key');
 await change('started');await check(2);
 assert.equal(await p.evaluate(()=>document.activeElement.dataset.eventKey),key);
 await close.focus();await check(2);ok(width+' focused/selected task and focused Trace unchanged, no replay');
 await change('complete',{status:'complete'});await check(3);ok(width+' recover to real evidence after reader leaves');
}
async function main(){
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port+'/';
 const browser=await chromium.launch({channel:'chrome',headless:true});
 let failures=[];
 try{for(const width of [390,1280])for(const reduced of [false,true]){
  const p=await browser.newPage({viewport:{width,height:850},reducedMotion:reduced?'reduce':'no-preference'});
  const errs=[];p.on('pageerror',e=>errs.push(e.message));
  try{await suite(p,origin,width,reduced);assert.deepEqual(errs,[]);}catch(e){failures.push(width);console.error('FAIL',width,reduced,e.stack);}finally{await p.close();}
 }}finally{await browser.close();}
 console.log(JSON.stringify({passed:checks.length,failed:failures,isolatedBrowser:true}));
 if(failures.length)process.exitCode=1;
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
