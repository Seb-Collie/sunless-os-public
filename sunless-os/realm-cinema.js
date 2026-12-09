/* Original aerial environment. Controls stay fixed; all work comes from the ledger. */
(() => {
  'use strict';
  const ui=window.SunlessUI, world=document.querySelector('#world');
  if(!ui||!world)return;
  const hubs=ui.getHubs(),agents=ui.getAgents(),compact=matchMedia('(max-width:700px)');
  const roomArt=['spire','castle','isles','temple','forge','mountains'];
  document.querySelectorAll('#compactWorkspaces [data-room]').forEach(button=>{const id=Number(button.dataset.room);if(roomArt[id])button.style.setProperty('--workspace-art',`url("assets/topdown/${roomArt[id]}.png")`);});
  const positions=[[50,24,25,44],[23,40,27,39],[79,38,29,36],[50,68,27,38],[82,78,29,36],[18,78,29,36]];
  const atlas=document.createElement('div');atlas.id='realmAtlas';atlas.setAttribute('aria-label','The six workspaces');
  const plane=document.createElement('div');plane.className='atlas-plane';atlas.append(plane);
  const art=document.createElement('div');art.className='atlas-art';art.setAttribute('aria-hidden','true');plane.append(art);
  const image=new Image();image.className='atlas-image';image.src='assets/topdown/overview.png';image.alt='';image.draggable=false;image.decoding='async';art.append(image);
  const air=document.createElement('div');air.className='atlas-air';art.append(air);
  const svgNS='http://www.w3.org/2000/svg',routes=document.createElementNS(svgNS,'svg');routes.classList.add('atlas-routes');routes.setAttribute('viewBox','0 0 100 100');routes.setAttribute('preserveAspectRatio','none');routes.setAttribute('aria-hidden','true');plane.append(routes);
  const routePaths=positions.map(([x,y],id)=>{if(!id)return null;const path=document.createElementNS(svgNS,'path');path.classList.add('atlas-route');path.dataset.workspace=String(id);path.setAttribute('d',`M50 24 Q${50+(x-50)*.25} ${24+(y-24)*.65} ${x} ${y}`);path.style.setProperty('--atlas-accent',hubs[id].color);routes.append(path);return path;});
  const controls=document.createElement('nav');controls.className='atlas-controls';controls.setAttribute('aria-label','Enter a workspace');plane.append(controls);
  const buttons=hubs.map((hub,id)=>{
    const [x,y,w,h]=positions[id],button=document.createElement('button');button.type='button';button.className='atlas-workspace';button.dataset.workspace=String(id);
    button.style.cssText=`left:${x}%;top:${y}%;width:${w}%;height:${h}%;--atlas-accent:${hub.color}`;
    button.setAttribute('aria-label',`Enter ${hub.name}`);button.setAttribute('aria-keyshortcuts',String(id+1));
    const label=document.createElement('span');label.className='atlas-label';
    const top=document.createElement('span');top.className='atlas-kind';top.textContent=hub.tag;
    const name=document.createElement('strong');name.textContent=hub.name;
    const cue=document.createElement('span');cue.className='atlas-cue';cue.textContent='Enter workspace';const key=document.createElement('kbd');key.textContent=String(id+1);cue.append(key);
    const activity=document.createElement('span');activity.className='atlas-activity';activity.hidden=true;
    const signal=document.createElement('span');signal.className='atlas-signal';signal.setAttribute('aria-hidden','true');signal.innerHTML='<span class="atlas-beacon"></span><span class="atlas-work-ring"></span><span class="atlas-workers"></span><span class="atlas-status-glyph"></span>';
    label.append(top,name,cue,activity);button.append(signal,label);button.onclick=()=>ui.enterWorkspace(id);controls.append(button);return button;
  });
  world.append(atlas);let ready=false,lastRoom=null;
  function size(){const rect=atlas.getBoundingClientRect();if(!rect.width||!rect.height)return;const width=Math.min(rect.width,rect.height*1672/941);plane.style.width=`${width}px`;plane.style.height=`${width*941/1672}px`;}
  function accessibility(){controls.inert=compact.matches;controls.setAttribute('aria-hidden',String(compact.matches));}
  function activate(){if(ready||!image.naturalWidth)return;ready=true;world.classList.add('atlas-ready');atlas.classList.add('is-ready');const old=world.querySelector('svg');if(old){old.setAttribute('aria-hidden','true');old.querySelectorAll('[tabindex]').forEach(el=>el.setAttribute('tabindex','-1'));}size();accessibility();}
  image.addEventListener('load',()=>{if(image.decode)image.decode().then(activate,activate);else activate();},{once:true});if(image.complete&&image.naturalWidth)activate();
  image.addEventListener('error',()=>atlas.remove(),{once:true});
  new ResizeObserver(size).observe(atlas);compact.addEventListener('change',accessibility);
  window.addEventListener('sunless:workspace',event=>{if(event.detail!==null){lastRoom=event.detail;return;}size();if(ready&&lastRoom!==null){const target=compact.matches?document.querySelector(`#compactWorkspaces [data-room="${lastRoom}"]`):buttons[lastRoom];target?.focus({preventScroll:true});}});
  const isStale=task=>window.SunlessWork?.stale(task)||false;
  const taskHub=task=>Number.isInteger(task.hub)?task.hub:agents[task.agent]?.hub;
  function workspaceActivity(tasks,id){
    const recorded=tasks.filter(task=>taskHub(task)===id).sort((a,b)=>String(b.updatedAt||b.createdAt||'').localeCompare(String(a.updatedAt||a.createdAt||'')));
    const working=recorded.filter(task=>['working','claimed'].includes(task.status)&&!isStale(task));
    const blocked=recorded.filter(task=>task.status==='blocked'),queued=recorded.filter(task=>task.status==='queued'),unconfirmed=recorded.filter(isStale);
    const status=blocked.length?'blocked':working.length?'working':queued.length?'queued':unconfirmed.length?'unconfirmed':recorded[0]?.status||'idle';
    const description=[working.length?`${working.length} working`:'',blocked.length?`${blocked.length} need attention`:'',queued.length?`${queued.length} queued`:'',unconfirmed.length?`${unconfirmed.length} unconfirmed`:''].filter(Boolean).join(' · ');
    const latest=recorded[0],label=description||(latest?(window.SunlessWork?.statusLabel(latest,'task')||status):'Quiet');
    return {status,working,blocked,queued,unconfirmed,label,tasks:[...working,...blocked,...queued].sort((a,b)=>String(a.id).localeCompare(String(b.id)))};
  }
  function updateActivity(){
    const tasks=window.SunlessBridge?.lastState?.tasks||[];
    buttons.forEach((button,id)=>{
      const state=workspaceActivity(tasks,id);button.dataset.status=state.status;button.dataset.working=String(state.working.length>0);
      const label=button.querySelector('.atlas-activity');label.textContent=state.label;label.hidden=state.status==='idle';
      button.setAttribute('aria-label',`Enter ${hubs[id].name}, ${state.label}`);
      const glyph=button.querySelector('.atlas-status-glyph');glyph.textContent=({blocked:'!',failed:'×',unconfirmed:'?',queued:'◷',complete:'✓',cancelled:'−'})[state.status]||'';
      if(routePaths[id]){routePaths[id].dataset.active=String(state.working.length>0);routePaths[id].dataset.status=state.status;}
      const markerHost=button.querySelector('.atlas-workers'),wanted=new Set(state.tasks.slice(0,4).map(task=>task.id));
      for(const marker of [...markerHost.children])if(!wanted.has(marker.dataset.task))marker.remove();
      state.tasks.slice(0,4).forEach((task,index)=>{
        let marker=[...markerHost.children].find(node=>node.dataset.task===task.id);
        if(!marker){marker=document.createElement('span');marker.className='atlas-worker';marker.dataset.task=task.id;marker.innerHTML='<i></i>';markerHost.append(marker);const hash=[...String(task.id)].reduce((n,c)=>(n+c.charCodeAt(0))%29,0);marker.style.setProperty('--worker-delay',`${-hash/3}s`);}
        marker.dataset.status=['working','claimed'].includes(task.status)?'working':task.status;marker.dataset.phase=task.phase||task.activity?.kind||'';
        marker.style.setProperty('--worker-index',String(index));marker.title=`${task.title}: ${task.status}`;
      });
      document.querySelectorAll(`#compactWorkspaces [data-room="${id}"],#workspaceRail [data-room="${id}"]`).forEach(control=>{
        control.dataset.workStatus=state.status;control.dataset.working=String(state.working.length>0);control.setAttribute('aria-label',`Enter ${hubs[id].name}, ${state.label}`);
        let marker=control.querySelector('.workspace-work-marker');if(!marker){marker=document.createElement('span');marker.className='workspace-work-marker';marker.setAttribute('aria-hidden','true');control.append(marker);}
        marker.textContent=glyph.textContent;marker.hidden=state.status==='idle';
      });
    });
  }
  window.addEventListener('sunless:agent-states',updateActivity);window.addEventListener('sunless:state',updateActivity);updateActivity();
  window.SunlessAtlas=Object.freeze({get ready(){return ready;}});
})();
