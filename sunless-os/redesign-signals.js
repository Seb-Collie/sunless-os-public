/* Mount Saint's visual signals on existing, authoritative UI status hosts. */
(() => {
  'use strict';
  const ns='http://www.w3.org/2000/svg';
  // Exact local sprite embedded from assets/redesign-signals.svg: WebKit file URLs cannot resolve external use reliably.
  const spriteMarkup="<svg xmlns=\"http://www.w3.org/2000/svg\">\n  \n  <symbol id=\"sunless-signal-queued\" viewBox=\"0 0 24 24\">\n    <g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\">\n      <path d=\"M7 3h13a1 1 0 0 1 1 1v11M4 6h13a1 1 0 0 1 1 1v11\"/>\n      <rect x=\"3\" y=\"9\" width=\"12\" height=\"12\" rx=\"2\"/>\n      <path d=\"M7 13h4M7 17h4\"/>\n    </g>\n  </symbol>\n  <symbol id=\"sunless-signal-working\" viewBox=\"0 0 24 24\">\n    <g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\">\n      <path d=\"m8 8 5-5 8 8-5 5-3-3-7 8-3-3 8-7Z\"/>\n      <path d=\"M3 5h2M5 2v2\"/>\n    </g>\n  </symbol>\n  <symbol id=\"sunless-signal-blocked\" viewBox=\"0 0 24 24\">\n    <g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\">\n      <path d=\"M4 21V10a8 8 0 0 1 16 0v11M4 10h16M8 11v9M16 11v9M4 16h16M12 11v9M3 21h18\"/>\n    </g>\n  </symbol>\n  <symbol id=\"sunless-signal-failed\" viewBox=\"0 0 24 24\">\n    <g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\">\n      <path d=\"m12 3 10 18H2Z\"/>\n      <path d=\"m9.5 11 5 6m0-6-5 6\"/>\n    </g>\n  </symbol>\n  <symbol id=\"sunless-signal-complete\" viewBox=\"0 0 24 24\">\n    <g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\">\n      <path d=\"m12 2 9 5v10l-9 5-9-5V7Z\"/>\n      <path d=\"m7 12 3.5 3.5L17 9\"/>\n    </g>\n  </symbol>\n  <symbol id=\"sunless-signal-cancelled\" viewBox=\"0 0 24 24\">\n    <g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\">\n      <circle cx=\"12\" cy=\"12\" r=\"9\"/>\n      <path d=\"M5.6 18.4 18.4 5.6\"/>\n    </g>\n  </symbol>\n  <symbol id=\"sunless-signal-unconfirmed\" viewBox=\"0 0 24 24\">\n    <g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\">\n      <path d=\"m8 6 4-4 4 4m2 2 4 4-4 4m-2 2-4 4-4-4m-2-2-4-4 4-4\"/>\n      <path d=\"M9.5 9a2.5 2.5 0 1 1 4 2c-1 .7-1.5 1-1.5 2\"/>\n    </g>\n    <circle cx=\"12\" cy=\"16\" r=\"1\" fill=\"currentColor\"/>\n  </symbol>\n</svg>\n";
  const sprite=document.importNode(new DOMParser().parseFromString(spriteMarkup,"image/svg+xml").documentElement,true);
  sprite.id="sunlessSignalSymbols";sprite.setAttribute("aria-hidden","true");sprite.setAttribute("focusable","false");
  sprite.setAttribute("width","0");sprite.setAttribute("height","0");sprite.style.position="absolute";sprite.style.overflow="hidden";document.body.append(sprite);
  const supported=new Set(['queued','working','blocked','failed','complete','cancelled','unconfirmed']);
  const normalize=value=>({claimed:'working',running:'working',stale:'unconfirmed',unknown:'unconfirmed'})[value]||value;
  const bindings=[
    ['.atlas-workspace','.atlas-status-glyph','status'],
    ['#compactWorkspaces [data-room],#workspaceRail [data-room]','.workspace-work-marker','workStatus'],
    ['.film-actor,.village-actor-signal','.film-work-signal','status'],
    ['.film-helper','.film-helper-state','status']
  ];
  let pending=false;
  function sync(){
    pending=false;
    const paused=document.hidden||document.documentElement.classList.contains('realm-paused')||document.body.classList.contains('command-open');
    for(const [selector,hostSelector,key] of bindings){
      for(const owner of document.querySelectorAll(selector)){
        const host=owner.querySelector(hostSelector);if(!host)continue;
        const status=normalize(owner.dataset[key]);
        let badge=host.querySelector(':scope > .sunless-signal');
        if(!supported.has(status)){
          badge?.remove();host.classList.remove('sunless-signal-host');continue;
        }
        if(!badge){
          badge=document.createElement('span');badge.className='sunless-signal';badge.setAttribute('aria-hidden','true');
          const svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('focusable','false');svg.setAttribute('aria-hidden','true');
          svg.append(document.createElementNS(ns,'use'));badge.append(svg);host.append(badge);
          host.classList.add('sunless-signal-host');
        }
        if(badge.dataset.status!==status){
          badge.dataset.status=status;
          badge.querySelector('use').setAttribute('href',`#sunless-signal-${status}`);
        }
        if(badge.dataset.paused!==String(paused))badge.dataset.paused=String(paused);
      }
    }
  }
  function schedule(){if(!pending){pending=true;requestAnimationFrame(sync);}}
  // Renderer refreshes may replace their original glyph text; reattach only then.
  const observer=new MutationObserver(schedule);
  for(const id of ['realmAtlas','interior','compactWorkspaces','workspaceRail','villageScene']){
    const root=document.getElementById(id);
    if(root)observer.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:['data-status','data-work-status']});
  }
  const suspension=new MutationObserver(schedule);
  suspension.observe(document.documentElement,{attributes:true,attributeFilter:['class']});
  suspension.observe(document.body,{attributes:true,attributeFilter:['class']});
  for(const event of ['sunless:state','sunless:agent-states','sunless:workspace'])window.addEventListener(event,schedule);
  document.addEventListener('visibilitychange',schedule);
  window.SunlessSignals=Object.freeze({get count(){return document.querySelectorAll('.sunless-signal-host > .sunless-signal').length;}});
  sync();
})();
