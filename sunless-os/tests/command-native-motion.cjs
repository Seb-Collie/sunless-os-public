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
async function fixture(p){
 await p.evaluate(()=>{
  const now=new Date().toISOString(), goal={id:'fixture-goal',goal:'Review the synthetic results',status:'complete',source:'dot',updatedAt:now,taskIds:['fixture-task']};
  const s={revision:1,requests:[goal],tasks:[{id:'fixture-task',title:'Synthetic linked task',status:'complete',agent:3,updatedAt:now}],missions:[],events:[]};
  window.commandMotionFixture=s;window.sends=[];
  SunlessBridge.send=m=>{sends.push(m);return false;};
  document.dispatchEvent(new CustomEvent('sunless:state',{detail:s}));
  window.dispatchEvent(new CustomEvent('sunless:state',{detail:s}));
 });
}
async function sample(p,{action,target,id}){
 return p.evaluate(async({action,target,id})=>{
  action=action||'';
  const q=s=>document.querySelector(s);
  if(action==='enter')q('#viewCommand').click();
  else if(action==='goal')q('[data-record="goal:fixture-goal"]').click();
  else if(action==='linked')q('[data-linked]').click();
  else if(action==='same')SunlessCommand.open('task','fixture-task');
  else if(action==='back')q('#workBack').click();
  const el=q(target), points=[], start=performance.now();
  const focusAtStart=document.activeElement?.id;
  for(let i=0;i<15;i++){
   const a=el.getAnimations().find(a=>a.id===id);
   const style=getComputedStyle(el);
   const y=style.transform==='none'?0:new DOMMatrixReadOnly(style.transform).m42;
   points.push({ms:Math.round(performance.now()-start),y,alpha:Number(style.opacity),motion:!!a});
   if(i===2){
    if(action==='goal')window.dispatchEvent(new CustomEvent('sunless:state',{detail:window.commandMotionFixture}));
    if(action==='linked')window.dispatchEvent(new CustomEvent('sunless:health'));
    const b=el.getAnimations().find(a=>a.id===id);
    if(a!==b)throw Error('Background refresh restarted motion');
   }
   await new Promise(requestAnimationFrame);
  }
  return {points,focusAtStart,header:q('#workDetail h2')?.textContent};
 },{action,target,id});
}
function assertMotion(result,reduced){
 const {points}=result;
 if(reduced){assert.ok(points.every(f=>!f.motion&&f.y===0&&f.alpha===1));return;}
 assert.ok(points.filter(f=>f.motion).length>=3,'measured more than one active animation frame');
 assert.ok(Math.max(...points.map(f=>f.y))-Math.min(...points.map(f=>f.y))>=3,'user can see actual translations');
 assert.ok(points[0].alpha<points.at(-1).alpha,'physical overlay fades into its rest position');
 assert.ok(Math.abs(points.at(-1).y)<3,'settles within the original layout');
}
async function suite(p,reduced){
 await fixture(p);
 const enter=await sample(p,{action:'enter',target:'#commandCenter .command-heading',id:'sunless-command-enter'});
 assert.equal(enter.focusAtStart,'workSearch');assertMotion(enter,reduced);
 const goal=await sample(p,{action:'goal',target:'#workDetail',id:'sunless-command-inspect'});
 assert.equal(goal.focusAtStart,'workDetail');assert.match(goal.header,/synthetic results/);assertMotion(goal,reduced);
 const linked=await sample(p,{action:'linked',target:'#workDetail',id:'sunless-command-inspect'});
 assert.equal(linked.focusAtStart,'workDetail');assert.match(linked.header,/Synthetic linked task/);assertMotion(linked,reduced);
 const back=await sample(p,{action:'back',target:'#workDetail',id:'sunless-command-inspect'});
 assert.match(back.header,/synthetic results/);assertMotion(back,true);
 await p.evaluate(()=>SunlessCommand.open('task','fixture-task'));await p.waitForTimeout(310);
 const repeat=await sample(p,{action:'same',target:'#workDetail',id:'sunless-command-inspect'});
 assert.ok(repeat.points.every(f=>!f.motion),'same record never replays motion');
 await p.evaluate(()=>{document.querySelector('[data-parent]').click();SunlessCommand.hide();});
 assert.equal(await p.locator('#commandCenter').isHidden(),true);
 assert.deepEqual(await p.evaluate(()=>sends),[]);
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal overflow');
}
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  for(const width of [390,1280]) for(const reduced of [false,true]){
   const p=await browser.newPage({viewport:{width,height:850},reducedMotion:reduced?'reduce':'no-preference'});
   try{
    await p.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
    await p.goto(origin);
    await suite(p,reduced);
    console.log('PASS',width,reduced?'reduced':'motion');
   }finally{await p.close();}
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
