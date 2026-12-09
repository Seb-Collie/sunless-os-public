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
const raw={parent:"FIXTURE_PARENT_PRIVATE_927",child:"FIXTURE_CHILD_PRIVATE_421",mission:"FIXTURE_MISSION_PRIVATE_635",goal:"FIXTURE_REQUEST_PRIVATE_523"};
const take=async(p)=>p.evaluate(()=>window.SunlessCoreEvents.current);
const panel=(p)=>p.locator('#coreLane');
const inspector=(p)=>panel(p).locator('.sl-core-inspector');
const connect=(p,healthy=true)=>p.evaluate(healthy=>SunlessBridge.receive({type:'health',bridgeReady:healthy,ledgerStatus:healthy?'ready':'error'}),healthy);
const statuses=(p)=>p.evaluate(()=>window.SunlessUI.getAgents().map(a=>a.name));
const feed=async(p,{mode='valid',at=new Date().toISOString(),slot=2,repeat=1}={})=>p.evaluate(({raw,mode,at,slot,repeat})=>{
  const now=new Date().toISOString();
  const common={source:'sunless-runtime',updatedAt:now,status:'working',missionId:raw.mission,requestId:raw.goal};
  const parent={...common,id:raw.parent,agent:6,depth:0,title:'FIXTURE_RAW_PARENT_TITLE'};
  const child={...common,id:raw.child,agent:slot,depth:1,parentTaskId:raw.parent,title:'FIXTURE_RAW_CHILD_TITLE'};
  const e={kind:'delegated',taskId:child.id,at,detail:'FIXTURE_RAW_MESSAGE <button id="fixture-assignment-injection">Fake</button>'};
  if(mode==='mismatch') child.missionId='FIXTURE_UNRELATED_MISSION';
  if(mode==='helper') child.depth=2;
  if(mode==='untrusted') child.source='dot-hook';
  if(mode==='unknown-parent') child.parentTaskId='FIXTURE_NO_SUCH_PARENT';
  if(mode==='not-delegated') e.kind='started';
  const events=mode==='none'?[]:Array.from({length:repeat},()=>({...e}));
  SunlessBridge.receive({type:'state',state:{revision:1,tasks:[parent,child],requests:[{id:raw.goal,goal:'FIXTURE_RAW_GOAL',title:'FIXTURE_RAW_GOAL',status:'working',updatedAt:now}],missions:[{id:raw.mission}],events}});
},{raw,mode,at,slot,repeat});
const pulses=(p)=>panel(p).evaluate(node=>{
  const g=node.querySelector('.sl-core-graph-wrap');
  return (g?.getAnimations({subtree:true})||[]).filter(a=>{
    const id=[a.animationName||'',a.effect?.target?.getAttribute?.('class')||''].join(' ');
    return /signal|event|ripple|transmit|delegation|assignment/i.test(id) && a.playState!=='finished';
  }).length+node.querySelectorAll('.sl-core-signal-active,[data-delegation-pulse],[data-assignment-pulse],.sl-core-assignment-route--signal').length;
});
async function createPage(browser,origin,{query=false,reducedMotion='no-preference',width=1200}={}){
 const p=await browser.newPage({viewport:{width,height:850},reducedMotion});
 const errs=[];p.errs=errs;p.on('pageerror',e=>errs.push(e.message));
 await p.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
 await p.goto(origin+(query?'?view=core':''));return p;
}
async function assignmentText(p,wanted){
 const t=await inspector(p).innerText();
 if (wanted===null) {
  assert.doesNotMatch(t,/Sunless\s*(?:→|➝|to|assigned)\s*(?:Nightmare|Mimic|Fiend)/i,'no unproven assignment appears');
  return;
 }
 assert.match(t,/recorded assignment/i,'assignment must be explicitly recorded, not a live message');
 assert.match(t,new RegExp('Sunless\\s*(?:→|➝|to|assigned)\\s*'+wanted,'i'),'expected exact local shadow name');
 assert.doesNotMatch(t,/Sunless\s*(?:→|➝|to)\s*(?:Dot|Grok Build)/i,'not an external agent route');
 assert.doesNotMatch(t,/message delivered|delivery confirmed|sent to grok/i);
}
async function noRaw(p){
 assert.doesNotMatch(await panel(p).innerText(),/FIXTURE_|shadow-[0-5]/);
 assert.doesNotMatch(await panel(p).innerHTML(),/FIXTURE_|fixture-assignment-injection/);
 assert.doesNotMatch(JSON.stringify(await take(p)),/FIXTURE_|fixture-assignment-injection/);
}
async function checkGraph(p,wanted,{pathAllowed=false,pathRequired=false}={}){
 const result=await panel(p).evaluate((node,wanted)=>{
   const svg=node.querySelector('.sl-core-graph-wrap svg');
   if(!svg)return {names:[],routeCount:0};
   const providerGroups=[...svg.querySelectorAll('[data-agent-key]')].filter(g=>['sunless','dot','grok-build'].includes(g.getAttribute('data-agent-key')));
   const short=e=>String(e?.getAttribute('class')||'');
   const activePaths=[...svg.querySelectorAll('path,line,polyline')].filter(n=>
     /assignment|local-shadow/i.test(short(n)+' '+[...n.attributes].map(a=>a.name).join(' '))||
     /assignment|local-shadow/i.test(short(n.parentElement)));
   const names=[...svg.querySelectorAll('text')].map(e=>e.textContent.trim());
   const label=[...svg.querySelectorAll('text')].find(n=>n.textContent.trim()===wanted);
   const shapeIn=g=>g&&[...g.querySelectorAll('circle,ellipse,polygon,rect')].find(e=>!/halo|signal/i.test(short(e)));
   const local=shapeIn(label?.parentElement);
   const center=e=>{
     if(!e)return null;
     const box=e.getBBox(), c=e.getScreenCTM();
     if(!c)return null;
     const q=new DOMPoint(box.x+box.width/2,box.y+box.height/2).matrixTransform(c);
     return [q.x,q.y];
   };
   const coords=providerGroups.map(g=>({key:g.getAttribute('data-agent-key'),center:center(shapeIn(g))}));
   const pth=activePaths[0];
   let terminals=[];
   if(pth?.getPointAtLength){
     const c=pth.getScreenCTM(), length=pth.getTotalLength();
     if(c&&length)terminals=[0,length].map(l=>{const q=pth.getPointAtLength(l).matrixTransform(c);return [q.x,q.y];});
   }
   const box=e=>{const b=e.getBoundingClientRect();return { top:b.top,left:b.left,bottom:b.bottom,right:b.right };};
   return {names,keys:coords.map(x=>x.key),coords,local:center(local),terminals,routeCount:activePaths.length,svgWidth:svg.getBoundingClientRect().width,svgBox:box(svg),
     label:label?box(label):null,otherLabels:[...svg.querySelectorAll('text')].filter(t=>t!==label).map(box)};
 },wanted);
 assert.deepEqual([...result.keys].sort(),['dot','grok-build','sunless'],'the three primary provider and status nodes remain distinct');
 if(wanted){
   assert.equal(result.names.filter(x=>x===wanted).length,1,'one exact local-shadow name rendered in graph');
   guard(result.local,'named local-shadow label must have a spatial point');
   const label=result.label, limits=result.svgBox;
   guard(label.left>=limits.left-1&&label.right<=limits.right+1&&label.top>=limits.top-1&&label.bottom<=limits.bottom+1,'named shadow label must stay readable inside the SVG');
   guard(result.otherLabels.every(s=>label.right<=s.left||label.left>=s.right||label.top>=s.bottom||label.bottom<=s.top),'named shadow label cannot overlap primary labels');
   const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
   for(const p of result.coords) guard(p.center&&distance(p.center,result.local)>Math.max(12,result.svgWidth*0.06),'local shadow cannot coincide with '+p.key);
   if(result.routeCount){
     assert.equal(result.routeCount,1,'at most one real assignment route');
     assert.equal(result.terminals.length,2,'assignment path has measurable endpoints');
     const sunlight=result.coords.find(x=>x.key==='sunless').center;
     const d=Math.max(19,result.svgWidth*0.09);
     const norm=distance(result.terminals[0],sunlight)+distance(result.terminals[1],result.local);
     guard(norm<d,'path must connect only real Sunless to the named local shadow');
     for(const provider of result.coords.filter(x=>x.key!=='sunless'))for(const endpoint of result.terminals) guard(distance(endpoint,provider.center)>d,'no path endpoint may coincide with '+provider.key);
   }
 }else assert.doesNotMatch(result.names.join(' '),/Nightmare|Mimic|Fiend|Serpent|Saint|Wisp/,'no named shadow with missing or unproven assignment');
 if(!pathAllowed)assert.equal(result.routeCount,0,'no local assignment path in this state');
 if(pathRequired)assert.equal(result.routeCount,1,'positive fresh route expected after integration');
 return result;
}
const state=async p=>p.evaluate(()=>({connection:SunlessCoreEvents.current.connection,events:SunlessCoreEvents.current.events.map(e=>e.type),delegations:SunlessCoreEvents.current.delegations.length}));
const generic=p=>panel(p).locator('.sl-core-graph-wrap.sl-core-signal-active').count();
const route=p=>panel(p).locator('.sl-core-assignment-accent--signal,.sl-core-assignment-route--signal').count();
const idle=async p=>{assert.equal(await generic(p),0,'generic ring must be silent');assert.equal(await route(p),0,'assignment route/arrow must be silent');};
const later=()=>new Promise(r=>setTimeout(r,25));
const send=async (p,type='none',slot=2,{invalid=false,repeat=false,receipt=Date.now()}={})=>p.evaluate(({raw,type,slot,invalid,repeat,receipt})=>{
 const now=new Date().toISOString();
 const common={source:'sunless-runtime',updatedAt:now,status:'working',missionId:raw.mission,requestId:raw.goal};
 const parent={...common,id:raw.parent,agent:6,depth:0,title:'FIXTURE_RAW_PARENT'};
 const child={...common,id:raw.child,agent:slot,depth:1,parentTaskId:invalid?'unknown-parent':raw.parent,title:'FIXTURE_RAW_CHILD'};
 const dot={id:'synthetic-dot-task',source:'dot',agent:0,title:'FIXTURE_RAW_DOT',status:'working',updatedAt:now};
 window.qaLedger??=[];window.qaRevision??=0;
 if(type!=='none')window.qaLedger.push({kind:type,taskId:type==='delegated'?child.id:dot.id,at:new Date(Math.min(Date.now(),receipt)).toISOString(),detail:'FIXTURE_RAW_EVENT'});
 const events=[...window.qaLedger];if(repeat&&events.length)events.push({...events.at(-1)});
 SunlessBridge.receive({type:'state',state:{revision:++window.qaRevision,tasks:[parent,child,dot],requests:[{id:raw.goal,goal:'FIXTURE_RAW_GOAL',title:'FIXTURE_RAW_GOAL',status:'working',updatedAt:now}],missions:[{id:raw.mission}],events}});
},{raw,type,slot,invalid,repeat,receipt});
const resetLedger=p=>p.evaluate(()=>window.qaLedger=[]);
const fixture={
 a:{parent:'PRIVATE_PARENT_ALPHA_167',child:'PRIVATE_CHILD_ALPHA_112',request:'PRIVATE_REQ_ALPHA_935',mission:'PRIVATE_MISSION_ALPHA_126',title:'Synthetic target Quartz'},
 b:{parent:'PRIVATE_PARENT_BRAVO_246',child:'PRIVATE_CHILD_BRAVO_253',request:'PRIVATE_REQ_BRAVO_874',mission:'PRIVATE_MISSION_BRAVO_534',title:'Synthetic target Ash'}
};
const stamp='2026-12-09T10:00:00.000Z';
const digest=(r)=>{let h=2166136261;const s=[r.parent,r.child,stamp].join('\0');for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619);return (h>>>0).toString(36);};
const winner=Object.values(fixture).sort((a,b)=>digest(a).localeCompare(digest(b)))[0];
const other=Object.values(fixture).find(r=>r!==winner);
const viewTask=p=>panel(p).getByRole('button',{name:/view recorded task/i});
async function assignments(p,mode='both'){
 await p.evaluate(({fixture,stamp,mode})=>{
  const state={requests:[],missions:[],events:[],tasks:[],revision:(window.qaDrillState?.revision||0)+1};
  for(const r of [fixture.b,fixture.a]){
   const common={source:'sunless-runtime',updatedAt:stamp,status:'working',missionId:r.mission,requestId:r.request};
   state.requests.push({id:r.request,goal:'Synthetic request summary',status:'working',updatedAt:stamp});
   state.missions.push({id:r.mission});
   state.tasks.push({...common,id:r.parent,agent:6,depth:0,title:'Synthetic parent'});
   state.tasks.push({...common,id:r.child,agent:2,depth:mode==='invalid'?2:1,parentTaskId:mode==='invalid'?'no-parent':r.parent,title:r.title});
   if(mode!=='no-event')state.events.push({kind:'delegated',at:stamp,taskId:r.child,detail:'PRIVATE_LEDGER_PAYLOAD'});
  }
  if(mode==='repeat')state.events.push({...state.events.at(-1)});
  window.qaDrillState=state;
  SunlessBridge.receive({type:'state',state});
 },{fixture,stamp,mode});
}
const read=async p=>p.evaluate(()=>({
  connection:SunlessCoreEvents.current.connection,
  witnesses:SunlessCoreEvents.current.delegations.map(({opaque,toRole,at})=>({opaque,toRole,at})),
  sends:qaDrillSends,
  header:document.querySelector('#coreLane').innerText,
  markup:document.querySelector('#coreLane').innerHTML,
  href:location.href,
}));
const verifyPrivate=async p=>{
 const value=await read(p);
 assert.doesNotMatch([value.header,value.markup,value.href].join(' '),/PRIVATE_(?:PARENT|CHILD|REQ|MISSION|LEDGER)/);
 assert.deepEqual(value.sends,[]);
 assert.doesNotMatch(JSON.stringify(await take(p)),/PRIVATE_(?:PARENT|CHILD|REQ|MISSION|LEDGER)/);
};
async function suite(p,scenario,baseline){
 await panel(p).waitFor();
 await p.evaluate(()=>{window.qaDrillSends=[];SunlessBridge.send=m=>{qaDrillSends.push(m);return true;};});
 await connect(p);
 await assignments(p,scenario==='absent'?'no-event':scenario==='invalid'?'invalid':scenario==='duplicate'?'repeat':'both');
 const got=await read(p);const control=viewTask(p);
 if(scenario==='absent'||scenario==='invalid'){
  assert.equal(got.witnesses.length,0);assert.equal(await control.count(),0);await verifyPrivate(p);return;
 }
 assert.deepEqual(got.witnesses,[winner,other].map(r=>({opaque:digest(r),toRole:'shadow-2',at:stamp})));
 await assignmentText(p,'Nightmare');await verifyPrivate(p);
 if(baseline||scenario==='duplicate'){assert.equal(await control.count(),0);assert.equal(await p.locator('#commandCenter').isHidden(),true);return;}
 assert.equal(await control.count(),1);
 if(scenario==='stale-connection'){
  await control.focus();
  await p.evaluate(()=>{
   SunlessBridge.health={...SunlessBridge.health,lastReceiptAt:Date.now()-9000};
  });
  await p.keyboard.press('Enter');
  assert.equal(await p.locator('#commandCenter').isHidden(),true,'stale control must fail closed without a new projection');
 }else if(scenario==='stale-pair'){
  await control.focus();
  await p.evaluate(({winner,other})=>{
   // Mutate only the bridge fixture input to simulate evidence invalidated after last render.
   const old=SunlessBridge.lastState;
   SunlessBridge.lastState={...old,tasks:old.tasks.filter(t=>t.id!==winner.parent&&t.id!==winner.child),events:old.events.filter(e=>e.taskId===other.child)};
  },{winner,other});
  await p.keyboard.press('Enter');
  assert.equal(await p.locator('#commandCenter').isHidden(),true,'stale rendered control must not fall through to alternate same-time pair');
 }else if(scenario==='disconnect'){
  await control.focus();await connect(p,false);
  assert.equal(await control.count(),0);
  assert.equal(await p.locator('#commandCenter').isHidden(),true);
 }else{
  await control.focus();assert.equal(await control.evaluate(e=>document.activeElement===e),true);
  await p.keyboard.press('Enter');
  const command=p.locator('#commandCenter'),detail=command.locator('#workDetail');
  assert.equal(await command.isVisible(),true);
  assert.equal(await panel(p).isHidden(),true);
  assert.match(await detail.innerText(),new RegExp(winner.title));
  assert.doesNotMatch(await detail.innerText(),new RegExp(other.title));
  assert.equal(await detail.evaluate(e=>e===document.activeElement||e.contains(document.activeElement)),true,'review-only drill-down arrives in Command detail');
 }
 await verifyPrivate(p);
}
async function main(){
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port+'/';
 const b=await chromium.launch({channel:'chrome',headless:true});
 const failures=[];
 const baseline=process.env.SUNLESS_QA_EXPECT_BASELINE==='1';
 try{for(const width of [390,1280])for(const scenario of (baseline?['live','duplicate','absent','invalid']:['live','duplicate','absent','invalid','stale-pair','stale-connection','disconnect'])){
  // Use full fake Date for deterministic same-millisecond receipts; never use device data.
  const p=await b.newPage({viewport:{width,height:850}});
  const errs=[];p.on('pageerror',e=>errs.push(e.message));
  p.setDefaultTimeout(4500);
  try{
   await p.clock.install({time:new Date(Date.parse(stamp)+1100)});
   await p.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
   await p.goto(origin+'?view=core');
   await suite(p,scenario,baseline);assert.deepEqual(errs,[]);ok(width+' '+scenario);
  }catch(e){failures.push(width+' '+scenario);console.error('FAIL',width,scenario,e.stack);}finally{await p.close();}
 }}finally{await b.close();}
 console.log(JSON.stringify({passed:checks.length,failed:failures,isolatedBrowser:true}));
 if(failures.length)process.exitCode=1;
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
