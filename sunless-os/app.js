(() => {
'use strict';
const $=s=>document.querySelector(s), NS='http://www.w3.org/2000/svg';
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hubs=[
 {name:'Forgotten Spire',tag:'ORCHESTRATION',x:730,y:355,color:'#b8a98a',type:'spire',goal:'Coordinate the realm. Break down goals and direct each workspace.',description:'The seat of Sunless. Intent arrives here before spreading through the realm.'},
 {name:'Bright Castle',tag:'CREATION',x:415,y:480,color:'#bfc9af',type:'castle',goal:'Build thoughtful projects and bring new ideas to life.',description:'A sanctuary for making. Give your builders a place to turn an idea into something tangible.'},
 {name:'Chained Isles',tag:'EXPLORATION',x:1080,y:450,color:'#9cbed0',type:'isles',goal:'Explore unfamiliar subjects and connect useful knowledge.',description:'Islands suspended above the unknown. A workspace for research, discovery, and new connections.'},
 {name:'Nameless Temple',tag:'MEMORY',x:720,y:650,color:'#95b7a4',type:'temple',goal:'Keep knowledge, notes, and useful context within reach.',description:'A quiet home for the things worth remembering. Your archive and shared context will live here.'},
 {name:'Godgrave',tag:'ENGINEERING',x:1090,y:710,color:'#c1a88d',type:'bones',goal:'Solve technical problems and assemble reliable tools.',description:'Build in the shadow of something immense. A dedicated place for engineering and experimentation.'},
 {name:'Hollow Mountains',tag:'STRATEGY',x:300,y:735,color:'#b1a2be',type:'mountains',goal:'Consider the long view. Turn ambiguity into a clear direction.',description:'A place to step back, weigh possibilities, and chart the next path.'}
];
const agents=[{name:'Saint',role:'Builder',hub:1,color:'#bac8a5'},{name:'Serpent',role:'Researcher',hub:2,color:'#9ec7d6'},{name:'Nightmare',role:'Strategist',hub:5,color:'#b9a4cf'},{name:'Fiend',role:'Engineer',hub:4,color:'#d5ac82'},{name:'Mimic',role:'Archivist',hub:3,color:'#b7c2a1'},{name:'Wisp',role:'Scout',hub:2,color:'#8dc9bb'},{name:'Sunless',role:'Orchestrator',hub:0,color:'#dfc791'}];
let tasks=[];
let panelReturnFocus=null;
let selection=null,paused=false,speed=1,clock=0,last=0,tick=0,storageOK=true;
try{const goals=JSON.parse(localStorage.getItem('sunless-goals'));if(Array.isArray(goals))hubs.forEach((h,i)=>{if(typeof goals[i]==='string')h.goal=goals[i];});}catch{}
function persist(){try{localStorage.setItem('sunless-goals',JSON.stringify(hubs.map(h=>h.goal)));}catch{storageOK=false;}}
function active(i){return tasks.find(t=>t.agent===i&&t.status==='working'&&!window.SunlessWork.stale(t));}

const tower=(x,y,h,w,color='#40555b')=>`<g transform="translate(${x} ${y})"><path d="M${-w} 0 L0 ${w*.45} L${w} 0 V${-h} L0 ${-h-w*.45} L${-w} ${-h}Z" fill="${color}" stroke="#8fa69a" stroke-opacity=".28"/><path d="M0 ${w*.45}V${-h+w*.4}L${w} ${-h}V0Z" fill="#0b1e2a" opacity=".5"/><path d="M${-w-3} ${-h}L0 ${-h-38}L${w+3} ${-h}L0 ${-h+w*.5}Z" fill="#486268" stroke="#8da69c" stroke-opacity=".4"/><path d="M-5 ${-h+24}v11 M7 ${-h+35}v10 M-5 ${-h+56}v10" stroke="#c4c6a0" stroke-width="3" opacity=".75"/></g>`;
function landmark(h){switch(h.type){
case 'spire':return `<ellipse cy="8" rx="66" ry="24" fill="#788b7040"/><path d="M-62 10 L0 34 L62 10 L62 0 L0 23 L-62 0Z" fill="#1b2c33" stroke="#89917a" stroke-opacity=".4"/>${tower(-38,-4,65,14,'#39474b')}${tower(39,-4,73,14,'#39474b')}${tower(0,0,159,25,'#626963')}<path d="M-13 -169L0 -242L13 -169Z" fill="#8a8d75"/><circle cy="-220" r="24" fill="none" stroke="#d1bf8b" stroke-opacity=".5"/><circle cy="-220" r="5" fill="#e5d49a" filter="url(#glow)"/><path d="M0 -255V-185 M-34 -220H34" stroke="#cabb89" stroke-opacity=".3"/>`;
case 'castle':return `${tower(-56,0,69,17,'#71867e')}${tower(53,0,76,18,'#71867e')}<path d="M-57 1L0 26L55 3V-47L0 -24L-57 -48Z" fill="#657b72" stroke="#a4b9a1" stroke-opacity=".5"/>${tower(0,-20,109,26,'#8b9b86')}<path d="M-12 18V-8Q0 -32 12 -8V18" fill="#1d353a"/><path d="M-51 -27L-38 -22M26 -20L40 -25" stroke="#e2d8a0" stroke-width="4"/>`;
case 'isles':return `<path d="M-55 -25Q-20 37 22 -2M30 -58Q70 -14 93 -39" fill="none" stroke="#a0a6a0" stroke-width="3" stroke-dasharray="4 4"/><g transform="translate(-55,-27)"><path d="M-43 0L0 49L38 0L0 -18Z" fill="#263f4b"/><ellipse rx="42" ry="17" fill="#577273"/>${tower(0,0,52,13,'#617e80')}</g><g transform="translate(45,-63)"><path d="M-37 0L0 49L39 0L0 -19Z" fill="#263f4b"/><ellipse rx="39" ry="17" fill="#567578"/>${tower(0,0,71,16,'#617e80')}</g><g transform="translate(100,-24)"><path d="M-23 0L0 34L23 0L0 -10Z" fill="#263f4b"/><ellipse rx="23" ry="10" fill="#567578"/></g>`;
case 'temple':return `<path d="M-76 2L0 37L76 2L0 -29Z" fill="#263e42" stroke="#6c8c80"/><path d="M-67 -7L0 22L67 -7L0 -36Z" fill="#4c6860"/>${[-46,-23,23,46].map(x=>`<path d="M${x} ${6-Math.abs(x)*.4}v-49" stroke="#769283" stroke-width="9"/><path d="M${x+4} ${6-Math.abs(x)*.4}v-49" stroke="#2c4b4b" stroke-width="4"/>`).join('')}<path d="M-76 -58L0 -104L76 -58L0 -29Z" fill="#52746a" stroke="#90ab93" stroke-opacity=".6"/><path d="M0 -104V-29L76 -58Z" fill="#2c4c4c"/><circle cy="-61" r="10" fill="none" stroke="#b8c4a0"/>`;
case 'bones':return `<path d="M-99 2Q-6 -20 110 15" fill="none" stroke="#b4b09a" stroke-width="14"/>${[-65,-30,5,40,75].map((x,i)=>`<path d="M${x} 0Q${x-39} -92 ${x+1} -101Q${x+38} -74 ${x+20} 8" fill="none" stroke="#9d9e8b" stroke-width="8"/><path d="M${x} 0Q${x-39} -92 ${x+1} -101" fill="none" stroke="#d0c4a6" stroke-opacity=".55" stroke-width="3"/>`).join('')}<path d="M-115 9L-146 -12L-132 -40L-104 -29L-90 -6Z" fill="#8c9586"/><circle cx="-126" cy="-20" r="7" fill="#1d3239"/>`;
case 'mountains':return `<path d="M-125 15L-76 -92L-26 13Z" fill="#334551" stroke="#697682"/><path d="M-81 -82L-70 -45L-53 -57L-76 -92Z" fill="#899c9a"/><path d="M-64 9L4 -156L79 15Z" fill="#566472"/><path d="M4 -156L15 -92L34 -78L15 -126Z" fill="#b1bbb0"/><path d="M4 -156L4 20L79 15Z" fill="#2a3d4d"/><path d="M30 16L86 -90L133 14Z" fill="#4c5f6b"/><path d="M86 -90L91 -45L105 -54Z" fill="#94a4a1"/><path d="M-10 13Q1 -36 15 13" fill="#0b1b28"/>`;
}}
function island(h,i){const rocks=Array.from({length:18},(_,j)=>{const angle=j*2.399,r=72+(j%4)*17,x=Math.cos(angle)*r,y=Math.sin(angle)*r*.38;return `<path d="M${x-5} ${y}l5 -9l7 8l-6 3Z" fill="${j%2?'#5a7270':'#2c474b'}" opacity=".65"/>`;}).join('');return `<g class="hub" id="hub-${i}" role="button" tabindex="0" aria-label="${h.name}, ${h.tag.toLowerCase()} workspace" transform="translate(${h.x} ${h.y})"><ellipse class="select-ring" cy="8" rx="148" ry="63" fill="${h.color}0a" stroke="${h.color}" stroke-opacity=".55"/><g class="land"><path d="M-142 2L-115 37L-50 64L8 80L74 51L135 13L93 -18L-72 -27Z" fill="#122732" stroke="#385052"/><path d="M-142 -4L-106 -39L-43 -51L22 -43L69 -50L129 -19L143 6L91 36L39 43L-23 32L-76 37L-119 18Z" fill="${i===4?'#3a4a48':i===5?'#344650':'#29464a'}" stroke="#739082" stroke-opacity=".35"/><path d="M-142 -4L-119 18L-76 37L-23 32L39 43L91 36L143 6" fill="none" stroke="#9fa98b" stroke-opacity=".24"/>${rocks}${landmark(h)}</g><text class="hub-label" y="94">${h.name}</text><text class="hub-subtitle" y="113">${h.tag}</text></g>`;}
const routes=hubs.slice(1).map((h,i)=>`<path id="route-${i+1}" class="route" d="M${hubs[0].x} ${hubs[0].y+30} Q${(h.x+730)/2} ${Math.max(410,h.y-90)} ${h.x} ${h.y}"/>`).join('');
$('#world').innerHTML=`<svg id="realm" viewBox="0 0 1400 920" role="group" aria-label="Dream Realm workspaces"><defs><filter id="glow"><feGaussianBlur stdDeviation="4"/></filter><filter id="islandShadow" x="-50%" y="-50%" width="200%" height="220%"><feDropShadow dx="0" dy="25" stdDeviation="20" flood-color="#010a12" flood-opacity=".6"/></filter><radialGradient id="halo"><stop stop-color="#a3bca0" stop-opacity=".14"/><stop offset="1" stop-color="#a3bca0" stop-opacity="0"/></radialGradient><linearGradient id="fog"><stop stop-color="#779996" stop-opacity="0"/><stop offset=".5" stop-color="#779996" stop-opacity=".07"/><stop offset="1" stop-color="#779996" stop-opacity="0"/></linearGradient></defs><g aria-hidden="true"><circle cx="730" cy="330" r="300" fill="url(#halo)"/><text x="1050" y="180" fill="#57767d" font-family="Georgia" font-size="12" letter-spacing="7" opacity=".5">THE DREAM REALM</text>${Array.from({length:70},(_,i)=>`<circle class="star" cx="${(i*193+31)%1400}" cy="${(i*117+23)%920}" r="${i%4===0?1.3:.7}" fill="#adc3b3" opacity="${.08+i%5*.04}"/>`).join('')}<g id="routes">${routes}</g></g>${hubs.map(island).join('')}<g id="travellers" aria-hidden="true"></g><g id="shadows">${agents.map((a,i)=>`<g id="shadow-${i}" class="shadow" role="button" tabindex="0" aria-label="${a.name}, ${a.role}, at ${hubs[a.hub].name}"><ellipse class="shadow-ring" cy="3" rx="18" ry="8" fill="${a.color}15" stroke="${a.color}"/><ellipse cy="3" rx="10" ry="4" fill="#06141b"/><path d="M-9 1Q-5 -9 -5 -15Q0 -26 5 -15Q6 -8 9 1L0 -2Z" fill="#0b1e29" stroke="${a.color}" stroke-width="1.2"/><path d="M-3 -13H3" stroke="${a.color}" stroke-width="2"/><text class="shadow-name" y="23">${a.name}</text></g>`).join('')}</g><g class="mist" aria-hidden="true"><ellipse id="mist1" cx="620" cy="558" rx="650" ry="23" fill="url(#fog)"/><ellipse id="mist2" cx="700" cy="790" rx="600" ry="20" fill="url(#fog)"/></g></svg>`;
$('#directory').innerHTML=hubs.map((h,i)=>`<button data-hub="${i}">${h.name}<small>${h.tag.toLowerCase()}</small></button>`).join('');
function setDirectory(open){$('#directory').hidden=!open;$('#realmMenu').setAttribute('aria-expanded',String(open));}
$('#realmMenu').onclick=()=>setDirectory($('#directory').hidden);
function select(type,id){if($('#panel').hidden)panelReturnFocus=document.activeElement;if(type==='hub'){enterWorkspace(id);return;}if(id===6&&workspace===0){openCouncil();return;}selection={type,id};setDirectory(false);$('#panel').hidden=false;document.querySelectorAll('.selected').forEach(e=>e.classList.remove('selected'));$(`#${type}-${id}`).classList.add('selected');const hub=type==='hub'?id:agents[id].hub;if(hub===0)document.querySelectorAll('.route').forEach(e=>e.classList.add('selected'));else $(`#route-${hub}`).classList.add('selected');renderPanel();$('#hint').textContent=type==='hub'?hubs[id].name:agents[id].name+' · '+hubs[hub].name;}
function close(){const wasOpen=!$('#panel').hidden;selection=null;$('#panel').hidden=true;if(wasOpen&&panelReturnFocus?.isConnected)panelReturnFocus.focus();document.querySelectorAll('.selected').forEach(e=>e.classList.remove('selected'));$('#hint').textContent=workspace===null?'Select a hub to enter its workspace':'Select a shadow or work station';}
$('#closePanel').onclick=close;$('#resetView').onclick=()=>{close();setDirectory(false);};
document.querySelectorAll('.hub,.shadow').forEach(el=>{const [type,id]=el.id.split('-');el.onclick=e=>{e.stopPropagation();select(type,+id);};el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(type,+id);if(!$('#panel').hidden)$('#closePanel').focus();}};});
document.querySelectorAll('[data-hub]').forEach(el=>el.onclick=()=>select('hub',+el.dataset.hub));
$('#world').onclick=e=>{if(!e.target.closest('.hub,.shadow')){close();setDirectory(false);}};
document.addEventListener('keydown',e=>{if(document.body.classList.contains('command-open')||document.querySelector('#runtimeApproval[open]'))return;if(e.key==='Escape'&&!$('#taskDialog').open){if(!$('#panel').hidden)close();else if(workspace!==null)leaveWorkspace();setDirectory(false);}});
function resident(a,i){return `<button class="resident" data-shadow="${i}"><span class="shadow-icon" style="--accent:${a.color}">♟</span><span>${a.name}<small>${a.role} · ${active(i)?'Working':'No recent activity'}</small></span></button>`;}
function renderPanel(){if(!selection)return;const {type,id}=selection;let html='';if(type==='hub'){const h=hubs[id];html=`<span class="eyebrow">${h.tag} WORKSPACE</span><h2>${h.name}</h2><p class="description">${h.description}</p><div class="rule"></div><label for="goal" class="label">WORKSPACE GOAL</label><textarea id="goal" class="goal" maxlength="500">${esc(h.goal)}</textarea><button id="saveGoal" class="small-button">Save goal</button><span id="goalSaved" class="muted" role="status"></span><h3>${id===0?'Your orchestrator':'Shadows in this workspace'}</h3>${agents.map((a,i)=>a.hub===id?resident(a,i):'').join('')}${id===0?'<p class="panel-note">Message Sunless here. Your orchestrator delegates real work across the selected workspaces.</p>':'<p class="panel-note">Workspace goals are saved locally. Shadows reflect actual task activity.</p>'}`;}else{const a=agents[id];html=`<span class="eyebrow">${a.role.toUpperCase()}</span><h2>${a.name}</h2><button class="small-button" id="homeHub">${hubs[a.hub].name}</button><p class="description">${id===6?'Oversees the realm from the Forgotten Spire. Enter the Forgotten Spire to give Sunless goals to delegate across the realm.':'A shadow working within your '+hubs[a.hub].tag.toLowerCase()+' workspace.'}</p><div class="rule"></div><span class="label">DIRECTIVES</span><div id="agentTasks"></div><button id="newTask" class="primary full">Give Sunless a goal</button><p class="panel-note">Live task activity · Select a task in Command for its results</p>`;}
$('#panelContent').innerHTML=html;
$('#panelContent').querySelectorAll('[data-shadow]').forEach(b=>b.onclick=()=>select('shadow',+b.dataset.shadow));
if(type==='hub'){$('#saveGoal').onclick=()=>{hubs[id].goal=$('#goal').value.trim();persist();$('#goalSaved').textContent=storageOK?' Saved':' Session only';};}else{$('#homeHub').onclick=()=>select('hub',agents[id].hub);$('#newTask').onclick=()=>{enterWorkspace(0);openCouncil();};updateTasks();}}
function setTaskOptions(id){$('#agentChoice').innerHTML=agents.map((a,i)=>`<option value="${i}">${a.name} · ${hubs[a.hub].name}</option>`).join('');$('#agentChoice').value=id;}
$('#cancel').onclick=()=>$('#taskDialog').close();$('#taskForm').onsubmit=e=>{e.preventDefault();$('#taskDialog').close();enterWorkspace(0);openCouncil();};
$('#pause').onclick=()=>{paused=!paused;document.documentElement.classList.toggle('realm-paused',paused);window.SunlessPolish?.setPaused(paused);animate();$('#pause').textContent=paused?'▷':'Ⅱ';$('#pause').setAttribute('aria-label',paused?'Resume realm':'Pause realm');liveStatus();$('#pause').title=paused?'Resume animation (real tasks keep running)':'Pause animation (real tasks keep running)';};$('#speed').onclick=()=>{speed=speed===1?2:speed===2?4:1;$('#speed').textContent=speed+'×';};
// Workspace interiors and the real local task-event bridge.
let workspace=null,missions=[];
function focusSpireComposer(){
 enterWorkspace(0);openCouncil();
 const goal=$('#missionGoal'),fallback=$('#delegationForm button[type="submit"]');
 (goal&&goalDraft.goal?goal:fallback||goal)?.focus({preventScroll:true});
}
window.SunlessUI=Object.freeze({enterWorkspace,leaveWorkspace,inspectShadow:id=>select('shadow',id),openCouncil:()=>{enterWorkspace(0);openCouncil();},focusSpireComposer,closePanel:close,getWorkspace:()=>workspace,getHubs:()=>hubs.map(h=>({...h})),getAgents:()=>agents.map(a=>({...a}))});

