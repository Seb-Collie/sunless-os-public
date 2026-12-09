// Spire save recovery regression using a loopback-only synthetic fixture.
// SUNLESS_PLAYWRIGHT_PATH=/path/to/playwright node sunless-os/tests/spire-submit-recovery.cjs
const {chromium}=require(process.env.SUNLESS_PLAYWRIGHT_PATH||'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const http=require('node:http');
const path=require('node:path');
const root=require('node:fs').realpathSync(path.resolve(__dirname,'..'));
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.json':'application/json','.woff2':'font/woff2'};
const server=http.createServer(async(req,res)=>{
 try{
  assert.ok(req.method==='GET'||req.method==='HEAD');
  const url=new URL(req.url,'http://127.0.0.1');
  const target=await fs.realpath(path.resolve(root,'.'+(url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname))));
  assert.ok(target.startsWith(root+path.sep)&&!target.slice(root.length).split('/').some(s=>s.startsWith('.')||s==='bridge'||s==='native'));
  const type=mime[path.extname(target)];assert.ok(type);
  res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'});res.end(await fs.readFile(target));
 }catch{res.writeHead(404);res.end();}
});


const known='a'.repeat(64), foreign='b'.repeat(64);
const enter=page=>page.locator('#newGoal').click();
const sendButton=page=>page.locator('#delegationForm button[type=submit]');
const posts=page=>page.evaluate(()=>qaSpireMessages.filter(post=>post.action==='submitGoal'));
const status=page=>page.locator('#delegateStatus').textContent();
const latestKey='sunless-spire-attempt:'+known;
async function health(page,spireScope=known,ready=true){
 await page.evaluate(({spireScope,ready})=>{
  SunlessBridge.receive({type:'health',bridgeReady:ready,ledgerStatus:ready?'ready':'error',spireScope});
  if(ready)SunlessBridge.receive({type:'runtime',status:'ready'});
 },{spireScope,ready});
}
async function state(page,revision,requests=[],ledgerFresh=true,spireScope=known){
 await page.evaluate(({revision,requests,ledgerFresh,spireScope})=>SunlessBridge.receive({
  type:'state',ledgerFresh,spireScope,state:{version:1,revision,tasks:[],missions:[],requests,events:[]}
 }),{revision,requests,ledgerFresh,spireScope});
}
function accepted(token,options={}){
 const {id='fixture-spire-saved',scope=known,goal='Original draft',intake='spire'}=options, createdAt=new Date().toISOString();
 return {id,intake,goal,hubs:[1,2,3,4,5],provider:'auto',status:'queued',createdAt,
  spireAcceptance:{acceptedAt:createdAt,workspaceScope:scope,attemptToken:token}};
}
async function submit(page,goal){
 await page.locator('#missionGoal').fill(goal);
 await sendButton(page).click();
 const sent=(await posts(page)).at(-1);
 assert.ok(sent);assert.equal(sent.goal,goal);
 return sent;
}
async function suite(page,origin,width){
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(()=>{
  window.qaSpireMessages=[];
  window.webkit={messageHandlers:{sunless:{postMessage:message=>qaSpireMessages.push(message)}}};
 });
 await page.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
 await page.goto(origin);await health(page);await state(page,0);await enter(page);
 const first=await submit(page,'Original draft');
 assert.equal(first.spireScope,known);
 assert.match(first.id,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
 const checkpoint=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),latestKey);
 assert.deepEqual(Object.keys(checkpoint).sort(),['at','token']);assert.equal(checkpoint.token,first.id);
 assert.equal(await sendButton(page).isDisabled(),true);
 await page.locator('#missionGoal').fill('A newer draft');
 await page.reload();
 await health(page);await enter(page);
 const saved=accepted(first.id,{goal:'Original goal edited in its exact saved record'});
 const target=page.locator('#viewAcceptedInCommand');
 assert.match(await status(page),/Save unconfirmed.*may already be saved/);
 assert.ok(await sendButton(page).isDisabled());
 await state(page,1,[saved],false);
 assert.ok(await target.isHidden(),'cached repaint cannot recover');
 await state(page,2,[saved],true,foreign);
 assert.ok(await target.isHidden(),'foreign ledger cannot recover');
 await state(page,3,[accepted(first.id,{scope:foreign})]);
 assert.ok(await target.isHidden(),'foreign receipt cannot recover');
 await state(page,4,[accepted(first.id,{intake:'local-control'})]);
 assert.ok(await target.isHidden(),'CLI receipt cannot recover');
 await state(page,5,[accepted(first.id),accepted(first.id,{id:'fixture-duplicate'})]);
 assert.ok(await target.isHidden(),'duplicate token cannot recover');
 for(const malformedTime of ['invalid','1','2026-02-31T09:00:00Z']){
  const malformed=accepted(first.id);malformed.spireAcceptance.acceptedAt=malformed.createdAt=malformedTime;
  await state(page,6,[malformed,accepted('01234567-89ab-4cde-8fab-012345678900')]);
  assert.ok(await target.isHidden(),'malformed stamp cannot recover, and identical draft text is irrelevant');
 }
 await health(page,foreign);
 await state(page,7,[saved],true,foreign);
 assert.ok(await target.isHidden());
 assert.deepEqual(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),latestKey),checkpoint);
 await health(page);
 await state(page,8,[saved],false);
 assert.ok(await target.isHidden(),'Returning to the origin still needs a fresh disk read');
 await state(page,9,[saved]);
 assert.ok(await target.isVisible());
 assert.match(await status(page),/Found this saved goal/);
 assert.equal(await page.locator('#missionGoal').inputValue(),'A newer draft');
 await target.focus();await page.keyboard.press('Enter');
 assert.match(await page.locator('#workDetail h2').textContent(),/Original goal edited in its exact saved record/);
 assert.equal(await page.evaluate(key=>localStorage.getItem(key),latestKey),null);
 assert.deepEqual(await posts(page),[],'Reopen, reconcile and view never resend');
 await enter(page);
 assert.equal(await page.locator('#missionGoal').inputValue(),'A newer draft');

 const second=await submit(page,'Uncertain next draft');
 await page.evaluate(({id,spireScope})=>SunlessBridge.receive({
  type:'error',requestId:id,spireScope,submitOutcome:'unconfirmed',message:'Synthetic timeout'
 }),second);
 assert.match(await status(page),/Save unconfirmed/);
 assert.equal(await sendButton(page).isDisabled(),true);
 await page.locator('#delegationForm').evaluate(form=>form.requestSubmit());
 assert.equal((await posts(page)).length,1);
 const aside=page.locator('#setAsideSpireAttempt');
 assert.ok(await aside.isHidden());
 await page.locator('#reviewUnconfirmedInCommand').click();
 assert.ok(await page.locator('#commandCenter').isVisible());
 await enter(page);
 assert.ok(await aside.isVisible());
 await aside.click();
 assert.match(await status(page),/previous goal may already be saved/);
 assert.equal(await page.locator('#missionGoal').inputValue(),'Uncertain next draft');
 assert.equal((await posts(page)).length,1);
 assert.equal(await sendButton(page).isEnabled(),true);

 const direct=await submit(page,'Unchanged genuine ACK');
 const receipt=accepted(direct.id,{id:'fixture-direct',goal:'Unchanged genuine ACK'});
 await page.evaluate(({id,spireScope,request})=>SunlessBridge.receive({type:'submitted',requestId:id,spireScope,request}),{...direct,request:receipt});
 assert.equal(await page.locator('#missionGoal').inputValue(),'');
 assert.match(await status(page),/Sent to Sunless/);

 const blocked=await submit(page,'Native validation failure');
 await page.evaluate(({id,spireScope})=>SunlessBridge.receive({type:'error',requestId:id,spireScope,submitOutcome:'not-saved',message:'Nothing was saved.'}),blocked);
 assert.equal(await sendButton(page).isEnabled(),true);
 assert.equal(await page.locator('#missionGoal').inputValue(),'Native validation failure');
 assert.match(await status(page),/Nothing was saved/);
 assert.equal((await posts(page)).length,3);

 await page.evaluate(key=>localStorage.setItem(key,JSON.stringify({token:'malformed',at:Date.now()})),latestKey);
 await page.reload();
 await health(page);await enter(page);
 assert.match(await status(page),/checkpoint is unreadable.*may already be saved/);
 assert.ok(await sendButton(page).isDisabled());
 assert.ok(await page.locator('#viewAcceptedInCommand').isHidden());
 assert.ok(await aside.isHidden());
 await page.locator('#reviewUnconfirmedInCommand').click();await enter(page);await aside.click();
 assert.ok(await sendButton(page).isEnabled());
 assert.deepEqual(await posts(page),[],'Malformed local checkpoints never send');
 assert.deepEqual(errors,[]);
}
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 let browser;
 try{browser=await chromium.launch({headless:true});}
 catch(error){if(!/executable doesn.t exist/i.test(error.message))throw error;browser=await chromium.launch({channel:'chrome',headless:true});}
 try{for(const width of [390,1280]){
  const page=await browser.newPage({viewport:{width,height:850},reducedMotion:'reduce'});
  page.setDefaultTimeout(8000);
  try{await suite(page,origin,width);console.log('PASS',width,'cached/foreign/duplicate/CLI rejects; exact recovery; no replay or newer draft loss; explicit review and set aside');}
  finally{await page.close();}
 }}finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
