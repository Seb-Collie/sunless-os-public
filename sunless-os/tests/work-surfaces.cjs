// Browser-only records and navigation; no native calls, submissions or ledger writes.
const {chromium}=require(process.env.SUNLESS_PLAYWRIGHT_PATH||'playwright');
const assert=require('assert'),fs=require('fs');
const now=new Date().toISOString(),longPrompt='Review the observatory layout and explain how the room can be clearer. '.repeat(12);
const state={version:1,revision:12000,events:[],requests:[],missions:[{id:'turn-a',goal:longPrompt,promptCaptures:[{id:'prompt-a',text:longPrompt,receivedAt:now}]}],tasks:[
 {id:'working-task',title:'Make helper movement easier to follow',agent:3,hub:4,status:'working',source:'fixture',detail:'Keep the current work state legible while a helper moves between its recorded stations.',createdAt:now,updatedAt:now,artifacts:[]},
 {id:'blocked-task',title:'Choose an observatory layout',agent:1,hub:2,status:'blocked',source:'fixture',detail:'A choice is needed before this task can continue.',createdAt:now,updatedAt:now,artifacts:[]},
 {id:'hook-task',title:longPrompt,agent:2,hub:5,status:'complete',source:'dot-hook',missionId:'turn-a',detail:'The observed turn ended.',createdAt:now,updatedAt:now,artifacts:[]}
]};
const luminance=c=>{const v=c.match(/[\d.]+/g).slice(0,3).map(Number).map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4});return v[0]*.2126+v[1]*.7152+v[2]*.0722;};
const ratio=(a,b)=>{const x=luminance(a),y=luminance(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true}),results=[],errors=[];
 for(const [width,height] of [[1440,1000],[768,1024],[390,844],[320,740],[390,600]]){
  const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'});page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>['GET','HEAD'].includes(route.request().method())?route.continue():route.abort());
  await page.goto(process.env.SUNLESS_UI_URL||'http://127.0.0.1:8765');await page.evaluate(s=>{SunlessBridge.receive({type:'state',state:s});SunlessCommand.open();},state);
  const first=await page.locator('.work-row').first().boundingBox(),center=await page.locator('#commandCenter').boundingBox();
  assert(first.y+60<=center.y+center.height,`No useful work visible at ${width}x${height}: first=${first.y}`);
  assert(!(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)),'Horizontal document overflow');
  const toggle=await page.locator('.internal-activity-option').boundingBox();assert(toggle.height>=44,'Internal activity target too small');
  await page.locator('.work-row').first().click();
  const colors=await page.locator('.work-row[aria-pressed=true]').evaluate(el=>({text:getComputedStyle(el.querySelector('small')).color,background:getComputedStyle(el).backgroundColor}));
  const contrast=ratio(colors.text,colors.background);assert(contrast>=4.5,'Selected record timestamp contrast '+contrast);
  if(width<=700){
   assert(await page.locator('#newGoal').isVisible(),'Global goal action missing');assert(!(await page.locator('#commandNew').isVisible()),'Duplicate phone goal action still takes a row');
   await page.locator('#workFilters button').first().focus();for(let i=0;i<4;i++){await page.keyboard.press('Tab');await page.waitForFunction(()=>{const a=document.activeElement.getBoundingClientRect(),b=document.querySelector('#workFilters').getBoundingClientRect();return a.left>=b.left&&a.right<=b.right;});}
   const filter=await page.locator('#workFilters button').last().boundingBox(),nav=await page.locator('#workFilters').boundingBox();
   assert(filter.x>=nav.x-1&&filter.x+filter.width<=nav.x+nav.width+1,`Keyboard filter is clipped at ${width}: ${JSON.stringify({filter,nav})}`);
  }
  await page.evaluate(()=>SunlessCommand.open('task','hook-task'));
  assert(await page.locator('#workDetail>.work-status').textContent()==='Turn ended','Hook stop labelled as goal success');
  assert(!(await page.locator('.work-facts dd').allTextContents()).some(text=>text===longPrompt),'Long prompt duplicated in facts');
  await page.locator('#goalTextToggle').click();assert.equal(await page.locator('#goalTextBody .work-description').textContent(),longPrompt);
  assert((await page.locator('#goalTextToggle').boundingBox()).height>=44,'Full prompt toggle too small');
  await page.locator('#promptHistoryToggle').click();assert.equal(await page.locator('#promptHistoryBody .work-description').textContent(),longPrompt);
  assert((await page.locator('#promptHistoryToggle').boundingBox()).height>=44,'History toggle too small');
  // A different parent prompt remains accessible through the existing disclosure pattern.
  const next=structuredClone(state);next.revision++;next.missions[0].promptCaptures=[];next.tasks[2].title='Review hierarchy';
  await page.evaluate(s=>SunlessBridge.receive({type:'state',state:s}),next);await page.locator('#turnContextToggle').click();assert.equal(await page.locator('#turnContextBody .work-description').textContent(),longPrompt);
  next.revision++;next.tasks[2].detail='An additional observed update.';await page.evaluate(s=>SunlessBridge.receive({type:'state',state:s}),next);
  assert(await page.locator('#turnContextToggle').getAttribute('aria-expanded')==='true','Turn disclosure collapsed during update');
  await page.evaluate(()=>SunlessUI.leaveWorkspace());await page.locator('#viewActivity').click();
  const close=await page.locator('#closeActivity').boundingBox(),all=await page.locator('#allAssignments').boundingBox();assert(close.width>=44&&close.height>=44,'Activity close too small');
  await page.locator('#activityFeed').evaluate(el=>{el.scrollTop=el.scrollHeight;});
  assert.deepEqual(await page.locator('#closeActivity').boundingBox(),close,'Activity close moved with reading');assert.deepEqual(await page.locator('#allAssignments').boundingBox(),all,'View all work moved with reading');
  assert(close.y>=118||width>700,'Close under mobile navigation');assert(all.y+all.height<=height-58,'View all work beneath footer');
  await page.locator('#closeActivity').click();assert(await page.evaluate(()=>document.activeElement.id==='viewActivity'),'Activity close lost opener');
  await page.evaluate(()=>SunlessUI.inspectShadow(3));
  const profileColors=await page.locator('#agentTasks .task-card').first().evaluate(el=>({text:getComputedStyle(el.querySelector('.muted')).color,background:getComputedStyle(el).backgroundColor}));
  const profileContrast=ratio(profileColors.text,profileColors.background);assert(profileContrast>=4.5,'Inspection timestamp contrast '+profileContrast);
  for(const selector of ['#homeHub','#newTask'])assert((await page.locator(selector).boundingBox()).height>=44,selector+' target too small');
  results.push({width,height,firstWorkTop:first.y,selectedTimestampContrast:contrast,inspectionTimestampContrast:profileContrast});await page.close();
 }
 assert.deepEqual(errors,[]);await browser.close();
 const report={result:'PASS',checks:['Useful work before fold','No page overflow','44px controls','Readable timestamps','Keyboard-reachable compact filters','Full prompts retained without duplicated metadata','Turn context expansion survives update','Fixed Activity close/footer','Opener focus preserved'],results,errors,ledgerWrites:0};
 fs.mkdirSync('reports/topdown-v2',{recursive:true});fs.writeFileSync('reports/topdown-v2/work-surfaces-results.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
})().catch(e=>{console.error(e);process.exit(1);});