const interior=document.createElement('section');interior.id='interior';interior.hidden=true;$('#world').after(interior);
const workspaceBar=document.createElement('div');workspaceBar.id='workspaceBar';workspaceBar.hidden=true;workspaceBar.innerHTML='<button id="backRealm">‹ Dream Realm</button><div><span id="workspaceTag" class="eyebrow"></span><h1 id="workspaceName"></h1></div><button id="workspaceDetails">Workspace details</button>';$('#app').append(workspaceBar);
const roomNames=['The weaving chamber','The makers’ courtyard','The observatory terraces','The hall of memories','The bone forge','The council of echoes'];
const stations=[['Realm table','Intent altar','Dispatch gate'],['Drafting table','Creation bench','Review dais'],['Star chart','Discovery lens','Survey platform'],['Memory shelves','Archive desk','Context well'],['Assembly bench','Testing furnace','Tool rack'],['Strategy table','Reflection pool','Planning stones']];
function stationProp(id,i){
if(id===0)return `<ellipse cy="-24" rx="34" ry="15" fill="none" stroke="#dbc591" opacity=".65"/><path d="M0 -52V-6M-25 -25H25" stroke="#dbc591" opacity=".55"/>`;
if(id===1)return `<path d="M-32 -12L0 -29L36 -11L3 7Z" fill="#b5b795"/><path d="M-20 -12L0 -22L20 -12M-7 -5L4 -11L17 -5" fill="none" stroke="#5e776a"/>`;
if(id===2)return `<path d="M0 0V-40M-15 5L0 -20L15 5" stroke="#819eaa" stroke-width="4"/><path d="M-28 -43L33 -68L40 -52L-21 -28Z" fill="#4c7587" stroke="#a7c4c7"/><ellipse cx="37" cy="-60" rx="5" ry="9" fill="#c2d4bd"/>`;
if(id===3)return `<path d="M-31 -10V-27L-4 -37L20 -23V-6L-4 7Z" fill="#7a8e70" stroke="#adbaa0"/><path d="M-27 -8L0 -20L29 -7V3L0 16L-27 3Z" fill="#456356" stroke="#94aa8c"/>`;
if(id===4)return `<path d="M-30 -10L0 -25L30 -10L15 0V17L-14 17V0Z" fill="#78908a" stroke="#b0b7a0"/><path d="M-6 -28Q-30 -60 -8 -75Q-6 -55 7 -67Q30 -42 10 -28Z" fill="#d9aa6f" opacity=".85"/>`;
return `<ellipse cy="-4" rx="32" ry="16" fill="#10293c" stroke="#a9adc4"/><path d="M-18 -10L0 -25L18 -10L0 0Z" fill="none" stroke="#c0b5d2"/><circle cy="-13" r="4" fill="#d5c9e1"/>`;
}
function roomArtwork(id){
const col=hubs[id].color;
const floor='<path d="M180 550L650 300L1120 550L650 830Z" fill="#152e35" stroke="#62796b" stroke-opacity=".5"/><path d="M180 550V580L650 866L1120 580V550L650 830Z" fill="#0b1e29"/>';
const tiles=Array.from({length:10},(_,i)=>`<path d="M${180+i*47} ${550-i*25}L${650+i*47} ${830-i*28}M${650+i*47} ${300+i*25}L${180+i*47} ${550+i*28}" stroke="${col}" opacity=".07"/>`).join('');
let backdrop='';
if(id===0)backdrop=`<path d="M180 550V250L650 40L1120 250V550L650 300Z" fill="#102631" stroke="#7e8970" stroke-opacity=".3"/>${[350,650,950].map((x,i)=>`<path d="M${x-50} ${300+Math.abs(i-1)*70}V${180+Math.abs(i-1)*70}Q${x} ${75+Math.abs(i-1)*70} ${x+50} ${180+Math.abs(i-1)*70}V${300+Math.abs(i-1)*70}Z" fill="#203e49" stroke="#a39f77" stroke-opacity=".4"/>`).join('')}<circle cx="650" cy="160" r="70" fill="none" stroke="${col}" stroke-opacity=".4"/><path d="M650 70V250M560 160H740" stroke="${col}" stroke-opacity=".4"/>`;
if(id===1)backdrop=`${tower(300,490,220,45,'#637d74')}${tower(980,470,230,45,'#637d74')}<path d="M350 430V320L650 190L930 320V430L650 300Z" fill="#3e5a55" stroke="#829a80"/><path d="M565 330V230Q650 90 735 230V330" fill="#142e38"/><path d="M370 320V440M910 320V440" stroke="#c0ad7e" stroke-width="18"/>`;
if(id===2)backdrop=`<circle cx="650" cy="210" r="95" fill="none" stroke="#84aebb" stroke-opacity=".3"/><ellipse cx="650" cy="210" rx="120" ry="36" fill="none" stroke="#84aebb" stroke-opacity=".4" transform="rotate(-30 650 210)"/>${[300,1000].map(x=>`<path d="M${x-110} 340L${x} 430L${x+110} 340L${x} 290Z" fill="#34535e"/><path d="M${x-110} 340L${x} 490L${x+110} 340L${x} 430Z" fill="#1b3543"/>${tower(x,340,95,24,'#577582')}<path d="M${x} 400Q650 620 650 500" stroke="#829b9b" stroke-dasharray="6 8" fill="none"/>`).join('')}`;
if(id===3)backdrop=`${[300,430,870,1000].map(x=>`<path d="M${x-30} 430V170L${x+30} 140V400Z" fill="#49675e" stroke="#809b80"/><path d="M${x-37} 170L${x+30} 135L${x+37} 145L${x-30} 180Z" fill="#769482"/>`).join('')}<path d="M260 180L650 25L1040 180L650 320Z" fill="#284b48" stroke="#719581"/><circle cx="650" cy="180" r="45" fill="none" stroke="#a8bea2"/><path d="M600 390V280Q650 200 700 280V390" fill="#091d25"/>`;
if(id===4)backdrop=`${[300,450,600,750,900].map(x=>`<path d="M${x} 500Q${x-120} 100 ${x+40} 95Q${x+150} 210 ${x+80} 460" fill="none" stroke="#8b9481" stroke-width="22"/><path d="M${x} 500Q${x-120} 100 ${x+40} 95" fill="none" stroke="#c0b89b" stroke-opacity=".4" stroke-width="5"/>`).join('')}`;
if(id===5)backdrop=`${[230,470,780,1040].map((x,i)=>`<path d="M${x-190} 530L${x} ${60+i%2*70}L${x+210} 530Z" fill="${i%2?'#304451':'#233a49'}" stroke="#647280"/><path d="M${x} ${60+i%2*70}L${x+30} 200L${x+55} 185Z" fill="#8a9c99"/>`).join('')}<ellipse cx="650" cy="400" rx="170" ry="50" fill="#0c2938" stroke="#7b87a0" stroke-opacity=".4"/>`;
return backdrop+floor+tiles;
}
function enterWorkspace(id){close();workspace=id;setDirectory(false);$('#world').hidden=true;$('.realm-title').hidden=true;interior.hidden=false;workspaceBar.hidden=false;$('#workspaceName').textContent=hubs[id].name;$('#workspaceTag').textContent=roomNames[id].toUpperCase();$('#hint').textContent=id===0?'Select Sunless or the realm table to delegate a goal':'Select a shadow or work station to see what is happening';
if(document.body.classList.contains('village')){interior.hidden=true;$('#backRealm').focus({preventScroll:true});window.dispatchEvent(new CustomEvent('sunless:workspace',{detail:id}));return;}
const spots=[[470,525],[810,525],[650,700]];
interior.innerHTML=`<svg viewBox="0 0 1300 940" role="group" aria-label="${hubs[id].name} interior"><defs><radialGradient id="roomlight"><stop stop-color="${hubs[id].color}" stop-opacity=".12"/><stop offset="1" stop-color="${hubs[id].color}" stop-opacity="0"/></radialGradient></defs><ellipse cx="650" cy="500" rx="550" ry="390" fill="url(#roomlight)"/>${roomArtwork(id)}${spots.map(([x,y],i)=>`<g class="station" role="button" tabindex="0" data-station="${i}" aria-label="${stations[id][i]}" transform="translate(${x} ${y})"><ellipse class="station-ring" rx="105" ry="46" fill="none" stroke="${hubs[id].color}"/><path d="M-75 0L0 -38L75 0L0 38Z" fill="#4c6461" stroke="${hubs[id].color}"/><path d="M-75 0V30L0 68L75 30V0L0 38Z" fill="#1c343e" stroke="#61786d"/><ellipse cy="-3" rx="39" ry="18" fill="#102d36" stroke="${hubs[id].color}"/><g class="station-rune">${stationProp(id,i)}<path d="M-22 0L0 -14L22 0L0 14Z M0 -25V25 M-32 0H32" fill="none" stroke="${hubs[id].color}"/></g><text y="99" text-anchor="middle" fill="#adbbb0" font-family="Georgia" font-size="16">${stations[id][i]}</text></g>`).join('')}<g id="roomShadows">${agents.map((a,i)=>a.hub===id?`<g class="room-shadow" id="room-shadow-${i}" role="button" tabindex="0" aria-label="${a.name}, ${a.role}"><ellipse cy="8" rx="22" ry="9" fill="#07151e"/><path d="M-17 6Q-12 -12 -10 -30Q0 -52 10 -30Q12 -12 17 6L0 0Z" fill="#0a1d29" stroke="${a.color}" stroke-width="2"/><path d="M-5 -27H5" stroke="${a.color}" stroke-width="3"/><text y="32" text-anchor="middle" fill="${a.color}" font-size="15">${a.name}</text><text class="room-task" y="53" text-anchor="middle" fill="#90aaa4" font-size="11"></text></g>`:'').join('')}</g><g id="roomMotes" aria-hidden="true">${Array.from({length:24},(_,i)=>`<circle cx="${200+i*41}" cy="${200+i*71%500}" r="${i%3+1}" fill="${hubs[id].color}" opacity=".25"/>`).join('')}</g></svg>`;
interior.querySelectorAll('.room-shadow,.station').forEach(el=>{const action=()=>{if(id===0){openCouncil();return;}const residents=agents.map((a,i)=>a.hub===id?i:-1).filter(i=>i>=0);select('shadow',el.classList.contains('room-shadow')?+el.id.split('-')[2]:residents[+el.dataset.station%residents.length]);};el.onclick=action;el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();action();$('#closePanel').focus();}};});animateInterior();$('#backRealm').focus();window.dispatchEvent(new CustomEvent('sunless:workspace',{detail:id}));}
function leaveWorkspace(){const old=workspace;close();workspace=null;interior.hidden=true;workspaceBar.hidden=true;$('#world').hidden=false;$('.realm-title').hidden=false;$('#hint').textContent='Select a hub to enter its workspace';if(old!==null)$(`#hub-${old}`).focus();window.dispatchEvent(new CustomEvent('sunless:workspace',{detail:null}));}
$('#backRealm').onclick=leaveWorkspace;$('#resetView').onclick=leaveWorkspace;$('#workspaceDetails').onclick=()=>{if(workspace===0)openCouncil();else{selection={type:'hub',id:workspace};$('#panel').hidden=false;renderPanel();}};
const legacyPositions=new Map();
function animateInterior(){
 if(workspace===null||interior.classList.contains('film-ready'))return;
 const stationFor={planning:0,reading:0,writing:1,executing:1,delegating:2,reviewing:2,waiting:2},spots=[[470,555],[810,555],[650,730]],occupied=new Set();
 agents.forEach((agent,i)=>{
  const el=$(`#room-shadow-${i}`);if(!el)return;
  const state=window.SunlessBridge?.agentStates?.[i]||{status:'idle'},working=state.status==='working',station=stationFor[state.phase]??1;
  const old=legacyPositions.get(i),hold=['blocked','failed','unknown'].includes(state.status);
  let target=working?spots[station]:[650+(i===5?120:0),755];
  if(hold&&old&&old.workspace===workspace)target=[old.x,old.y];
  const pos=old?.workspace===workspace?old:{workspace,x:target[0],y:target[1],clock};
  const blend=matchMedia('(prefers-reduced-motion: reduce)').matches?1:1-Math.exp(-Math.min(Math.max(clock-pos.clock,0),.1)*4);
  pos.x+=(target[0]-pos.x)*blend;pos.y+=(target[1]-pos.y)*blend;pos.clock=clock;legacyPositions.set(i,pos);
  el.setAttribute('transform',`translate(${pos.x.toFixed(2)} ${pos.y.toFixed(2)})`);
  el.querySelector('.room-task').textContent=working?state.phase:({blocked:'Needs approval',failed:'Needs attention',queued:'Queued',complete:'Finished',unknown:'Status unconfirmed',cancelled:'Stopped'})[state.status]||'At rest';
  if(working)occupied.add(station);
 });
 interior.querySelectorAll('.station-rune').forEach((el,i)=>el.setAttribute('opacity',occupied.has(i)?String(.7+Math.sin(clock*1.8)*.2):'.35'));
 $('#roomMotes')?.setAttribute('transform',`translate(0 ${Math.sin(clock*.2)*18})`);
}
let bridgeConnected=false,liveRequests=[];
let runtime={status:'starting',message:'Connecting to Sunless…'};
let health={bridgeReady:false,ledgerStatus:'preview',message:'Open the native app to connect.'},lastBridgeReceipt=0;
let dispatchingFreshLedgerReceipt=null;
function nativeMessage(value){const handler=window.webkit?.messageHandlers?.sunless;if(!handler)return false;try{handler.postMessage(value);return true;}catch{return false;}}
function liveStatus(){
 const disconnected=lastBridgeReceipt>0&&Date.now()-lastBridgeReceipt>8000;
 bridgeConnected=health.bridgeReady&&!disconnected&&health.ledgerStatus!=='error';
 const label=disconnected?'Bridge unavailable':health.ledgerStatus==='error'?'Ledger needs attention':health.bridgeReady?(runtime.status==='ready'?'Sunless ready':runtime.status==='error'?'Sunless unavailable':'Sunless starting'):'Preview';
 $('#statusText').textContent=label;$('.status').dataset.health=disconnected||health.ledgerStatus==='error'||runtime.status==='error'?'error':health.bridgeReady?'ready':'preview';
 $('.quiet').textContent='';
 window.SunlessBridge.health={...health,disconnected,lastReceiptAt:lastBridgeReceipt};
 window.dispatchEvent(new CustomEvent('sunless:health',{detail:window.SunlessBridge.health}));
}
window.SunlessBridge={send:nativeMessage,runtime,approvals:new Map(),
 isFreshLedgerReceipt(event){return !!dispatchingFreshLedgerReceipt&&event===dispatchingFreshLedgerReceipt;},
 receive(message){
 if(!message||typeof message!=='object')return;
 window.SunlessBridge.lastMessage=message.type;
 if(message.type==='runtimeError')message={...message,type:'error',runtimeError:true};
 if(message.type==='runtimeCancelling'){
  const el=$('#delegateStatus');if(el)el.textContent=message.message||'Stopping this goal…';
  window.dispatchEvent(new CustomEvent('sunless:runtime-cancelling',{detail:message}));return;
 }
 if(message.type==='runtime'){
  runtime={...runtime,...message};window.SunlessBridge.runtime=runtime;renderRuntime();liveStatus();
  window.dispatchEvent(new CustomEvent('sunless:runtime',{detail:runtime}));return;
 }
 if(message.type==='approval'||message.type==='approvalResolved'){
  if(message.type==='approval')window.SunlessBridge.approvals.set(message.approvalId,message);else window.SunlessBridge.approvals.delete(message.approvalId);
  window.dispatchEvent(new CustomEvent('sunless:'+message.type,{detail:message}));return;
 }
 if(message.type==='runtimeResult'){
  window.dispatchEvent(new CustomEvent('sunless:runtime-result',{detail:message}));return;
 }
 if(message.type==='health'){
  lastBridgeReceipt=Date.now();health={...health,...message};liveStatus();observeSpireHealth(message);return;
 }
 if(message.type==='externalActivity'){
  // A sidecar read cannot make the independent local ledger bridge current.
  window.dispatchEvent(new CustomEvent('sunless:external-activity',{detail:message}));
  return;
 }
 if(message.type==='state'){
  const state=message.state;
  if(!state||!Array.isArray(state.tasks)||!Array.isArray(state.requests)||!Array.isArray(state.missions))return;
  if(message.ledgerFresh!==false){
   lastBridgeReceipt=Date.now();health={...health,bridgeReady:true,ledgerStatus:health.ledgerStatus==='empty'?'empty':'ready'};liveStatus();
  }
  tasks=state.tasks.filter(t=>Number.isInteger(t.agent)&&t.agent>=0&&t.agent<agents.length&&typeof t.title==='string');missions=state.missions;liveRequests=state.requests;
  window.SunlessBridge.lastState={...state,tasks};
  observeSpireLedger(message);
  publishAgentStates();
  updateTasks();updateMissions();animate();if(selection?.type==='council')renderRequests();
  // Keep the normalized event payload unchanged for display consumers. An
  // exact receipt is distinguishable from a cached repaint only at dispatch.
  const stateReceipt=new CustomEvent('sunless:state',{detail:window.SunlessBridge.lastState});
  const previousReceipt=dispatchingFreshLedgerReceipt;
  dispatchingFreshLedgerReceipt=message.ledgerFresh===true?stateReceipt:null;
  try{window.dispatchEvent(stateReceipt);}finally{dispatchingFreshLedgerReceipt=previousReceipt;}
 }else if(message.type==='submitted'){
  if(acceptSubmission(message))window.dispatchEvent(new CustomEvent('sunless:request-result',{detail:message}));
 }else if(message.type==='requestChanged'){
  window.dispatchEvent(new CustomEvent('sunless:request-result',{detail:message}));
 }else if(message.type==='error'||message.type==='waiting'){
  if(!message.requestId&&message.type==='waiting'){health={...health,ledgerStatus:'empty',bridgeReady:!!window.webkit?.messageHandlers?.sunless};liveStatus();}
  if(spireAttempt&&message.requestId===spireAttempt.token&&!message.runtimeError&&pendingSubmission){
   if(message.submitOutcome==='not-saved'&&message.spireScope===spireWorkspace&&clearSpireAttempt()){
    endSubmissionWait();submissionNotice=message.message||'Could not save this goal. Your draft is still here.';renderSubmission();
   }else{endSubmissionWait();reconcileSpireAttempt();}
  }else if(!spireAttempt&&!unreadableSpireCheckpoint&&!pendingSubmission&&(!message.requestId||message.requestId===lastSubmittedId)){
   submissionNotice=message.message||'';renderSubmission();
  }
  window.dispatchEvent(new CustomEvent('sunless:request-result',{detail:message}));
 }
}};
const normalizeProvider=value=>value==='grok-build'||value==='codex'?value:'auto';
const SPIRE_TOKEN=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SPIRE_WORKSPACE=/^[0-9a-f]{64}$/;
const SPIRE_TIME=/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,6})?(?:Z|\+00:00)$/;
const SPIRE_WAIT_MS=12000;
const SPIRE_UNCONFIRMED='Save unconfirmed. This goal may already be saved. Review Command before sending again.';
let goalDraft={goal:'',hubs:[1,2,3,4,5],provider:'auto'};
let draftRevision=0,pendingSubmission=null,submissionNotice='',lastSubmittedId=null,acceptedReceiptView=null;
let spireWorkspace=null,spireAttempt=null,spireWait=null,latestSpireLedger=null,lastSpireLedgerScope=null,reviewedSpireAttempt=null;
let unreadableSpireCheckpoint=false;
const consumedReceipts=new Set();
try{const draft=JSON.parse(localStorage.getItem('sunless-goal-draft'));if(draft&&typeof draft.goal==='string'&&Array.isArray(draft.hubs))goalDraft={goal:draft.goal,hubs:draft.hubs,provider:normalizeProvider(draft.provider)};}catch{}
function saveDraft(){try{localStorage.setItem('sunless-goal-draft',JSON.stringify(goalDraft.provider!=='auto'?goalDraft:{goal:goalDraft.goal,hubs:goalDraft.hubs}));}catch{}}
const hubKey=values=>Array.isArray(values)?[...new Set(values)].sort((a,b)=>a-b).join(','):null;
const validSpireWorkspace=value=>typeof value==='string'&&value.length===64&&SPIRE_WORKSPACE.test(value);
const validSpireToken=value=>typeof value==='string'&&value.length===36&&SPIRE_TOKEN.test(value);
const spireAttemptKey=()=>spireWorkspace?'sunless-spire-attempt:'+spireWorkspace:null;
const spireReviewKey=()=>spireAttempt?.token||(unreadableSpireCheckpoint?'unreadable':null);
const SPIRE_CHECKPOINT_UNREADABLE='The save checkpoint is unreadable. A goal may already be saved. Review Command before sending again.';

