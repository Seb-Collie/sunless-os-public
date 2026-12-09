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
async function suite(p,width){
 await p.evaluate(()=>{window.qaSends=[];SunlessBridge.send=message=>{qaSends.push(message);return false;};});
 const trigger=p.locator('#quickFindButton'), box=p.locator('#quickFind'), input=p.locator('#quickQuery');
 const show=async()=>{
  assert.equal(await trigger.count(),1,'exactly one addressable Find control');
  await trigger.click();assert.equal(await box.evaluate(e=>e.open),true);
  assert.equal(await input.evaluate(e=>e===document.activeElement),true);
 };
 const move=async(query,name)=>{
  await input.fill(query);
  const result=p.locator('[data-record="destination:'+name+'"]');
  assert.equal(await result.count(),1,'exact canonical destination matches query');
  assert.match(await p.locator('#quickResultSummary').textContent(),/destination/i);
  await result.click();
  await box.waitFor({state:'hidden'});
 };
 await show();await move('core','core');
 await p.locator('#coreLane').waitFor({state:'visible'});
 await p.waitForFunction(()=>document.activeElement?.id==='coreMount');
 await p.keyboard.press('Control+k');assert.equal(await box.evaluate(e=>e.open),true);
 await p.keyboard.press('Escape');await box.waitFor({state:'hidden'});
 await p.waitForFunction(()=>document.activeElement?.id==='coreMount');
 await show();await move('activity','activity');
 await p.locator('#activityPanel').waitFor({state:'visible'});
 await p.waitForFunction(()=>document.activeElement?.id==='closeActivity');
 await show();await move('command','command');
 await p.locator('#commandCenter').waitFor({state:'visible'});
 await p.waitForFunction(()=>document.activeElement?.id==='workSearch');
 await show();await move('village','village');
 await p.waitForFunction(()=>document.getElementById('viewRealm').getAttribute('aria-current')==='page');
 await p.waitForFunction(()=>document.activeElement?.id==='viewRealm');
 await show();
 await input.fill('Core');
 await p.keyboard.press('Enter');
 await box.waitFor({state:'hidden'});
 await p.locator('#coreLane').waitFor({state:'visible'});
 assert.equal(await trigger.isVisible(),true);
 const r=await trigger.boundingBox();
 assert.ok(r.x>=0&&r.x+r.width<=width+1,'global Find control fits mobile and desktop');
 assert.deepEqual(await p.evaluate(()=>qaSends),[]);
}
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  for(const width of [390,1280]){
   const p=await browser.newPage({viewport:{width,height:850},reducedMotion:'reduce'});
   try{
    await p.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
    await p.goto(origin);
    await suite(p,width);
    console.log('PASS',width,'all four destinations, global pointer, keyboard enter and escape, zero sends');
   }finally{await p.close();}
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
