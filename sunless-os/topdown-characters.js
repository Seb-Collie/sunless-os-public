/* Original overhead shadow tokens. Artwork and motion never infer task progress. */
(() => {
 'use strict';
 if(window.SunlessTopdownCharacters)return;
 const NS='http://www.w3.org/2000/svg';let serial=0;
 const metadata=[
  {name:'Saint',role:'Builder',title:'The silent sentinel',description:'A steady shield and a patient blade. Saint gives your ideas their shape.',color:'#bad0b2'},
  {name:'Serpent',role:'Researcher',title:'The keeper of hidden paths',description:'A curious coil following the next connection. Serpent brings discoveries back to the realm.',color:'#83c8c7'},
  {name:'Nightmare',role:'Strategist',title:'The dream beyond the ridge',description:'A shadow steed watching the longer path. Nightmare turns possibilities into direction.',color:'#b6a4d6'},
  {name:'Fiend',role:'Engineer',title:'The heart of the forge',description:'A warm core, strong armor, and a well-used hammer. Fiend builds and refines the tools you need.',color:'#e1ae73'},
  {name:'Mimic',role:'Archivist',title:'The living archive',description:'A little chest with room for the things worth keeping. Mimic tends the realm’s shared memory.',color:'#bfc58c'},
  {name:'Wisp',role:'Scout',title:'The first light ahead',description:'Three little lights and a restless curiosity. Wisp scouts what lies beyond the familiar.',color:'#98dfc6'},
  {name:'Sunless',role:'Orchestrator',title:'The weaver of intent',description:'One quiet presence connecting every workspace. Sunless gives the shadows a shared purpose.',color:'#dfc88e'}
 ];
 const valid=id=>Number.isInteger(id)&&id>=0&&id<metadata.length;
 function artwork(id,key){
  const m=metadata[id],gradient=name=>`url(#${key}-${name})`;
  const defs=`<defs><radialGradient id="${key}-contact"><stop stop-color="#0c1821" stop-opacity=".32"/><stop offset=".7" stop-color="#0c1821" stop-opacity=".14"/><stop offset="1" stop-color="#0c1821" stop-opacity="0"/></radialGradient><linearGradient id="${key}-steel" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#d5e2d5"/><stop offset=".45" stop-color="#9fb6b3"/><stop offset="1" stop-color="#617d85"/></linearGradient><linearGradient id="${key}-cloth" x1="0" y1="0" x2=".8" y2="1"><stop stop-color="${m.color}"/><stop offset="1" stop-color="${['#567c69','#397b83','#665582','#555c66','#7d6849','#3eaf9f','#6c725e'][id]}"/></linearGradient><linearGradient id="${key}-gold" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#f1dcaa"/><stop offset="1" stop-color="#b59456"/></linearGradient><radialGradient id="${key}-glow"><stop stop-color="${m.color}" stop-opacity=".38"/><stop offset="1" stop-color="${m.color}" stop-opacity="0"/></radialGradient></defs>`;
  let body='';
  if(id===0)body=`
   <g class="td-cape"><path d="M-16 -14Q-30 6 -30 35L-17 31L-4 42L7 34L23 38Q29 15 17 -13Z" fill="${gradient('cloth')}"/><path d="M-12 2L-17 28M2 5L1 33M13 2L17 29" stroke="#42665d" stroke-width="2" opacity=".5"/></g>
   <path d="M-12 -12Q-32 -11 -29 4L-20 15L-9 10H9L20 15L29 4Q32 -11 12 -12Z" fill="${gradient('steel')}"/><path d="M-20 11Q0 24 20 11L17 25Q0 34 -17 25Z" fill="#76958b" stroke="#496b67" stroke-width="2"/>
   <g class="td-saint-shield"><circle cx="-29" cy="6" r="17" fill="#e1dfbd"/><circle cx="-29" cy="6" r="12.5" fill="#76958b" stroke="#a9beaa" stroke-width="2"/><path d="M-29 -3L-22 6L-29 15L-36 6Z" fill="${gradient('gold')}" stroke-width="1.8"/></g>
   <g class="td-saint-blade"><path d="M31 -39L36 -30L33 12H28L26 -30Z" fill="#e8ecce"/><path d="M31 -31V10" stroke="#a7c7b5" stroke-width="1.7"/><path d="M22 13H40M31 14V27" stroke="#334d54" stroke-width="5"/><path d="M24 13H38" stroke="#ddc994" stroke-width="3"/></g>
   <g class="td-head"><ellipse cy="-9" rx="20" ry="23" fill="${gradient('steel')}"/><path d="M0 -30V11" stroke="#e6e8cd" stroke-width="5"/><path d="M-16 -15Q-19 -2 -11 7M16 -15Q19 -2 11 7" fill="none" stroke="#7b9a9b" stroke-width="2"/><path d="M-11 11Q0 18 11 11" fill="none" stroke="#486b76" stroke-width="3"/></g>`;
  if(id===1)body=`
   <g class="td-serpent-coil"><path d="M28 21C-10 50 -48 25 -35 -2C-22 -29 23 -14 23 5C23 24 -16 31 -18 10C-21 -8 20 -6 23 -25" fill="none" stroke="#24434e" stroke-width="21"/><path d="M28 21C-10 50 -48 25 -35 -2C-22 -29 23 -14 23 5C23 24 -16 31 -18 10C-21 -8 20 -6 23 -25" fill="none" stroke="${gradient('cloth')}" stroke-width="16"/><path d="M23 25C-3 42 -38 22 -31 -1M-12 14C-11 21 12 17 16 7" fill="none" stroke="#bce3cf" stroke-width="2.5" stroke-linecap="round"/><path d="M-28 -8L-23 0M-11 -13L-10 -5M5 -9L1 -3M-28 20L-22 17M-9 31L-8 24M11 28L8 22" fill="none" stroke="#397e84" stroke-width="2.5"/></g>
   <g class="td-serpent-head"><path d="M11 -28L13 -42L22 -50L32 -42L34 -28L25 -17Z" fill="#8acac2"/><path d="M16 -39L22 -45L28 -39L24 -29L19 -29Z" fill="#4a999d" stroke="none"/><circle cx="15" cy="-31" r="2" fill="#edf5d3" stroke="none"/><circle cx="30" cy="-32" r="2" fill="#edf5d3" stroke="none"/><path class="td-tongue" d="M22 -49V-55M22 -54L18 -57M22 -54L26 -57" fill="none" stroke="#cb8c80" stroke-width="1.8"/></g>`;
  if(id===2)body=`
   <g class="td-nightmare-legs"><path d="M-11 -10L-23 -16L-30 -7L-22 0L-10 -1M11 -10L23 -16L30 -7L22 0L10 -1M-12 18L-25 23L-25 34L-16 35L-7 23M12 18L25 23L25 34L16 35L7 23" fill="#776b9e"/><path d="M-29 -8L-24 -1M29 -8L24 -1M-25 31H-17M25 31H17" stroke="#243346" stroke-width="5" stroke-linecap="round"/></g>
   <path class="td-nightmare-tail" d="M-4 31Q-17 45 -6 53Q-1 43 8 49Q12 36 4 29Z" fill="#9a83bb"/>
   <ellipse cy="8" rx="17" ry="29" fill="${gradient('cloth')}"/><path d="M-11 -6Q0 -15 12 -6L9 17Q0 26 -9 17Z" fill="#51516f" stroke="#b2a0cc" stroke-width="2"/>
   <g class="td-nightmare-head"><path d="M-9 -13L-12 -29L-7 -43L6 -45L13 -30L9 -13Z" fill="#8c7dab"/><path d="M-7 -42L-3 -52L2 -47L7 -51L9 -40" fill="#9c89bb"/><path d="M-9 -31L-19 -37L-24 -48M-19 -37L-28 -37M-20 -40L-16 -47M10 -31L20 -37L25 -48M20 -37L29 -37M21 -40L17 -47" fill="none" stroke="#c5b1d7" stroke-width="3.2" stroke-linecap="round"/></g>
   <path d="M-2 -24L-5 -16L0 -11L-3 -3L3 2L4 14" fill="none" stroke="#d3bde8" stroke-width="3.2" stroke-linecap="round"/>`;
  if(id===3)body=`
   <path d="M-12 22L-17 33L-7 36L-2 27M12 22L17 33L7 36L2 27" fill="#405363"/>
   <g class="td-fiend-arms"><path d="M-18 -17L-32 -12L-36 8L-23 14L-14 1M18 -17L32 -12L37 7L25 14L15 1" fill="#667b84"/><path d="M-29 3L-35 14L-26 20L-19 10M29 3L35 14L26 20L19 10" fill="#425564"/></g>
   <path d="M-18 -16Q0 -24 20 -16L22 12L13 28H-13L-23 12Z" fill="#4c6270"/><path d="M-14 -9L0 -16L14 -9L15 14L0 23L-15 14Z" fill="#7d8d8c" stroke="#c5b89a" stroke-width="2"/>
   <circle class="td-fiend-core" cy="13" r="9" fill="#e7a24e" stroke="#9e693b" stroke-width="3"/><path d="M-5 10H5M-5 16H5" fill="none" stroke="#ffe1a0" stroke-width="2.5"/>
   <g class="td-head"><path d="M-17 -8L-20 -24L-11 -37H10L20 -24L17 -8L6 -2H-6Z" fill="#83979b"/><path d="M-8 -32H8L13 -22L8 -9H-8L-13 -22Z" fill="#536b77" stroke="#a9b8af" stroke-width="2"/><path d="M0 -31V-10" stroke="#b9c7b7" stroke-width="3"/><path d="M-19 -25L-28 -34L-25 -16M19 -25L28 -34L25 -16" fill="#b7b69d" stroke-width="2"/></g>
   <g class="td-fiend-hammer"><path d="M-31 21L-41 -11" stroke="#5b5043" stroke-width="6" stroke-linecap="round"/><rect x="-53" y="-24" width="26" height="18" rx="5" transform="rotate(-16 -40 -15)" fill="#9ca49a"/><path d="M-48 -18L-32 -22" stroke="#e1d3a8" stroke-width="3" stroke-linecap="round"/></g>`;
  if(id===4)body=`
   <g class="td-mimic-feet"><path d="M-24 -18L-38 -23L-43 -14L-31 -8M24 -18L38 -23L43 -14L31 -8M-24 18L-39 22L-38 31L-25 28M24 18L39 22L38 31L25 28" fill="#b4a778"/></g>
   <rect x="-31" y="-26" width="62" height="58" rx="12" fill="#715a43"/><rect x="-31" y="-31" width="62" height="57" rx="12" fill="${gradient('gold')}"/>
   <g class="td-mimic-lid"><rect x="-25" y="-25" width="50" height="44" rx="9" fill="#ab8058" stroke="#6e5846" stroke-width="2"/><path d="M-11 -24V18M10 -24V18" stroke="#ddc993" stroke-width="6"/><path d="M-19 -15V9M19 -15V9M-3 -20L3 -20M-3 12H3" stroke="#8b664a" stroke-width="2" stroke-linecap="round"/><rect x="-7" y="-9" width="14" height="16" rx="4" fill="#e5d3a1" stroke-width="2"/><circle cy="-2" r="2.5" fill="#6a6348" stroke="none"/></g>
   <circle cx="-23" cy="23" r="2" fill="#f0e5b8" stroke="none"/><circle cx="23" cy="23" r="2" fill="#f0e5b8" stroke="none"/>`;
  if(id===5)body=`
   <circle r="45" fill="${gradient('glow')}" stroke="none"/>
   <g class="td-wisp-core"><path d="M-7 -29Q17 -36 28 -14Q37 6 19 22Q1 36 -17 22Q-35 13 -29 -8Q-25 -26 -7 -29Z" fill="#a9e4d0" stroke="#4caa9c"/><path d="M-7 -21Q12 -27 21 -12Q29 3 14 17Q-2 27 -17 12Q-25 -2 -16 -14Z" fill="#d0f2db" stroke="none"/><path d="M-8 -13Q5 -20 13 -8Q17 2 7 10Q-5 16 -13 5Q-18 -6 -8 -13Z" fill="#f0fae0" stroke="none"/></g>
   <g class="td-wisp-orbit"><circle cy="-44" r="5" fill="#daf3cf" stroke="#5db5a2" stroke-width="2"/><circle cx="38" cy="22" r="4.5" fill="#b7ebd4" stroke="#5db5a2" stroke-width="2"/><circle cx="-38" cy="22" r="4.5" fill="#b7ebd4" stroke="#5db5a2" stroke-width="2"/></g>`;
  if(id===6)body=`
   <g class="td-sunless-mantle"><path d="M-13 -21Q-33 -7 -37 31L-22 34L-8 43L5 36L20 42L37 29Q32 -8 13 -21Z" fill="#334e68"/><path d="M-13 -13Q-26 2 -30 27L-19 29L-7 36L4 29L18 34L30 26Q25 1 13 -13" fill="none" stroke="#d5be7f" stroke-width="3"/><path d="M-13 0L-19 23M13 0L20 26M0 7L-2 29" stroke="#55738a" stroke-width="2.5" stroke-linecap="round"/></g>
   <path d="M-18 -6L-29 0L-28 10L-21 12M18 -6L29 0L28 10L21 12" fill="#78909a" stroke-width="2.5"/>
   <g class="td-head"><path d="M-20 -10Q-21 -27 0 -36Q21 -27 20 -10L14 7Q0 16 -14 7Z" fill="#54718b"/><path d="M0 -32Q-12 -24 -15 -10L-9 5Q0 10 9 5L15 -10Q12 -24 0 -32Z" fill="#3b5873" stroke="#c4b17f" stroke-width="2.5"/><path d="M0 -30V5M0 -8L-12 -15M0 -8L12 -15" fill="none" stroke="#71899a" stroke-width="2"/></g>
   <g class="td-sunless-rune"><circle cy="15" r="9" fill="#dfc88e" stroke="#a28f5b" stroke-width="2"/><path d="M0 8L5 15L0 22L-5 15Z" fill="#526c7d" stroke="none"/></g>`;
  return `${defs}<ellipse class="td-contact" cx="1" cy="7" rx="49" ry="48" fill="${gradient('contact')}"/><g class="td-core td-kind-${id}" stroke="#29414c" stroke-width="3" stroke-linejoin="round" stroke-linecap="round">${body}</g>`;
 }
 function portrait(value){
  const id=Number(value);if(!valid(id))return '';
  return `<svg class="td-character shadow-portrait" data-topdown-character="${id}" viewBox="-64 -64 128 128" aria-hidden="true" focusable="false">${artwork(id,`td-shadow-${serial++}`)}</svg>`;
 }
 function mount(container,value){
  const id=Number(value);if(!container||!valid(id))return null;
  let svg=container.querySelector(':scope > svg.td-character');
  if(svg?.dataset.topdownCharacter===String(id))return svg;
  const holder=document.createElement('template');holder.innerHTML=portrait(id);const next=holder.content.firstElementChild;
  if(svg)svg.replaceWith(next);else container.prepend(next);
  container.classList.add('td-character-host');return next;
 }
 function enhanceGlyph(group){
  const id=Number(group.id.match(/shadow-(\d+)$/)?.[1]);if(!valid(id)||group.dataset.topdownReady)return;
  group.dataset.topdownReady='true';group.dataset.character=String(id);
  [...group.children].forEach(child=>{if(child.matches('path,ellipse:not(.shadow-ring),.character-art'))child.remove();});
  const art=document.createElementNS(NS,'g');art.setAttribute('class','td-character td-glyph-art');art.setAttribute('aria-hidden','true');art.setAttribute('transform',group.classList.contains('room-shadow')?'scale(.66)':'scale(.4)');art.innerHTML=artwork(id,`td-glyph-${serial++}`);group.prepend(art);
 }
 function decorateScene(){document.querySelectorAll('.shadow,.room-shadow').forEach(enhanceGlyph);}
 function decoratePanel(){
  const panel=document.querySelector('#panelContent');if(!panel)return;
  const name=panel.querySelector('h2')?.textContent.trim(),id=metadata.findIndex(m=>m.name===name);
  if(id>=0&&!panel.querySelector('.td-character-profile')){
   const profile=document.createElement('figure');profile.className='character-profile td-character-profile';profile.style.setProperty('--character-color',metadata[id].color);
   profile.innerHTML=`<div class="td-character-medal">${portrait(id)}</div><figcaption>${metadata[id].title}</figcaption>`;
   const old=panel.querySelector('.character-profile');if(old)old.replaceWith(profile);else panel.prepend(profile);
   const description=panel.querySelector('.description');if(description)description.textContent=metadata[id].description;
  }
  panel.querySelectorAll('.resident[data-shadow] .shadow-icon').forEach(icon=>mount(icon,Number(icon.closest('[data-shadow]').dataset.shadow)));
 }
 const api=Object.freeze({portrait,mount,metadata:Object.freeze(metadata.map(Object.freeze))});
 window.SunlessTopdownCharacters=api;window.SunlessCharacters=api;
 decorateScene();decoratePanel();
 const interior=document.querySelector('#interior');if(interior)new MutationObserver(decorateScene).observe(interior,{childList:true});
 const panel=document.querySelector('#panelContent');if(panel)new MutationObserver(decoratePanel).observe(panel,{childList:true});
 const speed=document.querySelector('#speed');
 function syncSpeed(){const value=Number.parseFloat(speed?.textContent)||1;document.documentElement.style.setProperty('--td-motion-rate',String(1/Math.min(4,Math.max(.25,value))));}
 if(speed)new MutationObserver(syncSpeed).observe(speed,{childList:true,characterData:true,subtree:true});syncSpeed();
})();
