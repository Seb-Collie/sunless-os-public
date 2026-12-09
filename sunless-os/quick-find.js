/* Compact navigation into existing work views. SunlessWork owns work semantics. */
(()=>{
 'use strict';
 const ui=window.SunlessUI,model=window.SunlessWork;if(!ui||!model||window.SunlessQuickFind)return;
 const roomAssets=['spire','castle','isles','temple','forge','mountains'];
 const characterAssets=['saint','serpent','nightmare','fiend','mimic','wisp','sunless'];
 const normalize=value=>String(value??'').normalize('NFKC').replace(/\s+/gu,' ').trim().toLocaleLowerCase();
 const keyOf=item=>`${item.kind}:${item.id??'home'}`;
 const surfaceEntries=[
  {id:'command',title:'Command',meta:'Goals, tasks, and outputs',aliases:['command dashboard','work board','work queue']},
  {id:'core',title:'Core',meta:'Intelligence nexus and agents',aliases:['intelligence core','nexus','agent network','agents']},
  {id:'activity',title:'Activity',meta:'Recorded work and events',aliases:['activity stream','event feed','event log','history','events','logs']},
  {id:'village',title:'Village',meta:'Overview of your workspaces',aliases:['realm','dream realm','home','map','workspace map','districts']},
 ].map(item=>({...item,kind:'destination',status:''}));
 const navTargets={command:'#viewCommand',core:'#viewCore',activity:'#viewActivity',village:'#viewRealm'};
 const surfaceSelectors={activity:'#activityPanel',core:'#coreLane',command:'#commandCenter',panel:'#panel',workspace:'#workspaceBar',village:'#villageScene'};
 const returnKeys=['record','artifact','request','event-key','agent-key','read-key','task-id','district','character','bucket'];
 const dialog=document.createElement('dialog');dialog.id='quickFind';dialog.setAttribute('aria-label','Find destinations, workspaces, and work');
 dialog.innerHTML='<div class="find-input-row"><span aria-hidden="true">⌕</span><label class="sr-only" for="quickQuery">Find destinations, workspaces, and work</label><input id="quickQuery" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="quickResults" aria-describedby="quickInstructions" autocomplete="off" spellcheck="false" placeholder="Find a destination, workspace, or task…"><button id="quickClose" aria-label="Close finder">Esc</button></div><div class="find-results-heading"><span id="quickResultSummary">Destinations, workspaces &amp; work</span><span>QUICK FIND</span></div><div id="quickResults" role="listbox" aria-label="Matching destinations, workspaces, and work"></div><p id="quickInstructions" class="sr-only">Type to search. Use the up and down arrow keys to select a result, then Enter to open it. Escape returns to where you were.</p><p id="quickAnnouncement" class="sr-only" role="status" aria-live="polite" aria-atomic="true"></p><div class="find-footer"><span id="quickSelectHint"><kbd>↑</kbd><kbd>↓</kbd> Select</span><span id="quickActionHint"><kbd>↵</kbd> <span id="quickActionLabel"></span></span><span><kbd>Esc</kbd> Return</span></div>';
 document.body.append(dialog);
 const input=dialog.querySelector('input'),list=dialog.querySelector('#quickResults'),announcement=dialog.querySelector('#quickAnnouncement');
 const rows=new Map();let entries=[],selected=0,selectedKey=null,returnFocus=null,returnLocation=null,pendingNavigation=null,announcementTimer=0,lastAnnouncement='',optionSerial=0;
 const trigger=document.createElement('button');
 trigger.id='quickFindButton';trigger.type='button';trigger.title='Quick Find (⌘K / Ctrl+K)';
 trigger.setAttribute('aria-label','Quick Find');trigger.setAttribute('aria-keyshortcuts','Meta+K Control+K');
 trigger.setAttribute('aria-haspopup','dialog');trigger.setAttribute('aria-controls','quickFind');
 trigger.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/></svg><span>Find</span><kbd aria-hidden="true">⌘ K</kbd>';
 trigger.onclick=open;
 const header=document.querySelector('#app > header'),newGoal=header?.querySelector('#newGoal');
 if(header&&newGoal){
  const tools=document.createElement('div');tools.className='quick-global-tools';
  newGoal.before(tools);tools.append(trigger,newGoal);
 }else header?.append(trigger);
 function clearExpandedState(){input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');}
 function close(){if(dialog.open){clearExpandedState();dialog.close();}}
 function rendered(el){
  return !!el?.isConnected&&!el.closest('[hidden],[inert],[aria-hidden="true"]')&&
   el.getClientRects().length>0&&getComputedStyle(el).visibility==='visible';
 }
 function focusable(el){
  return rendered(el)&&!el.disabled&&el.matches('button,a[href],input,select,textarea,summary,[tabindex],[contenteditable="true"]');
 }
 function focusFirst(candidates){
  for(const target of candidates){
   if(!focusable(target))continue;
   target.focus({preventScroll:true});if(document.activeElement===target)return true;
  }
  return false;
 }
 function currentSurface(){
  return ['activity','core','command','panel','workspace'].find(key=>rendered(document.querySelector(surfaceSelectors[key])))||'village';
 }
 function captureReturnFocus(event){
  // Pointer activation need not focus a button in WebKit. Keep its actual opener.
  returnFocus=event?.currentTarget===trigger?trigger:document.activeElement;
  const context=Object.keys(surfaceSelectors).find(key=>returnFocus?.closest(surfaceSelectors[key]))||currentSurface();
  returnLocation={id:returnFocus?.id,context,keys:returnKeys.map(key=>[key,returnFocus?.getAttribute(`data-${key}`)]).filter(([,value])=>value!=null)};
 }
 function restoreFocus(){
  if(focusFirst([returnFocus]))return;
  const {id,context,keys=[]}=returnLocation||{},scope=surfaceSelectors[context]?document.querySelector(surfaceSelectors[context]):null;
  const candidates=[];
  if(id)candidates.push(document.getElementById(id));
  if(scope)for(const [key,value] of keys){
   // Search only the original surface: the same event may appear in several panes.
   candidates.push(...[...scope.querySelectorAll(`[data-${key}]`)].filter(el=>el.getAttribute(`data-${key}`)===value));
  }
  function nearby(surface){
   return {activity:['.cas-search','#closeActivity','#viewActivity'],core:['#coreMount','#viewCore'],panel:['#closePanel'],
    command:['#workSearch','#viewCommand'],workspace:['#backRealm','#viewRealm'],village:['#viewRealm','#realmMenu','.rail-home']}[surface]||[];
  }
  candidates.push(...[...nearby(context),...nearby(currentSurface()),'#quickFindButton'].map(selector=>document.querySelector(selector)));
  focusFirst(candidates);
 }
 function open(event){
  if(dialog.open){close();return;}
  if(document.querySelector('dialog[open]'))return;
  captureReturnFocus(event);pendingNavigation=null;input.value='';selected=0;selectedKey=null;lastAnnouncement='';announcement.textContent='';
  render('open');dialog.showModal();input.setAttribute('aria-expanded','true');input.focus();
 }
 function select(index,{scroll=true}={}){
  selected=Math.min(Math.max(index,0),Math.max(0,entries.length-1));selectedKey=entries[selected]?keyOf(entries[selected]):null;
  for(const [key,row] of rows)row.setAttribute('aria-selected',String(key===selectedKey));
  const row=selectedKey&&rows.get(selectedKey);
  if(row){input.setAttribute('aria-activedescendant',row.id);if(scroll)row.scrollIntoView({block:'nearest'});}else input.removeAttribute('aria-activedescendant');
  const item=entries[selected],kind=item?.kind;
  dialog.querySelector('#quickActionLabel').textContent=kind==='destination'?`Open ${item.title}`:({workspace:'Enter workspace',task:'Inspect task',goal:'Inspect goal'})[kind]||'';
  dialog.querySelector('#quickActionHint').hidden=!kind;dialog.querySelector('#quickSelectHint').hidden=!kind;
  dialog.querySelector('#quickInstructions').textContent=kind?'Type to search. Use the up and down arrow keys to select a result, then Enter to open it. Escape returns to where you were.':'No matching results. Change your search, or press Escape to return.';
 }
 function choose(index){
  const item=entries[index];if(!item||!dialog.open)return;
  // Navigation belongs after the dialog's native focus restoration, not before it.
  pendingNavigation={kind:item.kind,id:item.id};clearExpandedState();dialog.close('navigate');
 }
 function describeResults(){
  const views=entries.filter(r=>r.kind==='destination').length,rooms=entries.filter(r=>r.kind==='workspace').length,work=entries.filter(r=>r.kind==='task'||r.kind==='goal').length;
  return [views?`${views} ${views===1?'destination':'destinations'}`:'',rooms?`${rooms} ${rooms===1?'workspace':'workspaces'}`:'',work?`${work} ${work===1?'work item':'work items'}`:''].filter(Boolean).join(' · ')||'No matches';
 }
 function announce(message){
  clearTimeout(announcementTimer);announcementTimer=setTimeout(()=>{if(dialog.open&&message!==lastAnnouncement){announcement.textContent=message;lastAnnouncement=message;}},300);
 }
 function rowFor(item){
  const key=keyOf(item);let row=rows.get(key);
  if(!row){
   row=document.createElement('div');row.id=`quick-option-${optionSerial++}`;row.className='find-option';row.dataset.record=key;row.setAttribute('role','option');
   const visual=document.createElement('span');visual.className='find-visual';visual.setAttribute('aria-hidden','true');
   const copy=document.createElement('span');copy.className='find-copy';const title=document.createElement('strong'),meta=document.createElement('small');copy.append(title,meta);
   const state=document.createElement('span');state.className='find-state';row.append(visual,copy,state);
   row.onclick=()=>choose(entries.findIndex(entry=>keyOf(entry)===key));
   row.onpointermove=()=>{const index=entries.findIndex(entry=>keyOf(entry)===key);if(index>=0&&index!==selected)select(index,{scroll:false});};
   list.append(row);rows.set(key,row);
  }
  row.dataset.kind=item.kind;
  const visual=row.querySelector('.find-visual'),src=item.kind==='workspace'?`assets/topdown/${roomAssets[item.id]}.png`:'';
  if(item.kind==='task'&&characterAssets[item.agent]){if(visual.dataset.character!==String(item.agent)){visual.innerHTML=window.SunlessTopdownCharacters?.portrait(item.agent)||'';visual.dataset.character=String(item.agent);}}
  if(src){
   let img=visual.querySelector('img');if(!img){visual.replaceChildren();img=document.createElement('img');img.alt='';img.draggable=false;img.decoding='async';img.loading='lazy';visual.append(img);}if(img.getAttribute('src')!==src)img.src=src;
  }else if(item.kind!=='task'){
   const glyph=item.kind==='destination'?({command:'≡',core:'◈',activity:'≋',village:'◇'})[item.id]:'↗';
   if(visual.textContent!==glyph)visual.textContent=glyph;
  }
  const title=row.querySelector('strong'),meta=row.querySelector('small'),state=row.querySelector('.find-state');
  if(title.textContent!==item.title)title.textContent=item.title;
  if(meta.textContent!==item.meta)meta.textContent=item.meta;
  if(state.textContent!==item.status)state.textContent=item.status;
  state.hidden=!item.status;state.dataset.category=item.category||'';
  return row;
 }
 function render(reason='state'){
  const query=normalize(input.value),terms=query.split(' ').filter(Boolean),previousKey=selectedKey,agents=ui.getAgents();
  const matches=value=>{const haystack=normalize(value);return terms.every(term=>haystack.includes(term));};
  const matchedWork=model.records(window.SunlessBridge?.lastState||{}).filter(r=>(!r.internalActivity||document.querySelector('#showInternalActivity')?.checked)&&matches([r.id,r.title,r.detail,r.resultDetail,r.outcome?.detail,model.resultText(r),...(r.artifacts||[]),r.kind,agents[r.agent]?.name,model.statusLabel(r,r.kind)].filter(Boolean).join(' ')));
  let work=matchedWork.slice(0,10);
  // A new event may move a selected result below the recent-results limit.
  const retained=reason==='state'&&matchedWork.find(r=>keyOf(r)===previousKey);
  if(retained&&!work.some(r=>keyOf(r)===previousKey))work=[...work.slice(0,9),retained];
  work=work.map(r=>({...r,meta:r.kind==='goal'?'Goal':`Task · ${agents[r.agent]?.name||'Unassigned'}`,status:model.statusLabel(r,r.kind),category:model.category(r)}));
  const rooms=ui.getHubs().map((h,id)=>({kind:'workspace',id,title:h.name,meta:`Workspace · ${h.tag.toLocaleLowerCase()}`,status:''})).filter(r=>matches(r.title+' '+r.meta));
  const destinations=surfaceEntries.filter(r=>document.querySelector(navTargets[r.id]))
   .filter(r=>matches([r.title,...r.aliases].join(' ')));
  const exact=destinations.filter(r=>!query||[r.title,...r.aliases].some(label=>normalize(label)===query));
  entries=[...exact,...rooms,...work,...destinations.filter(r=>!exact.includes(r))];
  const keys=new Set(entries.map(keyOf));for(const [key,row] of rows)if(!keys.has(key)){row.remove();rows.delete(key);}
  list.querySelector('.find-empty')?.remove();
  entries.forEach((item,index)=>{const row=rowFor(item),position=list.children[index];if(position!==row)list.insertBefore(row,position||null);});
  if(!entries.length){const empty=document.createElement('p');empty.className='find-empty';empty.textContent='No matches. Try a destination, workspace, goal, or task.';list.append(empty);}
  const preserved=entries.findIndex(item=>keyOf(item)===previousKey);
  select(reason==='state'&&preserved>=0?preserved:reason==='query'?0:selected,{scroll:reason!=='state'});
  const summary=describeResults();dialog.querySelector('#quickResultSummary').textContent=summary;
  if(reason==='query'||reason==='open')announce(`${entries.length} ${entries.length===1?'result':'results'}${query?' for '+query:''}.`);
  else if(previousKey&&preserved<0)announce(`The selected result is no longer available. ${entries.length} ${entries.length===1?'result remains':'results remain'}.`);
 }
 input.addEventListener('input',()=>render('query'));
 input.addEventListener('paste',event=>{
  const text=event.clipboardData?.getData('text/plain');if(!text)return;
  // A text input otherwise strips line breaks without inserting spaces.
  event.preventDefault();input.setRangeText(text.replace(/\s+/gu,' '),input.selectionStart??input.value.length,input.selectionEnd??input.value.length,'end');render('query');
 });
 dialog.querySelector('#quickClose').onclick=close;
 dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
 function route(destination){
  const q=selector=>document.querySelector(selector);
  const activity=q('#activityPanel');
  const closeActivity=()=>{
   if(activity&&!activity.hidden)q('#closeActivity')?.click();
  };
  if(destination.kind==='destination'){
   if(destination.id==='activity'){
    // The legacy panel may still be present but occluded by Core or Command.
    // Start from its closed state so this route is a reveal, never a toggle off.
    if(!rendered(activity)){closeActivity();q('#viewActivity')?.click();}
    focusFirst([q('#closeActivity'),q('#viewActivity')]);
    return;
   }
   closeActivity();
   const nav=navTargets[destination.id];
   if(!nav)return;
   q(nav)?.click();
   const target={core:'#coreMount',command:'#workSearch',village:nav}[destination.id];
   focusFirst([q(target),q(nav),trigger]);
   return;
  }
  closeActivity();
  if(destination.kind==='workspace'){
   ui.enterWorkspace(destination.id);
   // enterWorkspace may focus before its event closes the previous surface.
   // Retry only while still in this workspace and never steal a new focus.
   const back=q('#backRealm');
   if(focusFirst([back]))return;
   focusFirst([q('#viewRealm'),trigger]);
   const fallback=document.activeElement;
   let frames=0;
   const focusAfterReveal=()=>{
    if(dialog.open||ui.getWorkspace()!==destination.id||!['workspace','village'].includes(currentSurface())||
       (document.activeElement!==fallback&&document.activeElement!==document.body))return;
    if(!focusFirst([back])&&++frames<6)requestAnimationFrame(focusAfterReveal);
   };
   requestAnimationFrame(focusAfterReveal);
  }else{
   window.SunlessCommand?.open(destination.kind,destination.id);
   focusFirst([q('#workDetail'),q('#workSearch'),q('#viewCommand')]);
  }
 }
 dialog.addEventListener('close',()=>{
  if(dialog.open)return;
  clearTimeout(announcementTimer);clearExpandedState();
  const destination=pendingNavigation;pendingNavigation=null;
  if(destination)route(destination);else restoreFocus();
  returnFocus=null;returnLocation=null;
 });
 dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();}});
 document.addEventListener('keydown',e=>{
  if(e.isComposing)return;
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();e.stopImmediatePropagation();open();return;}
  if(!dialog.open)return;
  if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close();return;}
  if((e.key==='ArrowDown'||e.key==='ArrowUp')&&e.target===input){e.preventDefault();e.stopImmediatePropagation();if(entries.length)select((selected+(e.key==='ArrowDown'?1:-1)+entries.length)%entries.length);}
  if(e.key==='Enter'&&e.target===input){e.preventDefault();e.stopImmediatePropagation();choose(selected);}
 },true);
 window.addEventListener('sunless:state',()=>{if(dialog.open)render('state');});
 // Legacy event sources may deliver agent-state notifications without sunless:state.
 window.addEventListener('sunless:agent-states',()=>{if(dialog.open)render('state');});
 window.SunlessQuickFind=Object.freeze({open,close});
})();
