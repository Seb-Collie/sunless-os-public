/* Top-down illustrated rooms with live activity and restrained atmosphere.
   No generated task state. Room actions delegate to the existing application. */
(() => {
  'use strict';
  const ui=window.SunlessUI, characters=window.SunlessCharacters;
  if(!ui||!characters)return;
  const root=document.querySelector('#interior'), agents=ui.getAgents();
  const configs=[
    {asset:'spire',title:'The weaving chamber',light:'#efd29a',rgb:'239,210,154',type:'dust',position:[55,38],stations:[['Realm table',50,45],['Intent altar',35,45],['Dispatch gate',65,45]],actors:[[6,50,76]]},
    {asset:'castle',title:'The makers’ courtyard',light:'#e1e7b8',rgb:'225,231,184',type:'pollen',position:[68,20],stations:[['Drafting table',28,43],['Creation bench',72,43],['Review dais',50,55]],actors:[[0,50,78]]},
    {asset:'isles',title:'The observatory terraces',light:'#9ad9ef',rgb:'154,217,239',type:'stars',position:[51,27],stations:[['Star chart',24,32],['Discovery lens',76,33],['Survey platform',50,45]],actors:[[1,45,68],[5,59,73]]},
    {asset:'temple',title:'The hall of memories',light:'#afd6b6',rgb:'175,214,182',type:'dust',position:[52,27],stations:[['Memory shelves',30,46],['Archive desk',70,46],['Context well',50,44]],actors:[[4,50,78]]},
    {asset:'forge',title:'The bone forge',light:'#ffb16a',rgb:'255,177,106',type:'embers',position:[55,55],stations:[['Assembly bench',69,40],['Testing furnace',31,38],['Tool rack',50,64]],actors:[[3,50,81]]},
    {asset:'mountains',title:'The council of echoes',light:'#bcb0ea',rgb:'188,176,234',type:'snow',position:[54,47],stations:[['Strategy table',29,46],['Reflection pool',70,47],['Planning stones',50,66]],actors:[[2,50,81]]}
  ];
  const reduced=matchMedia('(prefers-reduced-motion: reduce)'),speedControl=document.querySelector('#speed');
  const stationPurposes=[
    ['Coordinate goals and assignments with Sunless.','Shape an intent into a goal for Sunless.','Choose the workspaces to involve in a goal.'],
    ['Drafts and prototypes · Inspect Saint’s assignments.','Making and iteration · Inspect Saint’s assignments.','Review and refinement · Inspect Saint’s assignments.'],
    ['Research and connections · Inspect Serpent’s assignments.','Discovery and reconnaissance · Inspect Wisp’s assignments.','Exploration and findings · Inspect Serpent’s assignments.'],
    ['Knowledge and references · Inspect Mimic’s assignments.','Documentation and context · Inspect Mimic’s assignments.','Shared memory · Inspect Mimic’s assignments.'],
    ['Implementation and tools · Inspect Fiend’s assignments.','Testing and refinement · Inspect Fiend’s assignments.','Engineering resources · Inspect Fiend’s assignments.'],
    ['Direction and trade-offs · Inspect Nightmare’s assignments.','Reflection and alternatives · Inspect Nightmare’s assignments.','Plans and next steps · Inspect Nightmare’s assignments.']
  ];
  const stateByAgent=new Map((window.SunlessBridge?.agentStates||[]).map(state=>[state.agent,state]));let current=null,sequence=0,raf=0,last=0,elapsed=0,transitionTimer=0,lastPresented=null,warmJob=null;

  let targetX=0,targetY=0,cameraX=0,cameraY=0;
  const images=new Map();
  function preload(c){
    const existing=images.get(c.asset);if(existing&&(existing.naturalWidth||!existing.complete))return existing;
    const img=new Image();img.decoding='async';img.src=`assets/topdown/${c.asset}.png`;images.set(c.asset,img);return img;
  }
  function decoded(img){
    if(typeof img.decode==='function')return img.decode();
    if(img.complete)return img.naturalWidth?Promise.resolve():Promise.reject(new Error('Image unavailable'));
    return new Promise((resolve,reject)=>{img.addEventListener('load',resolve,{once:true});img.addEventListener('error',reject,{once:true});});
  }
  function cover(id){
    root.classList.add('film-loading');root.setAttribute('aria-busy','true');
    const veil=make('div','film-transition-veil',root);veil.dataset.room=String(id);veil.setAttribute('aria-hidden','true');
    if(lastPresented){const previous=make('img','film-veil-image',veil);previous.src=lastPresented.src;previous.alt='';previous.draggable=false;}
    make('div','film-veil-shade',veil);
    const label=make('span','film-loading-label',veil);label.textContent=`Entering ${ui.getHubs()[id].name}`;
    return veil;
  }
  function workLabel(state={}){
    const status=state.status||'idle';
    if(status==='working'||status==='running')return phaseNames[activityPhase(state)]||'Working';
    if(status==='complete')return state.source==='dot-hook'?'Turn ended':'Complete';
    return {queued:'Queued',blocked:'Needs attention',failed:'Failed',cancelled:'Cancelled',stale:'Status unconfirmed',unknown:'Status unconfirmed',idle:'Awaiting work'}[status]||'Status unconfirmed';
  }
  const phaseNames={planning:'Planning',delegating:'Delegating',reading:'Reading',writing:'Writing',executing:'Running tools',waiting:'Waiting',reviewing:'Reviewing'};
  const stationByPhase=[
    {planning:1,delegating:2,reading:0,writing:1,executing:2,reviewing:0},
    {planning:0,delegating:0,reading:0,writing:1,executing:1,reviewing:2},
    {planning:0,delegating:2,reading:0,writing:2,executing:1,reviewing:2},
    {planning:2,delegating:2,reading:0,writing:1,executing:1,reviewing:2},
    {planning:0,delegating:0,reading:2,writing:0,executing:1,reviewing:1},
    {planning:2,delegating:0,reading:1,writing:0,executing:2,reviewing:1}
  ];
  function activityPhase(state){
    if(phaseNames[state.phase])return state.phase;
    const kind=state.activity?.kind||state.activity?.type;
    return kind==='fileChange'?'writing':kind==='commandExecution'?'executing':kind==='webSearch'?'reading':null;
  }
  function placeFor(d,state){
    if(state.status==='complete')return stationByPhase[d.id].reviewing;
    if(state.status!=='working'&&state.status!=='running')return null;
    return stationByPhase[d.id][activityPhase(state)]??0;
  }
  function actorPoint(d,a,station){
    if(station===null)return [a.homeX,a.homeY,1];
    // Dock beside the station pill so it does not cover the working silhouette.
    const [,x,y]=d.c.stations[station],offset=(d.actors.indexOf(a)%2?14:-14);
    return [Math.max(16,Math.min(88,x+offset)),Math.min(84,y+13),1];
  }
  function setGesture(a){
    const state=a.state||{status:'idle'},status=state.status||'idle';
    const motion=a.route?'walking':status==='working'||status==='running'?(activityPhase(state)||'working'):status;
    a.button.dataset.motion=motion;a.button.dataset.status=status;
    a.el.dataset.topdownStatus=status;a.el.dataset.topdownMotion=motion;
  }
  function setActorState(d,a,state){
    a.state=state;const status=state.status||'idle',phase=activityPhase(state);
    a.status.textContent=workLabel(state);
    const symbol={working:'◈',running:'◈',queued:'···',blocked:'!',failed:'!',complete:'✓',cancelled:'—',stale:'?',unknown:'?'}[status]||'·';
    a.signal.textContent=symbol;
    a.button.setAttribute('aria-label',`${agents[a.agent].name}: ${a.status.textContent}. Select to inspect work.`);
    a.button.title=state.title||a.status.textContent;
    const freeze=['blocked','failed','stale','unknown'].includes(status);
    const station=freeze?a.station:placeFor(d,state),key=`${state.taskId||''}:${status}:${phase||''}:${station}`;
    if(key!==a.activityKey){
      a.activityKey=key;a.station=station;
      if(freeze){a.route=null;}
      else{
        const [x,y,scale]=actorPoint(d,a,station),distance=Math.hypot(x-a.x,y-a.y);
        a.route=distance>.1?{fromX:a.x,fromY:a.y,fromScale:a.scale,toX:x,toY:y,toScale:scale,elapsed:0,duration:Math.min(3.6,1.4+distance*.045)}:null;
        if(!a.route){a.x=x;a.y=y;a.scale=scale;}
        if(reduced.matches&&a.route)finishRoute(a);
      }
      setGesture(a);positionActor(d,a);
    }
    renderHelpers(d,a,state.children||[]);
  }
  function finishRoute(a){if(!a.route)return;const r=a.route;a.x=r.toX;a.y=r.toY;a.scale=r.toScale;a.route=null;setGesture(a);}
  function advanceActors(d,dt){
    let arrived=false;
    for(const a of d.actors){
      for(const helper of a.helpers.values())advanceHelper(helper,dt);
      if(!a.route)continue;const r=a.route;r.elapsed+=dt;const t=Math.min(1,r.elapsed/r.duration),ease=t*t*(3-2*t);
      a.x=r.fromX+(r.toX-r.fromX)*ease;a.y=r.fromY+(r.toY-r.fromY)*ease+Math.sin(Math.PI*t)*3;a.scale=r.fromScale+(r.toScale-r.fromScale)*ease;
      if(t===1){finishRoute(a);arrived=true;}positionActor(d,a);
    }
    // Parent labels become stable obstacles on arrival, not on every frame.
    if(arrived)d.actors.forEach(a=>renderHelpers(d,a,a.state?.children||[]));
  }
  function project(d,x,y){
    return [d.width/2+(x/100-.5)*d.imageWidth*d.zoom,d.centerY+(y/100-.5)*d.imageHeight*d.zoom];
  }
  function positionActor(d,a){
    const [projectedX,projectedY]=project(d,a.x,a.y);let x=projectedX,y=projectedY;
    if(innerWidth<=700&&d.actors.length>1){const other=d.actors.find(actor=>actor!==a),[ox]=project(d,other.x,other.y),middle=(x+ox)/2;x=d.actors.indexOf(a)===0?Math.min(x,middle-34):Math.max(x,middle+34);x=Math.max(40,Math.min(d.width-40,x));}
    if(innerWidth>700){for(const [,sx,sy] of d.c.stations){const [px,py]=project(d,sx,sy);if(Math.abs(x-px)<d.actorSize/2+65&&y>py)y=Math.max(y,py+d.actorSize/2+60);}}
    a.button.style.left=x+'px';a.button.style.top=y+'px';a.button.style.setProperty('--actor-scale',a.scale);
  }
  // Helper anchors use room pixels. Expand label rectangles by the
  // silhouette size so both destinations and every route segment avoid labels.
  function helperLayout(d){
    const compact=innerWidth<=700,topdown=document.body.classList.contains('topdown'),w=compact?30:38,h=topdown?w:compact?44:55,above=topdown?h/2:h,below=topdown?h/2:0,box=d.el.getBoundingClientRect();
    const bounds={left:w/2+8,right:d.width-w/2-8,top:above+8,bottom:d.height-below-8};
    const labels=[...d.el.querySelectorAll('.film-station,.film-station-label,.film-caption,.film-options')];
    // A moving parent may pass an inactive helper. Do not invent movement for
    // that child; avoid the parent's labels once its own journey has settled.
    for(const actor of d.actors)if(!actor.route)labels.push(...actor.button.querySelectorAll('.film-actor-name,.film-actor-status'));
    const obstacles=labels.map(node=>{
      const r=node.getBoundingClientRect();
      return {left:r.left-box.left-w/2-8,right:r.right-box.left+w/2+8,top:r.top-box.top-below-8,bottom:r.bottom-box.top+above+8,width:r.width,height:r.height};
    }).filter(r=>r.width&&r.height);
    const key=JSON.stringify([bounds,obstacles]);
    if(d.helperLayout?.key===key)return d.helperLayout;
    return d.helperLayout={bounds,obstacles,key};
  }
  function helperInside(p,r){return p.x>r.left&&p.x<r.right&&p.y>r.top&&p.y<r.bottom;}
  function helperCorners(r){return [{x:r.left-1,y:r.top-1},{x:r.right+1,y:r.top-1},{x:r.left-1,y:r.bottom+1},{x:r.right+1,y:r.bottom+1}];}
  function helperSafe(p,layout){const b=layout.bounds;return p.x>=b.left&&p.x<=b.right&&p.y>=b.top&&p.y<=b.bottom&&!layout.obstacles.some(r=>helperInside(p,r));}
  function helperPoint(point,layout){
    const b=layout.bounds,clamp=p=>({x:Math.max(b.left,Math.min(b.right,p.x)),y:Math.max(b.top,Math.min(b.bottom,p.y))}),p=clamp(point);
    if(helperSafe(p,layout))return p;
    const candidates=[...helperCorners(b),...layout.obstacles.flatMap(r=>[...helperCorners(r),{x:p.x,y:r.top-1},{x:p.x,y:r.bottom+1},{x:r.left-1,y:p.y},{x:r.right+1,y:p.y}])].map(clamp).filter(p=>helperSafe(p,layout));
    return candidates.sort((a,b)=>Math.hypot(a.x-point.x,a.y-point.y)-Math.hypot(b.x-point.x,b.y-point.y))[0]||null;
  }
  function helperClear(from,to,layout){
    return !layout.obstacles.some(r=>{
      let lo=0,hi=1;
      for(const [axis,min,max] of [['x',r.left,r.right],['y',r.top,r.bottom]]){
        const delta=to[axis]-from[axis];
        if(Math.abs(delta)<1e-9){if(from[axis]<=min||from[axis]>=max)return false;}
        else{const a=(min-from[axis])/delta,b=(max-from[axis])/delta;lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));}
      }
      return lo<hi&&hi>0&&lo<1;
    });
  }
  function helperRoute(from,to,layout){
    // Newly settled parent labels can cover an existing helper. An active
    // helper exits that region continuously; a stopped helper stays put.
    const occupied=layout.obstacles.filter(rect=>helperInside(from,rect));
    if(occupied.length){
      const escape=helperPoint(from,layout),clearLayout={...layout,obstacles:layout.obstacles.filter(rect=>!occupied.includes(rect))};
      if(!escape||!helperClear(from,escape,clearLayout))return null;
      const onward=helperRoute(escape,to,layout);
      if(!onward&&Math.hypot(escape.x-to.x,escape.y-to.y)>=.1)return null;
      const length=Math.hypot(escape.x-from.x,escape.y-from.y)+(onward?.length||0);
      return {points:[{x:from.x,y:from.y},...(onward?.points||[escape])],length,elapsed:0,duration:Math.min(3.6,.7+length/100)};
    }
    // A tiny visibility graph routes around station pills, including on compact
    // layouts. This is presentation only: arrival never changes task state.
    const points=[{x:from.x,y:from.y},to,...layout.obstacles.flatMap(helperCorners).filter(p=>helperSafe(p,layout))],cost=points.map(()=>Infinity),previous=[],visited=new Set();cost[0]=0;
    for(let n=0;n<points.length;n++){
      let index=-1;for(let i=0;i<points.length;i++)if(!visited.has(i)&&(index<0||cost[i]<cost[index]))index=i;
      if(index<0||!Number.isFinite(cost[index]))return null;
      if(index===1)break;visited.add(index);
      for(let i=0;i<points.length;i++)if(!visited.has(i)&&helperClear(points[index],points[i],layout)){
        const next=cost[index]+Math.hypot(points[i].x-points[index].x,points[i].y-points[index].y);
        if(next<cost[i]){cost[i]=next;previous[i]=index;}
      }
    }
    if(cost[1]<.1)return null;
    const path=[];for(let i=1;i!==undefined;i=previous[i])path.unshift(points[i]);
    return {points:path,length:cost[1],elapsed:0,duration:Math.min(3.6,.7+cost[1]/100)};
  }
  function positionHelper(h){h.node.style.left=h.x+'px';h.node.style.top=h.y+'px';}
  function helperGesture(h){
    const status=h.state.status||'unknown',motion=h.route?'walking':status==='working'||status==='running'?(activityPhase(h.state)||'working'):status;
    h.node.dataset.motion=motion;h.node.dataset.topdownMotion=motion;h.node.dataset.topdownStatus=status;
    h.node.dataset.station=h.station===null?'':String(h.station);h.node.dataset.travelling=String(!!h.route);
  }
  function finishHelperRoute(h){if(h.route){const end=h.route.points.at(-1);h.x=end.x;h.y=end.y;h.route=null;}helperGesture(h);positionHelper(h);}
  function advanceHelper(h,dt){
    if(!h.route)return;const r=h.route;r.elapsed+=dt;const t=Math.min(1,r.elapsed/r.duration);let distance=r.length*t*t*(3-2*t);
    for(let i=1;i<r.points.length;i++){
      const from=r.points[i-1],to=r.points[i],length=Math.hypot(to.x-from.x,to.y-from.y);
      if(distance<=length||i===r.points.length-1){const fraction=length?Math.min(1,distance/length):1;h.x=from.x+(to.x-from.x)*fraction;h.y=from.y+(to.y-from.y)*fraction;break;}distance-=length;
    }
    if(t===1)finishHelperRoute(h);else positionHelper(h);
  }
  function releaseHelper(h){h.route=null;h.station=null;h.node.onclick=null;h.node.remove();}
  function renderHelpers(d,a,children){
    const unique=new Map(children.filter(child=>child&&child.id).map(child=>[child.id,child]));
    // Keep existing visible identities/slots when updates reorder the same tasks.
    const ids=[...a.helpers.keys()].filter(id=>unique.has(id));for(const id of unique.keys())if(ids.length<3&&!ids.includes(id))ids.push(id);
    for(const [id,h] of a.helpers)if(!ids.includes(id)){releaseHelper(h);a.helpers.delete(id);}
    const layout=helperLayout(d);
    ids.forEach(id=>{
      const child=unique.get(id);let h=a.helpers.get(id);
      if(!h){
        let slot=0;while([...a.helpers.values()].some(helper=>helper.slot===slot))slot++;
        const node=make('button','film-helper',d.el);node.type='button';node.dataset.taskId=id;
        const figure=make('span','film-helper-figure',node);figure.setAttribute('aria-hidden','true');figure.innerHTML=window.SunlessTopdownCharacters?.portrait(a.agent)||'';
        make('span','film-helper-state',node);node.onclick=()=>window.SunlessCommand?.open('task',id);
        const [x,y]=project(d,a.homeX,a.homeY),start=helperPoint({x:x+50+slot*44,y},layout);
        h={node,slot,x:start?.x??x,y:start?.y??y,station:null,route:null,state:child,layout:null};a.helpers.set(id,h);
      }
      h.state=child;const status=child.status||'unknown',phase=activityPhase(child);
      // Waiting, interrupted and unconfirmed children hold their own position;
      // they do not inherit a productive destination from the parent.
      const station=(status==='working'||status==='running')&&phase!=='waiting'?placeFor(d,child):null;
      // Only initial placement and viewport clipping may relocate an anchor.
      // A parent arrival or label change must never teleport a paused/stopped
      // child, or restart a route on an unrelated activity refresh.
      if(!h.layout||h.node.hidden||JSON.stringify(h.layout.bounds)!==JSON.stringify(layout.bounds)){
        const safe=helperPoint(h,layout);h.node.hidden=!safe;if(safe){h.x=safe.x;h.y=safe.y;}
      }
      if(station===null){h.route=null;h.station=null;}
      else if(h.station!==station||h.layout!==layout){
        h.station=station;const [,sx,sy]=d.c.stations[station],[x,y]=project(d,sx,sy+20);
        const target=helperPoint({x:x+28+h.slot*44,y:y+h.slot*8},layout);
        h.route=target&&!h.node.hidden?helperRoute(h,target,layout):null;
        if(reduced.matches)finishHelperRoute(h);
      }
      h.layout=layout;h.node.style.setProperty('--helper-index',h.slot);h.node.dataset.status=status;h.node.dataset.phase=phase||'';
      const label=`${child.title||'Delegated shadow'} · ${workLabel({...child,status})}`;h.node.title=label;h.node.setAttribute('aria-label',label+'. Select to inspect.');
      h.node.querySelector('.film-helper-state').textContent=({working:'◈',running:'◈',blocked:'!',failed:'!',complete:'✓',queued:'···',cancelled:'—',unknown:'?',stale:'?',idle:'·'})[status]||'?';
      helperGesture(h);positionHelper(h);
    });
  }
  function syncStations(d){
    const priority={idle:0,complete:1,cancelled:1,queued:2,working:3,running:3,stale:4,blocked:5,failed:6};
    d.stations.querySelectorAll('.film-station').forEach((button,index)=>{
      const occupants=[];
      for(const a of d.actors){if(a.station===index)occupants.push(a.state);for(const helper of a.helpers.values())if(helper.station===index)occupants.push(helper.state);}
      const state=occupants.filter(Boolean).sort((a,b)=>(priority[b.status]||0)-(priority[a.status]||0))[0];
      button.dataset.workStatus=state?.status||'idle';button.dataset.workPhase=activityPhase(state||{})||'';
      button.setAttribute('aria-label',`${d.c.stations[index][0]}${state?' · '+workLabel(state):''}. Select to inspect.`);
    });
  }
  function paused(){return document.documentElement.classList.contains('realm-paused');}
  function moving(){return current?.ready&&!root.hidden&&!document.hidden&&!document.body.classList.contains('command-open')&&!paused()&&!reduced.matches;}
  function make(tag,className,parent){const el=document.createElement(tag);el.className=className;parent?.append(el);return el;}
  function cancelWarmup(){if(!warmJob)return;if(warmJob.idle)cancelIdleCallback(warmJob.id);else clearTimeout(warmJob.id);warmJob=null;}
  function clean(){
    cancelAnimationFrame(raf);clearTimeout(transitionTimer);cancelWarmup();raf=0;last=0;elapsed=0;transitionTimer=0;
    current?.actors.forEach(a=>{for(const helper of a.helpers.values())releaseHelper(helper);a.helpers.clear();});
    current?.resize.disconnect();current?.el.remove();current=null;
    root.querySelectorAll(':scope>.film-transition-veil,:scope>.film-load-error').forEach(el=>el.remove());
    root.classList.remove('film-ready','film-loading');root.removeAttribute('aria-busy');document.body.classList.remove('film-focus');
  }
  function inspect(id){ui.inspectShadow(id);document.querySelector('#closePanel')?.focus({preventScroll:true});}
  function enter(id){
    sequence++;const token=sequence;clean();if(id===null)return;
    const c=configs[id];if(!c)return;
    const veil=cover(id),plate=preload(c),el=make('div','film-room',root);el.inert=true;el.dataset.room=String(id);el.style.setProperty('--film-light',c.light);el.style.setProperty('--film-rgb',c.rgb);
    el.setAttribute('aria-label',c.title);el.setAttribute('role','region');
    const composition=make('div','film-composition',el);
    const image=make('img','film-plate',composition);image.alt='';image.draggable=false;image.decoding='async';image.src=plate.src;
    const light=make('div','film-light',composition);light.setAttribute('aria-hidden','true');light.style.left=`${c.position[0]}%`;light.style.top=`${c.position[1]}%`;
    const air=make('div','film-air',el);air.setAttribute('aria-hidden','true');for(let i=0;i<3;i++)make('i',`film-mist mist-${i}`,air);
    const shaft=make('div','film-shaft',composition);shaft.setAttribute('aria-hidden','true');
    const vignette=make('div','film-vignette',el);vignette.setAttribute('aria-hidden','true');
    const canvas=make('canvas','film-particles',el);canvas.setAttribute('aria-hidden','true');const ctx=canvas.getContext('2d');
    const stations=make('div','film-stations',el);stations.setAttribute('aria-label','Workspace stations');
    c.stations.forEach(([name,x,y],i)=>{
      const b=make('button','film-station',stations);b.type='button';b.dataset.index=String(i);b.style.left=x+'%';b.style.top=y+'%';b.setAttribute('aria-label',`Inspect ${name}`);b.setAttribute('aria-describedby',`film-station-cue-${token}-${i}`);
      const dot=make('span','film-station-dot',b);dot.setAttribute('aria-hidden','true');dot.textContent=String(i+1).padStart(2,'0');
      const text=make('span','film-station-label',b);text.textContent=name;const arrow=make('span','film-station-arrow',text);arrow.textContent='↗';arrow.setAttribute('aria-hidden','true');
      const cue=make('span','film-station-cue',b);cue.id=`film-station-cue-${token}-${i}`;cue.setAttribute('role','tooltip');cue.textContent=stationPurposes[id][i];
      b.onclick=()=>{root.querySelector(`[data-station="${i}"]`)?.dispatchEvent(new MouseEvent('click',{bubbles:true}));document.querySelector('#closePanel')?.focus({preventScroll:true});};
    });
    const actors=c.actors.map(([agent,x,y])=>{
      const b=make('button','film-actor',el);b.type='button';b.dataset.agent=String(agent);b.style.left=x+'%';b.style.top=y+'%';b.style.setProperty('--actor-light',agents[agent].color);b.setAttribute('aria-label',`Inspect ${agents[agent].name}`);
      const signal=make('span','film-work-signal',b);signal.setAttribute('aria-hidden','true');
      const grounding=make('span','film-contact-shadow',b);grounding.setAttribute('aria-hidden','true');
      const art=make('span','film-actor-art',b);window.SunlessTopdownCharacters?.mount(art,agent);
      const name=make('span','film-actor-name',b);name.textContent=agents[agent].name;
      const status=make('span','film-actor-status',b);const value=stateByAgent.get(agent)?.status||'idle';status.textContent=workLabel(stateByAgent.get(agent)||{status:value});
      b.onclick=()=>inspect(agent);
      return {el:art,button:b,agent,status,signal,x,y,homeX:x,homeY:y,scale:1,station:null,route:null,activityKey:null,state:{status:value},helpers:new Map()};
    });
    const options=make('div','film-options',el);
    const sceneMark=make('span','film-scene-mark',options);sceneMark.textContent=`${String(id+1).padStart(2,'0')} / ${ui.getHubs()[id].tag}`;
    const focus=make('button','film-focus-toggle',options);focus.type='button';focus.textContent='Focus view';focus.setAttribute('aria-pressed','false');focus.onclick=()=>{const enabled=document.body.classList.toggle('film-focus');focus.setAttribute('aria-pressed',String(enabled));focus.textContent=enabled?'Show controls':'Focus view';stations.inert=enabled;};
    const caption=make('div','film-caption',el);const line=make('span','film-caption-line',caption);line.textContent=c.title;
    const residents=make('span','film-caption-residents',caption);residents.textContent=c.actors.map(([a])=>agents[a].name).join(' + ');make('i','film-caption-divider',caption);const note=make('span','film-caption-hint',caption);note.textContent='Select a station or a shadow';
    const particles=Array.from({length:c.type==='embers'?12:8},(_,i)=>({x:((i*127.1)%1000)/1000,y:((i*271.7)%1000)/1000,z:.25+(i%7)/9,phase:i*1.719,r:.5+(i%4)*.4}));
    const data={id,el,composition,ctx,canvas,c,actors,stations,particles,width:1,height:1,resize:null,token,ready:false};current=data;
    data.resize=new ResizeObserver(()=>resize(data));data.resize.observe(el);resize(data);actors.forEach(a=>setActorState(data,a,stateByAgent.get(a.agent)||{status:'idle'}));syncStations(data);targetX=targetY=cameraX=cameraY=0;
    const ready=()=>{
      if(current?.token!==token||data.ready)return;
      data.ready=true;lastPresented={src:image.src};root.classList.add('film-ready');root.classList.remove('film-loading');root.removeAttribute('aria-busy');
      const old=root.querySelector(':scope>svg');if(old){old.setAttribute('aria-hidden','true');old.querySelectorAll('[tabindex]').forEach(n=>n.setAttribute('tabindex','-1'));}
      el.inert=false;el.classList.add('is-ready');veil.classList.add('is-leaving');draw(data,0);syncAnimation();
      const dispose=()=>{if(current?.token===token)veil.remove();};
      if(reduced.matches||paused()||document.body.classList.contains('command-open'))dispose();
      else transitionTimer=setTimeout(dispose,760);
    };
    const failed=()=>{
      if(current?.token!==token)return;
      clean();const message=make('p','film-load-error',root);message.setAttribute('role','status');message.textContent='The room artwork could not load. Workspace controls are still available.';
    };
    // Keep the new scene inert until the environment and all resident silhouettes
    // are decoded. A stale completion can never reveal a rapidly replaced room.
    const residentImages=actors.map(a=>a.el.querySelector('img.sculpted-shadow')).filter(Boolean);
    Promise.all([decoded(image),...residentImages.map(decoded)]).then(ready,failed);
    // Preload only the next environment; never mount or reveal from an idle job.
    const warmNext=()=>{warmJob=null;if(current?.token===token&&!root.hidden&&!document.hidden)preload(configs[(id+1)%configs.length]);};
    if(!root.hidden&&!document.hidden)warmJob=typeof requestIdleCallback==='function'&&typeof cancelIdleCallback==='function'?{id:requestIdleCallback(warmNext,{timeout:2000}),idle:true}:{id:setTimeout(warmNext,400),idle:false};
  }
  function resize(d){
    const box=d.el.getBoundingClientRect();if(!box.width||!box.height)return;d.width=box.width;d.height=box.height;
    const compact=innerWidth<=700,topInset=compact?(innerHeight<700?120:190):130,bottomInset=compact?205:80;
    const availableHeight=Math.max(90,box.height-topInset-bottomInset),width=Math.min(box.width*(compact?.98:.94),availableHeight*1672/941),height=width*941/1672,zoom=1;
    d.imageWidth=width;d.imageHeight=height;d.zoom=zoom;d.centerY=topInset+availableHeight/2;d.actorSize=compact?58:Math.max(60,Math.min(86,height*.13));d.el.style.setProperty('--td-actor-size',d.actorSize+'px');d.composition.style.width=`${width}px`;d.composition.style.height=`${height}px`;d.composition.style.top=`${d.centerY}px`;
    d.stations.querySelectorAll('button').forEach((b,i)=>{const [,x,y]=d.c.stations[i],[px,py]=project(d,x,y);b.style.left=`${px}px`;b.style.top=`${py}px`;});
    d.helperLayout=helperLayout(d);
    d.actors.forEach(a=>positionActor(d,a));
    d.actors.forEach(a=>renderHelpers(d,a,a.state?.children||[]));
    const ratio=Math.min(devicePixelRatio||1,1.5);d.canvas.width=Math.round(box.width*ratio);d.canvas.height=Math.round(box.height*ratio);d.ctx?.setTransform(ratio,0,0,ratio,0,0);draw(d,0);
  }
  function draw(d,dt){if(!d.ctx)return;const {ctx,width:w,height:h,c}=d;ctx.clearRect(0,0,w,h);ctx.globalCompositeOperation='screen';
    for(const p of d.particles){
      if(dt){p.y-=dt*(c.type==='embers'?.035:.008)*p.z;p.x+=dt*Math.sin(elapsed*.12+p.phase)*.006;if(p.y<-.02)p.y=1.02;if(p.x<0)p.x=1;if(p.x>1)p.x=0;}
      const x=p.x*w+cameraX*p.z*1.8,y=p.y*h+cameraY*p.z*1.8;const alpha=(.12+.15*Math.sin(elapsed*.55+p.phase)**2)*p.z;
      ctx.fillStyle=`rgba(${c.rgb},${alpha})`;ctx.beginPath();ctx.arc(x,y,p.r*p.z*(c.type==='embers'?1.4:1),0,Math.PI*2);ctx.fill();
      if(c.type==='embers'&&p.z>.6){ctx.strokeStyle=`rgba(${c.rgb},${alpha*.5})`;ctx.lineWidth=.65;ctx.beginPath();ctx.moveTo(x,y+3);ctx.lineTo(x+1,y+7);ctx.stroke();}
    }ctx.globalCompositeOperation='source-over';
  }
  function frame(now){raf=0;if(!moving()){last=0;return;}const dt=last?Math.min(Math.max((now-last)/1000,0),.04):0;last=now;const speed=Number.parseFloat(speedControl?.textContent)||1;elapsed+=dt*speed;
    // Exponential settling is independent of refresh rate and follows realm speed.
    const blend=1-Math.exp(-dt*speed*3.5);cameraX+=(targetX-cameraX)*blend;cameraY+=(targetY-cameraY)*blend;
    current.composition.style.setProperty('--camera-x',`${cameraX.toFixed(2)}px`);current.composition.style.setProperty('--camera-y',`${cameraY.toFixed(2)}px`);draw(current,dt*speed);advanceActors(current,dt*speed);raf=requestAnimationFrame(frame);
  }
  function syncAnimation(){
    if(root.hidden||document.hidden)cancelWarmup();
    if(reduced.matches&&current){current.actors.forEach(a=>{finishRoute(a);positionActor(current,a);for(const helper of a.helpers.values())finishHelperRoute(helper);});cameraX=cameraY=targetX=targetY=0;current.composition.style.setProperty('--camera-x','0px');current.composition.style.setProperty('--camera-y','0px');draw(current,0);}
    if(!moving()){cancelAnimationFrame(raf);raf=0;last=0;targetX=cameraX;targetY=cameraY;return;}
    // Keep an existing clock/loop intact when unrelated body classes change.
    if(!raf){last=0;raf=requestAnimationFrame(frame);}
  }
  // A fixed orthographic camera keeps artwork and hit targets aligned.
  window.addEventListener('sunless:workspace',e=>enter(e.detail));
  window.addEventListener('sunless:agent-states',e=>{for(const state of e.detail||[])stateByAgent.set(state.agent,state);if(current){current.actors.forEach(a=>setActorState(current,a,stateByAgent.get(a.agent)||{status:'idle'}));syncStations(current);syncAnimation();}});
  new MutationObserver(syncAnimation).observe(document.documentElement,{attributes:true,attributeFilter:['class']});
  new MutationObserver(syncAnimation).observe(document.body,{attributes:true,attributeFilter:['class']});
  new MutationObserver(syncAnimation).observe(root,{attributes:true,attributeFilter:['hidden']});
  document.addEventListener('visibilitychange',syncAnimation);reduced.addEventListener('change',syncAnimation);
  // Focus view is reversible with Escape without leaving the workspace.
  document.addEventListener('keydown',e=>{
    if(e.defaultPrevented||e.key!=='Escape'||document.body.classList.contains('command-open')||document.querySelector('dialog[open],#quickFind[open],[role="dialog"][aria-modal="true"]:not([hidden])'))return;
    if(document.body.classList.contains('film-focus')&&document.querySelector('#panel')?.hidden){e.preventDefault();e.stopImmediatePropagation();const toggle=current?.el.querySelector('.film-focus-toggle');toggle?.click();toggle?.focus({preventScroll:true});}
  },true);
  const tasks=window.SunlessBridge?.lastState?.tasks||[];agents.forEach((_,id)=>{const list=tasks.filter(t=>t.agent===id);if(!stateByAgent.has(id)){const task=list.find(t=>t.status==='working')||list.at(-1);stateByAgent.set(id,{...task,agent:id,taskId:task?.id,status:task?.status||'idle'});}});
  window.SunlessCinema=Object.freeze({configs:configs.map(c=>({asset:c.asset,title:c.title})),get activeRoom(){return current?ui.getWorkspace():null;},get diagnostics(){return {active:!!current,ready:!!current?.ready,transitioning:!!root.querySelector('.film-transition-veil'),animationRunning:!!raf,particles:current?.particles.length||0,reducedMotion:reduced.matches,actors:current?.actors.map(a=>({agent:a.agent,status:a.state.status,phase:activityPhase(a.state),station:a.station,travelling:!!a.route,x:a.x,y:a.y,helpers:a.helpers.size,helperDetails:[...a.helpers].map(([id,h])=>({id,status:h.state.status||'unknown',phase:activityPhase(h.state),station:h.station,travelling:!!h.route,x:h.x,y:h.y,slot:h.slot}))}))||[]};}});
  if(ui.getWorkspace()!==null)enter(ui.getWorkspace());
})();
