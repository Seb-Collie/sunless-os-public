/* Apply the user's animation speed without changing transition timing or task state. */
(() => {
  'use strict';
  const speed=document.querySelector('#speed');let pending=0;
  function sync(){
    pending=0;const rate=Number.parseFloat(speed?.textContent)||1;
    for(const animation of document.getAnimations()){
      const target=animation.effect?.target;
      // SunlessPerformance owns sculpture rates and suspension; coordinate only
      // surrounding atmosphere and legacy decoration here.
      if(!animation.animationName||target?.closest?.('.shadow-performing,.td-character')||!target?.closest?.('#world,#interior,#shadowDock,#panelContent'))continue;
      if(animation.playbackRate!==rate){if(animation.updatePlaybackRate)animation.updatePlaybackRate(rate);else animation.playbackRate=rate;}
    }
  }
  function schedule(){if(!pending)pending=requestAnimationFrame(sync);}
  speed?.addEventListener('click',schedule);
  document.addEventListener('animationstart',schedule,true);
  document.addEventListener('visibilitychange',()=>document.documentElement.classList.toggle('scene-background',document.hidden));
  window.addEventListener('sunless:workspace',schedule);schedule();
})();
