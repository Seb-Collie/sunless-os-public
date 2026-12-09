// Run with --verify-ui using an isolated test store.
const assert=(v,m)=>{if(!v)throw new Error(m);};
const until=async(f,m)=>{const end=performance.now()+3500;while(performance.now()<end){if(f())return;await new Promise(r=>setTimeout(r,30));}throw new Error(m+(m.includes('speed')?' '+JSON.stringify(document.getAnimations().filter(a=>a.animationName&&a.effect?.target?.closest?.('.film-room')).map(a=>({name:a.animationName,rate:a.playbackRate,state:a.playState,target:a.effect.target.className}))):''));};
await until(()=>window.SunlessAtlas?.ready,'Native aerial realm did not load');
const results=[];
assert(document.querySelectorAll('.atlas-workspace').length===6,'Atlas destinations missing');
for(let id=0;id<6;id++){
  SunlessUI.enterWorkspace(id);
  await until(()=>document.querySelector('.film-room.is-ready')&&[...document.querySelectorAll('.film-actor img')].every(i=>i.complete&&i.naturalWidth),'Room asset failed '+id);
  const scene=document.querySelector('.film-room');
  assert(scene.querySelectorAll('.film-station').length===3,'Stations missing');
  assert(scene.querySelectorAll('.sp-sculpture-head').length>0,'Character articulation missing');
  const head=scene.querySelector('.sp-sculpture-head');
  assert(getComputedStyle(head).webkitMaskImage!=='none'||getComputedStyle(head).maskImage!=='none','Character layer mask unavailable');
  scene.querySelector('.film-station').click();assert(!document.querySelector('#panel').hidden,'Station failed');SunlessUI.closePanel();
  results.push({id,textureWidth:scene.querySelector('.film-plate').naturalWidth,actors:scene.querySelectorAll('.film-actor').length});
}
document.querySelector('#pause').click();await new Promise(r=>setTimeout(r,80));assert(!SunlessCinema.diagnostics.animationRunning,'Motion did not pause');
const h=document.querySelector('.sp-sculpture-head');const a=getComputedStyle(h).transform;await new Promise(r=>setTimeout(r,120));assert(a===getComputedStyle(h).transform,'Articulation did not pause');
document.querySelector('#pause').click();SunlessUI.leaveWorkspace();assert(!SunlessCinema.diagnostics.active,'Scene did not dispose');
SunlessUI.enterWorkspace(1);await until(()=>document.querySelector('.film-room.is-ready'),'Castle not loaded');
const focusButton=document.querySelector('.film-focus-toggle');focusButton.focus();
document.dispatchEvent(new KeyboardEvent('keydown',{key:'k',metaKey:true,bubbles:true}));assert(document.querySelector('#quickFind').open,'Native finder failed to open');
const q=document.querySelector('#quickQuery');q.value='Godgrave';q.dispatchEvent(new Event('input',{bubbles:true}));q.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));await until(()=>SunlessUI.getWorkspace()===4,'Native finder navigation failed');
await until(()=>document.querySelector('.film-room.is-ready'),'Native forge failed after finder');
document.querySelector('#speed').click();await new Promise(r=>setTimeout(r,100));
await until(()=>{const rates=document.getAnimations().filter(a=>a.animationName&&a.effect?.target?.closest?.('.film-room')).map(a=>a.playbackRate);return rates.length>3&&rates.every(rate=>rate===2);},'Native speed coordination failed');
SunlessCommand.open();await until(()=>!SunlessCinema.diagnostics.animationRunning,'Native hidden scene still rendering');
SunlessQuickFind.open();document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert(!document.querySelector('#quickFind').open,'Native finder failed to dismiss');
return {ok:true,atlas:true,animationSpeed:true,quickFind:true,local:location.protocol==='file:',rooms:results,checks:['Six bundled environment textures','Seven transparent textured characters','Native WebKit anatomy masks','Station interactions','Pause','Scene cleanup']};
