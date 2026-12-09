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
async function setup(p){
 await p.evaluate(()=>{
  const at=new Date().toISOString();
  const p={id:'owner-fixture-parent',source:'sunless-runtime',agent:6,depth:0,status:'working',missionId:'owner-fixture-m',requestId:'owner-fixture-g',title:'Fixture orchestrator',updatedAt:at};
  const n={...p,id:'owner-fixture-night',agent:2,depth:1,parentTaskId:p.id,title:'Scoped Nightmare task'};
  const d={...n,id:'owner-fixture-dot',source:'dot',title:'Scoped Dot evidence'};
  const bad={...n,id:'owner-fixture-bad',missionId:'different',title:'Scoped not same mission'};
  const s={...n,id:'owner-fixture-saint',agent:0,title:'Scoped Saint task',status:'complete'};
  window.qaSends=[];SunlessBridge.send=m=>{qaSends.push(m);return false;};
  SunlessBridge.receive({type:'health',bridgeReady:true,ledgerStatus:'ready'});
  SunlessBridge.receive({type:'state',state:{revision:1,tasks:[p,n,d,bad,s],requests:[],missions:[],events:[]}});
 });
 await p.locator('#viewCommand').click();
}
async function suite(p,width){
 await setup(p);
 const owner=p.locator('#workShadow'), search=p.locator('#workSearch'), rows=p.locator('.work-row');
 assert.deepEqual(await owner.locator('option').evaluateAll(opts=>opts.map(o=>o.value)),['','0','1','2','3','4','5']);
 assert.equal(await rows.count(),5);
 await search.fill('Scoped');
 await owner.selectOption('2');
 assert.equal(await rows.count(),1);
 assert.match(await rows.textContent(),/Nightmare/);
 assert.doesNotMatch(await p.locator('#workList').innerText(),/Scoped Dot|not same mission/);
 await p.locator('[data-bucket="finished"]').click();assert.equal(await rows.count(),0);
 await p.locator('[data-bucket="all"]').click();assert.equal(await rows.count(),1);
 await rows.first().click();
 assert.match(await p.locator('#workDetail h2').textContent(),/Nightmare for|Scoped Nightmare task/);
 await p.locator('#workDetail [data-linked="owner-fixture-parent"]').click();
 assert.match(await p.locator('#workDetail h2').textContent(),/Fixture orchestrator/);
 await p.locator('#workBack').click();
 assert.equal(await owner.inputValue(),'2');
 assert.equal(await search.inputValue(),'Scoped');
 assert.match(await p.locator('#workDetail h2').textContent(),/Scoped Nightmare task/);
 await p.evaluate(()=>SunlessCommand.open('task','owner-fixture-saint'));
 assert.equal(await owner.inputValue(),'','deliberate direct link resets owner like other filters');
 await owner.selectOption('0');
 assert.equal(await rows.count(),1);assert.match(await rows.textContent(),/Saint/);
 await p.evaluate(()=>SunlessBridge.receive({type:'health',bridgeReady:false,ledgerStatus:'error'}));
 assert.equal(await rows.count(),1);
 assert.match(await p.locator('#workLedgerStatus').textContent(),/saved ledger snapshot/i);
 const frame=await owner.boundingBox();assert.ok(frame.x>=0&&frame.x+frame.width<=width+1);
 assert.deepEqual(await p.evaluate(()=>qaSends),[]);
}
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port, browser=await chromium.launch({channel:'chrome',headless:true});
 try{for(const width of [390,1280]){
  const p=await browser.newPage({viewport:{width,height:850},reducedMotion:'reduce'});
  try{await p.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());await p.goto(origin);await suite(p,width);console.log('PASS',width,'owner exact state search Back deep-link and saved');}
  finally{await p.close();}
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
