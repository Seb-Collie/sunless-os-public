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
const send=async (p,type='none',slot=2,{invalid=false,repeat=false,receipt=Date.now(),status='queued',accepted=false}={})=>p.evaluate(({raw,type,slot,invalid,repeat,receipt,status,accepted})=>{
 const now=new Date().toISOString();
 const common={source:'sunless-runtime',updatedAt:now,status:'working',missionId:raw.mission,requestId:raw.goal};
 const parent={...common,id:raw.parent,agent:6,depth:0,title:'FIXTURE_RAW_PARENT'};
 const child={...common,id:raw.child,agent:slot,depth:1,parentTaskId:invalid?'unknown-parent':raw.parent,title:'FIXTURE_RAW_CHILD',status,turnId:accepted?'FIXTURE_ACCEPTED_TURN':undefined};
 const dot={id:'synthetic-dot-task',source:'dot',agent:0,title:'FIXTURE_RAW_DOT',status:'working',updatedAt:now};
 window.qaLedger??=[];window.qaRevision??=0;
 if(type!=='none')window.qaLedger.push({kind:type,taskId:type==='delegated'?child.id:dot.id,at:new Date(Math.min(Date.now(),receipt)).toISOString(),detail:'FIXTURE_RAW_EVENT'});
 const events=[...window.qaLedger];if(repeat&&events.length)events.push({...events.at(-1)});
 SunlessBridge.receive({type:'state',state:{revision:++window.qaRevision,tasks:[parent,child,dot],requests:[{id:raw.goal,goal:'FIXTURE_RAW_GOAL',title:'FIXTURE_RAW_GOAL',status:'working',updatedAt:now}],missions:[{id:raw.mission}],events}});
},{raw,type,slot,invalid,repeat,receipt,status,accepted});
const resetLedger=p=>p.evaluate(()=>window.qaLedger=[]);
const selectors={
 point:process.env.SUNLESS_QA_ROSTER_POINT||'.sl-core-local-shadow-point,[data-local-shadow-point]',
 edge:process.env.SUNLESS_QA_ROSTER_EDGE||'.sl-core-local-shadow-stem',
 lightning:process.env.SUNLESS_QA_LIGHTNING||'.sl-core-active-bolt-spine',
};
const inspect=async(p,animation=false)=>panel(p).evaluate((lane,{animation,selectors})=>{
 const svg=lane.querySelector('.sl-core-graph-wrap svg');if(!svg)return {issue:'SVG absent'};
 const names=SunlessUI.getAgents().slice(0,6).map(a=>a.name);
 const screen=(e,x,y)=>{const t=e.getScreenCTM();if(!t)return null;const q=new DOMPoint(x,y).matrixTransform(t);return [q.x,q.y];};
 const center=e=>{if(!e)return null;const b=e.getBBox();return screen(e,b.x+b.width/2,b.y+b.height/2);};
 const pathEnds=e=>{if(!e?.getPointAtLength)return [];const l=e.getTotalLength();return [0,l].map(t=>{const q=e.getPointAtLength(t);return screen(e,q.x,q.y);});};
 const nodes=names.map(name=>{
  const labels=[...svg.querySelectorAll('text')].filter(t=>t.textContent.trim()===name);
  const slot=[...svg.querySelectorAll('g.sl-core-local-shadow-slot')].filter(g=>g.getAttribute('aria-label')?.startsWith(name+' ·')); const label=labels[0];const grp=slot[0]||label?.closest?.('g');
  const point=grp?.querySelector(selectors.point)||grp?.querySelector('circle')||null;
  const rect=(label||point)?.getBoundingClientRect();
  return {name,count:slot.length||labels.length,title:slot[0]?.querySelector('title')?.textContent,position:center(point),foot:point&&screen(point,0,0),label:rect?[rect.x,rect.y,rect.right,rect.bottom]:null};
 });
 const svgBox=svg.getBoundingClientRect();
 const actorNode=e=>e?.querySelector('circle:not([class*="halo"]):not([class*="signal"]), polygon,rect');
 const providers=[...svg.querySelectorAll('g[data-agent-key]')].map(g=>({key:g.getAttribute('data-agent-key'),point:center(actorNode(g))}));
 const edgeAlpha=e=>{const css=getComputedStyle(e);const alpha=css.stroke.match(/rgba?\([^)]*[,/]\s*([\d.]+%?)\s*\)$/);const hasAlpha=/^rgba\(| \/ /.test(css.stroke);let surface=1;for(let n=e;n&&n!==svg;n=n.parentElement)surface*=+getComputedStyle(n).opacity;return surface*+css.strokeOpacity*(alpha&&hasAlpha?(alpha[1].endsWith('%')?parseFloat(alpha[1])/100:+alpha[1]):1);};
 const edges=[...svg.querySelectorAll(selectors.edge)].map(e=>({ends:pathEnds(e),alpha:edgeAlpha(e)}));
 const trunks=[...svg.querySelectorAll('.sl-core-local-shadow-trunk')].map(e=>({ends:pathEnds(e),alpha:edgeAlpha(e)})); const strokes=[...svg.querySelectorAll(selectors.lightning)];
 const datum={nodes,providers,edges,trunks,svgBox:[svgBox.x,svgBox.y,svgBox.right,svgBox.bottom],strokeCount:strokes.length,beads:svg.querySelectorAll('animateMotion,.sl-core-assignment-accent-marker').length};
 if(!animation||strokes.length!==1)return datum;
 const stroke=strokes[0],d=stroke.getAttribute('d')||'',ends=pathEnds(stroke),computed=getComputedStyle(stroke);
 const active=stroke.getAnimations().find(a=>a.effect?.target===stroke);
 const matrix=stroke.getScreenCTM();
 const motion={d,ends,width:parseFloat(computed.strokeWidth)*Math.hypot(matrix.a,matrix.b),stroke:computed.stroke,vectorEffect:computed.vectorEffect,animationName:active?.animationName||null};
 if(active){
  active.pause();motion.time=Number(active.effect.getTiming().duration);motion.iterations=active.effect.getTiming().iterations;
  motion.positions=[0,.14,.27,.36,.48,.75,.999].map(f=>{active.currentTime=f*motion.time;return {dash:parseFloat(getComputedStyle(stroke).strokeDashoffset),alpha:+getComputedStyle(stroke).opacity};});
 }
 return {...datum,motion};
},{animation,selectors});
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const roster=(d)=>{
 assert.equal(d.nodes.length,6);assert.ok(d.nodes.every(n=>n.count===1&&n.position),'exactly one point and label per configured shadow');
 assert.deepEqual(d.providers.map(x=>x.key).sort(),['dot','grok-build','sunless']);
 assert.equal(d.edges.length,6,'one muted physical connector per local shadow');
 const sunless=d.providers.find(x=>x.key==='sunless').point;
 assert.equal(d.trunks.length,1);assert.ok(dist(sunless,d.trunks[0].ends[0])<2);
 const junction=d.trunks[0].ends[1];assert.ok(d.edges.every(x=>dist(x.ends[0],junction)<.5));
 assert.ok(d.trunks[0].alpha>0&&d.trunks[0].alpha<=.55);
 for(const node of d.nodes){
  const [x,y,r,b]=node.label,[sx,sy,sr,sb]=d.svgBox;
  assert.ok(x>=sx-1&&y>=sy-1&&r<=sr+1&&b<=sb+1,'readable bounded '+node.name+' label');
  assert.equal(node.title,node.name+' · Sunless local slot');
  assert.ok(d.nodes.every(other=>other===node||r<=other.label[0]||x>=other.label[2]||b<=other.label[1]||y>=other.label[3]),'no local label overlaps '+node.name);
  assert.ok(d.providers.every(provider=>dist(provider.point,node.position)>6),'no local point coincides with provider point');
  assert.equal(d.edges.filter(edge=>edge.ends.length===2&&dist(edge.ends[0],junction)+dist(edge.ends[1],node.foot)<1.5).length,1,'physical connector belongs only to Sunless and '+node.name);
 }
 assert.ok(d.edges.every(e=>e.alpha>0&&e.alpha<=.55),'all six edges faint rather than an active status indication');
};
const coordinates=d=>d.nodes.map(n=>[n.name,n.position]);
function sameRoster(before,after){
 assert.deepEqual(after.nodes.map(n=>n.name),before.nodes.map(n=>n.name));
 for(let i=0;i<before.nodes.length;i++)assert.ok(dist(before.nodes[i].position,after.nodes[i].position)<.6,'roster position moved for '+before.nodes[i].name);
}
const charge = p => panel(p).evaluate(lane => [...lane.querySelectorAll('.sl-core-shadow-charge')].map(g => ({
 slot:g.dataset.shadowSlot, position:g.getAttribute('transform'),
 arcs:[...g.querySelectorAll('.sl-core-shadow-charge-arc')].map(a=>a.getAttribute('transform')),
 hidden:g.getAttribute('aria-hidden'),
})));
async function checkStrikeMotion(p){
 const data=await panel(p).evaluate(async lane=>{
  const frames=[];
  for(let i=0;i<62;i++){
   await new Promise(requestAnimationFrame);
   const group=lane.querySelector('.sl-core-active-bolt[data-shadow-slot="2"]');
   if(!group){if(frames.length)break;continue;}
   const tip=group.querySelector('.sl-core-strike-head');
   const ct=tip?.getScreenCTM();
   if(!ct)continue;
   const b=tip.getBBox();
   const q=new DOMPoint(b.x+b.width/2,b.y+b.height/2).matrixTransform(ct);
   frames.push([q.x,q.y]);
  }
  return frames;
 });
 assert.ok(data.length>=4,'multiple actual frames show the moving strike leader');
 assert.ok(dist(data[0],data.at(-1))>=20,'leader travels visibly instead of static fading');
}
async function checkAmbient(p, scenario) {
 const sample = () => panel(p).evaluate(lane => {
  const svg = lane.querySelector('.sl-core-graph');
  const shadows = [...svg.querySelectorAll('.sl-core-shadow-orbit-slot')].sort((a,b) => a.dataset.shadowSlot.localeCompare(b.dataset.shadowSlot));
  const hovers = [...svg.querySelectorAll('.sl-core-provider-hover-icon')];
  return {
   orbit: shadows.map(e => [e.getAttribute('transform'), svg.querySelector('.sl-core-shadow-orbit-label[data-shadow-slot="' + e.dataset.shadowSlot + '"]')?.getAttribute('transform')]),
   hover: hovers.map(e => e.getAttribute('transform')),
   anchor: hovers.map(e => e.parentNode.querySelector('.sl-core-hub-base').getBBox().x),
  };
 });
 const a=await sample();
 assert.equal(a.orbit.length,6); assert.equal(a.hover.length,2);
 assert.ok(a.orbit.every(([slot,label])=>slot===label),'whole labels follow the matching slot');
 await p.waitForTimeout(520);
 const b=await sample();
 if(scenario==='reduced') { assert.deepEqual(b,a); return; }
 assert.ok(b.orbit.every(([slot,label],i)=>slot===label&&slot!==a.orbit[i][0]),'all six move continuously and labels stay aligned');
 assert.ok(b.hover.every((t,i)=>/^translate\(0 /.test(t)&&t!==a.hover[i]));
 assert.deepEqual(a.anchor,b.anchor,'provider bases never leave their fixed positions');
 const toggle=panel(p).locator('.sl-core-ambient-toggle');
 await toggle.focus(); await p.keyboard.press('Enter');
 assert.equal(await toggle.getAttribute('aria-pressed'),'true');
 const frozen=await sample();
 await p.waitForTimeout(350); assert.deepEqual(await sample(),frozen,'pause freezes all ambient motion, not event behavior');
}

async function run(p,scenario,baseline,width){
 await panel(p).waitFor();
 if(!baseline) {
  if(scenario==='live'||scenario==='reduced') await checkAmbient(p,scenario);
  else await panel(p).locator('.sl-core-ambient-toggle').click();
 }
 const initial=await inspect(p);
 if(baseline){
  assert.equal(initial.nodes.filter(n=>n.count===1).length,0);
  await connect(p);await send(p);await later();await send(p,'delegated');
  await assignmentText(p,'Nightmare');
  const d=await inspect(p);assert.equal(d.nodes.filter(n=>n.count===1).length,1);assert.equal(d.beads>0,true);
  assert.equal(d.strokeCount,0);return;
 }
 roster(initial);assert.equal(initial.strokeCount,0);assert.equal(initial.beads,0);
 await p.evaluate(()=>SunlessBridge.receive({type:'runtime',status:'ready'}));
 await connect(p);
 if(scenario==='boot'){
  await send(p,'delegated');await assignmentText(p,'Nightmare');
 }else{
  await send(p);sameRoster(initial,await inspect(p));
  if(scenario==='reconnect'){await connect(p,false);const d=await inspect(p);roster(d);sameRoster(initial,d);assert.equal(d.strokeCount,0);await connect(p);}
  if(scenario==='hidden')await p.locator('#viewRealm').click();
  if(scenario==='live'){
   await p.evaluate(()=>{const iso=n=>new Date(Date.now()+n).toISOString();SunlessBridge.receive({type:'externalActivity',connected:true,readAt:iso(0),items:[{source:'sdk',taskId:'fixture-sdk',label:'Fixture separate provider',state:'running',observedAt:iso(-30),heartbeatAt:iso(-30)}]});});
   const providerEvidence=await inspect(p);roster(providerEvidence);sameRoster(initial,providerEvidence);assert.equal(providerEvidence.strokeCount,0);
   await panel(p).locator('button.sl-core-agent-btn[data-agent-key="sunless"]').focus();
  }
  await later();await send(p,'delegated',2,{invalid:scenario==='invalid'});
  if(scenario==='hidden')await p.locator('#viewCore').click();
 }
 if(scenario==='live'){
  assert.equal((await inspect(p)).strokeCount,0,'queued does not show a bolt');
  await send(p,'none',2,{status:'working'});assert.equal((await inspect(p)).strokeCount,0,'working without acceptance');
  await panel(p).locator('.sl-core-ambient-toggle').click();
  await send(p,'none',2,{status:'working',accepted:true});
  await checkStrikeMotion(p);
  await panel(p).locator('.sl-core-active-bolt').waitFor({state:'detached',timeout:1800});
  const working=await charge(p);assert.equal(working.length,1);assert.equal(working[0].slot,'2');
  assert.equal(await panel(p).locator('.sl-core-local-shadow-stem[data-shadow-slot="2"]:visible').count(),0,'no remaining tether to working shadow');
  await send(p,'none',2,{status:'working',accepted:true,repeat:true});
  await p.waitForTimeout(400);assert.equal((await inspect(p)).strokeCount,0,'duplicate ledger never replays the strike');
  assert.notDeepEqual((await charge(p))[0].arcs,working[0].arcs,'local arcs move after the bolt has already cleared');
  await send(p,'none',2,{status:'blocked',accepted:true}); assert.deepEqual(await charge(p),[]);
  await send(p,'none',2,{status:'working',accepted:true}); assert.equal((await charge(p)).length,1);
  assert.equal((await inspect(p)).strokeCount,0,'resuming a previously accepted turn does not strike again');
  await send(p,'none',2,{status:'complete',accepted:true});
  assert.deepEqual(await charge(p),[]);
  assert.equal((await inspect(p)).strokeCount,0);await assignmentText(p,'Nightmare');
 }else{
  if(scenario==='invalid')assert.equal((await state(p)).delegations,0);
  else await assignmentText(p,'Nightmare');
  const d=await inspect(p);roster(d);sameRoster(initial,d);
  assert.equal(d.strokeCount,0);assert.equal(d.beads,0);
  assert.deepEqual(await charge(p),[]);
  if(scenario==='reduced'){
   await send(p,'none',2,{status:'working',accepted:true});
   const frozen=await charge(p);assert.equal(frozen.length,1);
   assert.equal((await inspect(p)).strokeCount,0,'reduced motion is static status, not a strike');
   await p.waitForTimeout(350);assert.deepEqual(await charge(p),frozen,'reduced motion keeps status without movement');
   await send(p,'none',2,{status:'blocked',accepted:true});assert.deepEqual(await charge(p),[]);
  }
 }
}
async function main(){
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port+'/';
 const b=await chromium.launch({channel:'chrome',headless:true});
 const failures=[];const baseline=process.env.SUNLESS_QA_EXPECT_BASELINE==='1';
 try{for(const width of [390,1280])for(const scenario of (baseline?['live']:['live','boot','reconnect','invalid','hidden','reduced'])){
   const p=await createPage(b,origin,{query:true,width,reducedMotion:scenario==='reduced'?'reduce':'no-preference'});
   p.setDefaultTimeout(4000);
   try{await run(p,scenario,baseline,width);await noRaw(p);assert.deepEqual(p.errs,[]);ok(width+' '+scenario);}
   catch(e){failures.push(width+' '+scenario);console.error('FAIL',width,scenario,e.stack);}finally{await p.close();}
 }}finally{await b.close();}
 console.log(JSON.stringify({passed:checks.length,failed:failures,isolatedBrowser:true}));
 if(failures.length)process.exitCode=1;
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