function newSpireToken(){
 try{
  const bytes=crypto.getRandomValues(new Uint8Array(16));
  bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
  const hex=Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
 }catch{return null;}
}

function readSpireAttempt(){
 const key=spireAttemptKey();
 if(!key)return null;
 const raw=localStorage.getItem(key);
 if(raw===null)return null;
 const value=JSON.parse(raw);
 if(!value||Object.keys(value).length!==2||!validSpireToken(value.token)||
    !Number.isSafeInteger(value.at)||value.at<=0)throw new Error('Invalid stored Spire attempt');
 return {token:value.token,at:value.at};
}
function clearSpireAttempt(){
 try{
  if(unreadableSpireCheckpoint){
   let replacement=null;
   try{replacement=readSpireAttempt();}catch{}
   if(replacement)return false;
   localStorage.removeItem(spireAttemptKey());
  }else{
   const previous=readSpireAttempt();
   if(previous&&previous.token!==spireAttempt?.token)return false;
   if(previous)localStorage.removeItem(spireAttemptKey());
  }
  spireAttempt=null;unreadableSpireCheckpoint=false;reviewedSpireAttempt=null;
  return true;
 }catch{return false;}
}
function endSubmissionWait(){
 clearTimeout(spireWait);spireWait=null;pendingSubmission=null;
}
function validSpireTime(value){
 if(typeof value!=='string'||value.trim()!==value||!SPIRE_TIME.test(value)||value.startsWith('0000'))return false;
 const parsed=Date.parse(value);
 return Number.isFinite(parsed)&&new Date(parsed).toISOString().slice(0,19)===value.slice(0,19);
}
function exactSpireMatch(requests,attempt,scope){
 if(!attempt||!validSpireWorkspace(scope)||!Array.isArray(requests))return null;
 const matching=requests.filter(record=>record?.spireAcceptance?.attemptToken===attempt.token);
 if(matching.length!==1)return null;
 const record=matching[0],stamp=record.spireAcceptance;
 if(record.intake!=='spire'||stamp.workspaceScope!==scope||
    Object.keys(stamp).length!==3||typeof record.id!=='string'||!record.id||record.id.length>200||
    requests.filter(item=>item?.id===record.id).length!==1||
    stamp.acceptedAt!==record.createdAt||!validSpireTime(stamp.acceptedAt))return null;
 return record;
}
function observeSpireHealth(message){
 const scope=message.spireScope;
 if(validSpireWorkspace(scope)&&scope!==spireWorkspace){
  endSubmissionWait();spireWorkspace=scope;acceptedReceiptView=null;reviewedSpireAttempt=null;unreadableSpireCheckpoint=false;
  try{spireAttempt=readSpireAttempt();submissionNotice=spireAttempt?SPIRE_UNCONFIRMED:'';}
  catch{spireAttempt=null;unreadableSpireCheckpoint=true;submissionNotice=SPIRE_CHECKPOINT_UNREADABLE;}
  renderSubmission();
 }
 if(!bridgeConnected){latestSpireLedger=null;return;}
 reconcileSpireAttempt();
}
function observeSpireLedger(message){
 lastSpireLedgerScope=validSpireWorkspace(message.spireScope)?message.spireScope:null;
 if(acceptedReceiptView?.recovered&&lastSpireLedgerScope!==spireWorkspace){
  acceptedReceiptView=null;submissionNotice=SPIRE_UNCONFIRMED;
 }
 latestSpireLedger=message.ledgerFresh===true&&lastSpireLedgerScope&&Number.isSafeInteger(message.state.revision)&&message.state.revision>=0
  ?{scope:lastSpireLedgerScope,requests:message.state.requests,at:Date.now()}:null;
 reconcileSpireAttempt();
}
function reconcileSpireAttempt(){
 if(!spireAttempt||pendingSubmission)return;
 const ledger=latestSpireLedger;
 const now=Date.now();
 if(ledger&&ledger.scope===spireWorkspace&&bridgeConnected&&ledger.at<=now&&now-ledger.at<=8000){
  const receipt=exactSpireMatch(ledger.requests,spireAttempt,spireWorkspace);
  if(receipt){
   acceptedReceiptView={kind:'goal',id:receipt.id,token:spireAttempt.token,scope:spireWorkspace,recovered:true};
   submissionNotice='Found this saved goal in Command. Your draft was kept unchanged.';
  }else{
   acceptedReceiptView=null;submissionNotice=SPIRE_UNCONFIRMED;
  }
 }else if(!acceptedReceiptView){submissionNotice=SPIRE_UNCONFIRMED;}
 renderSubmission();
}
function renderSubmission(){
 const button=$('#delegationForm button[type="submit"]'),status=$('#delegateStatus'),viewBtn=$('#viewAcceptedInCommand');
 if(button){
  button.disabled=!!(pendingSubmission||spireReviewKey());
  button.textContent=pendingSubmission?'Sending…':goalDraft.provider==='grok-build'?'Send to Grok Build':'Send to Sunless';
  button.setAttribute('aria-busy',String(!!pendingSubmission));
 }
 if(status)status.textContent=pendingSubmission?'Sending…':submissionNotice;
 if(viewBtn){
  viewBtn.hidden=!acceptedReceiptView||!!pendingSubmission;
  viewBtn.setAttribute('aria-hidden',String(viewBtn.hidden));
  viewBtn.onclick=()=>{
   const view=acceptedReceiptView,open=window.SunlessCommand?.open;
   if(!view||pendingSubmission||view.scope!==spireWorkspace||
      (lastSpireLedgerScope&&lastSpireLedgerScope!==view.scope)||typeof open!=='function')return;
   if(view.recovered){
    const record=lastSpireLedgerScope===view.scope&&spireWorkspace===view.scope&&
      spireAttempt?.token===view.token&&exactSpireMatch(window.SunlessBridge.lastState?.requests,spireAttempt,view.scope);
    if(!record||record.id!==view.id){
     acceptedReceiptView=null;submissionNotice=SPIRE_UNCONFIRMED;renderSubmission();return;
    }
    if(!clearSpireAttempt()){
     submissionNotice='The saved goal is available, but the submission checkpoint could not be cleared.';
     renderSubmission();
    }
   }
   close();open(view.kind,view.id,{fromSpireReceipt:true});
  };
 }
 const review=$('#reviewUnconfirmedInCommand'),aside=$('#setAsideSpireAttempt');
 const reviewKey=spireReviewKey();
 const unresolved=!!(reviewKey&&!pendingSubmission&&!acceptedReceiptView);
 if(review){
  review.hidden=!unresolved;
  review.onclick=()=>{
   const open=window.SunlessCommand?.open;
   if(!unresolved||spireReviewKey()!==reviewKey||typeof open!=='function')return;
   reviewedSpireAttempt=reviewKey;
   close();open();
  };
 }
 if(aside){
  aside.hidden=!(unresolved&&reviewedSpireAttempt===reviewKey);
  aside.onclick=()=>{
   if(!unresolved||spireReviewKey()!==reviewKey||reviewedSpireAttempt!==reviewKey)return;
   if(!clearSpireAttempt()){
    submissionNotice='Could not clear the submission checkpoint. This goal may already be saved.';renderSubmission();return;
   }
   submissionNotice='Attempt set aside. The previous goal may already be saved. Your draft is unchanged.';
   renderSubmission();
  };
 }
}
function acceptSubmission(message){
 const pending=pendingSubmission;
 if(!pending||!spireAttempt||message.requestId!==pending.id||
    message.spireScope!==spireWorkspace||pending.scope!==spireWorkspace||
    !exactSpireMatch([message.request],spireAttempt,spireWorkspace))return false;
 const receipt=message.request;
 if(consumedReceipts.has(receipt.id))return false;
 let unchanged=false;
 try{
  const draft=JSON.parse(localStorage.getItem('sunless-goal-draft'));
  unchanged=draftRevision===pending.revision&&goalDraft.goal===pending.rawGoal&&goalDraft.provider===pending.provider&&
    draft?.goal===pending.rawGoal&&normalizeProvider(draft.provider)===pending.provider&&
    (pending.provider==='grok-build'||(hubKey(goalDraft.hubs)===hubKey(pending.hubs)&&hubKey(draft.hubs)===hubKey(pending.hubs)));
 }catch{}
 consumedReceipts.add(receipt.id);if(consumedReceipts.size>50)consumedReceipts.delete(consumedReceipts.values().next().value);
 const target=pending.provider==='grok-build'?'Grok Build':'Sunless';
 const cleared=clearSpireAttempt();
 endSubmissionWait();
 lastSubmittedId=receipt.id;
 acceptedReceiptView={kind:'goal',id:receipt.id,token:message.requestId,scope:spireWorkspace,recovered:!cleared};
 if(unchanged&&cleared){
  goalDraft={goal:'',hubs:goalDraft.hubs,provider:'auto'};saveDraft();
  const input=$('#missionGoal');if(input){input.value='';mountProvider(input.form);}
 }
 submissionNotice=unchanged&&cleared?'Sent to '+target+'. Track it in Command.':'Sent to '+target+'. Your draft is still here.';
 renderSubmission();
 return true;
}
setInterval(liveStatus,2000);
function publishAgentStates(){
  const states=window.SunlessWork.agentStates(tasks,agents);
  window.SunlessBridge.agentStates=states;
  window.SunlessPolish?.setAgentStates(states);window.dispatchEvent(new CustomEvent('sunless:agent-states',{detail:states}));
}
setInterval(()=>{publishAgentStates();updateTasks();},60000);
function renderRuntime(){const el=$('#runtimeStatus');if(!el)return;el.dataset.status=runtime.status;el.textContent=runtime.message==='Sunless is ready to receive goals'?'Sunless is ready to delegate.':runtime.message||'Connecting to Sunless…';}
function renderRequests(){const el=$('#requestList');if(!el)return;const focused=document.activeElement?.dataset.request;el.innerHTML=liveRequests.slice().reverse().slice(0,5).map(r=>`<button class="dispatch" data-request="${esc(r.id)}"><span>${esc(r.goal)}</span><small>${esc(window.SunlessWork.statusLabel(r))}</small></button>`).join('')||'<p class="muted">No goals yet.</p>';el.querySelectorAll('[data-request]').forEach(b=>{b.onclick=()=>{close();window.SunlessCommand?.open('goal',b.dataset.request);};if(b.dataset.request===focused)b.focus();});}
function drawProvider(form){
 const useGrok=goalDraft.provider==='grok-build';
 const automatic=goalDraft.provider==='auto';
 const spaces=form.querySelector('fieldset');
 spaces.hidden=useGrok||automatic;spaces.disabled=useGrok||automatic;
 const note=form.querySelector('.panel-note');
 note.hidden=useGrok;
 note.textContent=automatic?'Sunless chooses who handles the goal. Text-only requests may go to Grok Build without workspace files.':'Sunless delegates to the selected workspaces.';
 renderSubmission();
}
function mountProvider(form){
 window.SunlessProviderPicker.mount(form,{value:goalDraft.provider,onChange:provider=>{
  if(provider!==goalDraft.provider)draftRevision++;
  goalDraft.provider=provider;saveDraft();drawProvider(form);
 }});
 drawProvider(form);
}
function openCouncil(){if($('#panel').hidden)panelReturnFocus=document.activeElement;selection={type:'council',id:0};$('#panel').hidden=false;$('#panelContent').innerHTML=`<span class="eyebrow">FORGOTTEN SPIRE</span><h2>Message Sunless</h2><p id="runtimeStatus" class="runtime-status" role="status"></p><form id="delegationForm"><label for="missionGoal">What do you want to achieve?</label><textarea id="missionGoal" name="goal" class="goal" maxlength="2000" required autocomplete="off" placeholder="Describe the result…">${esc(goalDraft.goal)}</textarea><fieldset><legend>Workspaces</legend>${hubs.slice(1).map((h,i)=>`<label class="workspace-check"><input type="checkbox" name="destination" value="${i+1}" ${goalDraft.hubs.includes(i+1)?'checked':''}> ${h.name}</label>`).join('')}</fieldset><p class="panel-note">Sunless delegates to these workspaces. Each shadow can manage up to two helpers for independent work.</p><button type="submit" class="primary full">Send to Sunless</button><div class="delegate-status-row"><p id="delegateStatus" role="status" class="muted"></p><button type="button" id="viewAcceptedInCommand" class="small-button" hidden aria-hidden="true">View in Command</button><button type="button" id="reviewUnconfirmedInCommand" class="small-button" hidden>Review saved goals in Command</button><button type="button" id="setAsideSpireAttempt" class="small-button" hidden>Set aside attempt (may already be saved)</button></div></form><details id="recentGoals" class="recent-goals"><summary>Recent goals</summary><div id="requestList"></div></details>`;
 const form=$('#delegationForm');mountProvider(form);
 form.oninput=e=>{if(e.target?.name==='provider')return;draftRevision++;goalDraft.goal=$('#missionGoal').value;if(goalDraft.provider!=='grok-build')goalDraft.hubs=[...form.querySelectorAll('[name="destination"]:checked')].map(el=>+el.value);saveDraft();if(!pendingSubmission&&!spireReviewKey())submissionNotice='';renderSubmission();};
 form.onsubmit=e=>{
  e.preventDefault();if(pendingSubmission||spireReviewKey())return;
  const provider=normalizeProvider(form.elements.provider.value);
  const rawGoal=$('#missionGoal').value,goal=rawGoal.trim(),destinations=provider==='grok-build'?[]:[...form.querySelectorAll('[name="destination"]:checked')].map(el=>+el.value);
  if(!goal||(provider==='codex'&&!destinations.length)){submissionNotice=provider==='codex'?'Enter a goal and choose a workspace.':'Enter a prompt.';renderSubmission();return;}
  if(!bridgeConnected){submissionNotice=health.ledgerStatus==='error'?health.message:'Open the native app to message Sunless.';renderSubmission();return;}
  if(runtime.status==='error'){submissionNotice=runtime.message||'Sunless is unavailable.';renderSubmission();return;}
  goalDraft={goal:rawGoal,hubs:provider!=='grok-build'?destinations:goalDraft.hubs,provider};saveDraft();
  const id=newSpireToken();
  try{
   if(!id||!spireAttemptKey())throw new Error('Missing safe submission checkpoint');
   let existing;
   try{existing=readSpireAttempt();}
   catch{unreadableSpireCheckpoint=true;submissionNotice=SPIRE_CHECKPOINT_UNREADABLE;renderSubmission();return;}
   if(existing){spireAttempt=existing;reconcileSpireAttempt();return;}
   const attempt={token:id,at:Date.now()};
   localStorage.setItem(spireAttemptKey(),JSON.stringify(attempt));
   spireAttempt=attempt;
  }catch{submissionNotice='Could not keep a safe submission checkpoint. No goal was sent. Your draft is still here.';renderSubmission();return;}
  pendingSubmission={id,scope:spireWorkspace,rawGoal,hubs:destinations,provider,revision:draftRevision};
  acceptedReceiptView=null;submissionNotice='';renderSubmission();
  spireWait=setTimeout(()=>{if(pendingSubmission?.id===id){endSubmissionWait();reconcileSpireAttempt();}},SPIRE_WAIT_MS);
  if(!nativeMessage({action:'submitGoal',id,spireScope:spireWorkspace,goal,hubs:destinations,provider})){
   // A thrown bridge call leaves delivery unknown. Keep the checkpoint and do not replay.
   endSubmissionWait();reconcileSpireAttempt();
  }
 };renderRuntime();renderRequests();renderSubmission();}
