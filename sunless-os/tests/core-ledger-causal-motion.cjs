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
async function main(){
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port+'/';
 const b=await chromium.launch({channel:'chrome',headless:true});
 const failures=[];
 const baseline=process.env.SUNLESS_QA_EXPECT_BASELINE==='1';
 try{
 for(const width of [390,1280]) for(const scenario of ['delegation','generic','hidden','reduced','boot','invalid','health','late-open']){
   const p=await createPage(b,origin,{query:scenario!=='late-open',width,reducedMotion:scenario==='reduced'?'reduce':'no-preference'});
   p.setDefaultTimeout(4000);
   try{
    if(scenario==='late-open'){
     await connect(p);await send(p);await connect(p,false);await connect(p);
     assert.equal((await state(p)).connection,'recent');
     await p.locator('#viewCore').click();
     await panel(p).waitFor();await idle(p);
     await later();await send(p,'delegated');
     await assignmentText(p,'Nightmare');if(!baseline)await idle(p);
     await later();await send(p,'delegated');
     if(!baseline)await checkGraph(p,'Nightmare',{pathAllowed:true,pathRequired:true});
     await noRaw(p);assert.deepEqual(p.errs,[]);ok(width+' '+scenario);continue;
    }
    await panel(p).waitFor();
    await connect(p);
    if(scenario==='boot'){
      await send(p,'delegated');await assignmentText(p,'Nightmare');await idle(p);
    }else if(scenario==='invalid'){
      await send(p);await later();await send(p,'delegated',2,{invalid:true});
      assert.equal((await state(p)).delegations,0);await assignmentText(p,null);assert.equal(await route(p),0);
    }else if(scenario==='health'){
      await send(p);await connect(p);await idle(p);
      await p.evaluate(()=>{
        const iso=n=>new Date(Date.now()+n).toISOString();
        SunlessBridge.receive({type:'externalActivity',connected:true,readAt:iso(0),items:[{source:'sdk',taskId:'fixture-sdk',label:'Fixture SDK',state:'running',observedAt:iso(-30),heartbeatAt:iso(-30)}]});
      });
      await panel(p).getByRole('button',{name:/^Grok Build/i}).first().click();
      assert.equal(await panel(p).getByText('Last SDK heartbeat',{exact:true}).count(),1,'positive SDK state reaches the real inspector');
      await idle(p);assert.equal((await state(p)).events.length,0);
    }else if(scenario==='hidden'){
      await send(p);
      await p.locator('#viewRealm').click();assert.equal(await panel(p).isHidden(),true);
      await later();await send(p,'delegated');
      await p.locator('#viewCore').click();await assignmentText(p,'Nightmare');
      if(!baseline)await idle(p);
    }else{
      const wanted=scenario==='generic'?'started':'delegated';
      await send(p);await connect(p,false);assert.equal((await state(p)).connection,'saved');
      await connect(p);assert.equal((await state(p)).connection,'recent');await idle(p);
      await later();await send(p,wanted);
      assert.ok((await state(p)).events.includes(wanted));
      if(wanted==='delegated')await assignmentText(p,'Nightmare');
      if(baseline&&scenario!=='reduced')assert.equal(await (wanted==='delegated'?route(p):generic(p)),1,'negative control reproduces false first-ledger animation');
      else {
       await idle(p);await send(p,'none',2,{repeat:true});await idle(p);
       await later();await send(p,wanted,2);
       if(scenario==='reduced'){await assignmentText(p,'Nightmare');await idle(p);}
       else if(wanted==='delegated'){
        await checkGraph(p,'Nightmare',{pathAllowed:true,pathRequired:true});assert.equal(await generic(p),0);
       }else{assert.equal(await generic(p),1);assert.equal(await route(p),0);}
       if(scenario!=='reduced'){
        const cue=wanted==='delegated'?'.sl-core-assignment-accent--signal':'.sl-core-graph-wrap.sl-core-signal-active';
        await panel(p).locator(cue).evaluate(e=>window.qaActiveCue=e);
        await p.evaluate(()=>{
          const iso=n=>new Date(Date.now()+n).toISOString();
          SunlessBridge.receive({type:'health',bridgeReady:true,ledgerStatus:'ready'});
          SunlessBridge.receive({type:'externalActivity',connected:true,readAt:iso(0),items:[{source:'sdk',taskId:'fixture-sdk',label:'Fixture SDK',state:'running',observedAt:iso(-30),heartbeatAt:iso(-30)}]});
        });
        assert.equal(await panel(p).locator(cue).evaluate(e=>e===window.qaActiveCue),true,'static heartbeat projection does not rebuild or restart in-flight cue');
        ok(width+' '+scenario+' in-flight cue identity survives health/heartbeat');
       }
      }
    }
    await noRaw(p);assert.deepEqual(p.errs,[]);ok(width+' '+scenario);
   }catch(e){failures.push(width+' '+scenario);console.error('FAIL',width,scenario,e.stack);}finally{await p.close();}
 }
 }finally{await b.close();}
 console.log(JSON.stringify({passed:checks.length,failed:failures,isolatedBrowser:true}));
 if(failures.length)process.exitCode=1;
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
