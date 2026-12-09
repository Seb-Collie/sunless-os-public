// Browser-only Activity fixtures; no native bridge, ledger access, or write requests.
// SUNLESS_PLAYWRIGHT_PATH=/private/tmp/sunless-ui-check/node_modules/playwright node sunless-os/tests/activity-stability.cjs
const {chromium}=require(process.env.SUNLESS_PLAYWRIGHT_PATH||'playwright');
const fs=require('fs'),path=require('path');
const reportFile=path.resolve(__dirname,'../../reports/topdown-v2/activity-stability.md');
const checks=[],errors=[],blockedRequests=[];
function check(scope,name,pass,detail){checks.push({scope,name,pass:!!pass,detail});}
const frames=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
// These fixtures exercise an attached bridge. A newly supplied ledger has a fresh receipt.
async function publish(page,state){await page.evaluate(state=>{window.SunlessBridge.receive({type:'health',bridgeReady:true,ledgerStatus:'ready'});window.SunlessBridge.lastState=structuredClone(state);window.dispatchEvent(new CustomEvent('sunless:agent-states',{detail:SunlessWork.agentStates(state.tasks,SunlessUI.getAgents())}));window.dispatchEvent(new CustomEvent('sunless:state',{detail:window.SunlessBridge.lastState}));},state);await frames(page);}
async function stats(page){return page.evaluate(()=>({mutations:__activityProbe.mutations.length,announcements:__activityProbe.announcements.slice(),focusEvents:__activityProbe.focusEvents.slice(),ids:[...document.querySelectorAll('#activityFeed [data-task]')].map(n=>n.dataset.task),count:document.querySelector('#workingCount').textContent,focused:document.activeElement?.dataset.task||document.activeElement?.id,selection:{text:getSelection().toString(),anchor:getSelection().anchorOffset,focus:getSelection().focusOffset},live:document.querySelector('#activityAnnouncement').textContent,scroll:document.querySelector('#activityFeed').scrollTop}));}
const reset=page=>page.evaluate(()=>{__activityProbe.mutations.length=0;__activityProbe.announcements.length=0;__activityProbe.focusEvents.length=0;});
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  for(const [width,height] of [[1440,1000],[390,844],[320,740]]){
   const scope=`${width}×${height}`,context=await browser.newContext({viewport:{width,height}});
   await context.route('**/*',route=>{const request=route.request();if(!['GET','HEAD'].includes(request.method())||/\/\.sunless(?:\/|$)|\/bridge\//.test(new URL(request.url()).pathname)){blockedRequests.push({url:request.url(),method:request.method()});return route.abort();}return route.continue();});
   const page=await context.newPage();page.on('pageerror',error=>errors.push({scope,message:error.message}));await page.goto(process.env.SUNLESS_UI_URL||'http://127.0.0.1:8765');await page.waitForFunction(()=>window.SunlessWork&&document.querySelector('#activityAnnouncement'));
   if(!await page.locator('link[href="work-surfaces.css"]').count())await page.addStyleTag({path:path.resolve(__dirname,'../work-surfaces.css')});
   const now=Date.now(),stamp=offset=>new Date(now+offset).toISOString();
   const state={revision:1,requests:[{id:'goal-fixture',goal:'A goal is not a working task',status:'claimed',updatedAt:stamp(0)}],missions:[],events:Array.from({length:200},(_,i)=>({id:`tool-event-${i}`,type:'tool'})),tasks:[
    {id:'alpha',agent:0,title:'Review alpha',status:'working',source:'dot',updatedAt:stamp(-3000),activity:{kind:'commandExecution',toolCalls:200}},
    {id:'beta',agent:1,title:'Review beta',status:'claimed',source:'dot',updatedAt:stamp(-6000)},
    {id:'gamma',agent:2,title:'Recorded hook turn',status:'complete',source:'dot-hook',updatedAt:stamp(-9000)},
    {id:'stale',agent:3,title:'Older unconfirmed work',status:'working',source:'dot',updatedAt:stamp(-60*60*1000)}
   ]};
   await page.evaluate(now=>{
    window.__fixtureNow=now;Date.now=()=>__fixtureNow;window.__activityProbe={mutations:[],announcements:[],focusEvents:[]};
    const panel=document.querySelector('#activityPanel');panel.style.maxHeight='380px';panel.style.height='380px';panel.style.overflow='hidden';
    new MutationObserver(records=>__activityProbe.mutations.push(...records.map(r=>({type:r.type,target:r.target.id||r.target.parentElement?.id||r.target.parentElement?.className})))).observe(panel,{childList:true,characterData:true,attributes:true,subtree:true});
    new MutationObserver(records=>{if(records.length)__activityProbe.announcements.push(document.querySelector('#activityAnnouncement').textContent);}).observe(document.querySelector('#activityAnnouncement'),{childList:true,characterData:true,subtree:true});
    panel.addEventListener('focusin',event=>__activityProbe.focusEvents.push(event.target.dataset.task||event.target.id));
    window.__activityCalls=[];const command=window.SunlessCommand;window.__activityOriginalCommand=command;window.SunlessCommand={...command,open(...args){__activityCalls.push(args);}};
   },now);
   await page.locator('#viewActivity').click();await reset(page);await publish(page,state);let result=await stats(page);
   check(scope,'First recorded snapshot is announced silently',result.announcements.length===0&&result.live==='',result);
   check(scope,'Count includes fresh working/claimed tasks only',result.count==='2',result.count);
   check(scope,'Hook completion displays Turn ended',await page.locator('#activityFeed [data-task="gamma"] em').textContent()==='Turn ended');
   check(scope,'One existing-surface polite live region',await page.locator('#activityPanel [aria-live]').count()===1);
   check(scope,'Reading fixture uses the existing feed scroller',await page.evaluate(()=>{const feed=document.querySelector('#activityFeed');return feed.scrollHeight>feed.clientHeight&&getComputedStyle(feed).overflowY==='auto'&&getComputedStyle(document.querySelector('#activityPanel')).overflowY==='hidden';}));
   const beta=page.locator('#activityFeed [data-task="beta"]');await beta.focus();
   await page.evaluate(()=>{
    const button=document.querySelector('#activityFeed [data-task="beta"]'),title=button.querySelector('.signal-title').firstChild;
    window.__betaRefs={button,nodes:[...button.querySelectorAll('*')],title};getSelection().setBaseAndExtent(title,0,title,6);
   });
   const before=await stats(page);await reset(page);for(let i=0;i<8;i++)await publish(page,state);result=await stats(page);
   check(scope,'Repeated state and agent snapshots cause zero Activity mutations',result.mutations===0,result.mutations);
   check(scope,'Repeated snapshots preserve focus without refocusing',result.focused==='beta'&&result.focusEvents.length===0,result);
   check(scope,'Repeated snapshots preserve selection and scroll',JSON.stringify(result.selection)===JSON.stringify(before.selection)&&Math.abs(result.scroll-before.scroll)<.1,{before:before.selection,after:result.selection,beforeScroll:before.scroll,afterScroll:result.scroll});
   check(scope,'Button and all descendant identities remain stable',await page.evaluate(()=>{const button=document.querySelector('#activityFeed [data-task="beta"]');return button===__betaRefs.button&&[...button.querySelectorAll('*')].every((n,i)=>n===__betaRefs.nodes[i])&&button.querySelector('.signal-title').firstChild===__betaRefs.title;}));
   Object.assign(state.tasks[1],{title:'Review beta revised',status:'blocked',updatedAt:stamp(1000)});await reset(page);await publish(page,state);result=await stats(page);
   check(scope,'Changed record updates its original button/text node',await page.evaluate(()=>document.querySelector('#activityFeed [data-task="beta"]')===__betaRefs.button&&__betaRefs.title.data==='Review beta revised'&&__betaRefs.button.querySelector('em').textContent==='Blocked'));
   check(scope,'Changed selected text keeps its selection offsets',result.focused==='beta'&&result.selection.anchor===0&&result.selection.focus===6&&result.selection.text==='Review',result.selection);
   check(scope,'One factual announcement for semantic change',result.announcements.length===1&&result.live.includes('1 task updated')&&result.live.includes('Blocked'),result.announcements);
   const anchorBefore=await beta.boundingBox();
   state.tasks.push({id:'delta',agent:3,title:'A deliberately longer incoming task title that wraps across the Activity row',status:'working',source:'dot',updatedAt:stamp(2000)});await reset(page);await publish(page,state);result=await stats(page);const anchorAfter=await beta.boundingBox();
   check(scope,'New arrival is visible while reader remains at its index',result.ids.join(',')==='delta,beta,alpha'&&result.focused==='beta',result.ids);
   check(scope,'Arrival retains selection and reader position in scrollable panel',result.selection.text==='Review'&&Math.abs(anchorAfter.y-anchorBefore.y)<1,{before:anchorBefore.y,after:anchorAfter.y,selection:result.selection});
   check(scope,'Arrival is announced once across paired notifications',result.announcements.length===1&&result.live.includes('1 new task'),result.announcements);
   await reset(page);state.tasks.find(t=>t.id==='delta').updatedAt=stamp(2100);await publish(page,state);result=await stats(page);
   check(scope,'Timestamp/tool-only updates do not announce',result.announcements.length===0,result.announcements);
   await page.evaluate(()=>{getSelection().removeAllRanges();document.querySelector('#viewActivity').focus();});
   state.tasks.push({id:'epsilon',agent:4,title:'Newest archive request',status:'queued',source:'dot',updatedAt:stamp(3000)});await publish(page,state);result=await stats(page);
   check(scope,'Without a reader, Activity shows current latest order',result.ids.join(',')==='epsilon,delta,beta',result.ids);
   Object.assign(state.tasks.find(t=>t.id==='beta'),{agent:2,status:'complete',source:'dot-hook',updatedAt:stamp(4000)});await reset(page);await publish(page,state);result=await stats(page);
   check(scope,'Source-specific completion never fabricates task success',await page.locator('#activityFeed [data-task="beta"] em').textContent()==='Turn ended'&&result.live.includes('Turn ended')&&!/success|completed/i.test(result.live),result.live);
   await reset(page);await page.evaluate(now=>{__fixtureNow=now+20*60*1000;},now);await publish(page,state);result=await stats(page);
   check(scope,'Time passing updates stale count without reannouncement',result.count==='0'&&result.announcements.length===0,result);
   await page.evaluate(now=>{__fixtureNow=now;},now);await publish(page,state);
   await page.locator('#activityFeed [data-task="beta"]').click();await page.locator('#activityFeed [data-task="beta"]').focus();await page.keyboard.press('Enter');
   check(scope,'Pointer and keyboard events stay attached to task ID',await page.evaluate(()=>__activityCalls.length===2&&__activityCalls.every(call=>call[0]==='task'&&call[1]==='beta')),await page.evaluate(()=>__activityCalls));
   for(const [index,id] of ['zeta','eta','theta'].entries()){state.tasks.push({id,agent:5,title:`Arrival ${id}`,status:'queued',source:'dot',updatedAt:stamp(5000+index*1000)});await publish(page,state);}
   result=await stats(page);check(scope,'Focused record survives displacement beyond latest three',result.ids[0]==='beta'&&result.focused==='beta'&&result.ids.includes('theta'),result.ids);
   await page.keyboard.press('Escape');await frames(page);
   check(scope,'Escape closes Activity and restores its opener',await page.locator('#activityPanel').isHidden()&&await page.locator('#viewActivity').evaluate(el=>el===document.activeElement)&&await page.locator('#viewActivity').getAttribute('aria-expanded')==='false');
   await page.locator('#viewActivity').click();result=await stats(page);
   check(scope,'Explicit reopen clears pinned context and shows latest three',result.ids.join(',')==='theta,eta,zeta'&&result.live==='',result.ids);
   await page.locator('#closeActivity').click();await reset(page);state.tasks.push({id:'iota',agent:6,title:'New hidden update',status:'blocked',source:'dot',updatedAt:stamp(8000)});await publish(page,state);result=await stats(page);
   check(scope,'Hidden updates are baselined without announcements',result.announcements.length===0,result.announcements);
   await page.locator('#viewActivity').click();result=await stats(page);check(scope,'Reopening does not replay existing events',result.live===''&&result.ids[0]==='iota',result);
   await page.evaluate(()=>__activityOriginalCommand.open());await reset(page);state.tasks.push({id:'kappa',agent:0,title:'Update while Command is visible',status:'queued',source:'dot',updatedAt:stamp(9000)});await publish(page,state);result=await stats(page);
   check(scope,'Command-hidden Activity updates stay silent',result.announcements.every(text=>text==='')&&result.live==='',result.announcements);
   await page.evaluate(()=>SunlessUI.leaveWorkspace());await reset(page);await publish(page,state);result=await stats(page);
   check(scope,'Returning from Command does not replay hidden updates',result.announcements.length===0&&result.live==='',result.announcements);
   state.tasks=[];await publish(page,state);await reset(page);await publish(page,state);result=await stats(page);
   check(scope,'Repeated empty snapshots preserve the empty surface',result.mutations===0&&result.count==='0'&&await page.locator('.signal-empty p').textContent()==='The realm is quiet.',result);
   check(scope,'Fixture has no native message bridge',await page.evaluate(()=>!window.webkit?.messageHandlers?.sunless));
   console.log(`${scope}: ${checks.filter(c=>c.scope===scope&&!c.pass).length} failures`);await context.close();
  }
 }catch(error){checks.push({scope:'harness',name:'All fixtures completed',pass:false,detail:error.stack});}finally{
  await browser.close();check('global','No browser script errors',errors.length===0,errors);check('global','No attempted write/ledger requests',blockedRequests.length===0,blockedRequests);
  const failed=checks.filter(c=>!c.pass),passed=checks.length-failed.length;
  const lines=['# Activity stability',``,`${failed.length?'FAIL':'PASS'} — ${passed}/${checks.length} checks passed.`,``,`Browser-only fixtures at 1440×1000, 390×844, and 320×740 with the work-surfaces stylesheet. The reading fixture bounds Activity to 380px so its existing feed scrolls while the header and actions stay fixed. No native bridge, live-store access, or ledger writes.`,``,`Activity rows are keyed by task ID. Latest rows update normally; a focused or selected task stays at its existing slot while the other slots show arrivals. Reopening resets that reading context. Existing source-specific labels and fresh working/claimed counts come from SunlessWork.`,``,`A single polite live region announces genuine task arrivals or title/status/agent/source changes while Activity is visible. The first recorded snapshot, hidden updates, repeated snapshots, timestamps, tool activity, and clock-only stale changes are silent.`,``,`| Viewport | Check | Result |`,`| --- | --- | --- |`,...checks.map(c=>`| ${c.scope} | ${c.name} | ${c.pass?'Pass':'**Fail**'} |`)];
  if(failed.length)lines.push('','## Failure evidence','',...failed.map(c=>`### ${c.scope} — ${c.name}\n\n\`\`\`json\n${JSON.stringify(c.detail,null,2)}\n\`\`\`\n`));
  lines.push('',`Verified ${new Date().toISOString()}.`,'');fs.mkdirSync(path.dirname(reportFile),{recursive:true});fs.writeFileSync(reportFile,lines.join('\n'));
  console.log(JSON.stringify({result:failed.length?'FAIL':'PASS',passed,total:checks.length,failed,errors,blockedRequests,reportFile},null,2));if(failed.length)process.exitCode=1;
 }
})();
