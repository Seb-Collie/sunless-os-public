/* Articulated, decorative character performances. No task progress is inferred. */
(() => {
  'use strict';
  if (window.SunlessPerformance) return;
  const NS='http://www.w3.org/2000/svg', mounted=new WeakMap();
  const live=new Set(),reduced=matchMedia('(prefers-reduced-motion: reduce)'),speedControl=document.querySelector('#speed');
  // Event-driven suspension: no polling frame is needed for CSS performances.
  function syncMotion(){
    const suspended=document.hidden||reduced.matches||document.documentElement.classList.contains('realm-paused')||document.body.classList.contains('command-open');
    const rate=Number.parseFloat(speedControl?.textContent)||1;
    for(const container of live){
      if(!container.isConnected){cleanup(container);continue;}
      const entry=mounted.get(container),hidden=document.hidden||!!container.closest('[hidden]'),stopped=suspended||hidden;
      // Paused/reduced-motion scenes still need their masks aligned on resize.
      if(entry.resize&&entry.observing===hidden){
        entry.observing=!hidden;
        if(hidden)entry.resize.disconnect();else{entry.alignRegions();entry.resize.observe(entry.stage);}
      }
      const animations=new Set((container.getAnimations?.({subtree:true})||[]).filter(a=>a.animationName));
      for(const animation of entry.paused)if(!animations.has(animation))entry.paused.delete(animation);
      for(const animation of animations){
        // updatePlaybackRate preserves the current phase, unlike changing durations.
        if(animation.playbackRate!==rate){if(animation.updatePlaybackRate)animation.updatePlaybackRate(rate);else animation.playbackRate=rate;}
        if(stopped){if(!entry.paused.has(animation)){animation.pause();entry.paused.add(animation);}}
        else if(entry.paused.delete(animation))animation.play();
      }
    }
  }
  const motionObserver=new MutationObserver(syncMotion);
  function track(container,entry){
    mounted.set(container,{...entry,paused:new Set()});live.add(container);
    if(live.size===1)motionObserver.observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['class','hidden']});
    syncMotion();
  }
  document.addEventListener('visibilitychange',syncMotion);document.addEventListener('animationstart',syncMotion,true);
  reduced.addEventListener('change',syncMotion);speedControl?.addEventListener('click',syncMotion);
  if(speedControl)new MutationObserver(syncMotion).observe(speedControl,{subtree:true,childList:true,characterData:true});
  const color=['#c7d9bf','#90d8e5','#bca2e5','#edb07b','#a8cfad','#8ee6d4','#e4cb8f'];
  const node=(tag,attributes={})=>{const el=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attributes))el.setAttribute(k,String(v));return el;};
  function wrap(parent,children,indices,name){
    const picked=indices.map(i=>children[i]).filter(Boolean);if(!picked.length)return null;
    const g=node('g',{class:`sp-part ${name}`});parent.insertBefore(g,picked[0]);for(const child of picked)g.append(child);return g;
  }
  function effect(parent,markup,name){const g=node('g',{class:`sp-effect ${name}`,'aria-hidden':'true'});g.innerHTML=markup;parent.append(g);return g;}
  function articulate(svg,id){
    const body=svg.querySelector(`.character-${id}`);if(!body||body.dataset.performanceReady)return;
    body.dataset.performanceReady='true';
    const parts=[...body.children];
    if(id===0){
      wrap(body,parts,[0],'sp-saint-cape');wrap(body,parts,[1,2,3],'sp-saint-chest');wrap(body,parts,[5,6,7,8],'sp-saint-head');
      const hand=wrap(body,parts,[10,11],'sp-saint-sword');
      effect(hand,'<path d="M43 -95Q61 -58 40 -4" fill="none" stroke="#e4f6da" stroke-width="1.7"/><path d="M48 -91Q73 -47 44 -3" fill="none" stroke="#d5efb9" stroke-width=".7"/>','sp-blade-trail');
    }else if(id===1){
      const coil=parts[0],c=[...coil.children];wrap(coil,c,[0,1,2,3],'sp-serpent-tail');wrap(coil,c,[4,5,6,7,8],'sp-serpent-head');
      c[8]?.classList.add('sp-tongue');
      effect(body,'<path d="M-28 -36Q-52 -52 -31 -66M38 -22Q59 -48 40 -65" fill="none" stroke="#9fe8ef" stroke-width=".6"/><circle cx="-37" cy="-49" r="1.3"/><circle cx="43" cy="-39" r="1"/>','sp-serpent-sparks');
    }else if(id===2){
      wrap(body,parts,[3,4,5,6,7],'sp-nightmare-head');wrap(body,parts,[1],'sp-nightmare-stance');
      parts[0]?.classList.add('sp-nightmare-mantle');
      effect(body,'<path d="M-6 -72Q-27 -76 -22 -58Q-36 -41 -18 -39Q-29 -23 -16 -18" fill="none" stroke="#c3a2ef" stroke-width="2" stroke-linecap="round"/><path d="M6 -72Q25 -72 19 -53Q30 -38 14 -32" fill="none" stroke="#b79cde" stroke-width="1"/>','sp-nightmare-breath');
      effect(body,'<circle cx="-28" cy="-133" r="1.8"/><circle cx="28" cy="-133" r="1.8"/>','sp-antler-lights');
    }else if(id===3){
      wrap(body,parts,[0,1],'sp-fiend-arms');wrap(body,parts,[3,4,5,6],'sp-fiend-chest');wrap(body,parts,[7,8,9,10],'sp-fiend-head');
      effect(body,'<path d="M47 -19L63 -58" stroke="#67584a" stroke-width="5"/><path d="M48 -19L64 -58" stroke="#debc85" stroke-width="1"/><path d="M49 -65L58 -77L81 -66L74 -51Z" fill="#303736" stroke="#d6ad77" stroke-width="1"/><path d="M49 -65L70 -56L74 -51L52 -60Z" fill="#171e23"/><path d="M58 -77L81 -66L70 -56L49 -65Z" fill="#9c9479"/><path d="M56 -68L68 -63" stroke="#f0c28d" stroke-width="1.5"/>','sp-fiend-hammer');
      effect(body,Array.from({length:7},(_,i)=>`<circle cx="${-19+i*6}" cy="${-49-i%3*7}" r="${i%2?1:1.5}" style="--ember-delay:${i*-.37}s"/>`).join(''),'sp-fiend-embers');
    }else if(id===4){
      wrap(body,parts,[0],'sp-mimic-arms');wrap(body,parts,[7,8,9,11],'sp-mimic-lid');
      parts[11]?.classList.add('sp-mimic-eyes');
      effect(body,'<path d="M-21 -54L0 -66L22 -54L0 -44Z" fill="#d8e9a5"/><path d="M-9 -50L-17 -83M9 -51L16 -81M0 -52V-88" stroke="#c7deb0" stroke-width="1"/>','sp-mimic-memory');
    }else if(id===5){
      const wisp=parts[0],c=[...wisp.children];wrap(wisp,c,[1,2,3,4],'sp-wisp-spirit');wrap(wisp,c,[5,6,7],'sp-wisp-orbit');wrap(wisp,c,[8,9],'sp-wisp-stars');
      effect(wisp,'<path d="M-21 -41Q-57 -23 -30 0Q-8 11 13 -1" fill="none" stroke="#8ce7d3" stroke-width="1.2"/><path d="M16 -95Q45 -116 59 -91Q69 -68 45 -53" fill="none" stroke="#b3f7dc" stroke-width=".7"/>','sp-wisp-ribbons');
    }else if(id===6){
      wrap(body,parts,[0,1],'sp-sunless-crown-halo');wrap(body,parts,[2,3,4],'sp-sunless-mantle');wrap(body,parts,[6,7,8,9],'sp-sunless-head');wrap(body,parts,[11,12,13,14],'sp-sunless-casting');
      effect(body,'<ellipse cx="0" cy="-48" rx="56" ry="16" fill="none" stroke="#dfc68e" stroke-width=".8"/><circle cx="-56" cy="-48" r="2.3"/><circle cx="56" cy="-48" r="1.8"/><path d="M-8 -48L0 -59L8 -48L0 -37Z" fill="none" stroke="#dfc68e" stroke-width=".6"/>','sp-sunless-intent');
    }
    // Shape-local metallic highlights follow articulated anatomy automatically.
    svg.querySelectorAll('linearGradient[id$="-metal"]').forEach(gradient=>{
      gradient.replaceChildren();
      for(const [offset,c] of [['0',color[id]],['.22','#88958b'],['.35','#39464b'],['.5','#687775'],['.58','#29363d'],['1','#080e17']])gradient.append(node('stop',{offset,'stop-color':c}));
    });
    body.querySelectorAll('path').forEach(path=>{
      if(path.getAttribute('fill')?.includes('-metal)')){
        path.setAttribute('stroke',color[id]);path.setAttribute('stroke-opacity','.65');path.setAttribute('stroke-width','.65');path.classList.add('sp-metal-surface');
      }
    });
  }
  function setStatus(container,status='idle'){
    if(!container)return;container.dataset.performanceStatus=['working','running','blocked','failed','complete','queued','idle','cancelled','stale','unknown'].includes(status)?status:'idle';
  }
  function setActivity(container,state={}){
    if(!container)return;setStatus(container,state.status);
    const allowed=['planning','delegating','reading','writing','executing','waiting','reviewing'];
    const motion=state.travelling?'walking':['working','running'].includes(state.status)?(allowed.includes(state.phase)?state.phase:'working'):(state.status||'idle');
    if(container.dataset.performanceMotion!==motion)container.dataset.performanceMotion=motion;
  }
  function mount(container,id,options={}){
    id=Number(id);if(!container||!Number.isInteger(id)||!color[id])return;
    const svg=container.matches?.('svg')?container:container.querySelector('svg');if(!svg)return;
    if(mounted.has(container)){setStatus(container,options.status);return;}
    articulate(svg,id);container.classList.add('shadow-performing');container.dataset.performanceCharacter=String(id);container.style.setProperty('--performance-accent',color[id]);
    setStatus(container,options.status);track(container,{svg,id});
  }
  function mountSculpture(container,id,options={}){
    id=Number(id);if(!container||!Number.isInteger(id)||!color[id])return;
    const previous=mounted.get(container);
    if(previous?.type==='sculpture'){setStatus(container,options.status);return;}
    const source=container.querySelector('img.sculpted-shadow');if(!source)return;
    if(previous)cleanup(container);
    const stage=document.createElement('span');stage.className=`sp-sculpture sp-sculpture-${id}`;stage.setAttribute('aria-hidden','true');
    source.before(stage);stage.append(source);source.classList.add('sp-sculpture-source');
    // The feathered overlap avoids a hard cut across the neck/upper torso. Both
    // copies preserve the full source image, source aspect ratio, and alpha.
    const split=[17,43,27,23,34,43,23][id];
    stage.style.setProperty('--sculpture-split',`${split}%`);
    stage.style.setProperty('--sculpture-split-start',`${split-3}%`);
    stage.style.setProperty('--sculpture-split-end',`${split+3}%`);
    for(const part of ['body','head']){
      const layer=source.cloneNode(false);layer.removeAttribute('id');layer.className=`sp-sculpture-layer sp-sculpture-${part}`;layer.alt='';layer.setAttribute('aria-hidden','true');layer.draggable=false;stage.append(layer);
    }
    const atmosphere=document.createElement('span');atmosphere.className='sp-sculpture-atmosphere';stage.append(atmosphere);
    if(id===0)atmosphere.innerHTML='<i class="sp-sculpture-blade-glint"></i>';
    if(id===1)atmosphere.innerHTML='<i class="sp-sculpture-snake-ring"></i><i class="sp-sculpture-snake-ring sp-ring-second"></i>';
    if(id===2)atmosphere.innerHTML='<i class="sp-sculpture-exhale"></i><i class="sp-sculpture-exhale sp-exhale-second"></i>';
    if(id===3)atmosphere.innerHTML='<i class="sp-sculpture-furnace"></i>'+Array.from({length:8},(_,i)=>`<i class="sp-sculpture-ember" style="--ember-delay:${i*-.4}s;--ember-x:${32+i*5}%"></i>`).join('');
    if(id===4)atmosphere.innerHTML='<i class="sp-sculpture-memory-light"></i><i class="sp-sculpture-memory-mote"></i>';
    if(id===5)atmosphere.innerHTML='<i class="sp-sculpture-orbit"></i><i class="sp-sculpture-orbit sp-orbit-second"></i><i class="sp-sculpture-wisp-aura"></i>';
    if(id===6)atmosphere.innerHTML='<i class="sp-sculpture-weave"></i><i class="sp-sculpture-weave sp-weave-second"></i><i class="sp-sculpture-casting"></i>';
    container.classList.add('shadow-performing','sculpture-performing');container.dataset.performanceCharacter=String(id);container.style.setProperty('--performance-accent',color[id]);
    const alignRegions=()=>{
      if(!container.isConnected||document.hidden||container.closest('[hidden]')||!source.naturalWidth||!stage.clientWidth||!stage.clientHeight)return;
      const ratio=Math.min(stage.clientWidth/source.naturalWidth,stage.clientHeight/source.naturalHeight);
      const imageHeight=source.naturalHeight*ratio,offset=stage.clientHeight-imageHeight;
      const local=(offset+imageHeight*split/100)/stage.clientHeight*100;
      stage.style.setProperty('--sculpture-split',`${local}%`);
      stage.style.setProperty('--sculpture-split-start',`${local-3}%`);
      stage.style.setProperty('--sculpture-split-end',`${local+3}%`);
    };
    source.addEventListener('load',alignRegions);alignRegions();
    const resize=typeof ResizeObserver==='function'?new ResizeObserver(alignRegions):null;resize?.observe(stage);
    setStatus(container,options.status);track(container,{type:'sculpture',stage,source,id,resize,alignRegions,observing:!!resize});
  }
  function cleanup(container){
    if(!container)return;
    const current=mounted.get(container);
    current?.paused.clear();live.delete(container);if(!live.size)motionObserver.disconnect();
    if(current?.type==='sculpture'){
      current.resize?.disconnect();current.source.removeEventListener('load',current.alignRegions);current.source.classList.remove('sp-sculpture-source');current.stage.before(current.source);current.stage.remove();
    }
    container.classList.remove('shadow-performing','sculpture-performing');delete container.dataset.performanceStatus;delete container.dataset.performanceCharacter;delete container.dataset.performanceMotion;mounted.delete(container);
  }
  window.SunlessPerformance=Object.freeze({mount,mountSculpture,setStatus,setActivity,cleanup});
})();
