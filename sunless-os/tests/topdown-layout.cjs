// Isolated static-preview regression checks. Never connects to or writes a live ledger.
// SUNLESS_PLAYWRIGHT_PATH=/private/tmp/sunless-ui-check/node_modules/playwright node sunless-os/tests/topdown-layout.cjs
const {chromium}=require(process.env.SUNLESS_PLAYWRIGHT_PATH||'playwright');
const fs=require('fs');
const path=require('path');
const crypto=require('crypto');
const url=process.env.SUNLESS_UI_URL||'http://127.0.0.1:8765';
const reportPath=process.env.SUNLESS_LAYOUT_REPORT||path.resolve(__dirname,'../../reports/topdown-v1/topdown-layout-results.json');
const viewports=[[1280,720],[1440,1000],[768,1024],[390,844],[390,600],[320,740]];
// Optional focused rerun preserves the completed interaction matrix and refreshes
// text clipping plus compact pressed-target measurements after a framing fix.
const recheck=process.argv.includes('--recheck-layout');
const report=recheck?JSON.parse(fs.readFileSync(reportPath,'utf8')):{startedAt:new Date().toISOString(),url,ledgerWrites:0,checks:[],rooms:[],overviews:[],finder:[],errors:[],blockedRequests:[]};
const sourceFiles=['immersive-rooms.js','topdown-theme.css','realm-cinema.js','quick-find.js','quick-find.css'];
const fingerprint=()=>Object.fromEntries(sourceFiles.map(file=>[file,crypto.createHash('sha256').update(fs.readFileSync(path.resolve(__dirname,'..',file))).digest('hex')]));
if(recheck)report.recheck={startedAt:new Date().toISOString(),sourceAtStart:fingerprint(),previousPassed:report.passed,previousFailures:report.failed.map(({scope,name})=>({scope,name})),headingMeasurements:[]};else report.sourceAtStart=fingerprint();
function check(scope,name,pass,details){const entry={scope,name,pass:!!pass,...(details===undefined?{}:{details})},index=recheck?report.checks.findIndex(c=>c.scope===scope&&c.name===name):-1;if(index>=0)report.checks[index]=entry;else report.checks.push(entry);}
function delta(a,b){return Math.max(...['x','y','width','height'].map(key=>Math.abs(a[key]-b[key])));}
async function nextFrames(page){await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));}
async function settledRoom(page,id){
 await page.waitForFunction(id=>{
  const room=document.querySelector('.film-room.is-ready'),image=room?.querySelector('.film-plate');
  return window.SunlessUI?.getWorkspace()===id&&room?.dataset.room===String(id)&&!room.inert&&image?.naturalWidth>0&&!document.querySelector('.film-transition-veil')&&!document.querySelector('#interior')?.hasAttribute('aria-busy');
 },id,{timeout:12000});
 await nextFrames(page);
}
async function measureRoom(page){return page.evaluate(()=>{
 const rect=el=>{const r=el.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom};};
 const inside=r=>r.x>=-.5&&r.y>=-.5&&r.right<=innerWidth+.5&&r.bottom<=innerHeight+.5;
 const visible=el=>{if(!el)return false;const r=el.getBoundingClientRect(),s=getComputedStyle(el);return r.width>0&&r.height>0&&s.visibility==='visible'&&s.display!=='none'&&Number(s.opacity)>0&&!el.closest('[hidden],[inert]');};
 const hit=(el,rx=.5,ry=.5)=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width*rx,r.y+r.height*ry));};
 const overlap=(a,b)=>Math.min(a.right,b.right)-Math.max(a.x,b.x)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.y,b.y)>1;
 const stations=[...document.querySelectorAll('.film-room .film-station')].map(el=>({label:el.getAttribute('aria-label'),rect:rect(el),inside:inside(rect(el)),hit:hit(el)}));
 const actors=[...document.querySelectorAll('.film-room .film-actor')].map(el=>{const name=el.querySelector('.film-actor-name');return{id:el.dataset.agent,rect:rect(el),inside:inside(rect(el)),hit:hit(el),name:{text:name.textContent,rect:rect(name),inside:inside(rect(name)),hits:[.1,.5,.9].map(x=>{const r=name.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width*x,r.y+r.height*.5));})}};});
 const groups={header:['.brand','#viewNav','#newGoal','#realmMenu'],workspace:['#workspaceBar h1','#backRealm','#workspaceDetails','.film-focus-toggle']};
 const labels={},overlaps=[];
 for(const [group,selectors] of Object.entries(groups)){
  labels[group]=selectors.map(selector=>({selector,el:document.querySelector(selector)})).filter(({el})=>visible(el)).map(({selector,el})=>{
   const range=document.createRange();range.selectNodeContents(el);const glyphs=range.getBoundingClientRect(),textRect={x:glyphs.x,y:glyphs.y,width:glyphs.width,height:glyphs.height,right:glyphs.right,bottom:glyphs.bottom};
   // A font's glyph box may exceed line-height without being clipped. Inspect
   // the painted text and clipping ancestors instead of equating scrollHeight
   // with readability (Avenir's 28px glyph box is taller than its 32px line box).
   let clipped=false;for(let node=el;node&&node!==document.body;node=node.parentElement){const style=getComputedStyle(node),box=node.getBoundingClientRect();if(style.overflowX!=='visible'&&(glyphs.x<box.x-1||glyphs.right>box.right+1))clipped=true;if(style.overflowY!=='visible'&&(glyphs.y<box.y-1||glyphs.bottom>box.bottom+1))clipped=true;}
   return{selector,rect:rect(el),textRect,inside:inside(rect(el)),fontSize:parseFloat(getComputedStyle(el).fontSize),textFits:inside(textRect)&&!clipped,hit:el.matches('button')?hit(el):true};
  });
  for(let i=0;i<labels[group].length;i++)for(let j=i+1;j<labels[group].length;j++){const a=labels[group][i],b=labels[group][j];if(overlap(a.rect,b.rect)||overlap(a.textRect,b.rect)||overlap(a.rect,b.textRect))overlaps.push([a.selector,b.selector]);}
 }
 const title=document.querySelector('#workspaceBar h1'),composition=document.querySelector('.film-composition'),plate=document.querySelector('.film-plate');
 return{room:SunlessUI.getWorkspace(),viewport:{width:innerWidth,height:innerHeight},stations,actors,labels,overlaps,title:{text:title.textContent,fontSize:parseFloat(getComputedStyle(title).fontSize)},composition:{rect:rect(composition),inside:inside(rect(composition)),plateRect:rect(plate),plateInside:inside(rect(plate)),imageComplete:plate.complete&&plate.naturalWidth>0},overflow:document.documentElement.scrollWidth>innerWidth};
});}
async function overview(page,scope){
 const data=await page.evaluate(()=>{
  const compact=innerWidth<=700,selector=compact?'#compactWorkspaces [data-room]':'.atlas-workspace';
  const targets=[...document.querySelectorAll(selector)].map(el=>{const r=el.getBoundingClientRect();return{id:compact?el.dataset.room:el.dataset.workspace,x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom,hit:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),inert:!!el.closest('[inert]')};});
  const overlaps=[];for(let i=0;i<targets.length;i++)for(let j=i+1;j<targets.length;j++){const a=targets[i],b=targets[j];if(Math.min(a.right,b.right)-Math.max(a.x,b.x)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.y,b.y)>1)overlaps.push([a.id,b.id]);}
  return{compact,targets,overlaps,inside:targets.every(r=>r.x>=0&&r.y>=0&&r.right<=innerWidth+.5&&r.bottom<=innerHeight+.5)};
 });
 report.overviews.push({scope,...data});
 check(scope,'Six overview targets are available',data.targets.length===6&&data.targets.every(t=>t.hit&&!t.inert),data.targets);
 check(scope,'Overview targets do not overlap',data.overlaps.length===0,data.overlaps);
 check(scope,'Overview targets stay in viewport',data.inside);
 const first=page.locator(data.compact?'#compactWorkspaces [data-room="0"]':'.atlas-workspace[data-workspace="0"]');
 const before=await first.boundingBox();await first.hover();await nextFrames(page);const hovered=await first.boundingBox();
 await page.mouse.move(before.x+before.width/2,before.y+before.height/2);await page.mouse.down();const pressed=await first.boundingBox();
 const stillHome=await page.evaluate(()=>SunlessUI.getWorkspace()===null);await page.mouse.move(1,1);await page.mouse.up();
 check(scope,'Overview hover/down/cancel does not navigate',stillHome&&await page.evaluate(()=>SunlessUI.getWorkspace()===null));
 check(scope,'Overview target remains fixed on hover/press',delta(before,hovered)<.6&&delta(before,pressed)<.6,{before,hovered,pressed});
}
async function roomInteractions(page,scope){
 const stations=page.locator('.film-room .film-station');let fixed=true;const measurements=[];
 for(let index=0;index<await stations.count();index++){
  const station=stations.nth(index),before=await station.boundingBox();await station.hover();await nextFrames(page);const hovered=await station.boundingBox();
  measurements.push({index,before,hovered});fixed&&=delta(before,hovered)<.6;
 }
 check(scope,'Station rectangles stay fixed on pointer hover',fixed,measurements);
 const first=stations.first(),before=await first.boundingBox(),workspace=await page.evaluate(()=>SunlessUI.getWorkspace());
 await page.mouse.move(before.x+before.width/2,before.y+before.height/2);await page.mouse.down();const pressed=await first.boundingBox();
 const hiddenOnDown=await page.locator('#panel').isHidden();await page.mouse.move(1,1);await page.mouse.up();
 check(scope,'Station press/cancel does not open details',hiddenOnDown&&await page.locator('#panel').isHidden());
 check(scope,'Station rectangle stays fixed while pressed',delta(before,pressed)<.6,{before,pressed});
 await first.click();await page.waitForFunction(()=>!document.querySelector('#panel').hidden);
 check(scope,'Station click opens its existing action',await page.locator('#panel').isVisible()&&await page.evaluate(id=>SunlessUI.getWorkspace()===id,workspace));
 await page.locator('#closePanel').click();await page.mouse.move(1,1);
}
async function finderCase(page,motion){
 const scope=`finder 390×400 ${motion}`;await page.setViewportSize({width:390,height:400});
 for(const context of ['realm','workspace']){
  if(context==='realm')await page.evaluate(()=>SunlessUI.leaveWorkspace());else{await page.evaluate(()=>SunlessUI.enterWorkspace(2));await settledRoom(page,2);}
  const opener=page.locator(context==='realm'?'#viewRealm':'.film-focus-toggle');await opener.focus();
  const before=await page.evaluate(()=>({workspace:SunlessUI.getWorkspace(),command:document.body.classList.contains('command-open'),opener:document.activeElement.id||document.activeElement.className}));
  await page.keyboard.press('Control+k');await page.waitForSelector('#quickFind[open]');
  const geometry=()=>page.evaluate(()=>{const out={};for(const id of ['quickQuery','quickClose']){const el=document.getElementById(id),r=el.getBoundingClientRect();out[id]={x:r.x,y:r.y,width:r.width,height:r.height,inside:r.x>=0&&r.right<=innerWidth&&r.y>=0&&r.bottom<=innerHeight,hit:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};}return out;});
  const initial=await geometry();await page.locator('#quickQuery').fill('no-result-unique-layout-fixture');const empty=await geometry();
  await page.keyboard.press('Enter');const afterEnter=await page.evaluate(()=>({open:document.querySelector('#quickFind').open,workspace:SunlessUI.getWorkspace(),command:document.body.classList.contains('command-open'),options:document.querySelectorAll('#quickResults [role=option]').length,hint:document.querySelector('#quickActionHint').hidden,active:document.activeElement.id}));
  check(scope,`${context}: no-result Enter is inert and has no action hint`,afterEnter.open&&afterEnter.workspace===before.workspace&&afterEnter.command===before.command&&afterEnter.options===0&&afterEnter.hint&&afterEnter.active==='quickQuery',afterEnter);
  await page.locator('#quickQuery').fill('');for(let i=0;i<7;i++)await page.keyboard.press('ArrowDown');const scrolled=await geometry();
  check(scope,`${context}: query and close geometry stay fixed`,['quickQuery','quickClose'].every(id=>delta(initial[id],empty[id])<.6&&delta(initial[id],scrolled[id])<.6),{initial,empty,scrolled});
  check(scope,`${context}: query/close remain reachable and close is 44px`,Object.values(scrolled).every(r=>r.inside&&r.hit)&&scrolled.quickClose.width>=44&&scrolled.quickClose.height>=44);
  await page.keyboard.press('Escape');await nextFrames(page);check(scope,`${context}: Escape restores opener focus`,await opener.evaluate(el=>document.activeElement===el));
  report.finder.push({motion,context,before,afterEnter,geometry:{initial,empty,scrolled}});
 }
}
(async()=>{
 fs.mkdirSync(path.dirname(reportPath),{recursive:true});
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  for(const motion of ['no-preference','reduce']){
   const context=await browser.newContext({reducedMotion:motion});
   // Static GET/HEAD assets are the only allowed requests. Any mutation is blocked.
   await context.route('**/*',route=>{const request=route.request(),pathname=new URL(request.url()).pathname;if(!['GET','HEAD'].includes(request.method())||/\/\.sunless(?:\/|$)|\/bridge\//.test(pathname)){report.blockedRequests.push({url:request.url(),method:request.method()});return route.abort();}return route.continue();});
   const page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',error=>report.errors.push({motion,message:error.message}));
   await page.goto(url);await page.waitForFunction(()=>window.SunlessAtlas?.ready&&window.SunlessQuickFind);
   check(motion,'Static fixture has no native message bridge',await page.evaluate(()=>!window.webkit?.messageHandlers?.sunless));
   for(const [width,height] of viewports){
    const scope=`${width}×${height} ${motion}`;await page.setViewportSize({width,height});await page.evaluate(()=>SunlessUI.leaveWorkspace());await nextFrames(page);
    if(recheck){
     if(width<=700)try{await overview(page,scope);}catch(error){check(scope,'Overview interaction completed',false,error.message);}
     for(let id=0;id<6;id++){
      await page.evaluate(id=>SunlessUI.enterWorkspace(id),id);await settledRoom(page,id);await page.mouse.move(1,1);const data=await measureRoom(page),roomScope=`${scope} room ${id}`;
      report.recheck.headingMeasurements.push({scope:roomScope,labels:data.labels,overlaps:data.overlaps,title:data.title});
      check(roomScope,'Title and primary controls fit without overlap',data.overlaps.length===0&&data.title.fontSize>=20&&Object.values(data.labels).flat().every(l=>l.inside&&l.textFits&&l.hit),{labels:data.labels,overlaps:data.overlaps,title:data.title});
     }
     console.log(`${scope}: focused framing recheck complete`);continue;
    }
    try{await overview(page,scope);}catch(error){check(scope,'Overview interaction completed',false,error.message);}
    for(let id=0;id<6;id++){
     const roomScope=`${scope} room ${id}`;
     try{
      // Navigation API preserves the test matrix even if an earlier target is occluded.
      await page.evaluate(id=>SunlessUI.enterWorkspace(id),id);await settledRoom(page,id);await page.mouse.move(1,1);
      const data=await measureRoom(page);report.rooms.push({scope:roomScope,...data});
      check(roomScope,'All station centers hit 44px targets inside viewport',data.stations.length===3&&data.stations.every(s=>s.hit&&s.inside&&s.rect.width>=43.9&&s.rect.height>=43.9),data.stations);
      check(roomScope,'Actor bodies and names are unoccluded',data.actors.length>0&&data.actors.every(a=>a.inside&&a.hit&&a.name.inside&&a.name.hits.every(Boolean)),data.actors);
      check(roomScope,'Composition and whole image plate fit viewport',data.composition.inside&&data.composition.plateInside&&data.composition.imageComplete,data.composition);
      check(roomScope,'Title and primary controls fit without overlap',data.overlaps.length===0&&data.title.fontSize>=20&&Object.values(data.labels).flat().every(l=>l.inside&&l.textFits&&l.hit),{labels:data.labels,overlaps:data.overlaps,title:data.title});
      check(roomScope,'No horizontal page overflow',!data.overflow);
      await roomInteractions(page,roomScope);
      await page.locator('#backRealm').click();await nextFrames(page);
      const returnFocus=await page.evaluate(id=>{const el=document.activeElement;return {correct:innerWidth<=700?el.matches(`#compactWorkspaces [data-room="${id}"]`):el.matches(`.atlas-workspace[data-workspace="${id}"]`),tag:el.tagName,class:el.className,id:el.dataset.workspace||el.dataset.room};},id);
      check(roomScope,'Return focuses the current overview workspace',returnFocus.correct,returnFocus);
     }catch(error){check(roomScope,'Room interaction completed',false,error.message);await page.evaluate(()=>{SunlessUI.closePanel();SunlessUI.leaveWorkspace();}).catch(()=>{});}
    }
    await page.evaluate(()=>{SunlessUI.enterWorkspace(0);SunlessUI.enterWorkspace(3);SunlessUI.enterWorkspace(1);});
    try{await settledRoom(page,1);const latest=await page.evaluate(()=>({workspace:SunlessUI.getWorkspace(),rooms:[...document.querySelectorAll('.film-room')].map(r=>r.dataset.room),image:document.querySelector('.film-plate')?.getAttribute('src'),busy:document.querySelector('#interior').hasAttribute('aria-busy')}));check(scope,'Rapid 0 → 3 → 1 navigation keeps only latest room',latest.workspace===1&&latest.rooms.length===1&&latest.rooms[0]==='1'&&latest.image.endsWith('/castle.png')&&!latest.busy,latest);}catch(error){check(scope,'Rapid navigation settled',false,error.message);}
    console.log(`${scope}: ${report.checks.filter(c=>c.scope.startsWith(scope)&&!c.pass).length} failures`);
   }
   if(!recheck)try{await finderCase(page,motion);}catch(error){check(`finder ${motion}`,'Finder checks completed',false,error.message);}
   await context.close();
  }
 }catch(error){report.fatal=error.stack;}finally{
  await browser.close();report.sourceAtEnd=fingerprint();report.sourceChangedDuringRun=JSON.stringify(report.sourceAtStart)!==JSON.stringify(report.sourceAtEnd);
  if(recheck){report.recheck.sourceAtEnd=fingerprint();report.recheck.finishedAt=new Date().toISOString();report.recheck.sourceChanged=JSON.stringify(report.recheck.sourceAtStart)!==JSON.stringify(report.recheck.sourceAtEnd);}
  check('global','No page script errors',report.errors.length===0,report.errors);check('global','No attempted ledger or mutation requests',report.blockedRequests.length===0,report.blockedRequests);
  report.finishedAt=new Date().toISOString();report.passed=report.checks.filter(c=>c.pass).length;report.failed=report.checks.filter(c=>!c.pass);report.result=report.failed.length||report.fatal?'FAIL':'PASS';
  fs.writeFileSync(reportPath,JSON.stringify(report,null,2));console.log(JSON.stringify({result:report.result,passed:report.passed,failed:report.failed.map(({scope,name})=>({scope,name})),fatal:report.fatal,rooms:report.rooms.length,sourceChangedDuringRun:report.sourceChangedDuringRun,reportPath},null,2));if(report.result==='FAIL')process.exitCode=1;
 }
})();
