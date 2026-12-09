// Activity Recent-work live claims vs Core connection; browser-only synthetic health.
// SUNLESS_PLAYWRIGHT_PATH=/path/to/playwright node sunless-os/tests/activity-live-evidence.cjs
const {chromium}=require(process.env.SUNLESS_PLAYWRIGHT_PATH||'playwright');
const checks=[],errors=[],blockedRequests=[];
const fixtureUrl=new URL(process.env.SUNLESS_UI_URL||'http://127.0.0.1:8765');
if(fixtureUrl.protocol!=='http:'||!['localhost','127.0.0.1','[::1]'].includes(fixtureUrl.hostname))throw new Error('Use a loopback static fixture only.');
function check(scope,name,pass,detail){checks.push({scope,name,pass:!!pass,detail});}
const frames=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
async function recentHealth(page,now){const health={bridgeReady:true,ledgerStatus:'ok',lastReceiptAt:now,disconnected:false};await page.evaluate(h=>{window.SunlessBridge=window.SunlessBridge||{};window.SunlessBridge.health=h;window.dispatchEvent(new CustomEvent('sunless:health',{detail:h}));},health);await frames(page);}
async function publishState(page,state){await page.evaluate(state=>{window.SunlessBridge=window.SunlessBridge||{};window.SunlessBridge.lastState=structuredClone(state);window.dispatchEvent(new CustomEvent('sunless:agent-states',{detail:SunlessWork.agentStates(state.tasks,SunlessUI.getAgents())}));window.dispatchEvent(new CustomEvent('sunless:state',{detail:window.SunlessBridge.lastState}));},state);await frames(page);}
async function recomputeCore(page){await page.evaluate(()=>{window.SunlessCoreEvents?.recompute(window);});await frames(page);}
async function header(page){return page.evaluate(()=>({count:document.querySelector('#workingCount').textContent,badge:document.querySelector('#signalCount').textContent,dot:document.querySelector('#viewActivity').getAttribute('data-working'),savedNote:document.querySelector('#activityCountScope')?.textContent==='Saved work'&&document.querySelector('#activityCountStatus')?.textContent==='unconfirmed',ids:[...document.querySelectorAll('#activityFeed [data-task]')].map(n=>n.dataset.task),live:document.querySelector('#activityAnnouncement').textContent}));}
const resetAnnounce=page=>page.evaluate(()=>{if(window.__liveProbe)window.__liveProbe.announcements.length=0;});
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const scope='activity-live';
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1000}});
  await context.route('**/*',route=>{const request=route.request();if(new URL(request.url()).origin!==fixtureUrl.origin||!['GET','HEAD'].includes(request.method())||/\/\.sunless(?:\/|$)|\/bridge\//.test(new URL(request.url()).pathname)){blockedRequests.push({url:request.url(),method:request.method()});return route.abort();}return route.continue();});
  const page=await context.newPage();page.on('pageerror',error=>errors.push({scope,message:error.message}));
  await page.goto(fixtureUrl.href);await page.waitForFunction(()=>window.SunlessWork&&window.SunlessCoreEvents&&document.querySelector('#activityAnnouncement'));
  const now=Date.now(),stamp=offset=>new Date(now+offset).toISOString();
  const state={revision:1,requests:[],missions:[],events:[],tasks:[{id:'solo',agent:0,title:'One local task',status:'working',source:'dot',updatedAt:stamp(0)}]};
  await page.evaluate(now=>{
    window.__fixtureNow=now;Date.now=()=>__fixtureNow;
    window.__liveProbe={announcements:[]};
    new MutationObserver(()=>{if(document.querySelector('#activityAnnouncement').textContent)__liveProbe.announcements.push(document.querySelector('#activityAnnouncement').textContent);}).observe(document.querySelector('#activityAnnouncement'),{childList:true,characterData:true,subtree:true});
    const feed=document.querySelector('#activityFeed');
    window.__feedProbe={mutations:0};
    new MutationObserver(()=>__feedProbe.mutations++).observe(feed,{childList:true,characterData:true,attributes:true,subtree:true});
  },now);
  await recentHealth(page,now);await publishState(page,state);await page.locator('#viewActivity').click();await resetAnnounce(page);
  let h=await header(page);
  check(scope,'Recent connection shows live working count',h.count==='1',h);
  check(scope,'Recent connection enables Activity nav working indicator',h.dot==='true',h);
  check(scope,'Recent ledger shows RECORDED badge',h.badge==='RECORDED',h);
  check(scope,'One local record remains listed',h.ids.join(',')==='solo',h.ids);
  const feedHtml=await page.evaluate(()=>document.querySelector('#activityFeed').innerHTML);
  await page.evaluate(n=>{__fixtureNow=n;window.__feedProbe.mutations=0;},now+9000);await recomputeCore(page);
  h=await header(page);
  check(scope,'After receipt expiry count is unavailable not zero',h.count==='—'&&h.count!=='0',h);
  check(scope,'After expiry Activity nav dot is suppressed',h.dot==='false',h);
  check(scope,'Retained snapshot shows SAVED badge',h.badge==='SAVED',h);
  check(scope,'Saved mode shows confirmation notice',h.savedNote===true,h);
  check(scope,'Health-only expiry leaves feed DOM unchanged',await page.evaluate(html=>document.querySelector('#activityFeed').innerHTML===html,feedHtml));
  check(scope,'Health-only expiry does not announce',await page.evaluate(()=>__liveProbe.announcements.length===0));
  const doneState={...state,tasks:[{...state.tasks[0],status:'complete',updatedAt:stamp(5000)}]};
  await page.evaluate(n=>{__fixtureNow=n;},now+10000);await recentHealth(page,now+10000);await publishState(page,doneState);await resetAnnounce(page);
  h=await header(page);
  check(scope,'Recent connection with zero in-progress tasks shows zero',h.count==='0',h);
  check(scope,'Zero working suppresses nav dot',h.dot==='false',h);
  await page.evaluate(n=>{__fixtureNow=n;},now+20000);await recomputeCore(page);await resetAnnounce(page);
  h=await header(page);
  check(scope,'After second expiry saved notice returns',h.savedNote===true,h);
  await page.evaluate(n=>{__fixtureNow=n;window.SunlessBridge.health={bridgeReady:true,ledgerStatus:'ok',lastReceiptAt:n,disconnected:false};},now+20000);await recomputeCore(page);await frames(page);
  check(scope,'Reconnect without task changes does not reannounce',await page.evaluate(()=>__liveProbe.announcements.length===0));
  await context.close();
 }catch(error){checks.push({scope:'harness',name:'Fixture completed',pass:false,detail:error.stack});}finally{
  await browser.close();check('global','No browser script errors',errors.length===0,errors);check('global','No ledger write requests',blockedRequests.length===0,blockedRequests);
  const failed=checks.filter(c=>!c.pass),passed=checks.length-failed.length;
  console.log(JSON.stringify({result:failed.length?'FAIL':'PASS',passed,total:checks.length,failed,errors},null,2));if(failed.length)process.exitCode=1;
 }
})();
