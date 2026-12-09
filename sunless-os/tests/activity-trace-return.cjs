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
const traceBack=p=>p.locator('#commandCenter').getByRole('button',{name:'Back to Activity',exact:true});
async function setup(p){
 await p.evaluate(()=>{
  const now=Date.now();
  window.traceReturnEvents=Array.from({length:14},(_,i)=>({kind:'started',taskId:'exact-fixture-task',at:new Date(now-3000+i*20).toISOString(),detail:'Fixture internal text'}));
  const st={revision:1,requests:[],missions:[],tasks:[{id:'exact-fixture-task',agent:0,title:'Exact synthetic work item',status:'working',source:'dot',updatedAt:new Date(now).toISOString()}],events:traceReturnEvents};
  window.traceReturnSends=[];SunlessBridge.send=m=>{traceReturnSends.push(m);return false;};
  SunlessBridge.receive({type:'health',bridgeReady:true,ledgerStatus:'ready'});
  SunlessBridge.receive({type:'state',state:st});
 });
 await p.locator('#viewActivity').click();
 await p.locator('#coreActivityStream summary').press('Enter');
 await p.locator('.cas-type').selectOption('started');
 const row=p.locator('.cas-row').nth(5);
 const trace=row.locator('.cas-trace');
 assert.match(await trace.getAttribute('aria-label'),/^Trace.+Started/i);
 await trace.focus();
 const result=await trace.evaluate(trace=>{
  const list=trace.closest('.cas-list');
  list.scrollTop=trace.closest('.cas-row').offsetTop-list.firstElementChild.offsetTop+4;
  return {key:trace.dataset.eventKey,offset:trace.getBoundingClientRect().top-list.getBoundingClientRect().top,top:list.scrollTop};
 });
 assert.ok(result.top>0);
 return result;
}
async function suite(p,mode){
 const revoked=mode!=='live';
 const s=await setup(p), trace=p.locator('.cas-trace[data-event-key="'+s.key+'"]');
 await p.keyboard.press('Enter');
 await p.locator('#commandCenter').waitFor({state:'visible'});
 assert.match(await p.locator('#workDetail h2').textContent(),/Exact synthetic work item/);
 assert.equal(await p.locator('#activityPanel').isHidden(),true);
 await p.evaluate(()=>{
  const modal=document.createElement('dialog');modal.id='fixture-trace-modal';document.body.append(modal);modal.showModal();
  modal.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
 });
 assert.equal(await p.locator('#commandCenter').isVisible(),true,'Escape in another modal does not navigate behind it');
 await p.evaluate(()=>{const modal=document.getElementById('fixture-trace-modal');modal.close();modal.remove();});
 if(mode==='saved')await p.evaluate(()=>SunlessBridge.receive({type:'health',bridgeReady:false,ledgerStatus:'error'}));
 if(mode==='evicted')await p.evaluate(()=>{
  const s=SunlessBridge.lastState, now=Date.now();
  const newer=Array.from({length:26},(_,i)=>({kind:'started',taskId:s.tasks[0].id,at:new Date(now-200+i).toISOString()}));
  SunlessBridge.receive({type:'state',state:{...s,revision:s.revision+1,events:[...s.events,...newer]}});
 });
 await traceBack(p).focus();await p.keyboard.press('Enter');
 await p.locator('#activityPanel').waitFor({state:'visible'});
 assert.equal(await p.locator('#commandCenter').isHidden(),true);
 assert.equal(await p.locator('.cas-type').inputValue(),'started');
 if(!revoked){
  await p.waitForFunction(key=>document.activeElement?.dataset?.eventKey===key,s.key);
  const change=await trace.evaluate(trace=>({offset:trace.getBoundingClientRect().top-trace.closest('.cas-list').getBoundingClientRect().top,top:trace.closest('.cas-list').scrollTop}));
  assert.ok(Math.abs(change.offset-s.offset)<2&&Math.abs(change.top-s.top)<2,'restore exact row reading offset');
 }else{
  assert.equal(await trace.count(),0,'return never resurrects a revoked Trace');
  assert.equal(await p.evaluate(()=>['cas-source','cas-type'].some(c=>document.activeElement?.classList?.contains(c))||document.activeElement?.closest('#coreActivityStream summary')!==null||document.activeElement?.id==='closeActivity'),true,'fallback stays in Activity');
 }
 assert.deepEqual(await p.evaluate(()=>traceReturnSends),[]);
}
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port, browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  for(const width of [390,1280])for(const mode of ['live','saved','evicted']){
   const p=await browser.newPage({viewport:{width,height:850}});
   try{
    await p.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
    await p.goto(origin);
    await suite(p,mode);
    console.log('PASS',width,mode);
   }finally{await p.close();}
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
