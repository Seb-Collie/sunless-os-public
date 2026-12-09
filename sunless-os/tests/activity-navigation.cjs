'use strict';
const {chromium}=require(process.env.SUNLESS_PLAYWRIGHT_PATH||'playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  for(const width of [390,1280]){
   const page=await browser.newPage({viewport:{width,height:844}});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(process.env.SUNLESS_UI_URL||'http://127.0.0.1:8765');
   const nav=page.locator('#viewActivity'), panel=page.locator('#activityPanel'), command=page.locator('#commandCenter');
   await page.locator('#viewCommand').click();
   assert(await command.isVisible());
   await nav.focus();
   await page.keyboard.press('Enter');
   assert(await panel.isVisible(),'Activity is visible from Command');
   assert(await command.isHidden());
   assert.equal(await nav.getAttribute('aria-expanded'),'true');
   assert.equal(await page.evaluate(()=>document.activeElement.id),'closeActivity');
   assert(await panel.locator('#activityFeed').isVisible());
   assert(await panel.locator('#coreActivityStream').isVisible());
   await page.keyboard.press('Escape');
   assert(await panel.isHidden());
   assert.equal(await nav.getAttribute('aria-expanded'),'false');
   assert.equal(await page.evaluate(()=>document.activeElement.id),'viewActivity');
   await page.locator('#viewCore').click();
   assert(await page.locator('#coreLane').isVisible());
   await nav.click();
   assert(await panel.isVisible());
   assert(await page.locator('#coreLane').isHidden());
   await page.locator('#closeActivity').click();
   await page.locator('#viewRealm').click();
   assert(await panel.isHidden());
   assert.deepEqual(errors,[]);
   await page.close();
  }
  console.log('PASS: Command→Activity by keyboard, Core→Activity by click, close focus, narrow/desktop, old and recorded activity retained.');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
