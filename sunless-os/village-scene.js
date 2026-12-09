/* One persistent village; selection changes detail, never the world identity.
   Navigation/animation are presentation only and cannot dispatch or finish work. */
(() => {
 'use strict';
 const ui=window.SunlessUI,layout=window.SunlessVillageLayout,motion=window.SunlessVillageMotion;
 if(!ui||!layout||!motion)return;
 const $=s=>document.querySelector(s),agents=ui.getAgents(),hubs=ui.getHubs(),reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const phaseNames={planning:'Planning',delegating:'Delegating',reading:'Reading',writing:'Writing',executing:'Running tools',reviewing:'Reviewing',monitoring:'Monitoring',waiting:'Waiting'};
 const phases=[{planning:1,delegating:2,reading:0,writing:1,executing:2,reviewing:0},{planning:0,delegating:0,reading:0,writing:1,executing:1,reviewing:2},{planning:0,delegating:2,reading:0,writing:2,executing:1,reviewing:2},{planning:2,delegating:2,reading:0,writing:1,executing:1,reviewing:2},{planning:0,delegating:0,reading:2,writing:0,executing:1,reviewing:1},{planning:2,delegating:0,reading:1,writing:0,executing:2,reviewing:1}];
 const owners=[[6,6,6],[0,0,0],[1,5,1],[4,4,4],[3,3,3],[2,2,2]];
 const make=(tag,cls,parent)=>{const node=document.createElement(tag);node.className=cls;parent?.append(node);return node;};
 const root=make('section','village-scene',$('#app'));root.id='villageScene';root.setAttribute('aria-label','Connected village workspaces');
 const stage=make('div','village-stage',root),world=make('div','village-world',stage),ground=make('img','village-ground',world);
 ground.src=layout.asset;ground.alt='';ground.draggable=false;world.style.width=layout.width+'px';world.style.height=layout.height+'px';
 const plots=make('nav','village-plots',stage);plots.setAttribute('aria-label','Village districts');
 const actorLayer=make('div','village-actors',stage),stationLayer=make('div','village-station-markers',stage);stationLayer.setAttribute('aria-hidden','true');
 const stationBar=make('div','',root);stationBar.id='villageStations';stationBar.hidden=true;stationBar.setAttribute('role','group');
 const hint=make('p','scene-empty-hint',root);hint.textContent='Choose a district to reveal its layout.';
 $('#world').classList.add('atlas-ready');$('#interior').classList.add('film-ready');
 $('.realm-title h1').textContent='Your village.';$('#backRealm').textContent='‹ Whole village';$('#workspaceDetails').textContent='Details';
 $('#resetView').textContent='Whole village';$('#viewRealm').textContent='Village';
 let selected=null,returnTarget=null,ready=false,raf=0,last=0,projection={x:0,y:0,scale:1},stateMap=new Map();
 const districts=[],actors=new Map(),helpers=new Map();
 function districtTargets(){return[...plots.querySelectorAll('.village-district')].map(el=>{const r=el.getBoundingClientRect();return{id:+el.dataset.district,x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height,inside:r.x>=-.5&&r.y>=-.5&&r.right<=innerWidth+.5&&r.bottom<=innerHeight+.5,hit:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};});}
 function targetsOverlap(targets){for(let i=0;i<targets.length;i++)for(let j=i+1;j<targets.length;j++){const a=targets[i],b=targets[j];if(Math.min(a.right,b.right)-Math.max(a.x,b.x)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.y,b.y)>1)return true;}return false;}
 function districtLayoutOk(targets){return targets.length===6&&targets.every(t=>t.inside&&t.hit&&t.width>=43.9&&t.height>=43.9)&&!targetsOverlap(targets);}
 function applyCompactDistricts(){plots.dataset.layout='compact';for(const entry of districts){entry.button.style.left='';entry.button.style.top='';}}
 const roofObstacles=layout.districts.map(d=>({minX:d.roof.x+10,minY:d.roof.y+10,maxX:d.roof.x+d.roof.w-10,maxY:d.roof.y+d.roof.h-10}));
 const propObstacles=layout.districts.flatMap(d=>d.stations.map(([,x,y])=>({minX:x-30,minY:y-26,maxX:x+30,maxY:y+26})));
 const obstacles=[...roofObstacles,...propObstacles];
 // The local visibility graph bends around footprints. Shared path nodes retain
 // stable world identity as the render projection and future elevation evolve.
 const navNodes=[...layout.nodes];
 obstacles.forEach((o,index)=>{for(const [corner,x,y] of [['nw',o.minX-15,o.minY-15],['ne',o.maxX+15,o.minY-15],['sw',o.minX-15,o.maxY+15],['se',o.maxX+15,o.maxY+15]])navNodes.push({id:`obstacle-${index}-${corner}`,x,y,z:0});});
 const navEdges=[];for(let i=0;i<navNodes.length;i++)for(let j=i+1;j<navNodes.length;j++)navEdges.push([navNodes[i].id,navNodes[j].id]);
 const nav={nodes:navNodes,edges:navEdges,obstacles,bounds:layout.bounds,clearance:8};
 function phase(state){if(phaseNames[state.phase])return state.phase;return {fileChange:'writing',commandExecution:'executing',webSearch:'reading'}[state.activity?.kind||state.activity?.type]||null;}
 function label(state={}){const status=state.status||'idle';if(['working','running'].includes(status))return phaseNames[phase(state)]||'Working';if(status==='complete')return state.source==='dot-hook'?'Turn ended':'Complete';return {idle:'Awaiting work',queued:'Queued',blocked:'Needs attention',failed:'Failed',cancelled:'Cancelled',unknown:'Status unconfirmed',stale:'Status unconfirmed'}[status]||'Status unconfirmed';}
 function shape(kind){return kind==='star'?'M120 4 146 48 202 24 194 80 236 110 193 140 204 194 148 178 120 214 89 178 34 194 43 140 4 110 44 80 36 24 93 48Z':kind==='council'?'M120 4 152 32 207 30 207 80 237 111 207 150 207 191 150 190 120 216 90 191 33 192 33 150 3 110 33 79 33 31 90 31Z':kind==='observatory'?'M120 5A105 105 0 1 1 119.9 5Z':kind==='castle'?'M75 5H165Q190 5 190 40V56H215V165H190V185Q190 215 165 215H75Q50 215 50 185V165H25V56H50V40Q50 5 75 5Z':kind==='forge'?'M20 16H176Q225 16 225 68Q225 112 173 112H148V204H20Z':'M30 20H210Q230 20 230 45V175Q230 200 210 200H30Q10 200 10 175V45Q10 20 30 20Z';}
 function planArt(d){
  const outline=shape(d.roof.shape),furniture=d.id===2?'<circle class="village-plan-object" cx="120" cy="110" r="38"/><path class="village-plan-line" d="M83 110H157M120 73V147M94 84L146 136"/><rect class="village-plan-object" x="62" y="46" width="48" height="18" rx="4"/>':d.id===3?'<path class="village-plan-wall" d="M38 48H200M38 77H200M38 106H84M155 106H200"/><rect class="village-plan-object" x="90" y="140" width="65" height="30" rx="5"/>':d.id===4?'<rect class="village-plan-object" x="48" y="44" width="72" height="35" rx="6"/><circle class="village-plan-object" cx="171" cy="65" r="25"/><path class="village-plan-line" d="M160 65H182M171 54V76"/><rect class="village-plan-object" x="48" y="132" width="48" height="40" rx="5"/>':d.id===5?'<circle class="village-plan-object" cx="120" cy="110" r="43"/><path class="village-plan-line" d="M99 95H141V127H99ZM120 95V127"/><circle class="village-plan-object" cx="64" cy="62" r="12"/><circle class="village-plan-object" cx="176" cy="62" r="12"/><circle class="village-plan-object" cx="64" cy="160" r="12"/><circle class="village-plan-object" cx="176" cy="160" r="12"/>':d.id===0?'<circle class="village-plan-object" cx="120" cy="110" r="45"/><path class="village-plan-line" d="M120 76 148 125H92ZM120 76V144M87 110H153"/><path class="village-plan-wall" d="M54 80 77 63M166 63 187 80M54 143 77 158M166 158 187 143"/>':'<rect class="village-plan-object" x="66" y="50" width="105" height="42" rx="6"/><path class="village-plan-line" d="M87 64H151M100 78H137"/><rect class="village-plan-object" x="66" y="134" width="43" height="38" rx="5"/><rect class="village-plan-object" x="133" y="134" width="40" height="38" rx="5"/>';
  return `<svg viewBox="0 0 240 220" aria-hidden="true"><path d="${outline}" fill="#0f293b" transform="translate(0 7)"/><path class="village-plan-floor" d="${outline}"/><path class="village-plan-line" d="M80 28V192M160 28V192M28 73H212M28 147H212" opacity=".12"/>${furniture}<path class="village-plan-line" d="M104 204H136" stroke-width="7"/></svg>`;
 }
 for(const d of layout.districts){
  const cut=make('div','village-cutaway',world);cut.dataset.district=d.id;cut.hidden=true;cut.style.cssText=`left:${d.roof.x}px;top:${d.roof.y}px;width:${d.roof.w}px;height:${d.roof.h}px;--district-accent:${d.color}`;cut.innerHTML=planArt(d);
  const button=make('button','village-district atlas-workspace',plots);button.type='button';button.dataset.district=d.id;button.style.setProperty('--district-accent',d.color);button.setAttribute('aria-expanded','false');button.setAttribute('aria-controls','villageStations');
  button.innerHTML='<span class="atlas-status-glyph" aria-hidden="true"></span><span class="village-label-copy"><strong></strong><small></small></span><span class="village-expand" aria-hidden="true">+</span>';
  button.querySelector('strong').textContent=hubs[d.id].name;button.onclick=()=>{returnTarget=button;if(selected===d.id)ui.leaveWorkspace();else ui.enterWorkspace(d.id);};
  const markers=d.stations.map((station,index)=>{const m=make('span','village-station-marker',stationLayer);m.textContent=index+1;m.hidden=true;return m;});
  districts.push({d,button,cut,markers});
 }
 for(let i=0;i<3;i++){const button=make('button','',stationBar);button.type='button';button.dataset.station=i;button.innerHTML=`<b aria-hidden="true">${i+1}</b><span><strong></strong><small></small></span>`;button.onclick=()=>{if(selected===null)return;const owner=owners[selected][i];if(selected===0)ui.openCouncil();else ui.inspectShadow(owner);$('#missionGoal')?.focus();if(!$('#missionGoal'))$('#closePanel').focus({preventScroll:true});};}
 function project(p){return {x:projection.x+p.x*projection.scale,y:projection.y+(p.y-(p.z||0))*projection.scale};}
 function place(node,p){const v=project(p);node.style.left=v.x+'px';node.style.top=v.y+'px';}
 function size(){const box=stage.getBoundingClientRect(),compact=innerWidth<=700,padding=compact?13:20;projection.scale=Math.max(.05,Math.min((box.width-padding*2)/layout.width,(box.height-padding*2)/layout.height));projection.x=(box.width-layout.width*projection.scale)/2;projection.y=(box.height-layout.height*projection.scale)/2;world.style.transform=`translate(${projection.x}px,${projection.y}px) scale(${projection.scale})`;
  plots.dataset.layout='map';
  for(const entry of districts){place(entry.button,{x:entry.d.label[0],y:entry.d.label[1]});entry.markers.forEach((m,i)=>place(m,{x:entry.d.stations[i][1],y:entry.d.stations[i][2]}));}
  if(!districtLayoutOk(districtTargets()))applyCompactDistricts();
  for(const a of [...actors.values(),...helpers.values()])position(a);
 }
 function position(a){place(a.node,a.pose);a.node.style.zIndex=String(2+Math.round(a.pose.y/200));a.figure.style.setProperty('--actor-z',`${Math.max(0,a.pose.z||0)*projection.scale}px`);a.figure.style.setProperty('--village-heading',`${a.pose.heading||0}rad`);}
 function gesture(a){const s=a.state.status||'idle',m=a.track&&!motion.position(a.track).done?'walking':['working','running'].includes(s)?phase(a.state)||'working':s;a.node.dataset.motion=m;a.node.dataset.topdownMotion=m;a.node.dataset.topdownStatus=s;a.node.dataset.status=s;}
 function actorNode(id,helper=false){const node=make('button',helper?'village-helper film-helper':'village-actor film-actor',actorLayer);node.type='button';node.classList.remove('film-actor'); // No inherited room-coordinate geometry.
  const figure=make('span','village-figure',node);figure.setAttribute('aria-hidden','true');figure.innerHTML=window.SunlessTopdownCharacters.portrait(id);
  const signal=make('span',helper?'film-helper-state':'film-work-signal',node);signal.setAttribute('aria-hidden','true');
  // Signal adapter binds semantic hosts, independently of the legacy room renderer.
  node.classList.add(helper?'village-helper-signal':'village-actor-signal');
  return {node,figure,signal};
 }
 function home(hub,slot=0){const d=layout.districts[hub];return {x:d.home[0]-slot*50,y:d.home[1]+slot*12,z:0};}
 function safeTarget(p){if(!obstacles.some(o=>p.x>=o.minX-9&&p.x<=o.maxX+9&&p.y>=o.minY-9&&p.y<=o.maxY+9))return p;return null;}
 function destination(hub,station,slot=0){if(station===null)return home(hub,slot);const [,x,y]=layout.districts[hub].stations[station];const candidates=[{x:x+48+slot*31,y:y+42+slot*8,z:0},{x:x-48-slot*31,y:y+42+slot*8,z:0},{x,y:y+55+slot*28,z:0}];return candidates.find(safeTarget)||home(hub,slot);}
 function destKey(p){return p?`${p.x}\u0001${p.y}\u0001${p.z||0}`:null;}
 function travel(a,to){if(a.track)motion.cancel(a.track);const result=motion.plan(a.pose,to,nav);a.routeReachable=result.reachable;a.target=to;a.track=result.reachable?motion.createTrack(result.route,{speed:90,easeDuration:.35,turnRate:9,heading:a.pose.heading||0}):null;a.travelSeq=(a.travelSeq||0)+1;a.routeDestKey=destKey(to);
  if(a.track&&reduced.matches){a.pose=motion.advance(a.track,1000);a.track=null;}gesture(a);position(a);
 }
 function stateActor(a,state){const previousHub=a.hub;a.state=state;const hub=Number.isInteger(state.hub)&&layout.districts[state.hub]?state.hub:agents[a.agent].hub;a.hub=hub;
  const status=state.status||'idle',p=phase(state),hold=['blocked','failed','unknown','stale','cancelled'].includes(status)||p==='waiting';
  const station=['working','running'].includes(status)?phases[hub][p]??0:null,prevDestKey=a.routeDestKey;
  if(hold){a.station=a.station;if(a.track)motion.cancel(a.track);a.track=null;a.routeDestKey=null;}else{a.station=station;const to=destination(hub,station,a.agent===5?1:0),key=destKey(to);if(key!==prevDestKey)travel(a,to);else a.routeDestKey=key;}
  a.node.dataset.hub=hub;a.node.setAttribute('aria-label',`${agents[a.agent].name}: ${label(state)}. Inspect work.`);a.node.title=`${agents[a.agent].name} · ${label(state)}`;a.signal.firstChild?.nodeType===3?a.signal.firstChild.data='':null;
  gesture(a);syncChildren(a,state.children||[]);if(previousHub!==hub)size();
 }
 function syncChildren(parent,children){
  const unique=new Map(children.filter(c=>c?.id).map(c=>[c.id,c]));const existing=[...helpers.values()].filter(h=>h.parent===parent.agent);const shown=existing.map(h=>h.id).filter(id=>unique.has(id));for(const id of unique.keys())if(shown.length<3&&!shown.includes(id))shown.push(id);
  for(const h of existing)if(!shown.includes(h.id)){if(h.track)motion.cancel(h.track);h.node.remove();helpers.delete(h.id);}
  shown.forEach((id,index)=>{const state=unique.get(id);let h=helpers.get(id);if(!h){const parts=actorNode(parent.agent,true);h={...parts,id,parent:parent.agent,agent:parent.agent,hub:parent.hub,state,pose:{...home(parent.hub,index+1),heading:0},track:null,station:null,slot:index};h.node.dataset.taskId=id;h.node.onclick=()=>window.SunlessCommand?.open('task',id);helpers.set(id,h);}
   const hub=Number.isInteger(state.hub)&&layout.districts[state.hub]?state.hub:parent.hub,status=state.status||'unknown',p=phase(state);h.hub=hub;h.state=state;
   const station=['working','running'].includes(status)&&p!=='waiting'?phases[hub][p]??0:null,prevDestKey=h.routeDestKey;h.station=station;if(station===null){if(h.track)motion.cancel(h.track);h.track=null;h.routeDestKey=null;}else{const to=destination(hub,station,h.slot+1),key=destKey(to);if(key!==prevDestKey)travel(h,to);else h.routeDestKey=key;}
   h.node.setAttribute('aria-label',`${state.title||'Delegated shadow'} · ${label(state)}. Inspect work.`);h.node.title=`${state.title||'Delegated shadow'} · ${label(state)}`;gesture(h);position(h);
  });
 }
 agents.forEach((agent,id)=>{const parts=actorNode(id),name=make('span','village-actor-name',parts.node);name.textContent=agent.name;const a={...parts,agent:id,hub:agent.hub,state:{status:'idle'},pose:{...home(agent.hub,id===5?1:0),heading:0},track:null,station:null};parts.node.dataset.agent=id;parts.node.onclick=()=>ui.inspectShadow(id);actors.set(id,a);});
 function syncDistricts(){for(const {d,button} of districts){const states=[...stateMap.values()].filter(s=>(s.hub??agents[s.agent]?.hub)===d.id);const priority={failed:8,blocked:7,unknown:6,stale:6,working:5,running:5,queued:4,cancelled:3,complete:2,idle:0};const state=states.sort((a,b)=>(priority[b.status]||0)-(priority[a.status]||0))[0]||{status:'idle'};button.dataset.status=state.status;button.querySelector('small').textContent=label(state);button.setAttribute('aria-label',`${hubs[d.id].name}. ${label(state)}. ${selected===d.id?'Hide':'Reveal'} district layout.`);}
  if(selected!==null)for(const button of stationBar.children){const i=+button.dataset.station,agent=owners[selected][i];button.querySelector('strong').textContent=layout.districts[selected].stations[i][0];button.querySelector('small').textContent=selected===0?'Message Sunless':`Inspect ${agents[agent].name}`;button.setAttribute('aria-label',`${layout.districts[selected].stations[i][0]}. ${selected===0?'Message Sunless':`Inspect ${agents[agent].name}’s work`}`);}
 }
 function receive(states){stateMap=new Map(states.map(s=>[s.agent,s]));for(const [id,a] of actors)stateActor(a,stateMap.get(id)||{agent:id,status:'idle'});syncDistricts();syncMotion();}
 function select(id){const old=selected;selected=Number.isInteger(id)&&districts[id]?id:null;root.dataset.selected=selected===null?'':selected;stationBar.hidden=selected===null;hint.hidden=selected!==null;
  if(selected!==null){if(!returnTarget||+returnTarget.dataset.district!==selected)returnTarget=districts[selected].button;stationBar.setAttribute('aria-label',`${hubs[selected].name} workstations`);}
  for(const entry of districts){const active=entry.d.id===selected;entry.cut.hidden=!active;entry.button.setAttribute('aria-expanded',String(active));entry.button.querySelector('.village-expand').textContent=active?'−':'+';entry.markers.forEach(m=>m.hidden=!active);}
  syncDistricts();if(selected===null&&old!==null)(returnTarget?.isConnected?returnTarget:districts[old].button).focus({preventScroll:true});
 }
 function moving(){return ready&&!document.hidden&&!document.body.classList.contains('command-open')&&!document.documentElement.classList.contains('realm-paused')&&!reduced.matches;}
 function frame(now){raf=0;if(!moving()){last=0;return;}const dt=last?Math.min((now-last)/1000,.05):0;last=now;const speed=parseFloat($('#speed').textContent)||1;let pending=false;for(const a of [...actors.values(),...helpers.values()]){if(!a.track)continue;a.pose=motion.advance(a.track,dt*speed);if(a.pose.done){a.track=null;gesture(a);}else pending=true;position(a);}if(pending)raf=requestAnimationFrame(frame);else last=0;}
 function syncMotion(){root.classList.toggle('village-suspended',!moving());if(reduced.matches){for(const a of [...actors.values(),...helpers.values()])if(a.track){a.pose=motion.advance(a.track,1000);a.track=null;gesture(a);position(a);}}
  if(!moving()){cancelAnimationFrame(raf);raf=0;last=0;}else if(!raf&&[...actors.values(),...helpers.values()].some(a=>a.track)){last=0;raf=requestAnimationFrame(frame);}}
 new ResizeObserver(size).observe(stage);new MutationObserver(syncMotion).observe(document.documentElement,{attributes:true,attributeFilter:['class']});new MutationObserver(syncMotion).observe(document.body,{attributes:true,attributeFilter:['class']});
 document.addEventListener('visibilitychange',syncMotion);reduced.addEventListener('change',syncMotion);window.addEventListener('sunless:workspace',e=>select(e.detail));window.addEventListener('sunless:agent-states',e=>receive(e.detail||[]));
 const finish=()=>{ready=true;size();syncMotion();root.dataset.ready='true';};if(ground.complete&&ground.naturalWidth)finish();else ground.addEventListener('load',finish,{once:true});
 receive(window.SunlessBridge?.agentStates||[]);select(ui.getWorkspace());size();
 const detail=a=>({agent:a.agent,hub:a.hub,x:a.pose.x,y:a.pose.y,z:a.pose.z||0,heading:a.pose.heading||0,moving:!!a.track,status:a.state.status,phase:phase(a.state),station:a.station,routeDestKey:a.routeDestKey,routeReachable:a.routeReachable,target:a.target,travelSeq:a.travelSeq||0});
 window.SunlessVillage=Object.freeze({get ready(){return ready;},get selectedDistrict(){return selected;},get diagnostics(){return {camera:{...projection,width:layout.width,height:layout.height},animationRunning:!!raf,reducedMotion:reduced.matches,actors:[...actors.values()].map(a=>({...detail(a),helpers:[...helpers.values()].filter(h=>h.parent===a.agent).map(h=>({...detail(h),id:h.id,taskId:h.id}))}))};}});
})();
