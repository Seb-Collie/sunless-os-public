// Continuous-village browser regression. Fresh in-page fixtures only; no live store.
// Run only after the implementation owner confirms the scene is ready.
const {chromium}=require(process.env.SUNLESS_PLAYWRIGHT_PATH||'playwright');
const fs=require('fs'),path=require('path');
const baseURL=process.env.SUNLESS_UI_URL||'http://127.0.0.1:8765';
const planPath=path.resolve(__dirname,'../../reports/village-v1/verification-plan.md');
const viewports=[[1360,872],[800,600],[390,844],[390,568],[320,740]];
const travelTimeout=Number(process.env.SUNLESS_VILLAGE_TRAVEL_TIMEOUT)||15000;
const report={checks:[],geometry:[],motion:[],errors:[],blockedRequests:[],nativeMessages:[],ledgerWrites:0,startedAt:new Date().toISOString()};
function check(scope,name,pass,details){report.checks.push({scope,name,pass:!!pass,...(details===undefined?{}:{details})});}
const frames=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
const wait=(page,fn,arg,timeout=5000)=>page.waitForFunction(fn,arg,{timeout});
const delta=(a,b)=>Math.max(...['x','y','width','height'].map(key=>Math.abs(a[key]-b[key])));
const worldDistance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
async function ready(page){await wait(page,()=>window.SunlessVillage?.ready&&window.SunlessUI&&window.SunlessBridge&&document.querySelectorAll('.village-district').length===6,null,15000);await frames(page);}
async function fixture(page,{status='queued',phase='waiting',hub=4,source='sunless-runtime',children=[],age=0}={}){
 const result=await page.evaluate(({status,phase,hub,source,children,age})=>{
  const stamp=new Date(Date.now()-age).toISOString(),parent={id:'village-fixture-leader',title:'Village fixture leader',agent:3,hub,status,phase,source,depth:1,createdAt:stamp,updatedAt:stamp,artifacts:[]};
  const tasks=[parent,...children.map((child,index)=>({id:`village-fixture-helper-${index}`,title:`Village fixture helper ${index}`,parentTaskId:parent.id,agent:3,hub,depth:2,status:'working',phase:'writing',source:'sunless-runtime',createdAt:stamp,updatedAt:stamp,artifacts:[],...child}))];
  const state={version:1,revision:++window.__villageRevision,tasks,requests:[],missions:[],events:[]};
  SunlessBridge.receive({type:'state',state});
  window.__villageFixture=JSON.parse(JSON.stringify(state));
  return{state,expected:SunlessWork.agentStates(tasks,SunlessUI.getAgents()).find(actor=>actor.agent===3)};
 },{status,phase,hub,source,children,age});
 await frames(page);return result;
}
async function actor(page){return page.evaluate(()=>{const a=SunlessVillage.diagnostics.actors.find(actor=>actor.agent===3);return a?JSON.parse(JSON.stringify(a)):null;});}
async function pushLeader(page,{status='working',phase='executing',hub=4,taskId='village-fixture-leader'}={}){return page.evaluate(({status,phase,hub,taskId})=>{const stamp=new Date().toISOString(),parent={id:taskId,title:'Village fixture leader',agent:3,hub,status,phase,source:'sunless-runtime',depth:1,createdAt:stamp,updatedAt:stamp,artifacts:[]};const state={version:1,revision:++window.__villageRevision,tasks:[parent],requests:[],missions:[],events:[]};SunlessBridge.receive({type:'state',state});window.__villageFixture=JSON.parse(JSON.stringify(state));return SunlessWork.agentStates(state.tasks,SunlessUI.getAgents()).find(s=>s.agent===3);},{status,phase,hub,taskId});}
async function sameWorld(page){return page.evaluate(()=>{const scene=document.querySelector('#villageScene'),world=scene?.querySelector('.village-world'),ground=world?.querySelector('.village-ground');const src=ground&&(ground.currentSrc||ground.src||ground.getAttribute('src'));return scene===__villageScene&&world===__villageWorld&&ground===__villageGround&&src===__villageGroundSource;});}
async function selected(page,id){
 await wait(page,id=>SunlessVillage.selectedDistrict===id,id);
 await frames(page);
 return page.evaluate(id=>{
  const shown=[...document.querySelectorAll('.village-cutaway')].filter(node=>!node.hidden&&getComputedStyle(node).display!=='none'&&getComputedStyle(node).visibility!=='hidden');
  return {selected:SunlessVillage.selectedDistrict,cutaways:shown.map(n=>n.dataset.district),expanded:[...document.querySelectorAll('.village-district')].map(n=>[n.dataset.district,n.getAttribute('aria-expanded')]),workspace:SunlessUI.getWorkspace()};
 },id);
}
async function overviewGeometry(page){return page.evaluate(()=>{
 const targets=[...document.querySelectorAll('.village-district')].map(el=>{const r=el.getBoundingClientRect();return{id:el.dataset.district,tag:el.tagName,label:el.getAttribute('aria-label')||el.textContent.trim(),x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom,inside:r.x>=-.5&&r.y>=-.5&&r.right<=innerWidth+.5&&r.bottom<=innerHeight+.5,hit:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),tabIndex:el.tabIndex};});
 const overlaps=[];for(let i=0;i<targets.length;i++)for(let j=i+1;j<targets.length;j++){const a=targets[i],b=targets[j];if(Math.min(a.right,b.right)-Math.max(a.x,b.x)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.y,b.y)>1)overlaps.push([a.id,b.id]);}
 return{width:innerWidth,height:innerHeight,targets,overlaps,overflow:document.documentElement.scrollWidth>innerWidth};
});}
async function geometryCase(page,width,height){
 const scope=`navigation ${width}×${height}`;await page.setViewportSize({width,height});await page.evaluate(()=>SunlessUI.leaveWorkspace());await selected(page,null);
 const geometry=await overviewGeometry(page);report.geometry.push(geometry);
 check(scope,'Six native district targets are readable, in bounds and hit-testable',geometry.targets.length===6&&geometry.targets.every(t=>t.tag==='BUTTON'&&t.label&&t.tabIndex>=0&&t.inside&&t.hit&&t.width>=43.9&&t.height>=43.9),geometry.targets);
 check(scope,'District target rectangles do not overlap',geometry.overlaps.length===0,geometry.overlaps);check(scope,'No horizontal document overflow',!geometry.overflow);
 for(let id=0;id<6;id++){
  const district=page.locator(`.village-district[data-district="${id}"]`),before=await district.boundingBox();
  await district.hover();await frames(page);const hovered=await district.boundingBox();
  await page.mouse.move(before.x+before.width/2,before.y+before.height/2);await page.mouse.down();const pressed=await district.boundingBox();
  const downSelection=await page.evaluate(()=>SunlessVillage.selectedDistrict);await page.mouse.move(1,1);await page.mouse.up();
  check(scope,`District ${id} target stays fixed on hover/press`,delta(before,hovered)<.65&&delta(before,pressed)<.65,{before,hovered,pressed});
  check(scope,`District ${id} cancelled press does not navigate`,downSelection===null&&await page.evaluate(()=>SunlessVillage.selectedDistrict===null));
  await district.click();const state=await selected(page,id);
  check(scope,`District ${id} has one matching cutaway and expanded state`,state.cutaways.length===1&&state.cutaways[0]===String(id)&&state.expanded.every(([district,expanded])=>expanded===String(Number(district)===id))&&state.workspace===id,state);
  check(scope,`District ${id} preserves shared scene/image identity`,await sameWorld(page));
  const stations=await page.locator('#villageStations [data-station]').evaluateAll(nodes=>nodes.map(node=>{const r=node.getBoundingClientRect();return{id:node.dataset.station,tag:node.tagName,label:node.getAttribute('aria-label')||node.textContent.trim(),width:r.width,height:r.height,inside:r.x>=0&&r.y>=0&&r.right<=innerWidth+.5&&r.bottom<=innerHeight+.5,hit:node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};}));
  check(scope,`District ${id} exposes three usable local actions`,stations.length===3&&stations.every(s=>s.tag==='BUTTON'&&s.label&&s.width>=43.9&&s.height>=43.9&&s.inside&&s.hit),stations);
  await page.locator('#villageStations [data-station="0"]').click();await wait(page,()=>!document.querySelector('#panel').hidden);
  check(scope,`District ${id} inspection preserves the selected world`,await sameWorld(page)&&await page.evaluate(id=>SunlessVillage.selectedDistrict===id,id));
  await page.keyboard.press('Escape');await wait(page,()=>document.querySelector('#panel').hidden);
  check(scope,`District ${id} first Escape closes only details`,await page.evaluate(id=>SunlessVillage.selectedDistrict===id,id));
  await page.keyboard.press('Escape');const returned=await selected(page,null);
  check(scope,`District ${id} return restores exact invoking button`,await district.evaluate(node=>document.activeElement===node)&&returned.cutaways.length===0&&returned.expanded.every(([,expanded])=>expanded==='false'),returned);
  check(scope,`District ${id} return keeps the world image`,await sameWorld(page));
 }
 const keyboardTarget=page.locator('.village-district[data-district="2"]');await keyboardTarget.focus();await page.keyboard.press('Enter');await selected(page,2);await page.evaluate(()=>SunlessUI.leaveWorkspace());await selected(page,null);
 check(scope,'Keyboard selection and API return retain invoking focus',await keyboardTarget.evaluate(node=>document.activeElement===node));
 await page.evaluate(()=>{SunlessUI.enterWorkspace(0);SunlessUI.enterWorkspace(3);SunlessUI.enterWorkspace(1);});const rapid=await selected(page,1);
 check(scope,'Rapid selection keeps the latest district in the same scene',rapid.cutaways.join(',')==='1'&&await sameWorld(page),rapid);
 await page.evaluate(()=>SunlessUI.leaveWorkspace());await selected(page,null);
 console.log(`${scope}: ${report.checks.filter(c=>c.scope===scope&&!c.pass).length} failures`);
}
async function movementCase(page){
 const scope='motion and real work';await page.setViewportSize({width:1360,height:872});await page.evaluate(()=>SunlessUI.enterWorkspace(4));await selected(page,4);
 let data=await fixture(page),current=await actor(page);
 check(scope,'Queued task uses its recorded hub/status/phase',current&&current.hub===4&&current.status===data.expected.status&&current.phase===data.expected.phase,current);
 check(scope,'No synthetic helpers for a task without children',Array.isArray(current?.helpers)&&current.helpers.length===0,current?.helpers);
 const start=current;data=await fixture(page,{status:'working',phase:'reading'});
 await wait(page,start=>{const a=SunlessVillage.diagnostics.actors.find(a=>a.agent===3);return a.moving||Math.hypot(a.x-start.x,a.y-start.y,a.z-start.z)>.0001;},start,travelTimeout);
 await wait(page,()=>!SunlessVillage.diagnostics.actors.find(a=>a.agent===3).moving,null,travelTimeout);const reading=await actor(page);
 check(scope,'Reading changes world position with the real phase',worldDistance(start,reading)>.0001&&reading.status===data.expected.status&&reading.phase===data.expected.phase,{start,reading});
 await fixture(page,{status:'working',phase:'writing'});await wait(page,()=>SunlessVillage.diagnostics.actors.find(a=>a.agent===3).moving,null,travelTimeout);
 await page.locator('#pause').click();await wait(page,()=>!SunlessVillage.diagnostics.animationRunning);const paused=await actor(page);await page.waitForTimeout(180);const frozen=await actor(page);
 check(scope,'Pause freezes route coordinates and heading',worldDistance(paused,frozen)<1e-7&&Math.abs(paused.heading-frozen.heading)<1e-7,{paused,frozen});
 await page.locator('#pause').click();await wait(page,()=>SunlessVillage.diagnostics.animationRunning);await wait(page,paused=>{const a=SunlessVillage.diagnostics.actors.find(a=>a.agent===3);return Math.hypot(a.x-paused.x,a.y-paused.y,a.z-paused.z)>.0001;},paused,travelTimeout);
 check(scope,'Resume continues the actual route',true);
 await fixture(page,{status:'blocked',phase:'waiting'});const blocked=await actor(page);await page.waitForTimeout(150);const stillBlocked=await actor(page);
 check(scope,'Blocked work stops without claiming success',blocked.status==='blocked'&&!blocked.moving&&worldDistance(blocked,stillBlocked)<1e-7,{blocked,stillBlocked});
 data=await fixture(page,{status:'working',phase:'executing',children:[{status:'working',phase:'writing'},{status:'blocked',phase:'waiting'}]});current=await actor(page);
 const helperId=helper=>helper.taskId||helper.id;
 check(scope,'Two actual children retain exact identity and individual status',current.helpers?.length===2&&current.helpers.every(h=>data.state.tasks.some(t=>t.parentTaskId==='village-fixture-leader'&&t.id===helperId(h)&&t.status===h.status&&t.phase===h.phase)),current.helpers);
 check(scope,'A blocked child does not halt its working leader',current.status==='working'&&current.phase==='executing',current);
 await page.evaluate(()=>SunlessUI.enterWorkspace(1));await selected(page,1);const elsewhere=await actor(page);
 check(scope,'District navigation does not reassign real work or remove helpers',elsewhere.hub===4&&elsewhere.helpers.length===2&&elsewhere.phase==='executing',elsewhere);
 data=await fixture(page,{status:'working',phase:'executing',children:[{status:'unknown',phase:'waiting'}]});current=await actor(page);
 check(scope,'Uncertain helper stays uncertain and removed child disappears',current.helpers?.length===1&&helperId(current.helpers[0])==='village-fixture-helper-0'&&current.helpers[0].status==='unknown',current.helpers);
 data=await fixture(page,{status:'working',phase:'reading',hub:1});current=await actor(page);
 check(scope,'Only an explicit task assignment changes current hub',current.hub===1&&current.phase===data.expected.phase&&current.helpers.length===0,current);
 data=await fixture(page,{status:'working',phase:'writing',hub:4});await wait(page,()=>SunlessVillage.diagnostics.actors.find(a=>a.agent===3).moving,null,travelTimeout);
 await page.evaluate(()=>SunlessCommand.open());await wait(page,()=>!SunlessVillage.diagnostics.animationRunning);const commandPaused=await actor(page);await page.waitForTimeout(180);const commandStill=await actor(page);
 check(scope,'Command suspends the hidden world loop and travel',worldDistance(commandPaused,commandStill)<1e-7&&!await page.evaluate(()=>SunlessVillage.diagnostics.animationRunning),{commandPaused,commandStill});
 await page.evaluate(()=>SunlessUI.enterWorkspace(4));await selected(page,4);await wait(page,()=>SunlessVillage.diagnostics.animationRunning);
 check(scope,'Returning from Command resumes the same world',await sameWorld(page));
 await page.emulateMedia({reducedMotion:'reduce'});await wait(page,()=>SunlessVillage.diagnostics.reducedMotion===true);data=await fixture(page,{status:'working',phase:'reading'});await wait(page,()=>!SunlessVillage.diagnostics.actors.find(a=>a.agent===3).moving);const reduced=await actor(page);await page.waitForTimeout(180);const reducedStill=await actor(page);
 check(scope,'Reduced motion settles position while preserving work meaning',worldDistance(reduced,reducedStill)<1e-7&&reduced.status===data.expected.status&&reduced.phase===data.expected.phase&&!reduced.moving,{reduced,reducedStill});
 data=await fixture(page,{status:'working',phase:'writing',age:20*60*1000});current=await actor(page);
 check(scope,'Stale activity follows shared uncertainty semantics',current.status===data.expected.status&&current.phase===data.expected.phase&&!current.moving,{expected:data.expected,current});
 for(const [status,phase,source] of [['complete','reviewing','dot-hook'],['cancelled','waiting','sunless-runtime']]){data=await fixture(page,{status,phase,source});current=await actor(page);check(scope,`${source} ${status} preserves recorded semantics`,current.status===data.expected.status&&current.phase===data.expected.phase&&await page.evaluate(()=>JSON.stringify(SunlessBridge.lastState.tasks.map(t=>[t.id,t.status,t.source,t.phase,t.hub]))===JSON.stringify(__villageFixture.tasks.map(t=>[t.id,t.status,t.source,t.phase,t.hub]))),{current,expected:data.expected});}
 await page.emulateMedia({reducedMotion:'no-preference'});await wait(page,()=>!SunlessVillage.diagnostics.reducedMotion);report.motion.push({reading,paused,blocked,reduced});
}
const destKey=p=>p?`${p.x}\u0001${p.y}\u0001${p.z||0}`:null;
async function routeIdentityCase(page){
 const scope='route identity';await page.setViewportSize({width:1360,height:872});await page.evaluate(()=>SunlessUI.leaveWorkspace());await selected(page,null);
 await pushLeader(page,{status:'idle',phase:'waiting',hub:4});await frames(page);const settled=await actor(page);
 check(scope,'Route fixture begins settled with no delegated helpers',settled&&settled.helpers.length===0&&!settled.moving,settled);
 await page.evaluate(()=>SunlessUI.enterWorkspace(4));await selected(page,4);
 await fixture(page,{status:'working',phase:'executing',hub:4,children:[{status:'blocked',phase:'waiting'}]});const withHeld=await actor(page);
 check(scope,'Blocked delegated child is held without an active track',withHeld.helpers?.length===1&&withHeld.helpers[0].status==='blocked'&&!withHeld.helpers[0].moving,withHeld?.helpers);
 const errBeforeRemove=report.errors.length;
 await fixture(page,{status:'working',phase:'executing',hub:4,children:[]});const afterRemove=await actor(page);
 const helperDom=await page.evaluate(()=>[...document.querySelectorAll('.village-helper[data-task-id]')].map(n=>n.dataset.taskId));
 check(scope,'Removing held child does not throw and clears helpers map',report.errors.length===errBeforeRemove&&(afterRemove?.helpers?.length===0),{errorsSince:report.errors.slice(errBeforeRemove),helpers:afterRemove?.helpers});
 check(scope,'Removing held child leaves no orphan helper nodes',helperDom.length===0,helperDom);
 await pushLeader(page,{status:'working',phase:'executing',hub:4});await wait(page,()=>SunlessVillage.diagnostics.actors.find(a=>a.agent===3).moving,null,travelTimeout);
 const seqStart=await actor(page); check(scope,'Executing resolves to a committed world destination',seqStart.target&&seqStart.routeDestKey===destKey(seqStart.target),seqStart);
 await pushLeader(page,{status:'working',phase:'writing',hub:4});const midRetarget=await actor(page);
 check(scope,'Mid-travel retarget commits a new destination and travel sequence',midRetarget.travelSeq>seqStart.travelSeq&&destKey(midRetarget.target)!==destKey(seqStart.target)&&worldDistance(seqStart.target,midRetarget.target)>.5&&midRetarget.moving,{seqStart:seqStart.travelSeq,midRetarget:midRetarget.travelSeq,from:destKey(seqStart.target),to:destKey(midRetarget.target)});
 await wait(page,()=>!SunlessVillage.diagnostics.actors.find(a=>a.agent===3).moving,null,travelTimeout);await pushLeader(page,{status:'working',phase:'executing',hub:4});await wait(page,()=>SunlessVillage.diagnostics.actors.find(a=>a.agent===3).moving,null,travelTimeout);
 await wait(page,()=>!SunlessVillage.diagnostics.actors.find(a=>a.agent===3).moving,null,travelTimeout);
 const settledExec=await actor(page);await frames(page);await pushLeader(page,{status:'working',phase:'executing',hub:4});const seqDup=await actor(page);
 check(scope,'Same destination straight through does not replan travel',seqDup.travelSeq===settledExec.travelSeq&&seqDup.routeDestKey===settledExec.routeDestKey&&destKey(seqDup.target)===destKey(settledExec.target)&&!seqDup.moving,{settledExec:settledExec.travelSeq,seqDup:seqDup.travelSeq,routeDestKey:seqDup.routeDestKey});
 await wait(page,()=>!SunlessVillage.diagnostics.actors.find(a=>a.agent===3).moving,null,travelTimeout);
 const arrived=await actor(page);const travelBeforeWait=arrived.travelSeq;
 await pushLeader(page,{status:'working',phase:'waiting',hub:4});const waiting=await actor(page);
 check(scope,'Explicit waiting on a running state clears route identity and stops motion',waiting.phase==='waiting'&&!waiting.moving&&waiting.routeDestKey===null,{waiting});
 await frames(page);await pushLeader(page,{status:'working',phase:'executing',hub:4});const resumeSeq=await actor(page);
 check(scope,'Resume to the same world destination replans once after hold',resumeSeq.travelSeq===travelBeforeWait+1&&resumeSeq.routeDestKey===destKey(seqStart.target)&&destKey(resumeSeq.target)===destKey(seqStart.target),{travelBeforeWait,resumeSeq:resumeSeq.travelSeq,routeDestKey:resumeSeq.routeDestKey});
 await wait(page,()=>!SunlessVillage.diagnostics.actors.find(a=>a.agent===3).moving,null,travelTimeout);
 await pushLeader(page,{status:'working',phase:'executing',hub:4});const resumeDup=await actor(page);
 check(scope,'No extra unintended walking after resume settles',resumeDup.travelSeq===resumeSeq.travelSeq&&!resumeDup.moving,{resumeSeq:resumeSeq.travelSeq,resumeDup:resumeDup.travelSeq});
 await pushLeader(page,{status:'working',phase:'reviewing',hub:4});const seqReview=await actor(page);
 const sameWorldDest=destKey(seqReview.target)===destKey(resumeDup.target);
 check(scope,'Phase change that keeps the same world destination does not replan travel',!sameWorldDest||seqReview.travelSeq===resumeDup.travelSeq&&seqReview.routeDestKey===resumeDup.routeDestKey,{sameWorldDest,resumeDup:resumeDup.travelSeq,seqReview:seqReview.travelSeq,routeDestKey:seqReview.routeDestKey});
 const beforeWrite=seqReview;await pushLeader(page,{status:'working',phase:'writing',hub:4});await wait(page,()=>SunlessVillage.diagnostics.actors.find(a=>a.agent===3).moving,null,travelTimeout);const seqWrite=await actor(page);
 check(scope,'Normal retarget to a different world destination replans travel',seqWrite.travelSeq>beforeWrite.travelSeq&&destKey(seqWrite.target)!==destKey(beforeWrite.target)&&worldDistance(beforeWrite.target,seqWrite.target)>.5,{beforeWrite:beforeWrite.travelSeq,seqWrite:seqWrite.travelSeq});
 await page.emulateMedia({reducedMotion:'reduce'});await wait(page,()=>SunlessVillage.diagnostics.reducedMotion===true);
 const reducedBefore=await actor(page);await pushLeader(page,{status:'working',phase:'reading',hub:4});await wait(page,()=>!SunlessVillage.diagnostics.actors.find(a=>a.agent===3).moving);const reducedReading=await actor(page);
 check(scope,'Reduced motion commits destination identity without an active track',reducedReading.routeDestKey===destKey(reducedReading.target)&&!reducedReading.moving&&reducedReading.travelSeq===reducedBefore.travelSeq+1,{reducedBefore:reducedBefore.travelSeq,reducedReading:reducedReading.travelSeq});
 await page.emulateMedia({reducedMotion:'no-preference'});await wait(page,()=>!SunlessVillage.diagnostics.reducedMotion);
 console.log(`${scope}: ${report.checks.filter(c=>c.scope===scope&&!c.pass).length} failures`);
}
async function newGuardedContext(browser){
 const context=await browser.newContext({viewport:{width:1360,height:872}});
 await context.route('**/*',route=>{const request=route.request();if(!['GET','HEAD'].includes(request.method())||/\/\.sunless(?:\/|$)|\/bridge\//.test(new URL(request.url()).pathname)){report.blockedRequests.push({url:request.url(),method:request.method()});return route.abort();}return route.continue();});
 return context;
}
async function initVillagePage(context,{applyDefaultFixture=true}={}){
 const page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',error=>report.errors.push(error.message));await page.goto(baseURL);await ready(page);
 await page.evaluate(()=>{
  window.__villageScene=document.querySelector('#villageScene');window.__villageWorld=__villageScene.querySelector('.village-world');window.__villageGround=__villageWorld.querySelector('.village-ground');window.__villageGroundSource=__villageGround.currentSrc||__villageGround.src||__villageGround.getAttribute('src');
  window.__villageRevision=SunlessBridge.lastState?.revision||0;window.__villageNativeMessages=[];
  // Recording-only mock: unexpected actions cannot reach a native process.
  window.webkit={messageHandlers:{sunless:{postMessage(message){__villageNativeMessages.push(JSON.parse(JSON.stringify(message)));}}}};
 });
 if(applyDefaultFixture)await fixture(page);return page;
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const context=await newGuardedContext(browser);
  const page=await initVillagePage(context,{applyDefaultFixture:false});
  check('startup','Legacy room and atlas scripts are absent',await page.evaluate(()=>![...document.scripts].some(script=>/(?:immersive-rooms|realm-cinema)\.js(?:$|\?)/.test(script.src))));
  check('startup','Shared village image is decoded',await page.evaluate(()=>{const expected=SunlessVillageLayout.asset,g=__villageGround,src=g&&(g.currentSrc||g.src||g.getAttribute('src')||'');return g===__villageWorld.querySelector('.village-ground')&&g instanceof HTMLImageElement&&g.complete&&g.naturalWidth>0&&g.naturalHeight>0&&!!__villageGroundSource&&src===__villageGroundSource&&(src.endsWith(expected)||src.includes(expected));}));
  check('startup','Seven diagnostic actors have finite world coordinates',await page.evaluate(()=>SunlessVillage.diagnostics.actors.length===7&&SunlessVillage.diagnostics.actors.every(a=>['agent','hub','x','y','z','heading'].every(key=>Number.isFinite(a[key]))&&Array.isArray(a.helpers))));
  await fixture(page);
  const routeContext=await newGuardedContext(browser);
  const routePage=await initVillagePage(routeContext);
  try{await routeIdentityCase(routePage);}catch(error){check('route identity','Route identity fixture completed',false,error.message);}
  await routeContext.close();
  for(const [width,height] of viewports)try{await geometryCase(page,width,height);}catch(error){check(`navigation ${width}×${height}`,'Navigation fixture completed',false,error.message);await page.evaluate(()=>{SunlessUI.closePanel();SunlessUI.leaveWorkspace();}).catch(()=>{});}
  try{await movementCase(page);}catch(error){check('motion and real work','Motion fixture completed',false,error.message);}
  report.nativeMessages=await page.evaluate(()=>__villageNativeMessages);
  check('global','Navigation and inspection sent no native messages',report.nativeMessages.length===0,report.nativeMessages);check('global','The same scene and map survived every fixture',await sameWorld(page));await context.close();
 }catch(error){report.fatal=error.stack;}finally{
  await browser.close();check('global','No browser script errors',report.errors.length===0,report.errors);check('global','No attempted write/ledger requests',report.blockedRequests.length===0,report.blockedRequests);
  report.finishedAt=new Date().toISOString();report.failed=report.checks.filter(c=>!c.pass);report.passed=report.checks.length-report.failed.length;report.result=report.failed.length||report.fatal?'FAIL':'PASS';
  const previous=fs.readFileSync(planPath,'utf8').split('<!-- village-results -->')[0];
  const output=[previous.trim(),'','<!-- village-results -->','',`Runtime result: **${report.result}** — ${report.passed}/${report.checks.length} checks passed.`,``,`Run: ${report.startedAt} → ${report.finishedAt}. Fixtures stayed in page memory; ledger writes: 0.`,``,`| Scope | Check | Result |`,`| --- | --- | --- |`,...report.checks.map(c=>`| ${c.scope} | ${c.name} | ${c.pass?'Pass':'**Fail**'} |`)];
  if(report.fatal)output.push('','Harness error:','',`\`\`\`text\n${report.fatal}\n\`\`\``);
  for(const failure of report.failed)output.push('',`### ${failure.scope} — ${failure.name}`,'',`\`\`\`json\n${JSON.stringify(failure.details,null,2)}\n\`\`\``);
  fs.writeFileSync(planPath,output.join('\n')+'\n');console.log(JSON.stringify({result:report.result,passed:report.passed,total:report.checks.length,failed:report.failed,fatal:report.fatal,ledgerWrites:0,report:planPath},null,2));if(report.result==='FAIL')process.exitCode=1;
 }
})();