function updateMissions(){if(selection?.type!=='council')return;const target=$('#missionList');if(!target)return;const focus=document.activeElement?.dataset.visit;target.innerHTML=missions.length?missions.slice().reverse().map(m=>{const children=tasks.filter(t=>m.taskIds?.includes(t.id)),done=children.filter(t=>t.status==='complete').length;return `<article class="mission"><p>${esc(m.goal)}</p><div class="muted">${done}/${children.length} assignments finished · real events</div>${children.map(t=>`<button class="dispatch" data-visit="${esc(t.id)}" data-hub="${agents[t.agent].hub}"><span>${hubs[agents[t.agent].hub].name}<small>${agents[t.agent].name}</small></span><span>${esc(t.status)}</span></button>`).join('')}</article>`;}).join(''):'<p class="muted">Send Sunless a goal to start real work.</p>';target.querySelectorAll('[data-visit]').forEach(b=>{b.onclick=()=>{close();window.SunlessCommand?.open('task',b.dataset.visit);};if(b.dataset.visit===focus)b.focus();});}
function updateTasks(){if(selection?.type!=='shadow')return;const target=$('#agentTasks');if(!target)return;const list=tasks.filter(t=>t.agent===selection.id).slice().reverse();const focusedPath=document.activeElement?.dataset.artifact;target.innerHTML=list.length?list.map(t=>`<div class="task-card">${esc(t.source==='dot-hook'?window.SunlessWork.displayPrompt(t.title):t.title)}<div class="task-meta"><span>${esc(window.SunlessWork?.statusLabel(t,'task')||t.status)} · ${esc(t.source||'Dot')}</span></div><p class="task-detail">${esc(t.detail||'Awaiting an event')}</p><small class="muted">Last event: ${esc(t.updatedAt?new Date(t.updatedAt).toLocaleString():'unknown')}</small>${(t.artifacts||[]).map(path=>`<button class="artifact-link" data-artifact="${esc(path)}">Open ${esc(path.split('/').pop())}</button>`).join('')}</div>`).join(''):'<p class="muted">No real assignments yet.</p>';target.querySelectorAll('[data-artifact]').forEach(b=>{b.onclick=()=>nativeMessage({action:'openArtifact',path:b.dataset.artifact});if(b.dataset.artifact===focusedPath)b.focus();});}
liveStatus();
if(!window.webkit?.messageHandlers?.sunless){window.dispatchEvent(new CustomEvent('sunless:external-activity',{detail:{type:'externalActivity',connected:false,items:[],readAt:new Date().toISOString()}}));}
nativeMessage({action:'ready'});

