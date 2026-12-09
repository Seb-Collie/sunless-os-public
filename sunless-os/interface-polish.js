/* Optional presentation layer. Receives actual status; never simulates execution. */
(() => {
  'use strict';
  if (window.SunlessPolish) return;
  const NS = 'http://www.w3.org/2000/svg';
  const states = new Map();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const names = ['Saint','Serpent','Nightmare','Fiend','Mimic','Wisp','Sunless'];
  const tooltip = document.createElement('div');
  tooltip.id = 'ui-tooltip';
  tooltip.setAttribute('role','tooltip');
  tooltip.hidden = true;
  document.body.append(tooltip);
  let activeTarget = null;
  let sceneTimer;

  function agentId(el) {
    const match = el?.id?.match(/(?:room-)?shadow-(\d+)$/);
    return match ? Number(match[1]) : null;
  }
  function stateLabel(status) {
    return ({unknown:'Status unconfirmed',working:'Working',running:'Working',queued:'Queued',pending:'Queued',complete:'Completed',completed:'Completed',failed:'Failed',blocked:'Needs attention',cancelled:'Cancelled',idle:'Awaiting work'})[status] || status;
  }
  function setMarker(el, state) {
    el.dataset.agentState = state.status;
    let marker = el.querySelector('.ui-agent-marker');
    if (!marker) {
      marker = document.createElementNS(NS,'circle');
      marker.setAttribute('class','ui-agent-marker');
      marker.setAttribute('aria-hidden','true');
      const room = el.classList.contains('room-shadow');
      marker.setAttribute('cx',room?'20':'12');
      marker.setAttribute('cy',room?'-36':'-20');
      marker.setAttribute('r',room?'4':'3');
      el.append(marker);
    }
  }
  function applyStates() {
    document.querySelectorAll('.shadow,.room-shadow').forEach(el => {
      const id = agentId(el), state = states.get(id);
      if (state) setMarker(el,state);
    });
    if (activeTarget && !tooltip.hidden) showTooltip(activeTarget);
  }
  function showTooltip(el) {
    if (!el?.isConnected) return hideTooltip();
    const state = states.get(agentId(el));
    const name = names[agentId(el)] || el.getAttribute('aria-label') || '';
    tooltip.replaceChildren();
    const heading = document.createElement('div');
    heading.textContent = name;
    tooltip.append(heading);
    const subtitle = document.createElement('small');
    if (state) subtitle.textContent = [stateLabel(state.status),state.detail].filter(Boolean).join(' · ');
    else subtitle.textContent = el.classList.contains('hub') ? 'Enter workspace' : el.classList.contains('station') ? 'Inspect work station' : 'Inspect shadow';
    tooltip.append(subtitle);
    tooltip.hidden = false;
    const box = el.getBoundingClientRect(), tip = tooltip.getBoundingClientRect();
    tooltip.style.left = `${Math.max(10,Math.min(innerWidth-tip.width-10,box.x+box.width/2-tip.width/2))}px`;
    tooltip.style.top = `${Math.max(12,box.y-tip.height-12)}px`;
    activeTarget = el;
  }
  function hideTooltip() { tooltip.hidden = true; activeTarget = null; }
  function interactive(target) { return target instanceof Element ? target.closest('.hub,.shadow,.room-shadow,.station') : null; }
  document.addEventListener('pointerover', event => {
    if (event.pointerType === 'touch') return;
    const el = interactive(event.target);
    if (el && !el.contains(event.relatedTarget)) showTooltip(el);
  });
  document.addEventListener('pointerout', event => {
    const el = interactive(event.target);
    if (el && !el.contains(event.relatedTarget)) hideTooltip();
  });
  document.addEventListener('focusin', event => { const el=interactive(event.target); if(el)showTooltip(el); });
  document.addEventListener('focusout', hideTooltip);
  document.addEventListener('click', hideTooltip, true);
  window.addEventListener('resize',hideTooltip);
  document.addEventListener('keydown', event => { if(event.key==='Escape')hideTooltip(); });

  function sceneChanged() {
    hideTooltip();
    applyStates();
    const interior=document.querySelector('#interior');
    if (!interior || reduced.matches || interior.hidden) return;
    interior.classList.remove('ui-transition-in');
    // A new child has a fresh animation without forcing synchronous layout.
    const svg=interior.querySelector('svg');
    if (svg) svg.classList.add('ui-transition-in');
    clearTimeout(sceneTimer);
    sceneTimer=setTimeout(()=>svg?.classList.remove('ui-transition-in'),550);
  }
  const interior=document.querySelector('#interior');
  if(interior)new MutationObserver(records=>{
    if(records.some(record=>record.type==='childList'))sceneChanged();
    else if(records.some(record=>record.attributeName==='hidden'))hideTooltip();
  }).observe(interior,{childList:true,attributes:true,attributeFilter:['hidden']});

  window.SunlessPolish = Object.freeze({
    setAgentStates(items) {
      if(!Array.isArray(items))return;
      for(const item of items){
        const id=Number(item.agent ?? item.id);
        if(!Number.isInteger(id)||id<0||id>=names.length||typeof item.status!=='string')continue;
        states.set(id,{status:item.status,detail:typeof item.detail==='string'?item.detail.slice(0,220):''});
      }
      applyStates();
    },
    setPaused(paused) { document.documentElement.classList.toggle('realm-paused',Boolean(paused)); }
  });
  document.addEventListener('sunless:agent-states',event=>window.SunlessPolish.setAgentStates(event.detail));
  document.addEventListener('sunless:paused',event=>window.SunlessPolish.setPaused(event.detail));
  applyStates();
})();
