/* Character design is presentation only. Assignment states come from the bridge. */
(() => {
  'use strict';
  if (window.SunlessCharacters) return;
  const NS = 'http://www.w3.org/2000/svg';
  const metadata = [
    {name:'Saint',title:'The silent sentinel',description:'Obsidian armor. A blade of pale light. The patient hand that gives an idea its form.',color:'#c7d9bf'},
    {name:'Serpent',title:'The keeper of hidden paths',description:'A silver coil tracing the unknown. Every discovery becomes another connection.',color:'#90d8e5'},
    {name:'Nightmare',title:'The dream beyond the ridge',description:'A crown of antlers in the violet dark. Watching the paths that have yet to unfold.',color:'#bca2e5'},
    {name:'Fiend',title:'The heart of the forge',description:'Iron plates around an ember heart. The strength to assemble, test, and refine.',color:'#edb07b'},
    {name:'Mimic',title:'The living archive',description:'An ancient vessel with a curious soul. A place for the things worth keeping.',color:'#a8cfad'},
    {name:'Wisp',title:'The first light ahead',description:'A small constellation with an instinct for possibility. Always looking a little further.',color:'#8ee6d4'},
    {name:'Sunless',title:'The weaver of intent',description:'Seven shadows. One purpose. A quiet presence at the center of the realm.',color:'#e4cb8f'}
  ];
  let serial = 0;
  function artwork(id, prefix) {
    const c=metadata[id].color, metal=`url(#${prefix}-metal)`, dark=`url(#${prefix}-dark)`, light=`url(#${prefix}-light)`;
    const defs=`<defs><linearGradient id="${prefix}-metal" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${c}"/><stop offset=".32" stop-color="#526666"/><stop offset=".55" stop-color="#23313a"/><stop offset="1" stop-color="#10171f"/></linearGradient><linearGradient id="${prefix}-dark" x1="0" y1="0" x2="1" y2=".6"><stop stop-color="#111820"/><stop offset=".48" stop-color="#303d46"/><stop offset="1" stop-color="#080d15"/></linearGradient><radialGradient id="${prefix}-light"><stop stop-color="${c}" stop-opacity=".42"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient></defs>`;
    let body='';
    if(id===0) body=`
      <path d="M-17 -82Q-45 -73 -39 -38L-49 5L-12 -6L8 7L39 1L27 -63Z" fill="${dark}" stroke="#6d817c" stroke-width=".7"/>
      <path d="M-23 -66L-41 -54L-32 -27L-19 -43M20 -65L37 -52L30 -26L17 -44" fill="${metal}" stroke="${c}" stroke-opacity=".55"/>
      <path d="M-20 -65L0 -74L22 -64L15 -37L0 -29L-16 -38Z" fill="${metal}" stroke="#9aaea1" stroke-width="1.1"/>
      <path d="M-14 -57L0 -49L15 -58M0 -69V-35M-14 -44L0 -38L13 -44" fill="none" stroke="${c}" stroke-opacity=".55"/>
      <path d="M-14 -34L-19 -7L-9 -1L0 -26L10 -1L20 -7L14 -34Z" fill="${metal}" stroke="#81958c"/>
      <path d="M-16 -85L-12 -102L0 -111L13 -103L17 -86L9 -70L-9 -70Z" fill="${metal}" stroke="#b8cabc"/>
      <path d="M-13 -87L0 -80L14 -88L10 -79L0 -75L-10 -79Z" fill="#040c14"/><path class="character-eye" d="M-9 -86L-2 -84M3 -84L10 -87" stroke="#e1f4da" stroke-width="2"/>
      <path d="M0 -109V-91M-12 -98L0 -92L12 -99" fill="none" stroke="#d6e2c9" stroke-opacity=".65"/>
      <path d="M-27 -44L-31 -23L-25 -19L-20 -40" fill="${metal}"/><path d="M28 -46L36 -33" stroke="#849b8a" stroke-width="8"/>
      <g class="character-blade"><path d="M43 -96L48 -86L40 -4L35 6L32 -4L40 -87Z" fill="#d7e7cd"/><path d="M43 -90L37 -3" stroke="#6c928e"/><path d="M26 -15L49 -12M37 -13L35 2" stroke="#d8c18e" stroke-width="3"/></g>
      <path d="M-37 -18L-40 -2M28 -16L32 -3" stroke="${c}" stroke-opacity=".25"/>`;
    if(id===1) body=`
      <g class="character-coil"><path d="M38 -2C-18 17 -63 -3 -42 -26C-20 -51 37 -16 28 -3C21 7 -29 4 -27 -14C-24 -37 39 -24 35 -51C31 -70 -2 -58 -4 -79" fill="none" stroke="#080f1a" stroke-width="24"/>
      <path d="M38 -2C-18 17 -63 -3 -42 -26C-20 -51 37 -16 28 -3C21 7 -29 4 -27 -14C-24 -37 39 -24 35 -51C31 -70 -2 -58 -4 -79" fill="none" stroke="${metal}" stroke-width="18"/>
      <path d="M37 -6C-9 7 -49 0 -38 -22C-26 -39 30 -21 26 -7M-22 -15C-14 -32 43 -27 31 -52C22 -62 -4 -60 -7 -77" fill="none" stroke="${c}" stroke-width="1.5" stroke-opacity=".85"/>
      <path d="M-37 -24L-32 -14M-21 -29L-20 -19M-4 -28L-4 -18M14 -22L10 -13M-17 -2L-20 6M-1 0L-2 8M16 -37L20 -29M29 -46L38 -47M6 -58L10 -65" stroke="${c}" stroke-opacity=".4"/>
      <path d="M-16 -73L-23 -91L-8 -112L10 -109L21 -92L10 -74L-1 -67Z" fill="${metal}" stroke="${c}"/>
      <path d="M-19 -92L-33 -108L-13 -102M15 -96L30 -110L17 -85" fill="#152b39" stroke="${c}"/>
      <path d="M-8 -107L-6 -93L-15 -88L-2 -77L12 -86L3 -94L8 -106" fill="#173240"/>
      <path class="character-eye" d="M-13 -91L-6 -89M4 -89L12 -93" stroke="#c7faff" stroke-width="2.5"/><path d="M-2 -76L-3 -65L-8 -59M-3 -65L3 -60" fill="none" stroke="#a9dfcd"/>
      </g>`;
    if(id===2) body=`
      <path class="character-mantle" d="M-35 -62Q-61 -75 -57 -39L-49 -7L-36 -14L-21 2L12 -2L29 5L42 -10Q62 -49 36 -69L10 -88Z" fill="${dark}" stroke="#6e648c"/>
      <path d="M-29 -48L-37 -4L-28 2L-14 -34M23 -46L28 -4L37 0L38 -46" fill="${metal}" stroke="#8c80a8"/>
      <path d="M-35 -57L-18 -77L17 -80L35 -54L17 -32L-14 -33Z" fill="${metal}"/>
      <path d="M-15 -94L-23 -117L-38 -124M-22 -114L-38 -112L-45 -120M-29 -118L-28 -132M14 -95L23 -117L38 -124M22 -114L38 -112L45 -120M29 -118L28 -132" fill="none" stroke="#b6a2cf" stroke-width="2.7" stroke-linecap="round"/>
      <path d="M-18 -99L-11 -109L10 -108L19 -96L13 -77L7 -65L-7 -64L-14 -78Z" fill="${metal}" stroke="#bdafd2"/>
      <path d="M-12 -91L-1 -86L12 -92L7 -79L0 -74L-8 -79Z" fill="#090e1a"/><path class="character-eye" d="M-12 -93L-5 -90M5 -90L12 -94" stroke="#e6ceff" stroke-width="2"/>
      <path d="M0 -103V-94M-9 -72L0 -68L8 -73" fill="none" stroke="#ac94c7"/>
      <path d="M-25 -59Q0 -42 27 -60M-23 -51Q0 -35 23 -51" fill="none" stroke="#a491b8" stroke-opacity=".55"/>
      <path d="M0 -54L6 -47L0 -39L-6 -47Z" fill="#dcc3ff"/><path d="M-37 -65L-50 -44L-45 -18M36 -63L50 -45L44 -19" fill="none" stroke="#8a7b9e" stroke-opacity=".5"/>`;
    if(id===3) body=`
      <path d="M-39 -62L-58 -52L-62 -28L-47 -17L-34 -30M37 -64L57 -52L64 -28L48 -15L35 -30" fill="${metal}" stroke="#ad8f73" stroke-width="1.4"/>
      <path d="M-43 -24L-55 -22L-57 -7L-44 0L-35 -10M43 -25L56 -22L59 -8L46 0L35 -11" fill="${dark}" stroke="#967d66"/>
      <path d="M-25 -31L-34 -4L-19 4L-5 -23M24 -31L33 -3L18 4L5 -23" fill="${metal}" stroke="#a3937b"/>
      <path d="M-34 -69L0 -79L36 -68L30 -37L13 -23L-14 -23L-32 -37Z" fill="${dark}" stroke="#b39d80" stroke-width="1.5"/>
      <path d="M-31 -65L-8 -57L-17 -42L-32 -48M31 -65L8 -57L17 -42L32 -48" fill="${metal}"/>
      <path d="M-13 -53L0 -64L14 -53L9 -34L0 -29L-10 -35Z" fill="#552d24" stroke="#d08a57"/>
      <path class="character-core" d="M0 -59L8 -50L4 -40L0 -34L-6 -44L-8 -50Z" fill="#ffc27c"/>
      <path d="M-17 -82L-29 -97L-34 -115L-16 -103M17 -82L30 -97L34 -115L16 -102" fill="${metal}" stroke="#cfac85"/>
      <path d="M-22 -94L-10 -107L12 -106L24 -93L17 -73L0 -66L-18 -75Z" fill="${metal}" stroke="#bc9b7c"/>
      <path d="M-18 -90L-3 -85L0 -77L4 -85L19 -91L12 -78L0 -72L-13 -79Z" fill="#0f1219"/>
      <path class="character-eye" d="M-16 -90L-6 -87M6 -87L17 -91" stroke="#ffd19b" stroke-width="2.5"/>
      <path d="M-54 -43L-47 -36L-51 -29M49 -44L56 -35L51 -28M-24 -16L-20 -8M22 -17L20 -8" fill="none" stroke="#da975e"/>
      <path d="M-42 -58L-52 -70L-52 -54M42 -59L54 -71L54 -54" fill="#a68f76"/>`;
    if(id===4) body=`
      <path d="M-38 -28L-52 -13L-57 -15L-57 -5L-38 -6L-26 -24M37 -28L52 -14L58 -16L58 -5L38 -6L26 -25" fill="${metal}" stroke="#acc6a4"/>
      <path d="M-28 -7L-31 5L-17 8L-13 -4M28 -7L31 5L17 8L13 -4" fill="#7d9274" stroke="#d1d7aa"/>
      <path d="M-43 -51L0 -65L43 -51V-12L0 4L-43 -12Z" fill="${dark}" stroke="#b5bb8b" stroke-width="1.5"/>
      <path d="M0 -49V3L43 -12V-51Z" fill="#24342e"/><path d="M-39 -45L-3 -33V-3L-39 -16Z" fill="#3b4d3c"/>
      <path d="M-31 -43V-14M-14 -37V-8M13 -37V-8M31 -44V-14" stroke="#8c9c6e" stroke-width="4"/>
      <path d="M-44 -57L0 -75L44 -57L0 -38Z" fill="#080f16" stroke="#a5b78b"/>
      <path d="M-43 -55L-47 -88Q-7 -116 35 -91L44 -57L0 -74Z" fill="${metal}" stroke="#cfcea0" stroke-width="1.6"/>
      <path d="M-37 -81Q-5 -99 28 -85L33 -68L0 -80L-34 -66Z" fill="#294138" stroke="#859b78"/>
      <path d="M-24 -91L-20 -73M17 -94L23 -75" stroke="#c8c396" stroke-width="4"/>
      <path d="M-33 -58L-29 -45L-24 -54M-17 -64L-12 -51L-6 -60M7 -64L12 -52L18 -62M26 -58L31 -46L36 -55" fill="#d8d5ae"/>
      <path class="character-eye" d="M-22 -81L-9 -82M8 -83L20 -81" stroke="#dbf4bd" stroke-width="3"/>
      <path d="M-5 -29L5 -29L7 -17L0 -12L-7 -17Z" fill="#c7bf88"/><circle cy="-22" r="2" fill="#233e36"/>
      <path d="M-41 -45V-17L0 -2L40 -17V-46" fill="none" stroke="#cfcea0" stroke-opacity=".5"/>`;
    if(id===5) body=`
      <g class="character-wisp"><ellipse cy="-61" rx="57" ry="59" fill="${light}"/>
      <path d="M-4 -100Q29 -107 25 -73Q41 -50 17 -32Q5 -22 21 -8Q-12 -13 -15 -32Q-43 -48 -26 -71Q-25 -93 -4 -100Z" fill="#183f46" stroke="#83c5bb" stroke-width="1.2"/>
      <path d="M-5 -95Q12 -91 10 -77Q26 -62 13 -48Q2 -34 9 -22Q-7 -34 -5 -46Q-26 -57 -14 -77Q-16 -86 -5 -95Z" fill="#71b3a9" opacity=".75"/>
      <path class="character-core" d="M0 -84Q-11 -67 -8 -59Q0 -43 8 -58Q16 -70 0 -84Z" fill="#d6fff0"/>
      <path d="M-15 -62L-5 -58M5 -58L15 -63" fill="none" stroke="#092e3d" stroke-width="3"/>
      <ellipse cy="-64" rx="42" ry="16" fill="none" stroke="#8ce1cf" stroke-opacity=".55" transform="rotate(-28 0 -64)"/>
      <circle cx="-33" cy="-45" r="3" fill="#d1ffed"/><circle cx="34" cy="-82" r="2" fill="#d1ffed"/>
      <path d="M-41 -97V-87M-46 -92H-36M34 -38V-28M29 -33H39" stroke="#9adcc8"/><circle cx="23" cy="-112" r="2" fill="#b6f4d7"/>
      </g>`;
    if(id===6) body=`
      <circle cy="-83" r="31" fill="none" stroke="#cdb57a" stroke-opacity=".55"/><path d="M0 -122V-111M-39 -83H-30M30 -83H39" stroke="#d8c490"/>
      <path class="character-mantle" d="M-15 -83Q-36 -77 -37 -48L-51 7L-24 -3L-7 9L10 -1L29 7L48 0L35 -54Q34 -80 15 -85Z" fill="${dark}" stroke="#a29270"/>
      <path d="M-17 -79L-25 -44L-38 1L-18 -11L-5 -2L2 -49L17 -80Z" fill="#364044"/><path d="M17 -79L29 -39L38 -4L18 -15L8 -4L0 -49Z" fill="#0c131c"/>
      <path d="M-19 -80L0 -70L20 -80L12 -52L0 -44L-13 -53Z" fill="${metal}" stroke="#bda775"/>
      <path d="M-17 -87L-18 -101L0 -116L18 -101L17 -85L8 -73L-9 -73Z" fill="${dark}" stroke="#c0af82"/>
      <path d="M-11 -97L0 -106L11 -96L8 -81L0 -77L-8 -81Z" fill="#060b13"/>
      <path class="character-eye" d="M-7 -92L-2 -91M2 -91L7 -92" stroke="#f5df9f" stroke-width="2"/>
      <path d="M-16 -102L-19 -116L-7 -109L0 -121L7 -109L19 -116L16 -102" fill="none" stroke="#d2bc88" stroke-width="1.7"/>
      <path d="M0 -69L5 -59L0 -52L-5 -59Z" fill="#e1c788"/>
      <path d="M-25 -64L-32 -32L-23 -28M25 -63L34 -33L28 -27" fill="none" stroke="#8b8e7e" stroke-width="7"/>
      <path d="M-29 -29L-48 -47M30 -30L46 -46" stroke="#d6bc82" stroke-width="1"/>
      <circle class="character-core" cx="-48" cy="-48" r="5" fill="#e3ce92"/><circle cx="46" cy="-47" r="4" fill="#c6cbb1"/>
      <path d="M-24 -27L-29 -8M22 -27L27 -7M-10 -39L-13 -13" stroke="#b2a178" stroke-opacity=".5"/>`;
    return `${defs}<ellipse cy="9" rx="51" ry="10" fill="#030911" opacity=".6"/><ellipse cy="8" rx="39" ry="7" fill="${light}"/><g class="character-body character-${id}">${body}</g>`;
  }
  function portrait(id) {
    id=Number(id);if(!Number.isInteger(id)||!metadata[id])return '';
    const key=`character-portrait-${serial++}`;
    return `<svg class="shadow-portrait" viewBox="-80 -141 160 164" aria-hidden="true" focusable="false">${artwork(id,key)}</svg>`;
  }
  function enhanceCharacter(el) {
    if(el.dataset.characterReady)return;
    const id=Number(el.id.match(/shadow-(\d+)$/)?.[1]);if(!metadata[id])return;
    el.dataset.characterReady='true';el.dataset.character=String(id);
    // Retain all labels and event-state markers; replace only the old generic body.
    [...el.children].forEach(child=>{if(child.tagName.toLowerCase()==='path'||(child.tagName.toLowerCase()==='ellipse'&&!child.classList.contains('shadow-ring')))child.remove();});
    const g=document.createElementNS(NS,'g');g.setAttribute('class','character-art');g.setAttribute('aria-hidden','true');
    g.setAttribute('transform',el.classList.contains('room-shadow')?'scale(.68)':'scale(.34)');
    g.innerHTML=artwork(id,`character-${el.id}`);el.insertBefore(g,el.firstChild);
    el.style.setProperty('--character-color',metadata[id].color);
    if(el.classList.contains('room-shadow')){
      el.querySelector('text:not(.room-task)')?.setAttribute('y','32');
    }
  }
  function enhanceScene() { document.querySelectorAll('.shadow,.room-shadow').forEach(enhanceCharacter); }
  function enhancePanel() {
    const panel=document.querySelector('#panelContent');if(!panel)return;
    const name=panel.querySelector('h2')?.textContent?.trim(),id=metadata.findIndex(m=>m.name===name);
    if(id>=0&&!panel.querySelector('.character-profile')){
      const profile=document.createElement('figure');profile.className='character-profile';profile.style.setProperty('--character-color',metadata[id].color);
      profile.innerHTML=`<div class="character-portrait-stage">${portrait(id)}<span class="character-index">SHADOW / 0${id+1}</span></div><figcaption>${metadata[id].title}</figcaption>`;
      panel.prepend(profile);
      const desc=panel.querySelector('.description');if(desc)desc.textContent=metadata[id].description;
    }
    panel.querySelectorAll('.resident[data-shadow] .shadow-icon').forEach(icon=>{
      if(icon.dataset.characterReady)return;icon.dataset.characterReady='true';icon.innerHTML=portrait(Number(icon.closest('[data-shadow]').dataset.shadow));
    });
  }
  window.SunlessCharacters=Object.freeze({portrait,metadata:Object.freeze(metadata.map(Object.freeze))});
  enhanceScene();enhancePanel();
  const interior=document.querySelector('#interior');
  if(interior)new MutationObserver(enhanceScene).observe(interior,{childList:true});
  const panel=document.querySelector('#panelContent');
  if(panel)new MutationObserver(enhancePanel).observe(panel,{childList:true});
})();
