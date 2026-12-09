// Responsive navigation and hit-testing in an isolated browser; no ledger writes.
const {chromium}=require(process.env.SUNLESS_PLAYWRIGHT_PATH||'playwright');
const assert=require('assert');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(process.env.SUNLESS_UI_URL||'http://127.0.0.1:8765');await page.waitForFunction(()=>window.SunlessAtlas?.ready);await page.emulateMedia({reducedMotion:'reduce'});
 const measurements=[];
 for(const [width,height] of [[320,740],[390,844],[768,1024],[834,1112]]){
  await page.setViewportSize({width,height});
  for(let id=0;id<6;id++){
   await page.evaluate(id=>SunlessUI.enterWorkspace(id),id);await page.waitForSelector('.film-room.is-ready');
   const result=await page.evaluate(()=>{
    const targets=selector=>[...document.querySelectorAll(selector)].map(el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {label:el.getAttribute('aria-label'),x:r.x,y:r.y,w:r.width,h:r.height,hit:el.contains(hit),inside:r.x>=58&&r.right<=innerWidth&&r.y>=74&&r.bottom<=innerHeight};});
    const names=[...document.querySelectorAll('.film-actor-name')].map(el=>{const r=el.getBoundingClientRect(),parent=el.closest('button');return {name:el.textContent,hits:[.1,.5,.9].every(x=>parent.contains(document.elementFromPoint(r.x+r.width*x,r.y+r.height/2)))};});
    return {stations:targets('.film-station'),names,overflow:document.documentElement.scrollWidth>innerWidth};
   });
   result.stations.forEach(s=>assert(s.inside&&s.hit&&s.w>=44&&s.h>=44,`${width}px room ${id}: ${JSON.stringify(s)}`));
   result.names.forEach(n=>assert(n.hits,`${width}px room ${id}: ${n.name} target overlap`));assert(!result.overflow);measurements.push({width,room:id,stations:result.stations.length,actors:result.names.length});
  }
  await page.evaluate(()=>SunlessUI.leaveWorkspace());
  if(width>700){const overlap=await page.evaluate(()=>document.querySelector('.brand').getBoundingClientRect().right>document.querySelector('#viewNav').getBoundingClientRect().left);assert(!overlap,`${width}px header overlap`);}
 }
 await page.evaluate(()=>SunlessUI.enterWorkspace(2));await page.waitForSelector('.film-room.is-ready');
 await page.evaluate(()=>{document.querySelector('#runtimeApproval').showModal();document.querySelector('#approvalDecline').focus();});await page.keyboard.press('4');assert.equal(await page.evaluate(()=>SunlessUI.getWorkspace()),2);await page.evaluate(()=>document.querySelector('#runtimeApproval').close());
 await page.evaluate(()=>SunlessQuickFind.open());await page.locator('#quickClose').focus();await page.keyboard.press('6');assert.equal(await page.evaluate(()=>SunlessUI.getWorkspace()),2);await page.keyboard.press('Escape');
 await page.evaluate(()=>SunlessCommand.open());await page.locator('#workFilters button').first().focus();await page.keyboard.press('2');assert(await page.locator('#commandCenter').isVisible());assert.equal(await page.evaluate(()=>SunlessUI.getWorkspace()),2);
 await page.evaluate(()=>SunlessUI.leaveWorkspace());await page.locator('#viewRealm').focus();await page.keyboard.press('2');assert.equal(await page.evaluate(()=>SunlessUI.getWorkspace()),1);
 assert.deepEqual(errors,[]);console.log(JSON.stringify({result:'PASS',checks:['72 station bounds and center hits','Actor-name hit regions','Portrait tablet header','Modal digit isolation','Finder digit isolation','Command digit isolation','Realm shortcuts remain usable','No horizontal overflow'],measurements,errors,ledgerWrites:0},null,2));await browser.close();
})().catch(e=>{console.error(e);process.exit(1);});
