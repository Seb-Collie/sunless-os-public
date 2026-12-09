#!/usr/bin/env node
/* Isolated browser characterization, not a battery/CPU benchmark.
 * SUNLESS_PLAYWRIGHT_PATH=/path/to/playwright node sunless-os/tests/core-always-open-motion.cjs
 * SUNLESS_CORE_REPORT_ONLY=1 permits redraw churn when measuring an older commit.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const {chromium} = require(process.env.SUNLESS_PLAYWRIGHT_PATH || 'playwright');

const APP = path.resolve(__dirname, '..');
const WINDOW_MS = 500;
const mime = {'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json',
  '.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.woff2':'font/woff2'};
const server = http.createServer(async (req, res) => {
  try {
    if (!['GET','HEAD'].includes(req.method)) throw Error('Read-only fixture');
    const url = new URL(req.url, 'http://127.0.0.1');
    const file = await fs.realpath(path.resolve(APP, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname))));
    const fileParts = file.slice(APP.length + 1).split(path.sep);
    const type = mime[path.extname(file)];
    if (!file.startsWith(APP + path.sep) || !type || fileParts.some(s => s.startsWith('.') || ['bridge','native'].includes(s))) {
      throw Error('Outside the allowlisted fixture');
    }
    const contents = await fs.readFile(file);
    res.writeHead(200, {'Content-Type':type,'Cache-Control':'no-store'});
    res.end(req.method === 'HEAD' ? undefined : contents);
  } catch {
    res.writeHead(404);res.end();
  }
});
const selectors = {
  lane:'#coreLane', charge:'.sl-core-shadow-charge', strike:'.sl-core-active-bolt', toggle:'.sl-core-ambient-toggle'
};

async function initialize(page) {
  await page.evaluate(() => {
    const bridge = window.SunlessBridge;
    if (!bridge || window.webkit?.messageHandlers?.sunless) throw Error('Not an isolated static browser');
    const outgoing = [], state = {version:1,revision:0,requests:[],missions:[],tasks:[],events:[]};
    const health = {type:'health',bridgeReady:true,ledgerStatus:'ready'};
    const runtime = {type:'runtime',status:'ready'};
    // Never send an actual bridge command. Count any attempted send separately.
    bridge.send = message => { outgoing.push(message?.action || 'unknown');return false; };
    const inject = message => bridge.receive(JSON.parse(JSON.stringify(message)));
    const receipt = (status, turn, accepted = false) => {
      const now = new Date().toISOString();
      const ids = {goal:'fixture-goal-'+turn,mission:'fixture-mission-'+turn,parent:'fixture-parent-'+turn,child:'fixture-child-'+turn};
      const common = {source:'sunless-runtime',missionId:ids.mission,requestId:ids.goal,updatedAt:now};
      const parent = {...common,id:ids.parent,depth:0,agent:6,status:'working',title:'Synthetic parent'};
      const child = {...common,id:ids.child,depth:1,agent:2,parentTaskId:ids.parent,status,title:'Synthetic local shadow work'};
      if (accepted) child.turnId='fixture-turn-'+turn;
      state.revision++;state.tasks=[parent,child];
      state.requests=[{id:ids.goal,goal:'Synthetic local acceptance',status:'working',updatedAt:now}];
      state.missions=[{id:ids.mission}];
      state.events=accepted ? [{kind:'delegated',taskId:ids.child,at:now,detail:'Synthetic accepted evidence'}] : [];
      inject({type:'state',state});
    };
    const replay = kind => {
      const input = kind==='ledger' ? {type:'state',state} : kind==='runtime' ? runtime : health;
      inject(input);
    };
    window.motionBudgetFixture = {outgoing,receipt,replay};
    inject(health);inject(runtime);receipt('queued','first');
  });
}
async function paintBarrier(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}
async function sample(page, label, {duplicate = null, complete = false, returnToCore = false} = {}) {
  return page.evaluate(async ({label,ms,duplicate,complete,returnToCore,selectors}) => {
    const lane = document.querySelector(selectors.lane);
    const mount = lane.querySelector('#coreMount');
    const count = {
      window:label,requestedMs:ms,actualMs:0,hidden:lane.hidden,svgAttributeWrites:0,
      inspectorMutations:0,graphReplacements:0,inspectorReplacements:0,
      sampledFrames:0,orbitChangedFrames:0,chargeChangedFrames:0,chargeSeenFrames:0,strikeSeenFrames:0,
      sameCoreSnapshot:true,injections:0
    };
    const fixture=window.motionBudgetFixture, graphSel='.sl-core-graph', inspectorSel='.sl-core-inspector';
    const fingerprint=()=>JSON.stringify(window.SunlessCoreEvents.current);
    const snap=fingerprint();
    function scan(records) {
      for (const record of records) {
        const target = record.target.nodeType===Node.ELEMENT_NODE ? record.target : record.target.parentElement;
        if (record.type==='attributes' && target?.closest(graphSel)) count.svgAttributeWrites++;
        if (target?.closest(inspectorSel)) count.inspectorMutations++;
        for (const added of record.addedNodes) {
          if (added.nodeType!==Node.ELEMENT_NODE) continue;
          if (added.matches(graphSel) || added.querySelector(graphSel)) count.graphReplacements++;
          if (added.matches(inspectorSel) || added.querySelector(inspectorSel)) count.inspectorReplacements++;
        }
      }
    }
    const observer=new MutationObserver(scan);
    observer.observe(mount,{attributes:true,childList:true,subtree:true,characterData:true});
    const pose = selector => {
      const node = mount.querySelector(selector);
      return {node,transform:node?.getAttribute('transform')};
    };
    const orbit = () => pose('.sl-core-shadow-orbit-slot[data-shadow-slot="2"]');
    const charge = () => pose(selectors.charge+' .sl-core-shadow-charge-arc');
    let priorOrbit=orbit(),priorCharge=charge(),running=true,id=0;
    function tick(){
      if (!running) return;
      count.sampledFrames++;
      const nextOrbit=orbit(),nextCharge=charge();
      if(nextOrbit.node&&nextOrbit.node===priorOrbit.node&&nextOrbit.transform!==priorOrbit.transform)count.orbitChangedFrames++;
      if(nextCharge.node&&nextCharge.node===priorCharge.node&&nextCharge.transform!==priorCharge.transform)count.chargeChangedFrames++;
      if(nextCharge.node)count.chargeSeenFrames++;
      if(mount.querySelector(selectors.strike))count.strikeSeenFrames++;
      priorOrbit=nextOrbit;priorCharge=nextCharge;
      id=requestAnimationFrame(tick);
    }
    id=requestAnimationFrame(tick);
    const begin=performance.now(),injections=[];
    if(returnToCore)document.querySelector('#viewCore').click();
    if(duplicate) for(const offset of [80,180,280]) injections.push(setTimeout(()=>{
      fixture.replay(duplicate);count.injections++;
      count.sameCoreSnapshot&&=snap===fingerprint();
    },offset));
    if(complete)injections.push(setTimeout(()=>{fixture.receipt('complete','first',true);count.injections++;},180));
    await new Promise(resolve=>setTimeout(resolve,ms));
    count.actualMs=Math.round(performance.now()-begin);
    running=false;cancelAnimationFrame(id);injections.forEach(clearTimeout);
    scan(observer.takeRecords());observer.disconnect();
    return count;
  }, {label,ms:WINDOW_MS,duplicate,complete,returnToCore,selectors});
}
function quiet(result) {
  assert.equal(result.svgAttributeWrites,0,result.window+': no autonomous SVG attribute work');
  assert.equal(result.orbitChangedFrames,0,result.window+': no orbit motion');
  assert.equal(result.chargeChangedFrames,0,result.window+': no charge motion');
  assert.equal(result.strikeSeenFrames,0,result.window+': no lightning replay');
}
function singleCharge(page) {
  return page.locator(selectors.lane).locator(selectors.charge+'[data-shadow-slot="2"]');
}
async function run(page) {
  const results=[];
  const push=async(label,options)=>{const row=await sample(page,label,options);results.push(row);return row;};
  const receipt=(status,turn,accepted)=>page.evaluate(([s,t,a])=>window.motionBudgetFixture.receipt(s,t,a),[status,turn,accepted]);
  const toggle=page.locator(selectors.lane).locator(selectors.toggle);
  await page.waitForSelector(selectors.lane+' .sl-core-graph');
  await initialize(page);await paintBarrier(page);
  assert.equal(await page.evaluate(()=>SunlessCoreEvents.current.connection),'recent');

  const idle=await push('visible idle');
  assert.ok(idle.orbitChangedFrames>=4 && idle.svgAttributeWrites>0);
  assert.equal(idle.chargeSeenFrames,0);
  for(const duplicate of ['ledger','runtime','health']) await push('visible equivalent '+duplicate,{duplicate});

  await receipt('working','first',true);
  await singleCharge(page).waitFor({state:'visible'});
  await page.locator(selectors.strike).waitFor({state:'detached'});
  const active=await push('visible accepted local work');
  assert.ok(active.orbitChangedFrames>=4 && active.chargeChangedFrames>=4);
  assert.equal(active.strikeSeenFrames,0);

  await toggle.click();await paintBarrier(page);
  assert.equal(await toggle.getAttribute('aria-pressed'),'true');
  assert.equal(await singleCharge(page).count(),1,'Pause does not change trusted active state');
  const paused=await push('visible paused, accepted local work');
  quiet(paused);assert.ok(paused.chargeSeenFrames>0);
  await toggle.click();await page.locator('#viewCommand').click();await paintBarrier(page);
  assert.equal(await page.locator(selectors.lane).isHidden(),true,'actual Command navigation hides Core');

  const hidden=await push('hidden under Command');
  quiet(hidden);assert.equal(hidden.graphReplacements,0);assert.equal(hidden.inspectorReplacements,0);
  for(const duplicate of ['ledger','runtime','health']){
    quiet(await push('hidden equivalent '+duplicate,{duplicate}));
  }
  const hiddenChange=await push('hidden, genuine receipt completes work',{complete:true});
  quiet(hiddenChange);
  assert.equal(hiddenChange.injections,1,'one genuine completion receipt delivered in the measured window');

  const returned=await push('visible return after completion',{returnToCore:true});
  assert.equal(await page.locator(selectors.lane).locator(selectors.charge).count(),0,'return reflects completion');
  assert.ok(returned.orbitChangedFrames>=4);assert.equal(returned.chargeSeenFrames+returned.strikeSeenFrames,0);
  await toggle.click();await receipt('working','second',true);
  await singleCharge(page).waitFor({state:'visible'});
  const pausedReceipt=await push('visible paused, new acceptance');
  quiet(pausedReceipt);assert.ok(pausedReceipt.chargeSeenFrames>0,'a new receipt updates frozen status, not motion');
  await receipt('complete','second',true);
  assert.equal(await page.locator(selectors.charge).count(),0,'completion still removes the indicator when paused');
  const outgoing=await page.evaluate(()=>window.motionBudgetFixture.outgoing);
  assert.deepEqual(outgoing,[],'never submit, cancel, request a provider, or mutate the real ledger');
  const equivalent=results.filter(row=>row.window.includes('equivalent'));
  assert.ok(equivalent.every(row=>row.injections===3 && row.sameCoreSnapshot),'compared identical Core projections');
  const churn=equivalent.filter(row=>row.graphReplacements||row.inspectorReplacements)
    .map(({window,graphReplacements,inspectorReplacements})=>({window,graphReplacements,inspectorReplacements}));
  console.log(JSON.stringify({metric:'Chromium DOM mutations and changing rendered SVG transforms; not CPU, frame cost, or battery',
    results,equivalentReceiptChurn:churn,outgoing},null,2));
  if(process.env.SUNLESS_CORE_REPORT_ONLY!=='1'){
    assert.deepEqual(churn,[],'equivalent receipts must not rebuild the graph or inspector');
    assert.equal(hiddenChange.graphReplacements+hiddenChange.inspectorReplacements,0,'hidden projection rebuild waits for visible Core');
    assert.ok(returned.graphReplacements<=1&&returned.inspectorReplacements<=1,'return coalesces into at most one rebuild');
  }
}
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const address='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try {
    const page=await browser.newPage({viewport:{width:1280,height:850},reducedMotion:'no-preference'});
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      return url.origin===address && ['GET','HEAD'].includes(route.request().method()) ? route.continue() : route.abort();
    });
    await page.goto(address+'/?view=core');
    await run(page);
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
})().catch(error=>{
  console.error(error);process.exitCode=1;
}).finally(()=>server.close());
