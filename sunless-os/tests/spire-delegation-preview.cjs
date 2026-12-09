// Spire delegation preview regression using a loopback-only synthetic fixture.
// SUNLESS_PLAYWRIGHT_PATH=/path/to/playwright node sunless-os/tests/spire-delegation-preview.cjs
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


const scope='a'.repeat(64);
const mockBridge=()=>{
 window.previewPosts=[];
 window.webkit={messageHandlers:{sunless:{postMessage:value=>previewPosts.push(value)}}};
};
async function suite(page, origin, width){
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(mockBridge);
 await page.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 await page.goto(origin);
 await page.evaluate(scope=>{
  SunlessBridge.receive({type:'health',spireScope:scope,bridgeReady:true,ledgerStatus:'ready'});
  SunlessBridge.receive({type:'runtime',status:'ready'});
 },scope);
 await page.locator('#newGoal').click();
 const preview=page.locator('#spireDelegationPreview'), heading=preview.locator('summary');
 const mode=preview.locator('.spire-preview-provider'), permissions=preview.locator('.spire-preview-permissions');
 const workspaces=preview.locator('.spire-preview-workspaces'), note=preview.locator('.spire-preview-note');
 const chooser=preview.getByRole('button',{name:'Choose Codex'});
 const provider=page.locator('#missionProvider'), picker=page.locator('details.mission-provider');
 const workspaceGroup=page.locator('#spireWorkspaces'), boxes=workspaceGroup.locator('input[name="destination"]');
 const draft=page.locator('#missionGoal');
 const statuses=page.locator('#delegateStatus');
 const selected=()=>boxes.evaluateAll(input=>input.filter(e=>e.checked).map(e=>Number(e.value)));
 const initialPosts=await page.evaluate(()=>previewPosts.slice());
 const text='Implement /tmp/example.js and review the files';
 const defaultPlaces=/Bright Castle.*Chained Isles.*Nameless Temple.*Godgrave.*Hollow Mountains/;
 const open=async()=>{
  if(!await preview.evaluate(e=>e.open)){await heading.focus();await page.keyboard.press('Enter');}
  assert.ok(await preview.evaluate(e=>e.open));
 };
 const setMode=async value=>{
  if(!await picker.evaluate(e=>e.open))await picker.locator('summary').click();
  await provider.selectOption(value);
 };
 await draft.fill(text);
 const automaticDraft=await page.evaluate(()=>localStorage.getItem('sunless-goal-draft'));
 assert.equal(await provider.inputValue(),'auto');
 assert.equal(await preview.evaluate(e=>e.open),false,'The preview is optional');
 await open();
 assert.equal(await mode.textContent(),'Automatic');
 assert.match(await permissions.textContent(),/may choose Grok Build.*or Codex/);
 assert.match(await workspaces.textContent(),defaultPlaces);
 assert.match(await note.textContent(),/Command records the actual choice/);
 assert.equal(await page.evaluate(()=>localStorage.getItem('sunless-goal-draft')),automaticDraft);
 assert.equal(await workspaceGroup.isHidden(),true);
 const unchanged=await preview.innerText();
 await draft.fill('Write a reply with no files or tools');
 assert.equal(await preview.innerText(),unchanged,'The preview must not infer a route from prompt contents');
 await draft.fill(text);
 const compactFrame=await chooser.boundingBox();
 assert.ok(compactFrame.x>=0&&compactFrame.x+compactFrame.width<=width+1&&compactFrame.height>=44);

 await chooser.evaluate(e=>e.click());
 assert.equal(await provider.inputValue(),'auto','Synthetic opening cannot silently switch the provider');
 await chooser.focus();
 await page.keyboard.press('Enter');
 assert.equal(await mode.textContent(),'Codex');
 assert.equal(await provider.inputValue(),'codex');
 assert.ok(await workspaceGroup.isVisible());
 assert.ok(await chooser.isHidden());
 assert.equal(await boxes.first().evaluate(input=>input===document.activeElement),true);
 assert.equal(await draft.inputValue(),text);
 for(const box of await boxes.all())await box.uncheck();
 assert.deepEqual(await selected(),[]);
 assert.match(await workspaces.textContent(),/No workspaces selected.*before sending.*does not use the default set/);
 await page.locator('#delegationForm').evaluate(e=>e.requestSubmit());
 assert.match(await statuses.textContent(),/choose a workspace/);

 await setMode('auto');
 assert.match(await workspaces.textContent(),/No workspaces selected.*If Automatic chooses Codex, it uses the default set/);
 assert.match(await workspaces.textContent(),defaultPlaces);
 assert.deepEqual(await selected(),[]);
 await chooser.click();
 assert.deepEqual(await selected(),[],'Choosing Codex does not modify explicit preferences');
 await boxes.nth(0).check();await boxes.nth(3).check();
 assert.deepEqual(await selected(),[1,4]);
 assert.match(await workspaces.textContent(),/Delegation destinations: Bright Castle, Godgrave/);
 assert.doesNotMatch(await workspaces.textContent(),/Hollow Mountains/);

 await setMode('grok-build');
 assert.equal(await mode.textContent(),'Grok Build');
 assert.match(await permissions.textContent(),/prompt only.*without workspace files, tools or delegation/);
 assert.match(await workspaces.textContent(),/not sent to Grok Build/);
 assert.ok(await workspaceGroup.isHidden());
 assert.deepEqual(await selected(),[1,4]);
 await chooser.click();
 assert.ok(await workspaceGroup.isVisible());
 assert.equal(await provider.inputValue(),'codex');
 assert.deepEqual(await selected(),[1,4]);
 assert.equal(await draft.inputValue(),text);
 assert.equal(await page.evaluate(()=>JSON.stringify(previewPosts)),JSON.stringify(initialPosts),
  'Opening the preview, changing provider, and rejecting empty Codex must not call the bridge');
 await page.locator('#closePanel').click();
 await page.locator('#newGoal').click();
 await open();
 assert.equal(await provider.inputValue(),'codex');
 assert.deepEqual(await selected(),[1,4]);
 assert.equal(await draft.inputValue(),text);
 assert.match(await workspaces.textContent(),/Bright Castle, Godgrave/);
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
  try{await suite(page,origin,width);console.log('PASS',width,'actual Spire modes, explicit Codex, honest defaults, retained draft, zero bridge messages');}
  finally{await page.close();}
 }}finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
