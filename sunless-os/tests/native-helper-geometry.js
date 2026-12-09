// Run in a disposable --verify-ui app. Checks active helper destinations in all work rooms.
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const assert=(value,message)=>{if(!value)throw Error(message);};
const until=async(predicate,message)=>{const end=performance.now()+2500;while(performance.now()<end){if(predicate())return;await wait(25);}throw Error(message);};
await until(()=>window.SunlessCinema&&window.SunlessWork,'Room APIs unavailable');
const saved=SunlessBridge.agentStates,originalRoom=SunlessUI.getWorkspace(),pause=document.querySelector('#pause'),speed=document.querySelector('#speed');
const wasPaused=document.documentElement.classList.contains('realm-paused'),oldSpeed=speed.textContent;
const overlaps=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1;
const report=[];
try{
  if(wasPaused)pause.click();
  for(let i=0;parseFloat(speed.textContent)!==4&&i<3;i++)speed.click();
  for(const room of [1,2,3,4,5]){
    const agent=SunlessUI.getAgents().findIndex(a=>a.hub===room),now=new Date().toISOString();
    const tasks=phase=>[{id:'geometry-parent',agent,hub:room,depth:1,status:'working',phase,updatedAt:now,title:'Geometry parent'},
      ...[0,1].map(i=>({id:'geometry-helper-'+i,parentTaskId:'geometry-parent',agent,hub:room,depth:2,status:'working',phase,updatedAt:now,title:'Geometry helper '+i}))];
    const send=phase=>window.dispatchEvent(new CustomEvent('sunless:agent-states',{detail:SunlessWork.agentStates(tasks(phase),SunlessUI.getAgents(),Date.now())}));
    send('reading');SunlessUI.enterWorkspace(room);
    await until(()=>SunlessCinema.diagnostics.ready&&!SunlessCinema.diagnostics.transitioning,'Room '+room+' not ready');
    for(const phase of ['writing','executing']){
      send(phase);
      for(let i=0;i<44;i++){
        await wait(50);
        const boundary=document.querySelector('.film-room').getBoundingClientRect();
        for(const helper of document.querySelectorAll('.film-helper')){
          const r=helper.getBoundingClientRect();
          assert(r.left>=boundary.left-1&&r.right<=boundary.right+1&&r.top>=boundary.top-1&&r.bottom<=boundary.bottom+1,`Room ${room} ${phase}: helper left room bounds`);
        }
        // Parent arrival can trigger one continuous detour around its label.
        if(i>=10&&SunlessCinema.diagnostics.actors.every(a=>!a.travelling)&&[...document.querySelectorAll('.film-helper')].every(h=>h.dataset.travelling==='false'))break;
      }
      for(const helper of document.querySelectorAll('.film-helper')){
        assert(helper.dataset.travelling==='false',`Room ${room} ${phase}: helper never settled`);
        const r=helper.getBoundingClientRect();
        const labels=[...document.querySelectorAll('.film-station-label,.film-actor-name,.film-actor-status')].filter(n=>{const s=getComputedStyle(n);return s.display!=='none'&&s.visibility!=='hidden'&&n.getBoundingClientRect().width>0;});
        assert(labels.every(n=>!overlaps(r,n.getBoundingClientRect())),`Room ${room} ${phase}: docked helper overlaps a label`);
      }
      report.push({room,phase,helpers:document.querySelectorAll('.film-helper').length});
    }
  }
  return {ok:true,viewport:[innerWidth,innerHeight],destinations:report,limitations:['Moving parent labels may briefly cross a stopped helper; inactive helpers are never moved to imitate work.'],ledgerWrites:0};
}finally{
  window.dispatchEvent(new CustomEvent('sunless:agent-states',{detail:saved}));
  if(originalRoom===null)SunlessUI.leaveWorkspace();else SunlessUI.enterWorkspace(originalRoom);
  if(document.documentElement.classList.contains('realm-paused')!==wasPaused)pause.click();
  for(let i=0;speed.textContent!==oldSpeed&&i<3;i++)speed.click();
}