const reduced=matchMedia('(prefers-reduced-motion: reduce)');const dots=[];
hubs.slice(1).forEach((h,i)=>{const dot=document.createElementNS(NS,'circle');dot.setAttribute('r','2.4');dot.setAttribute('fill','#d4c796');$('#travellers').append(dot);const path=$(`#route-${i+1}`);dots.push({dot,path,length:path.getTotalLength()});});
function animate(){if(document.body.classList.contains('command-open'))return;animateInterior();if(workspace!==null||$('#world').classList.contains('atlas-ready'))return;agents.forEach((a,i)=>{const h=hubs[a.hub],p=clock*(active(i)?.35:.12)+i*2.4,x=h.x+Math.cos(p)*(i===6?40:73),y=h.y+24+Math.sin(p)*18;const el=$(`#shadow-${i}`);el.setAttribute('transform',`translate(${x.toFixed(2)} ${y.toFixed(2)})`);});dots.forEach(({dot,path,length},i)=>{const p=path.getPointAtLength(((clock*.045+i*.19)%1)*length);dot.setAttribute('cx',p.x);dot.setAttribute('cy',p.y);dot.setAttribute('opacity',reduced.matches?'0':'.6');});$('#mist1').setAttribute('transform',`translate(${Math.sin(clock*.08)*70} 0)`);$('#mist2').setAttribute('transform',`translate(${Math.cos(clock*.07)*80} 0)`);}
let legacyFrame=0;
function legacyVisible(){return !paused&&!reduced.matches&&!document.hidden&&!document.body.classList.contains('command-open')&&(workspace===null?!$('#world').classList.contains('atlas-ready'):!interior.classList.contains('film-ready'));}
function frame(now){legacyFrame=0;if(!legacyVisible())return;const dt=Math.min((now-last)/1000,.05);last=now;clock+=dt*speed;animate();legacyFrame=requestAnimationFrame(frame);}
function syncLegacyMotion(){cancelAnimationFrame(legacyFrame);legacyFrame=0;if(legacyVisible()){last=performance.now();legacyFrame=requestAnimationFrame(frame);}}
const legacyObserver=new MutationObserver(syncLegacyMotion);
for(const node of [document.documentElement,document.body,interior,$('#world')])legacyObserver.observe(node,{attributes:true,attributeFilter:['class','hidden']});
document.addEventListener('visibilitychange',syncLegacyMotion);reduced.addEventListener('change',syncLegacyMotion);window.addEventListener('sunless:workspace',syncLegacyMotion);
animate();syncLegacyMotion();persist();
})();
