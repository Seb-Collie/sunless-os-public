// Native WebKit verification. Run only with --verify-ui and a disposable store.
const assert=(value,message)=>{if(!value)throw new Error(message);};
const until=async(fn,message)=>{const end=performance.now()+4000;while(performance.now()<end){if(fn())return;await new Promise(r=>setTimeout(r,25));}throw new Error(message);};
const $=s=>document.querySelector(s),rooms=[];
await until(()=>window.SunlessAtlas?.ready&&window.SunlessBridge?.lastState,'Native realm unavailable');
assert(location.protocol==='file:','Expected bundled file rendering');
assert(document.body.classList.contains('topdown'),'Top-down theme missing');
assert($('.atlas-image').src.includes('/topdown/overview.png'),'Old realm art still loaded');
assert(document.querySelectorAll('#shadowDock .td-character').length===7,'Seven overhead shadows missing');
const buttons=[...document.querySelectorAll('.atlas-workspace')];
assert(buttons.length===6,'Six workspaces missing');
for(let i=0;i<buttons.length;i++)for(let j=i+1;j<buttons.length;j++){
 const a=buttons[i].getBoundingClientRect(),b=buttons[j].getBoundingClientRect();
 assert(Math.min(a.right,b.right)-Math.max(a.left,b.left)<1||Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)<1,'Overlapping realm hit targets');
}
for(let id=0;id<6;id++){
 SunlessUI.enterWorkspace(id);
 await until(()=>SunlessCinema.diagnostics.ready&&!SunlessCinema.diagnostics.transitioning,'Room transition failed '+id);
 const scene=$('.film-room'),plate=scene.querySelector('.film-plate');
 assert(scene.dataset.room===String(id),'Stale room shown');
 assert(plate.naturalWidth>1600&&plate.src.includes('/topdown/'),'Original overhead artwork missing');
 assert(scene.querySelectorAll('.film-actor .td-character').length===(id===2?2:1),'Overhead residents missing');
 assert(getComputedStyle(scene.querySelector('.film-vignette')).display==='none','Old perspective vignette remains');
 for(const target of scene.querySelectorAll('.film-station,.film-actor')){
  const r=target.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
  assert(r.width>=44&&r.height>=44&&target.contains(hit),'Occluded room target '+id);
 }
 scene.querySelector('.film-station').click();assert(!$('#panel').hidden,'Station did not open existing detail');SunlessUI.closePanel();
 rooms.push({id,width:plate.naturalWidth,actors:scene.querySelectorAll('.film-actor').length});
}
SunlessUI.enterWorkspace(0);SunlessUI.enterWorkspace(3);SunlessUI.enterWorkspace(1);
await until(()=>SunlessCinema.diagnostics.ready&&!SunlessCinema.diagnostics.transitioning,'Rapid navigation did not settle');
assert($('.film-room').dataset.room==='1'&&document.querySelectorAll('.film-room').length===1,'Late room replaced newer selection');
const anchor=$('.film-focus-toggle');anchor.focus();SunlessQuickFind.open();
const input=$('#quickQuery');input.value='no-such-work-zzzzz';input.dispatchEvent(new Event('input',{bubbles:true}));
assert($('#quickActionHint').hidden&&!input.hasAttribute('aria-activedescendant'),'Empty finder retained action');
input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));assert($('#quickFind').open&&SunlessUI.getWorkspace()===1,'Empty finder navigated');
document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
await until(()=>!$('#quickFind').open&&document.activeElement===anchor,'Escape did not return focus');
const character=$('.film-actor .td-core');
$('#pause').click();await new Promise(r=>setTimeout(r,60));const frozen=getComputedStyle(character).transform;
await new Promise(r=>setTimeout(r,100));assert(frozen===getComputedStyle(character).transform&&!SunlessCinema.diagnostics.animationRunning,'Pause did not stop overhead motion');
$('#pause').click();$('#speed').click();await new Promise(r=>setTimeout(r,80));
const coreAnimation=character.getAnimations().find(a=>a.animationName==='td-idle');
assert(coreAnimation&&coreAnimation.effect.getTiming().duration===2500&&coreAnimation.playbackRate===1,'Character speed applied more than once');
SunlessCommand.open();await until(()=>!SunlessCinema.diagnostics.animationRunning,'Hidden room kept rendering');
SunlessUI.leaveWorkspace();await until(()=>!SunlessCinema.diagnostics.active,'Room did not dispose');
assert(document.activeElement===buttons[1],'Overview did not restore invoking room focus');
SunlessUI.enterWorkspace(1);await until(()=>SunlessCinema.diagnostics.ready&&!SunlessCinema.diagnostics.transitioning,'Capture room failed');
return {ok:true,rooms,checks:['Bundled overhead artwork','Seven overhead SVG shadows','Disjoint map targets','Station and actor hits','Existing station actions','Rapid last-navigation wins','Empty finder Enter inert','Escape focus return','Pause and exact 2x speed','Hidden scene suspension','Overview return focus'],ledgerWrites:0};
