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
const paint=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
const connect=(p,online)=>p.evaluate(online=>SunlessBridge.receive({type:'health',bridgeReady:online,ledgerStatus:online?'ready':'error'}),online);
const submit=(p,kind,{mutate=false,repeat=false}={})=>p.evaluate(({kind,mutate,repeat})=>{
 if(kind){
  const last=window.qaEvents.at(-1), date=Math.max(Date.now(),last?Date.parse(last.at)+1:0);
  window.qaEvents.push({kind,taskId:'qa-task',at:new Date(date).toISOString(),detail:'private fixture details'});
 }
 if(mutate&&window.qaEvents.length)window.qaEvents[0].detail='changed raw fixture details';
 const now=new Date().toISOString();
 const events=[...window.qaEvents];if(repeat&&events.length)events.push({...events.at(-1)});
 SunlessBridge.receive({type:'state',state:{revision:++window.qaRevision,tasks:[{id:'qa-task',agent:0,title:'Synthetic reader task',status:'working',source:'dot',updatedAt:now}],requests:[],missions:[],events}});
},{kind,mutate,repeat});
const pulses=p=>p.evaluate(()=>qaAnimationCount);
const pending=p=>p.locator('#coreActivityStream').getByRole('button',{name:/show latest/i});
const stream=p=>p.locator('#coreActivityStream');
const checkPending=async(p,n)=>{
 const button=pending(p);
 if(!n){assert.equal(await button.isVisible(),false);return;}
 assert.equal(await button.isVisible(),true);
 const accessible=[await button.getAttribute('aria-label'),await button.innerText(),await button.evaluate(e=>e.parentElement.innerText)].join(' ');
 assert.match(accessible,new RegExp('(?:^|\\D)'+n+' new event'+(n===1?'s?':'s')+'\\b','i'),accessible);
};
const reading=async(p,key)=>p.evaluate(key=>{
 const marker=document.getElementById('coreActivityStream');
 const current=[...marker.querySelectorAll('.cas-trace')].find(e=>e.dataset.eventKey===key);
 return {same:current===window.qaTrace,focused:document.activeElement===current,scroll:marker.querySelector('.cas-list')?.scrollTop,top:current?.getBoundingClientRect().top,pulse:qaAnimationCount};
},key);
const start=async(p,origin)=>{
 await p.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
 await p.goto(origin);
 await p.evaluate(()=>{window.qaEvents=[];window.qaRevision=0;window.qaAnimationCount=0;
 document.getElementById('coreActivityStream').addEventListener('animationstart',e=>{if(/^sunless-activity-evidence/.test(e.animationName))qaAnimationCount++;});});
 await connect(p,true);await submit(p,'started');
 await p.locator('#viewActivity').click();await stream(p).locator('summary').press('Enter');
 await stream(p).locator('.cas-type').selectOption('started');
 const trace=stream(p).locator('.cas-trace').first();await trace.waitFor();
 const key=await trace.getAttribute('data-event-key');await trace.focus();
 await trace.evaluate(e=>window.qaTrace=e);
 return key;
};
async function suite(p,origin,width){
 const key=await start(p,origin);const rows=stream(p).locator('.cas-row');
 await paint(p);const initial=await reading(p,key);assert.equal(initial.same,true);assert.equal(initial.focused,true);assert.equal(await rows.count(),1);
 await submit(p,'started');await paint(p);
 let current=await reading(p,key);assert.equal(current.same,true);assert.equal(current.focused,true);assert.equal(current.scroll,initial.scroll);assert.ok(Math.abs(current.top-initial.top)<1,'held control must not shift focused row viewport anchor');
 assert.equal(await rows.count(),1);await checkPending(p,1);assert.equal(await pulses(p),0);ok(width+' focused exact Trace node and anchor preserved');
 await submit(p,null,{repeat:true,mutate:true});await paint(p);await checkPending(p,1);
 await submit(p,'complete');await paint(p);await checkPending(p,1);
 await submit(p,'started');await paint(p);await checkPending(p,2);
 current=await reading(p,key);assert.equal(current.same,true);assert.equal(current.focused,true);assert.equal(await rows.count(),1);assert.equal(await pulses(p),0);ok(width+' matching unique keys count; duplicates, edits and filtered-out do not');
 const show=pending(p);await show.focus();assert.equal(await show.isVisible(),true,'keyboard navigation to Show latest must not clear the control');
 await p.keyboard.press('Enter');await paint(p);await checkPending(p,0);
 assert.equal(await rows.count(),3);
 assert.equal(await stream(p).evaluate(e=>e.contains(document.activeElement)&&document.activeElement!==document.body),true);
 assert.equal(await pulses(p),0);ok(width+' keyboard Show latest applies and retains sensible focus');
 const first=rows.first();
 await p.locator('#closeActivity').focus();
 await first.locator('.cas-label').evaluate(e=>{window.qaText=e.firstChild;getSelection().setBaseAndExtent(qaText,0,qaText,4);});
 await submit(p,'started');await paint(p);await checkPending(p,1);
 const selection=await p.evaluate(()=>({textSame:getSelection().anchorNode===qaText,value:getSelection().toString(),focus:document.activeElement.id}));
 assert.deepEqual(selection,{textSame:true,value:'Star',focus:'closeActivity'});assert.equal(await rows.count(),3);assert.equal(await pulses(p),0);
 await p.evaluate(()=>getSelection().removeAllRanges());await paint(p);await checkPending(p,0);assert.equal(await rows.count(),4);assert.equal(await pulses(p),0);ok(width+' selected text holds; leaving applies quietly');
 const fresh=stream(p).locator('.cas-trace').first();await fresh.focus();await submit(p,'started');await paint(p);await checkPending(p,1);
 await connect(p,false);await paint(p);await checkPending(p,0);
 assert.equal(await stream(p).locator('.cas-trace').count(),0);
 assert.equal(await stream(p).locator('.cas-source').evaluate(e=>e===document.activeElement),true);
 assert.equal(await pulses(p),0);
 await connect(p,true);await submit(p,'started');await paint(p);await checkPending(p,0);assert.equal(await pulses(p),0);
 assert.ok(await stream(p).locator('.cas-trace').count());ok(width+' saved disconnect renders immediately and recovery cannot replay');
}
async function boundedProjection(p,origin,width){
 await start(p,origin);
 await p.locator('#closeActivity').focus();
 await p.evaluate(()=>{window.qaEvents=Array.from({length:16},(_,i)=>({kind:'started',taskId:'qa-task',at:new Date(Date.now()-500+i).toISOString()}));});
 await submit(p,null);await paint(p);
 const streamRows=stream(p).locator('.cas-row');
 assert.equal(await streamRows.count(),16);
 const last=stream(p).locator('.cas-trace').last();
 await last.focus();const key=await last.getAttribute('data-event-key');
 await last.evaluate(e=>window.qaTrace=e);
 await submit(p,'started');await paint(p);
 await checkPending(p,1);
 assert.equal((await reading(p,key)).same,true);
 assert.equal((await reading(p,key)).focused,true);
 assert.equal((await p.evaluate(()=>SunlessCoreEvents.current.events)).length,17);
 // 17 existing + 8 newly normalized receipts exceeds the 24-event projection.
 await p.evaluate(()=>window.qaEvents.push(...Array.from({length:8},(_,i)=>({kind:'started',taskId:'qa-task',at:new Date(Date.now()-100+i).toISOString()}))));
 await submit(p,null);await paint(p);
 assert.equal((await p.evaluate(()=>SunlessCoreEvents.current.events)).length,24);
 assert.equal(await stream(p).locator('[data-event-key="'+key+'"]').count(),0);
 await checkPending(p,0);
 assert.equal(await stream(p).locator('.cas-source').evaluate(e=>e===document.activeElement),true);
 ok(width+' clip from visible 16 holds; true eviction from trusted Core 24 invalidates Trace');
}
async function scrollOnly(p,origin,width){
 await start(p,origin);
 await p.locator('#closeActivity').focus();
 await p.evaluate(()=>{
  getSelection()?.removeAllRanges();
  qaEvents=Array.from({length:14},(_,i)=>({kind:'started',taskId:'qa-task',at:new Date(Date.now()-1000+i).toISOString()}));
 });
 await submit(p,null);await paint(p);
 const scroller=stream(p).locator('.cas-list');
 const before=await scroller.evaluate(list=>{
  const row=list.querySelectorAll('.cas-row')[4];
  list.scrollTop=row.offsetTop-list.firstElementChild.offsetTop+4;
  const trace=row.querySelector('.cas-trace');
  window.qaScrollAnchor=row;
  return {scroll:list.scrollTop,top:row.getBoundingClientRect().top,key:trace.dataset.eventKey,focus:document.activeElement.id};
 });
 assert.ok(before.scroll>24);assert.equal(before.focus,'closeActivity');
 await paint(p);
 await submit(p,'started');await submit(p,'started');await submit(p,'started');await paint(p);
 await checkPending(p,3);
 const held=await scroller.evaluate(list=>({same:qaScrollAnchor.isConnected,scroll:list.scrollTop,top:qaScrollAnchor.getBoundingClientRect().top,focus:document.activeElement.id}));
 assert.ok(held.same,'scroll alone keeps its exact displayed row');
 assert.ok(Math.abs(held.scroll-before.scroll)<1&&Math.abs(held.top-before.top)<1,'reading position does not jump when events arrive');
 assert.equal(held.focus,before.focus,'passive notifications do not move keyboard focus');
 await pending(p).click();await paint(p);await checkPending(p,0);
 assert.ok(await scroller.evaluate(list=>list.scrollTop<2),'Show latest deliberately returns to the newest entries');
 assert.ok(await stream(p).locator('.cas-row').count()>14);
 await scroller.evaluate(list=>list.scrollTop=150);await paint(p);
 await submit(p,'started');await paint(p);await checkPending(p,1);
 await connect(p,false);await paint(p);await checkPending(p,0);
 assert.equal(await stream(p).locator('.cas-trace').count(),0,'lost trust revokes traces despite scroll hold');
 ok(width+' scroll-only reader holds anchor, opts into latest, and loses Trace on disconnect');
}
async function main(){
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port+'/';
 const browser=await chromium.launch({channel:'chrome',headless:true});
 let failures=[];
 try{for(const width of [390,1280]){
  const p=await browser.newPage({viewport:{width,height:850}});
  const errs=[];p.on('pageerror',e=>errs.push(e.message));
  try{await suite(p,origin,width);if(!process.env.SUNLESS_QA_EXPECT_BASELINE){await boundedProjection(p,origin,width);await scrollOnly(p,origin,width);}assert.deepEqual(errs,[]);}catch(e){failures.push(width);console.error('FAIL',width,e.stack);}finally{await p.close();}
 }}finally{await browser.close();}
 console.log(JSON.stringify({passed:checks.length,failed:failures,isolatedBrowser:true}));
 if(failures.length)process.exitCode=1;
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
