/* Goal management and work inspection. Sunless runtime and trusted hooks provide actual task events. */
(() => {
 'use strict';
 const $=s=>document.querySelector(s), ui=window.SunlessUI, model=window.SunlessWork;
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const date=value=>Number.isFinite(Date.parse(value))?new Date(value).toLocaleString([],{dateStyle:'medium',timeStyle:'short'}):'Not recorded';
 const trailDate=value=>new Date(value).toLocaleString([],{dateStyle:'medium',timeStyle:'medium'});
 const labels={all:'All',active:'Active',attention:'Needs attention',queued:'Queued',finished:'Finished'};
 const attentionLabels={all:'All reasons',blocked:'Blocked',failed:'Failed',unconfirmed:'Status unconfirmed'};
 const localShadows=new Map(ui.getAgents().slice(0,6).flatMap((agent,slot)=>{
  const name=typeof agent?.name==='string'?agent.name.trim():'';
  return name?[[String(slot),name]]:[];
 }));
 let state=window.SunlessBridge.lastState||{tasks:[],requests:[],missions:[],events:[]};
 let selected=null,bucket='all',kind='all',query='',shadow='',attentionReason='all',limit=40,editing=false,notice='',pending=null,includeInternal=false;
 const navigation=[],readingByRecord=new Map();let detailStamp='',spireReturnTarget=null,activityBack=null;
 const assignmentTrails=new WeakMap(),goalBreakdownViews=new Map();let lastTrailConnection='';
 const assignmentPinCandidates=new WeakMap();
 let shadowScope=null,lastGeneralReading=null,resumeGeneralReading=null,lastScopeConnection='';
 function configuredShadowName(slot){
  const current=ui.getAgents()?.[slot]?.name;
  const name=localShadows.get(String(slot));
  return typeof current==='string'&&name===current.trim()?name:null;
 }
 function scopeConnection(now=Date.now()){
  if(shadowScope&&configuredShadowName(shadowScope.slot)!==shadowScope.name)return 'unavailable';
  if(shadowScope?.pinToken)return pinnedReview(shadowScope.pinToken,now)?.connection||'unavailable';
  return window.SunlessCoreEvents?.connectionFromHealth?.(window.SunlessBridge.health,now)||'unavailable';
 }
 function pinnedReview(token,now){return window.SunlessCoreEvents?.resolvePinnedAssignmentForReview?.(window,token,now);}
 function spireReturnMatches(){return spireReturnTarget&&selected?.kind===spireReturnTarget.kind&&selected.id===spireReturnTarget.id;}
 function clearSpireReturnUnlessSelected(){
  if(spireReturnTarget&&!spireReturnMatches())spireReturnTarget=null;
 }
 const center=document.createElement('section');center.id='commandCenter';center.className='command-moonlit';center.hidden=true;center.setAttribute('aria-label','Command dashboard');
 center.innerHTML=`<div class="command-heading"><h1>Command</h1><button id="commandNew" class="primary">Message Sunless</button></div>
 <div id="workShadowScope" hidden><button id="workBackToCore" class="work-back" type="button">‹ Back to Core</button><div><h2 id="workShadowScopeTitle" tabindex="-1" aria-describedby="workShadowScopeNote"></h2><p id="workShadowScopeNote" role="status"></p></div></div>
 <details id="connectionDetails"><summary><span id="connectionSummary">Preview</span></summary><div id="connectionBody"></div></details>
 <div class="command-tools"><label class="command-search" for="workSearch">Search work<input id="workSearch" type="search" autocomplete="off" placeholder="Find work…"></label><label for="workKind">Show<select id="workKind"><option value="all">All work</option><option value="goal">Goals</option><option value="task">Tasks</option></select></label><label for="workShadow">Local shadow<select id="workShadow"><option value="">All</option>${Array.from(localShadows,([slot,name])=>`<option value="${slot}">${esc(name)}</option>`).join('')}</select></label></div>
 <label class="internal-activity-option"><input id="showInternalActivity" type="checkbox">Include internal activity <span id="internalActivityCount"></span></label>
 <nav id="workFilters" aria-label="Work status">${Object.entries(labels).map(([key,label])=>`<button data-bucket="${key}" aria-pressed="${key==='all'}">${label} <span></span></button>`).join('')}</nav>
 <div id="workTriage" hidden><div id="workAttentionReasons" role="group" aria-label="Attention reason">${Object.entries(attentionLabels).map(([key,label])=>`<button id="workReason-${key}" type="button" data-reason="${key}" aria-controls="workList" aria-pressed="${key==='all'}">${label} <span></span></button>`).join('')}</div><p id="workTriageHint"></p></div>
 <p id="commandNotice" role="status" aria-live="polite"></p><div class="command-columns"><section aria-label="Work list"><p id="workCount" class="muted" aria-live="polite"></p><p id="workLedgerStatus" class="work-ledger-status" role="status" aria-live="polite" hidden></p><div id="workList"></div><button id="moreWork" hidden>Show more</button></section><section id="workDetail" aria-label="Selected work" tabindex="-1"></section></div>`;
 $('#app').append(center);
 const motionPreference=window.matchMedia?.('(prefers-reduced-motion: reduce)');
 let navigationMotion=null;
 function stopNavigationMotion(){
  navigationMotion?.cancel();
  navigationMotion=null;
 }
 function playNavigationMotion(target,id){
  if(motionPreference?.matches||!target?.animate)return;
  stopNavigationMotion();
  const theme=window.getComputedStyle(center);
  const duration=theme.getPropertyValue('--core-motion-duration-normal').trim();
  const timing=Number.parseFloat(duration);
  if(timing===0)return;
  const motion=target.animate([{transform:'translateY(-7px)',opacity:.86},{transform:'translateY(0)',opacity:1}],{
   duration:Number.isFinite(timing)?timing*(duration.endsWith('ms')?1:1000):220,
   easing:theme.getPropertyValue('--core-motion-ease-out').trim()||'cubic-bezier(.22,1,.36,1)',
  });
  motion.id=id;
  navigationMotion=motion;
  motion.onfinish=()=>{if(navigationMotion===motion)navigationMotion=null;};
 }
 motionPreference?.addEventListener?.('change',()=>{if(motionPreference.matches)stopNavigationMotion();});
 const showCommandMotion=()=>playNavigationMotion(center.querySelector('.command-heading'),'sunless-command-enter');
 const showInspectorMotion=()=>playNavigationMotion($('#workDetail'),'sunless-command-inspect');
 const filterStrip=$('#workFilters');
 filterStrip.addEventListener('focusin',event=>{
  const button=event.target.closest('button');if(!button||filterStrip.scrollWidth<=filterStrip.clientWidth)return;
  const target=button.getBoundingClientRect(),bounds=filterStrip.getBoundingClientRect();
  if(target.left<bounds.left+4)filterStrip.scrollLeft+=target.left-bounds.left-4;
  else if(target.right>bounds.right-4)filterStrip.scrollLeft+=target.right-bounds.right+4;
 });
 const healthButton=document.createElement('button');healthButton.id='connectionButton';healthButton.textContent='Connection';healthButton.setAttribute('aria-label','Inspect connection');$('.status').append(healthButton);
 healthButton.onclick=()=>{open();$('#connectionDetails').open=true;$('#connectionDetails summary').focus();};
 // View-only checkpoints never alter work records or execution state.
 const recordKey=value=>value?`${value.kind}:${value.id}`:'';
 function contextKey(el){
  if(!el||!center.contains(el))return null;
  if(el.dataset.readKey)return `detail:${el.dataset.readKey}`;
  if(el.dataset.record)return `row:${el.dataset.record}`;
  if(el.id)return `id:${el.id}`;
  return null;
 }
 function contextNode(key){return key?[...center.querySelectorAll('[data-read-key],[data-record],[id]')].find(el=>contextKey(el)===key):null;}
 function captureReading(){
  const top=center.getBoundingClientRect().top,bottom=center.getBoundingClientRect().bottom,detail=$('#workDetail');
  const scope=document.activeElement?.closest('#workList')?$('#workList'):detail;
  const anchor=[...scope.querySelectorAll('[data-read-key],[data-record]')].find(el=>{const box=el.getBoundingClientRect();return box.height&&box.bottom>top+8&&box.top<bottom;});
  return {scroll:center.scrollTop,anchor:contextKey(anchor),offset:anchor?anchor.getBoundingClientRect().top-top:0,focus:contextKey(document.activeElement),historyOpen:!!detail.querySelector('.goal-history')?.open,expanded:[...detail.querySelectorAll('[data-disclosure][aria-expanded="true"]')].map(button=>button.id)};
 }
 function restoreReading(reading){
  if(!reading)return;
  const history=$('#workDetail .goal-history');if(history)history.open=reading.historyOpen;
  for(const button of $('#workDetail').querySelectorAll('[data-disclosure]')){const expanded=button.id==='assignmentTrailToggle'?!!assignmentTrails.get(selected)?.expanded:button.id==='goalAssignmentBreakdownToggle'?!!goalBreakdownViews.get(selected?.id)?.expanded:(reading.expanded||[]).includes(button.id);button.setAttribute('aria-expanded',String(expanded));document.getElementById(button.getAttribute('aria-controls')).hidden=!expanded;}
  center.scrollTop=reading.scroll;
  const anchor=contextNode(reading.anchor);if(anchor)center.scrollTop+=anchor.getBoundingClientRect().top-center.getBoundingClientRect().top-reading.offset;
  const focused=contextNode(reading.focus);if(focused)focused.focus({preventScroll:true});
 }
 function rememberReading(){
  const key=recordKey(selected);if(!key||$('#workDetail').dataset.viewRecord!==key||editing)return;
  readingByRecord.delete(key);readingByRecord.set(key,captureReading());if(readingByRecord.size>30)readingByRecord.delete(readingByRecord.keys().next().value);
 }
 function markDetail(target){
  for(const selector of ['h2','h3','.work-description','.work-facts','.work-warning','.panel-note'])target.querySelectorAll(selector).forEach((el,i)=>el.dataset.readKey=`section:${selector}:${i}`);
  target.querySelectorAll('[data-output]').forEach(el=>el.dataset.readKey=`output:${el.dataset.output}`);
  target.querySelectorAll('[data-linked]').forEach(el=>el.dataset.readKey=`linked:${el.dataset.linked}`);
  target.querySelectorAll('[data-parent]').forEach(el=>el.dataset.readKey=`parent:${el.dataset.parent}`);
  target.querySelectorAll('[data-disclosure]').forEach(button=>button.dataset.readKey=`disclosure:${button.id}`);
  const summary=target.querySelector('.goal-history summary');if(summary)summary.dataset.readKey='history-summary';
 }
 function refreshWork(){
  if(center.hidden)return;
  const reading=captureReading();
  if(renderList()===true)return; // Revoked detail must keep its safe focus, not restore the old target.
  if(renderDetail()===true)return;
  restoreReading(reading);
  if(reading.focus?.startsWith('detail:breakdown-row:')&&!contextNode(reading.focus)){
   ($('#goalAssignmentBreakdownBody [aria-pressed=true]')||$('#goalAssignmentBreakdownToggle'))?.focus({preventScroll:true});
  }
  if(bucket==='attention'&&reading.focus?.startsWith('row:')&&!contextNode(reading.focus)){
   $('#workReason-'+attentionReason)?.focus({preventScroll:true});
  }
 }
 function focusDetail(){
  const target=$('#workDetail');target.focus({preventScroll:true});
  const box=target.getBoundingClientRect(),viewport=center.getBoundingClientRect();
  if(innerWidth<=800||box.top<viewport.top+16||box.top>viewport.bottom-80)center.scrollTop+=box.top-viewport.top-16;
 }
 function syncFilterFields(){
  $('#workSearch').value=query;$('#workKind').value=kind;$('#workShadow').value=shadow;
 }
 function drill(type,id,assignmentReview=null){
  if(shadowScope)return;
  if(selected?.kind===type&&selected.id===id)return;
  stopNavigationMotion();
  navigation.push({selected,bucket,kind,query,shadow,attentionReason,limit,includeInternal,reading:captureReading(),assignmentReview});if(navigation.length>20)navigation.shift();
  rememberReading();selected={kind:type,id};editing=false;setNotice('');clearSpireReturnUnlessSelected();renderList();renderDetail();focusDetail();showInspectorMotion();
 }
 function goBack(){
  const checkpoint=navigation.pop();if(!checkpoint)return;
  // Back restores the exact reading position instead of moving it again.
  stopNavigationMotion();
  rememberReading();selected=checkpoint.selected;bucket=checkpoint.bucket;kind=checkpoint.kind;query=checkpoint.query;shadow=checkpoint.shadow;attentionReason=checkpoint.attentionReason;limit=checkpoint.limit;includeInternal=checkpoint.includeInternal;$('#showInternalActivity').checked=includeInternal;editing=false;
  syncFilterFields();
  if(checkpoint.fromCoreAttention)spireReturnTarget=checkpoint.spireReturnTarget;
  setNotice('');renderList();renderDetail();
  if(checkpoint.viewReading)restoreGeneralReading(checkpoint.viewReading);
  else restoreReading(checkpoint.reading);
  if(checkpoint.assignmentReview&&!contextNode(checkpoint.reading?.focus)){
   ($('#goalAssignmentBreakdownBody [aria-pressed=true]')||$('#goalAssignmentBreakdownToggle'))?.focus({preventScroll:true});
  }
  if(checkpoint.fromCoreAttention&&!contextNode(checkpoint.reading?.focus)){
   const row=[...$('#workList').querySelectorAll('[data-record]')].find(item=>item.dataset.record===recordKey(selected));
   (row||$('#workSearch')).focus({preventScroll:true});
  }
 }
 function goBackToActivity(){
  if(!activityBack||pending||editing||document.querySelector('dialog[open]'))return;
  const restore=activityBack;hide();
  if(!restore())$('#viewActivity')?.focus({preventScroll:true});
 }
 const backMarkup=()=>navigation.length
  ?'<button id="workBack" type="button" class="work-back" aria-label="Back to previous work">‹ Back</button>'
  :activityBack?'<button id="workBackToActivity" type="button" class="work-back" aria-label="Back to Activity"'+(pending?' disabled':'')+'>‹ Back to Activity</button>':'';
 function bindBack(){
  $('#workBack')?.addEventListener('click',goBack);
  $('#workBackToActivity')?.addEventListener('click',goBackToActivity);
 }
 function open(type,id,options){
  const wasHidden=center.hidden,hasRecord=!!(type&&id);
  endShadowScope();
  const reading=resumeGeneralReading;resumeGeneralReading=null;
  const changesRecord=hasRecord&&(selected?.kind!==type||selected.id!==id);
  if(wasHidden||changesRecord)stopNavigationMotion();
  ui.closePanel();center.hidden=false;document.body.classList.add('command-open');
  $('#viewCommand').setAttribute('aria-current','page');$('#viewRealm').removeAttribute('aria-current');
  activityBack=hasRecord&&typeof options?.activityBack==='function'?options.activityBack:null;
  if(options?.fromSpireReceipt&&type&&id)spireReturnTarget={kind:type,id};
  else spireReturnTarget=null;
  if(type&&id){rememberReading();navigation.length=0;selected={kind:type,id};bucket='all';kind='all';query='';shadow='';attentionReason='all';limit=40;editing=false;syncFilterFields();}
  renderList();renderDetail();renderHealth();
  if(hasRecord){
   focusDetail();
   if(wasHidden||changesRecord)showInspectorMotion();
  }else{
   if(reading)restoreGeneralReading(reading);
   if(!reading||!contextNode(reading.position?.focus))$('#workSearch').focus({preventScroll:!!reading});
   if(wasHidden)showCommandMotion();
  }
 }
 function generalReading(){
  return {position:captureReading(),filterScroll:filterStrip.scrollLeft,listScroll:$('#workList').scrollTop,connectionOpen:$('#connectionDetails').open};
 }
 function restoreGeneralReading(reading){
  $('#connectionDetails').open=reading.connectionOpen;
  filterStrip.scrollLeft=reading.filterScroll;$('#workList').scrollTop=reading.listScroll;
  restoreReading(reading.position);
 }
 function openLocalShadowWork(slot,returnFocus){
  return openShadowScope(slot,returnFocus);
 }
 function openPinnedAssignment(token,returnFocus){
  const pin=pinnedReview(token);
  return !!pin&&openShadowScope(pin.slot,returnFocus,token);
 }
 function openShadowScope(slot,returnFocus,pinToken){
  const bridge=window.SunlessBridge,connection=scopeConnection();
  if(!Number.isInteger(slot)||slot<0||slot>5||typeof returnFocus!=='function'||
     editing||pending||shadowScope||document.querySelector('dialog[open]')||
     (connection!=='recent'&&connection!=='saved')||!Array.isArray(bridge.lastState?.tasks)||
     typeof window.SunlessCoreDelegationReceipts?.localShadowSlotForTask!=='function')return false;
  const name=configuredShadowName(slot);
  if(!name)return false;
  const pin=pinToken&&pinnedReview(pinToken);
  if(pinToken&&pin?.slot!==slot)return false;
  const wasHidden=center.hidden;
  if(!wasHidden)rememberReading();
  shadowScope={slot,name,returnFocus,pinToken,checkpoint:{
   selected,bucket,kind,query,shadow,attentionReason,limit,includeInternal,notice,spireReturnTarget,
   navigation:[...navigation],records:new Map(readingByRecord),
   reading:wasHidden?(resumeGeneralReading||lastGeneralReading):generalReading(),
  }};
  resumeGeneralReading=null;
  activityBack=null;spireReturnTarget=null;navigation.length=0;
  selected=pin?{kind:'task',id:pin.taskId}:null;bucket='all';kind='task';query='';shadow=String(slot);attentionReason='all';limit=40;includeInternal=false;
  syncFilterFields();$('#showInternalActivity').checked=false;
  setNotice('');stopNavigationMotion();
  center.dataset.shadowScope='1';$('#workShadowScope').hidden=false;
  $('#workShadowScopeTitle').textContent=`${pin?'Pinned assignment':'Assigned work'} · ${name}`;
  if(pin){center.dataset.pinnedScope='1';$('#workList').replaceChildren();}
  $('#connectionDetails').open=false;
  ui.closePanel();center.hidden=false;document.body.classList.add('command-open');
  $('#viewCommand').setAttribute('aria-current','page');$('#viewRealm').removeAttribute('aria-current');
  renderList();renderDetail();renderHealth();center.scrollTop=0;filterStrip.scrollLeft=0;$('#workList').scrollTop=0;
  $('#workShadowScopeTitle').focus({preventScroll:true});
  if(wasHidden)showCommandMotion();
  return true;
 }
 function endShadowScope(){
  if(!shadowScope)return;
  const {checkpoint}=shadowScope;
  shadowScope=null;
  ({selected,bucket,kind,query,shadow,attentionReason,limit,includeInternal,spireReturnTarget}=checkpoint);
  navigation.splice(0,navigation.length,...checkpoint.navigation);
  readingByRecord.clear();
  checkpoint.records.forEach((value,key)=>readingByRecord.set(key,value));
  resumeGeneralReading=checkpoint.reading;
  syncFilterFields();$('#showInternalActivity').checked=includeInternal;
  setNotice(checkpoint.notice);detailStamp='';
  delete center.dataset.shadowScope;delete center.dataset.pinnedScope;$('#workShadowScope').hidden=true;
 }
 function backToShadowCore(){
  if(!shadowScope||center.hidden||document.querySelector('dialog[open]'))return;
  const back=shadowScope.returnFocus;
  hide();
  if(back()!==true)$('#viewCommand')?.focus({preventScroll:true});
 }
 function openAttentionView(){
  if(editing||pending||document.querySelector('dialog[open]'))return false;
  const core=window.SunlessCoreEvents,now=Date.now(),h=window.SunlessBridge.health;
  if(core?.connectionFromHealth?.(h,now)!=='recent'||typeof core?.attentionCount!=='function'||core.attentionCount(state,model,now)<=0)return false;
  endShadowScope();
  const savedReading=resumeGeneralReading||(center.hidden?lastGeneralReading:null);resumeGeneralReading=null;
  const wasHidden=center.hidden;
  stopNavigationMotion();
  const viewReading=savedReading||(wasHidden?null:generalReading());
  const existingCheckpoint=navigation.findIndex(checkpoint=>checkpoint.fromCoreAttention);
  if(!wasHidden)rememberReading();
  if(existingCheckpoint>=0){
   navigation.length=existingCheckpoint+1;
  }else{
   navigation.push({fromCoreAttention:true,selected,bucket,kind,query,shadow,attentionReason,limit,includeInternal,spireReturnTarget,reading:viewReading?.position,viewReading});
   if(navigation.length>20)navigation.shift();
  }
  spireReturnTarget=null;activityBack=null;
  ui.closePanel();center.hidden=false;document.body.classList.add('command-open');
  $('#viewCommand').setAttribute('aria-current','page');$('#viewRealm').removeAttribute('aria-current');
  selected=null;bucket='attention';kind='all';query='';shadow='';attentionReason='all';limit=40;includeInternal=false;editing=false;
  syncFilterFields();$('#showInternalActivity').checked=false;
  setNotice('');
  renderList(now);renderDetail(now);renderHealth();
  const attnBtn=filterStrip.querySelector('[data-bucket="attention"]');
  if(attnBtn)attnBtn.focus({preventScroll:true});
  else $('#workSearch').focus();
  if(wasHidden)showCommandMotion();
  return true;
 }
 function hide(){
  stopNavigationMotion();
  if(shadowScope)endShadowScope();
  else if(!center.hidden){lastGeneralReading=generalReading();rememberReading();}
  activityBack=null;center.hidden=true;document.body.classList.remove('command-open');$('#viewCommand').removeAttribute('aria-current');$('#viewRealm').setAttribute('aria-current','page');}
 window.SunlessCommand=Object.freeze({open,hide,openAttentionView,openLocalShadowWork,openPinnedAssignment});
 $('#workBackToCore').onclick=backToShadowCore;
 window.addEventListener('sunless:workspace',hide);
 $('#commandNew').onclick=()=>{if(shadowScope)return;hide();ui.openCouncil();$('#missionGoal').focus();};
 $('#workSearch').oninput=e=>{query=e.target.value;limit=40;renderList();};
 $('#workKind').onchange=e=>{if(shadowScope){syncFilterFields();return;}kind=e.target.value;limit=40;renderList();};
 $('#workShadow').onchange=e=>{if(shadowScope){syncFilterFields();return;}shadow=localShadows.has(e.target.value)?e.target.value:'';limit=40;renderList();};
 $('#workFilters').onclick=e=>{const b=e.target.closest('[data-bucket]');if(!b)return;bucket=b.dataset.bucket;limit=40;renderList();renderDetail();};
 $('#workAttentionReasons').onclick=e=>{
  const button=e.target.closest('button[data-reason]');
  if(bucket!=='attention'||!button||!Object.hasOwn(attentionLabels,button.dataset.reason))return;
  attentionReason=button.dataset.reason;limit=40;renderList();renderDetail();
 };
 $('#showInternalActivity').onchange=e=>{if(shadowScope){e.target.checked=false;return;}includeInternal=e.target.checked;limit=40;renderList();};
 $('#moreWork').onclick=()=>{limit+=40;renderList();};
 document.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||e.defaultPrevented||document.querySelector('dialog[open]')||center.hidden||!$('#panel').hidden)return;
  if(shadowScope){e.preventDefault();backToShadowCore();return;}
  if(e.target.closest('input,textarea,select'))return;
  if(activityBack&&!editing&&!pending){
   if(e.defaultPrevented||document.querySelector('dialog[open]'))return;
   e.preventDefault();
   if(navigation.length)goBack();else goBackToActivity();
   return;
  }
  if(spireReturnMatches()&&!navigation.length&&!editing){
   spireReturnTarget=null;hide();
   if(typeof ui.focusSpireComposer==='function')ui.focusSpireComposer();
   else{ui.openCouncil();$('#missionGoal')?.focus({preventScroll:true});}
   return;
  }
  hide();$('#viewCommand').focus();
 });
 function commandLedger(){
  // The latest accepted bridge snapshot is authoritative even before Command's
  // state listener fires. Never use an old row or earlier listener payload.
  return shadowScope?(window.SunlessBridge.lastState||{}):state;
 }
 function matchesLocalShadow(record,slot,ledger=commandLedger()){
  // Only the shared exact, bounded local child/parent proof can assign an owner.
  return record.kind==='task'&&record.source==='sunless-runtime'&&
   window.SunlessCoreDelegationReceipts?.localShadowSlotForTask?.(ledger,record.id)===slot;
 }
 function renderList(now=Date.now()){
  if(center.hidden)return;
  if(shadowScope?.pinToken){
   const connection=scopeConnection(now),scopeNote=$('#workShadowScopeNote');
   const text=connection==='saved'?'Saved assignment · Read-only. Work status is not live.':connection==='recent'?
    'Recorded assignment · Read-only. Work status is not live.':'Pinned assignment unavailable. No replacement has been opened.';
   if(scopeNote.textContent!==text)scopeNote.textContent=text;
   lastScopeConnection=connection;
   return;
  }
  const ledger=commandLedger(),allItems=model.records(ledger),internalCount=allItems.filter(r=>r.internalActivity).length;
  let revoked=false,recoverFocus=false;
  const ownerName=localShadows.get(shadow),ownerSlot=ownerName?Number(shadow):null;
  const connection=shadowScope?scopeConnection(now):null;
  const items=connection==='unavailable'?[]:allItems.filter(r=>(includeInternal||!r.internalActivity)&&(ownerSlot===null||matchesLocalShadow(r,ownerSlot,ledger)));
  if(shadowScope){
   const scopeNote=$('#workShadowScopeNote');
   const text=connection==='saved'?'Saved assignments · Read-only. Work status is not live.':
    connection==='unavailable'?'Recorded assignments unavailable. Reconnect to review this shadow’s work.':
    'Read-only assignments verified by local Sunless delegation records.';
   if(scopeNote.textContent!==text)scopeNote.textContent=text;
   if(selected&&!items.some(item=>item.kind===selected.kind&&item.id===selected.id)){
    revoked=true;
    recoverFocus=!!document.activeElement?.closest('#workDetail,#workList');
    selected=null;
   }
  }
  const scope=model.filter(items,{kind,query},now);
  const filtered=model.filter(scope,{bucket,reason:attentionReason},now),focused=document.activeElement?.dataset.record;
  $('#internalActivityCount').textContent=internalCount?`(${internalCount})`:'';
  const counts={all:scope.length,active:0,attention:0,queued:0,finished:0};
  const reasons={all:0,blocked:0,failed:0,unconfirmed:0};
  for(const item of scope){
   const group=model.category(item,now);
   counts[group]++;
   if(group==='attention'){reasons.all++;reasons[model.attentionReason(item,now)]++;}
  }
  $('#workFilters').querySelectorAll('button').forEach(b=>{
   b.setAttribute('aria-pressed',String(b.dataset.bucket===bucket));
   const count=String(counts[b.dataset.bucket]);
   if(b.firstElementChild.textContent!==count)b.firstElementChild.textContent=count;
  });
  const triageConnection=bucket==='attention'?(connection||scopeConnection(now)):null;
  const statusConnection=triageConnection||connection;
  if(statusConnection)lastScopeConnection=statusConnection;
  $('#workTriage').hidden=bucket!=='attention';
  if(bucket==='attention'){
   $('#workAttentionReasons').querySelectorAll('button').forEach(b=>{
    b.setAttribute('aria-pressed',String(b.dataset.reason===attentionReason));
    const count=String(reasons[b.dataset.reason]);
    if(b.firstElementChild.textContent!==count)b.firstElementChild.textContent=count;
   });
   const hint=triageConnection==='saved'?'Saved ledger reasons are recorded, not live. An unconfirmed status does not mean work stopped.':
    triageConnection==='unavailable'?'No current ledger connection. A disconnected bridge is not a reason for an item to need attention.':
    'Status unconfirmed means the latest update is missing or stale. It does not mean work stopped.';
   if($('#workTriageHint').textContent!==hint)$('#workTriageHint').textContent=hint;
  }
  const workCount=`${filtered.length} ${statusConnection==='saved'&&bucket==='attention'?'recorded ':''}${filtered.length===1?'item':'items'}`;
  if($('#workCount').textContent!==workCount)$('#workCount').textContent=workCount;
  const bridgeHealth=window.SunlessBridge.health,ledgerStale=statusConnection==='saved'||bridgeHealth?.disconnected||bridgeHealth?.ledgerStatus==='error';
  const ledgerStatus=$('#workLedgerStatus');
  if(ledgerStale&&!shadowScope){ledgerStatus.hidden=false;ledgerStatus.textContent='Saved ledger snapshot. List status is not live until connection is restored.';}
  else{ledgerStatus.hidden=true;ledgerStatus.textContent='';}
  const empty=connection==='unavailable'?'No verified local assignments available.':
   bucket==='attention'&&triageConnection==='unavailable'&&!items.length?'No recorded work is available.':
   bucket==='attention'&&attentionReason!=='all'?`No matching ${ledgerStale?'saved ':''}work for this attention reason.`:
   bucket==='attention'?'No matching work needs attention.':ownerName
   ? kind==='goal'?'Local shadow ownership applies to tasks. Show tasks or clear the local shadow filter.'
    : `No matching ${ledgerStale?'saved':'recorded'} work for ${ownerName}.`
   : query?'No matching work.':bucket==='queued'?'No queued goals.':ledgerStale?'No matching saved work in the last ledger snapshot.':'Nothing here yet—idle until you send a goal.';
  const agentNames=ui.getAgents();
  $('#workList').innerHTML=filtered.slice(0,limit).map(r=>`<button class="work-row" data-record="${esc(r.kind+':'+r.id)}" data-kind="${r.kind}" data-id="${esc(r.id)}" aria-pressed="${selected?.kind===r.kind&&selected.id===r.id}"><span class="work-row-top"><span>${r.kind==='goal'?(r.intake==='local-control'?'Goal · local control':'Goal'):esc(ownerName?`${ownerName} · local shadow`:(agentNames[r.agent]?.name||'Task')+(r.depth>=2?' · helper':''))}</span><span class="work-status" data-category="${model.category(r,now)}">${esc(reviewStatus(r,now,statusConnection))}</span></span><strong>${esc(r.title)}</strong><small>${esc(date(r.updatedAt||r.createdAt))}${model.resultCaptures(r).length?' · Result available':''}</small></button>`).join('')||`<p class="work-empty">${esc(empty)}</p>`;
  $('#moreWork').hidden=filtered.length<=limit;
  $('#workList').querySelectorAll('[data-record]').forEach(b=>{
   b.onclick=()=>{
    if(center.hidden||!center.contains(b))return;
    const picked=filtered.find(record=>record.id===b.dataset.id&&record.kind===b.dataset.kind);
    if(!picked || (shadowScope&&scopeConnection()==='unavailable') ||
       (ownerSlot!==null&&!matchesLocalShadow(picked,ownerSlot))){
     refreshWork();if(ownerSlot!==null)$(shadowScope?'#workShadowScopeTitle':'#workShadow').focus();return;
    }
    const changed=recordKey(selected)!==b.dataset.record;
    // Cancel any previous visual offset before reading or positioning the panel.
    stopNavigationMotion();rememberReading();
    while(navigation.length&&!navigation[navigation.length-1].fromCoreAttention)navigation.pop();
    selected={kind:b.dataset.kind,id:b.dataset.id};editing=false;setNotice('');clearSpireReturnUnlessSelected();
    renderList();renderDetail();focusDetail();
    if(changed)showInspectorMotion();
   };
   if(focused===b.dataset.record)b.focus({preventScroll:true});
  });
  if(revoked)renderDetail(now);
  if(recoverFocus)$('#workShadowScopeTitle').focus();
  return recoverFocus;
 }
 function current(){
  if(!selected)return null;
  const ledger=commandLedger();
  const record=model.records(ledger).find(r=>r.id===selected.id&&r.kind===selected.kind);
  if(shadowScope?.pinToken)return record&&scopeConnection()!=='unavailable'&&pinnedReview(shadowScope.pinToken)?.taskId===record.id?record:null;
  return !shadowScope||(record&&scopeConnection()!=='unavailable'&&matchesLocalShadow(record,shadowScope.slot,ledger))?record:null;
 }
 function reviewStatus(r,now,connection=shadowScope||bucket==='attention'?scopeConnection(now):null){
  return (connection==='saved'||shadowScope?.pinToken?'Recorded: ':'')+model.statusLabel(r,r.kind,now);
 }
 function outputs(paths){
  return [...new Set(paths||[])].map(path=>{
   const label=esc(path.split('/').pop());
   return shadowScope?`<p class="muted work-reference-label">${label}</p>`:`<button class="artifact-link" data-output="${esc(path)}">${label}</button>`;
  }).join('');
 }
 function resultMarkup(text){
  const markup=window.SunlessMarkdown.render(text);
  if(!shadowScope)return markup;
  // Preserve formatting and link labels without navigation targets.
  const preview=document.createElement('template');
  preview.innerHTML=markup;
  for(const link of preview.content.querySelectorAll('a'))link.replaceWith(...link.childNodes);
  return preview.innerHTML;
 }
 function canFollowWorkReference(node){return !shadowScope&&!center.hidden&&$('#workDetail').contains(node);}
 function bindResultLinks(){
  $('#workDetail').querySelectorAll('.result-markdown a').forEach(link=>link.onclick=event=>{
   event.preventDefault();
   if(!canFollowWorkReference(link))return;
   const action=link.dataset.resultPath?{action:'openArtifact',path:link.dataset.resultPath}:link.dataset.resultUrl?{action:'openResultLink',url:link.dataset.resultUrl}:null;
   if(action&&!window.SunlessBridge.send(action))setNotice('Open the native app to follow this link.');
  });
 }
 function bindOutputs(){
  $('#workDetail').querySelectorAll('[data-output]').forEach(b=>b.onclick=()=>{
   if(!canFollowWorkReference(b))return;
   if(!window.SunlessBridge.send({action:'openArtifact',path:b.dataset.output}))setNotice('Open the native app to view this output.');
  });
 }
 function compactHeading(value){
  const text=String(value??'').replace(/\s+/g,' ').trim();
  if(text.length<=140)return text;
  return text.slice(0,137).replace(/\s+\S*$/,'')+'…';
 }
 function disclosure(id,label,body,className){
  return `<section class="work-disclosure ${className||''}"><button type="button" id="${id}Toggle" data-disclosure aria-expanded="false" aria-controls="${id}Body">${esc(label)}</button><div id="${id}Body" hidden>${body}</div></section>`;
 }
 function projectGoalAssignments(goalId,now=Date.now()){
  return window.SunlessGoalBreakdown?.project({state:window.SunlessBridge?.lastState,requestId:goalId,
   core:window.SunlessCoreEvents,health:window.SunlessBridge?.health,work:model,
   ownership:window.SunlessCoreDelegationReceipts},now);
 }
 function breakdownView(goalId){
  let view=goalBreakdownViews.get(goalId);
  if(!view){
   view={category:'all',expanded:false,rowKeys:new Map(),serial:0};
   goalBreakdownViews.set(goalId,view);
   if(goalBreakdownViews.size>30)goalBreakdownViews.delete(goalBreakdownViews.keys().next().value);
  }
  return view;
 }
 function breakdownRowKey(view,item){
  if(!view.rowKeys.has(item.witness)){
   view.rowKeys.set(item.witness,++view.serial);
   if(view.rowKeys.size>256)view.rowKeys.delete(view.rowKeys.keys().next().value);
  }
  return view.rowKeys.get(item.witness);
 }
 function assignmentBreakdownMarkup(brief,view){
  if(brief.availability==='unavailable')return '<p class="goal-breakdown-note">Assignment breakdown unavailable. The accepted goal, mission and direct assignments could not be verified from the current ledger.</p>';
  const labels=window.SunlessGoalBreakdown.LABELS;
  const provenance=brief.availability==='saved'?'Saved assignments · Not live progress':'Recorded assignments · Not live progress';
  const note=brief.limited?' Some links could not be verified; only exact matches are shown.':'';
  const counts=Object.fromEntries(Object.keys(labels).map(category=>[category,0]));
  counts.all=brief.assignments.length;
  for(const entry of brief.assignments)counts[entry.reason]++;
  const rows=brief.assignments.filter(entry=>view.category==='all'||entry.reason===view.category);
  const empty=!brief.assignments.length&&brief.limited?'No exact assignments could be confirmed.':
    !brief.assignments.length?'No direct assignments have been recorded for this accepted goal.':'No assignments in this category.';
  return '<p class="goal-breakdown-note">'+provenance+'.'+note+'</p>'+
   (brief.assignments.length?`<div class="goal-breakdown-filters" role="group" aria-label="Assignment categories">${Object.entries(labels).map(([category,label])=>
     category!=='cancelled'||counts.cancelled||view.category==='cancelled'
       ?`<button type="button" data-breakdown-category="${category}" data-read-key="breakdown-category:${category}" aria-pressed="${view.category===category}">${esc(label)} <span>${counts[category]}</span></button>`:'').join('')}</div>`:'')+
   (rows.length?`<div class="goal-breakdown-rows">${rows.map((entry,i)=>`<button type="button" class="linked-work" data-breakdown-row="${i}" data-read-key="breakdown-row:${breakdownRowKey(view,entry)}"><strong>${esc(entry.title)}</strong><small>${esc(localShadows.get(String(entry.slot))||'Local shadow')} · ${esc(labels[entry.reason])}</small></button>`).join('')}</div>`:`<p class="muted goal-breakdown-empty">${empty}</p>`);
 }
 function bindGoalBreakdown(target,goalId,brief,view){
  target.querySelectorAll('[data-breakdown-category]').forEach(button=>button.onclick=()=>{
   const category=button.dataset.breakdownCategory;
   if(center.hidden||selected?.kind!=='goal'||selected.id!==goalId||!target.contains(button)||
      !Object.hasOwn(window.SunlessGoalBreakdown.LABELS,category)||category===view.category)return;
   view.category=category;renderDetail();
  });
  const rows=brief.assignments.filter(entry=>view.category==='all'||entry.reason===view.category);
  target.querySelectorAll('[data-breakdown-row]').forEach(button=>button.onclick=()=>{
   if(center.hidden||selected?.kind!=='goal'||selected.id!==goalId||!target.contains(button)||
      document.querySelector('dialog[open]'))return;
   const displayed=rows[Number(button.dataset.breakdownRow)];
   const confirmed=projectGoalAssignments(goalId)?.assignments.find(item=>item.witness===displayed?.witness&&
    (view.category==='all'||item.reason===view.category));
   if(!confirmed){refreshWork();return;}
   drill('task',confirmed.taskId,{goalId,witness:confirmed.witness});
  });
 }
 function currentGoalAssignmentReview(){
  return navigation.at(-1)?.assignmentReview||null;
 }
 function matchingReviewedAssignment(review,brief){
  return brief?.assignments.find(item=>item.witness===review.witness&&item.taskId===selected?.id);
 }
 function renderGoalAssignmentReview(review,target,key,reading,now){
  const brief=projectGoalAssignments(review.goalId,now);
  const entry=matchingReviewedAssignment(review,brief);
  if(entry&&!assignmentTrails.has(selected)){
   const reader=window.SunlessCoreEvents?.createAssignmentTrail?.(window,entry.taskId,window.SunlessBridge?.lastState);
   assignmentTrails.set(selected,reader?{reader,expanded:false}:null);
  }
  const trail=entry&&assignmentTrails.get(selected)?.reader.read(now);
  const stamp=JSON.stringify(['goal-assignment-review',brief?.availability,entry,trail]);
  if(detailStamp===stamp&&target.dataset.viewRecord===key)return;
  const revokedFocus=!entry&&target.contains(document.activeElement);
  detailStamp=stamp;target.dataset.viewRecord=key;
  target.innerHTML=backMarkup()+(entry
   ?`<span class="eyebrow">ASSIGNMENT · READ-ONLY</span><h2 class="work-detail-title">${esc(entry.title)}</h2>
    <p class="work-status" data-category="${entry.reason==='blocked'||entry.reason==='failed'?'attention':'active'}">${esc(window.SunlessGoalBreakdown.LABELS[entry.reason])}</p>
    <p class="goal-breakdown-note">${brief.availability==='saved'?'From the saved ledger.':'From the local ledger.'} Recorded updates are not live progress.</p>
    ${trail?disclosure('assignmentTrail','View assignment trail',assignmentTrailMarkup(trail),'assignment-trail'):''}`
   :'<div class="work-empty"><h2>Assignment no longer verified</h2><p>Return to the goal to see the current recorded assignments.</p></div>');
  markDetail(target);bindDisclosures(target);bindBack();
  if(revokedFocus){$('#workBack')?.focus({preventScroll:true});return true;}
  restoreReading(reading);
 }
 function assignmentTrailMarkup(trail){
  const label=trail.status==='recorded'?'Recorded events · Not live progress':trail.status==='saved'?'Saved events · Not live progress':'Assignment trail unavailable';
  const text=trail.status==='unavailable'?'This assignment can no longer be confirmed from the current ledger.':
   !trail.events.length?'No verified assignment events are retained for this task. Older work may not have a trail.':
   trail.limited?'Only the latest 20 verified events are shown.':'';
  return `<p class="assignment-trail-note" data-trail-status="${trail.status}">${label}</p>${trail.events.length?`<ol class="assignment-trail-list">${trail.events.map(event=>`<li><strong>${esc(event.label)}</strong><time datetime="${esc(event.at)}">${esc(trailDate(event.at))}</time></li>`).join('')}</ol>`:''}${text?`<p class="muted assignment-trail-empty">${text}</p>`:''}`;
 }
 function selectedAssignmentTrail(now=Date.now()){
  const trail=assignmentTrails.get(selected)?.reader.read(now);
  return trail?.status==='recorded'&&shadowScope?.pinToken&&scopeConnection(now)==='saved'?{...trail,status:'saved'}:trail;
 }
 function bindDisclosures(target){
  target.querySelectorAll('[data-disclosure]').forEach(button=>button.onclick=()=>{
   if(center.hidden||!target.contains(button))return;
   if(shadowScope&&!current()){refreshWork();return;}
   const review=currentGoalAssignmentReview();
   if(review&&!matchingReviewedAssignment(review,projectGoalAssignments(review.goalId))){refreshWork();return;}
   const expanded=button.getAttribute('aria-expanded')!=='true';
   const content=document.getElementById(button.getAttribute('aria-controls'));
   if(button.id==='goalAssignmentBreakdownToggle'){
    const view=goalBreakdownViews.get(selected?.id);if(!view)return;
    view.expanded=expanded;
   }
   if(button.id==='assignmentTrailToggle'){
    const entry=assignmentTrails.get(selected);if(!entry)return;
    entry.expanded=expanded;
    if(expanded)content.innerHTML=assignmentTrailMarkup(selectedAssignmentTrail());
   }
   button.setAttribute('aria-expanded',String(expanded));content.hidden=!expanded;rememberReading();
  });
 }
 function renderDetail(now=Date.now()){
  if(center.hidden||editing)return;
  const r=current(),target=$('#workDetail'),key=shadowScope?.pinToken?'pinned-assignment':recordKey(selected),reading=target.dataset.viewRecord===key?captureReading():readingByRecord.get(key);
  lastTrailConnection=scopeConnection(now);
  const assignmentReview=currentGoalAssignmentReview();
  if(assignmentReview&&selected?.kind==='task')return renderGoalAssignmentReview(assignmentReview,target,key,reading,now);
  if(!r){
   assignmentTrails.get(selected)?.reader?.read(now);
   if(shadowScope?.pinToken){
    const returnFocus=target.contains(document.activeElement);
    if(detailStamp!=='pinned-unavailable')target.innerHTML='<div class="work-empty"><h2>Pinned assignment unavailable</h2><p>This shortcut no longer confirms an exact record.</p></div>';
    detailStamp='pinned-unavailable';delete target.dataset.viewRecord;
    if(returnFocus)$('#workBackToCore').focus({preventScroll:true});
    return;
   }
   detailStamp='';target.dataset.viewRecord=key;const h=window.SunlessBridge.health;const unknown=selected?`<div class="work-empty"><h2>Unknown goal</h2><p>${h?.disconnected||h?.ledgerStatus==='error'?'This ID is not in the last saved ledger snapshot. Reconnect to confirm whether it exists.':'This record is not present in the loaded ledger.'}</p></div>`:'<div class="work-empty"><h2>Select work</h2><p>Inspect progress, results, and outputs.</p></div>';target.innerHTML=backMarkup()+unknown;bindBack();return;
  }
  if(r.kind==='task'&&!assignmentTrails.has(selected)){
   const reader=window.SunlessCoreEvents?.createAssignmentTrail?.(window,r.id,commandLedger());
   assignmentTrails.set(selected,reader?{reader,expanded:false}:null);
  }
  const trail=selectedAssignmentTrail(now);
  if(r.kind==='task'&&!shadowScope?.pinToken&&!assignmentPinCandidates.has(selected)){
   assignmentPinCandidates.set(selected,window.SunlessCoreEvents?.createAssignmentPinCandidate?.(window,r.id,commandLedger())||null);
  }
  const pinCandidate=!shadowScope?.pinToken&&assignmentPinCandidates.get(selected);
  const pinStatus=pinCandidate?.status?.();
  const goalBreakdown=r.kind==='goal'&&(r.source==='sunless-runtime'||goalBreakdownViews.has(r.id))&&!shadowScope?projectGoalAssignments(r.id,now):null;
  const goalView=goalBreakdown&&breakdownView(r.id);
  const linked=r.kind==='goal'?model.linkedTasks(r,state):[];
  const actualProvider=r.resolvedProvider||(r.provider==='auto'?null:r.provider);
  const isGrok=actualProvider==='grok-build';
  const taskParent=!shadowScope&&r.kind==='task'?(state.tasks||[]).find(t=>t.id===r.parentTaskId):null;
  const taskChildren=!shadowScope&&r.kind==='task'?(state.tasks||[]).filter(t=>t.parentTaskId===r.id):[];
  const mission=r.kind==='task'&&!shadowScope?.pinToken?(state.missions||[]).find(m=>m.id===r.missionId):null;
  const parents=!shadowScope&&r.kind==='task'?(state.requests||[]).filter(g=>model.linkedTasks(g,state).some(t=>t.id===r.id)):[];
  const capturedPrompts=r.source==='dot-hook'?(r.promptCaptures||mission?.promptCaptures||[]):[];
  const capturedResults=model.resultCaptures(r),latestResult=capturedResults[capturedResults.length-1];
  const stale=model.stale(r,now),health=window.SunlessBridge.health,heading=compactHeading(r.title),shortened=heading!==r.title,showDescription=r.kind!=='goal'||r.detail!==r.outcome?.detail;
  const turnText=mission?model.displayPrompt(mission.goal):'',longTurn=turnText.length>90||turnText.includes('\n');
  const turnAlreadyShown=turnText===r.title||capturedPrompts.some(p=>String(p.displayText||model.displayPrompt(p.text)).trim()===turnText.trim());
  const verificationStages=r.verificationStages||[];
  const boundedVerificationAttempted=verificationStages.length>0;
  const showRetry=['failed','cancelled'].includes(r.status)&&!boundedVerificationAttempted;
  const mutDis=mutationsAllowed()?'':' disabled';
  const stamp=JSON.stringify([r,linked,mission,parents,taskParent,taskChildren,stale,health?.disconnected,health?.ledgerStatus,health?.bridgeReady,pending,navigation.length,verificationStages,!!activityBack,shadowScope||bucket==='attention'?scopeConnection(now):null,trail,pinStatus,!!shadowScope?.pinToken,goalBreakdown,goalView?.category]);
  if(detailStamp===stamp&&target.dataset.viewRecord===key)return;
  detailStamp=stamp;target.dataset.viewRecord=key;
  target.innerHTML=backMarkup()+`<span class="eyebrow">${r.kind==='goal'?'GOAL':esc((ui.getAgents()[r.agent]?.name||'TASK')+(r.depth>=2?' · HELPER':''))}</span><h2 class="work-detail-title">${esc(heading)}</h2><p class="work-status" data-category="${model.category(r,now)}">${esc(reviewStatus(r,now))}</p>
  ${health?.disconnected||health?.ledgerStatus==='error'?'<p class="work-warning">Connection unavailable. Command shows the last saved ledger state only; Sunless has not confirmed it live. Status labels here are not live progress and do not start or stop work.</p>':''}
  ${r.kind==='goal'&&r.intake==='local-control'?'<p class="panel-note">Local CLI control goal. When disconnected, this view is the saved receipt only—not a live run indicator.</p>':''}
  ${stale?'<p class="work-warning">No update for at least 15 minutes, or the event time is unavailable. This does not mean the work stopped.</p>':''}
  ${r.source==='dot-hook'?'<p class="panel-note">Automatic turn record. A finished turn does not confirm the goal succeeded.</p>':''}
  ${latestResult?`<section class="work-result" aria-labelledby="workResultHeading"><h3 id="workResultHeading">Result</h3><div id="workResultText" class="result-markdown">${resultMarkup(latestResult.text)}</div>${shadowScope?.pinToken?'':disclosure('resultSource','Original Markdown',`<pre class="result-source">${esc(latestResult.text)}</pre>`,'result-source-disclosure')}<small class="muted">Captured ${esc(date(latestResult.receivedAt))}${latestResult.truncated?' · Preview of '+esc(latestResult.characters)+' characters':''}</small></section>`:r.source==='dot-hook'&&r.status==='complete'?'<p class="panel-note" id="missingResult">No final response was captured for this turn.</p>':''}
  ${capturedResults.length>1?disclosure('resultHistory',`Earlier results · ${capturedResults.length-1}`,capturedResults.slice(0,-1).reverse().map((result,index)=>`<article><small class="muted">${esc(date(result.receivedAt))}${result.truncated?' · Preview of '+esc(result.characters)+' characters':''}</small><div class="result-markdown">${resultMarkup(result.text)}</div>${shadowScope?.pinToken?'':disclosure('earlierResultSource'+index,'Original Markdown',`<pre class="result-source">${esc(result.text)}</pre>`,'result-source-disclosure')}</article>`).join(''),'result-history'):''}
  ${shortened?disclosure('goalText',r.kind==='goal'?'Full goal':r.source==='dot-hook'?'Full prompt':'Full title',`<p class="work-description">${esc(r.title)}</p>`,'full-goal'):''}
  ${showDescription?`<p class="work-description">${esc(r.detail||r.resultDetail||'Awaiting an update.')}</p>`:''}<dl class="work-facts">${r.kind==='goal'&&(actualProvider||r.provider==='auto')?'<dt>Provider</dt><dd>'+ (isGrok?'Grok Build':actualProvider==='codex'?'Codex':'Choosing…') +'</dd>'+ (r.routingReason?'<dt>Why</dt><dd>'+esc(r.routingReason)+'</dd>':''):''}<dt>Last update</dt><dd>${esc(date(r.updatedAt||r.createdAt))}</dd>${r.owner?`<dt>Claimed by</dt><dd>${esc(r.owner)}</dd>`:''}${mission&&!longTurn?`<dt>Turn</dt><dd>${esc(turnText)}</dd>`:''}</dl>
  ${longTurn&&!turnAlreadyShown?disclosure('turnContext','Turn context',`<p class="work-description">${esc(turnText)}</p>`,'full-goal'):''}
  ${trail?disclosure('assignmentTrail','View assignment trail',assignmentTrailMarkup(trail),'assignment-trail'):''}
  ${pinStatus?`<div class="work-pin-control"><button id="pinAssignmentToCore" type="button" aria-pressed="${pinStatus==='pinned'}">Pin to Core</button><span class="muted">${pinStatus==='pinned'?'Pinned for this session':'Keep one assignment handy for this session.'}</span></div>`:''}
  ${capturedPrompts.length?disclosure('promptHistory',`Prompt history · ${capturedPrompts.length}`,capturedPrompts.map(p=>`<article><small class="muted">${esc(date(p.receivedAt))}${p.truncated?' · Preview of '+esc(p.characters)+' characters':''}</small><p class="work-description">${esc(p.displayText||model.displayPrompt(p.text))}</p></article>`).join(''),'prompt-history'):''}
  ${r.kind==='goal'?`<h3>Outcome</h3><p class="work-description">${esc(r.outcome?.detail||r.resultDetail||'No outcome recorded yet.')}</p>${verificationStages.length?`<h3>Verification stages</h3><ol class="verification-stages">${verificationStages.map((stage,index)=>`<li data-read-key="verification:${index}"><strong>${esc(stage.stage||'stage')}</strong> · ${esc(stage.status||'unknown')} · ${esc(date(stage.at))}</li>`).join('')}</ol>`:''}${r.status==='queued'?'<p class="panel-note">Waiting to start. New messages to Sunless run automatically.</p>':''}
  <div class="goal-actions">${r.status==='queued'&&r.source!=='sunless-runtime'?(isGrok?'':'<button id="editGoal"'+mutDis+'>Edit</button>')+'<button id="cancelGoal"'+mutDis+'>Cancel goal</button>':''}${['working','claimed','blocked'].includes(r.status)||(r.status==='queued'&&r.source==='sunless-runtime')?'<button id="cancelRun"'+mutDis+'>Stop work</button>':''}${showRetry?'<button id="retryGoal"'+mutDis+'>'+(isGrok?'Retry with Grok Build':'Try again with Sunless')+'</button>':''}</div>
  ${goalBreakdown?disclosure('goalAssignmentBreakdown','Assignment breakdown',assignmentBreakdownMarkup(goalBreakdown,goalView),'goal-assignment-breakdown'):''}
  <h3>Linked work</h3>${linked.map(t=>`<button class="linked-work" data-linked="${esc(t.id)}">${esc(t.title)}<small>${esc(model.statusLabel(t,'task'))}</small></button>`).join('')||'<p class="muted">No assignments linked yet.</p>'}`:parents.map(g=>`<button class="linked-work" data-parent="${esc(g.id)}">Goal: ${esc(g.goal)}</button>`).join('')}
  ${taskParent?`<h3>Directed by</h3><button class="linked-work" data-linked="${esc(taskParent.id)}">${esc(taskParent.title)}<small>${esc(model.statusLabel(taskParent,'task'))}</small></button>`:''}
  ${taskChildren.length?`<h3>${r.agent===6?'Delegated shadows':'Helpers'}</h3>${taskChildren.map(t=>`<button class="linked-work" data-linked="${esc(t.id)}">${esc(t.title)}<small>${esc(model.statusLabel(t,'task'))}</small></button>`).join('')}`:''}
  <h3>Outputs</h3>${outputs([...(r.artifacts||[]),...linked.flatMap(t=>t.artifacts||[])])||'<p class="muted">No outputs recorded.</p>'}
  ${r.kind==='goal'&&r.history?.length?`<details class="goal-history"><summary>History · ${r.history.length}</summary><ol>${r.history.slice().reverse().map((h,i)=>`<li data-read-key="receipt:${esc(h.id||r.history.length-1-i)}"><strong>${esc(h.status)}</strong> · ${esc(date(h.at))}<p>${esc(h.detail||h.action||'')}</p></li>`).join('')}</ol></details>`:''}`;
  markDetail(target);bindDisclosures(target);bindOutputs();bindResultLinks();bindBack();
  if(goalBreakdown)bindGoalBreakdown(target,r.id,goalBreakdown,goalView);
  target.querySelectorAll('[data-linked]').forEach(b=>b.onclick=()=>drill('task',b.dataset.linked));target.querySelectorAll('[data-parent]').forEach(b=>b.onclick=()=>drill('goal',b.dataset.parent));
  const pinButton=$('#pinAssignmentToCore');
  pinButton?.addEventListener('click',()=>{
   if(center.hidden||editing||pending||!target.contains(pinButton)||assignmentPinCandidates.get(selected)!==pinCandidate)return;
   if(!pinCandidate.toggle()){
    renderDetail();
    if(!target.contains(pinButton))target.focus({preventScroll:true});
   }
  });
  $('#cancelRun')?.addEventListener('click',()=>sendAction('cancelRun',r.id));$('#editGoal')?.addEventListener('click',()=>edit(r));$('#cancelGoal')?.addEventListener('click',()=>sendAction('cancelGoal',r.id));$('#retryGoal')?.addEventListener('click',()=>sendAction('retryGoal',r.id));
  if(pending)target.querySelectorAll('.goal-actions button').forEach(b=>b.disabled=true);
  restoreReading(reading);
 }
 function setNotice(value){
  if(shadowScope&&value)return;
  notice=value;$('#commandNotice').textContent=notice;
 }
 function bridgeMutationsAllowed(){
  const h=window.SunlessBridge.health;
  return !!(h?.bridgeReady&&!h.disconnected&&h.ledgerStatus!=='error'&&
   (bucket!=='attention'||scopeConnection()==='recent'));
 }
 function mutationsAllowed(){return !shadowScope&&!pending&&bridgeMutationsAllowed();}
 function editableSelection(){
  const r=current(),provider=r?.resolvedProvider||(r?.provider==='auto'?null:r?.provider);
  return r?.kind==='goal'&&r.status==='queued'&&r.source!=='sunless-runtime'&&provider!=='grok-build';
 }
 function syncEditMutationState(){
  if(!editing)return;
  const save=$('#editGoalForm button[type="submit"]'),note=$('#editConnectionNote');
  if(!save)return;
  const disabled=!mutationsAllowed()||!editableSelection(),focused=document.activeElement===save;
  save.disabled=disabled;
  if(disabled&&focused&&!center.hidden)$('#editGoalText')?.focus({preventScroll:true});
  if(note){
   const text=!bridgeMutationsAllowed()?'Draft kept here. Reconnect to save.':!editableSelection()?'This goal can no longer be edited. Your draft is still here.':'';
   if(note.textContent!==text)note.textContent=text;
   note.hidden=!text;
  }
 }
 function sendAction(action,id,extra={}){
  if(shadowScope||pending)return;
  if(!bridgeMutationsAllowed()){setNotice('Reconnect the native app before changing goals.');return;}
  pending={action,id};
  if(!window.SunlessBridge.send({action,id,...extra})){pending=null;setNotice('Bridge unavailable. Your changes have not been sent.');return;}
  setNotice('Saving…');$('#workDetail').querySelectorAll('button').forEach(b=>b.disabled=true);
 }
 function edit(r){
  if(!mutationsAllowed()||!editableSelection()){setNotice(bridgeMutationsAllowed()?'This goal can no longer be edited.':'Reconnect the native app before changing goals.');return;}
  rememberReading();editing=true;detailStamp='';const target=$('#workDetail');delete target.dataset.viewRecord;target.innerHTML=`<h2>Edit goal</h2><form id="editGoalForm"><label for="editGoalText">Goal</label><textarea id="editGoalText" class="goal" name="goal" maxlength="2000" required>${esc(r.goal)}</textarea><fieldset><legend>Workspaces</legend>${ui.getHubs().slice(1).map((h,i)=>`<label class="workspace-check"><input type="checkbox" name="hub" value="${i+1}" ${(r.hubs||[]).includes(i+1)?'checked':''}>${esc(h.name)}</label>`).join('')}</fieldset><p id="editConnectionNote" class="panel-note" role="status" hidden></p><div class="goal-actions"><button type="submit" class="primary">Save goal</button><button type="button" id="discardEdit">Back</button></div></form>`;
  $('#discardEdit').onclick=()=>{editing=false;renderDetail();};
  $('#editGoalForm').onsubmit=e=>{e.preventDefault();if(!mutationsAllowed()||!editableSelection()){syncEditMutationState();return;}const goal=$('#editGoalText').value.trim(),hubs=[...target.querySelectorAll('[name="hub"]:checked')].map(el=>+el.value);if(!goal||!hubs.length){setNotice('Enter a goal and choose a workspace.');return;}sendAction('editGoal',r.id,{goal,hubs});};syncEditMutationState();$('#editGoalText').focus();
 }
 function renderHealth(){
  const h=window.SunlessBridge.health||{}, hook=h.hookHealth||{},runtime=window.SunlessBridge.runtime||{};
  $('#connectionSummary').textContent=h.disconnected?'Bridge unavailable':h.ledgerStatus==='error'?'Ledger needs attention':h.bridgeReady?(runtime.status==='ready'?'Sunless ready':runtime.status==='error'?'Sunless unavailable':'Sunless starting'):'Preview · native app required';
  const body=`<dl class="work-facts"><dt>Sunless runtime</dt><dd>${esc(runtime.status||'Not connected')}</dd><dt>Runtime detail</dt><dd>${esc(runtime.message||'Open the native app to connect.')}</dd><dt>Local bridge</dt><dd>${h.bridgeReady&&!h.disconnected?'Available':'Unavailable'}</dd><dt>Ledger</dt><dd>${esc(h.ledgerStatus||'Not connected')}</dd><dt>Last check</dt><dd>${esc(date(h.checkedAt))}</dd><dt>Automatic events</dt><dd>${esc(hook.outcome||'Not observed')}</dd><dt>Last saved event</dt><dd>${esc(date(hook.lastPersistedAt))}</dd><dt>Last prompt receipt</dt><dd>${esc(date(hook.prompt?.receivedAt))} · ${esc(hook.prompt?.outcome||'Not observed')}</dd></dl><p>${esc(h.disconnected?'The native bridge stopped responding. Command keeps showing the last saved ledger state without live confirmation until you reopen Sunless OS.':h.message||'Open the native app to connect.')}</p>${h.disconnected?'<p class="work-warning">Disconnected views are read-only saved data. They do not replay jobs or reflect current execution.</p>':''}${hook.outcome==='failed'?`<p class="work-warning">An automatic event could not be saved (${esc(hook.errorType||'unknown error')}). Check the ledger connection.</p>`:''}<p class="panel-note">Messages sent from the Spire run through Sunless directly. Dot hook events, when available, are a separate source of activity.</p>`;
  if($('#connectionBody').innerHTML!==body)$('#connectionBody').innerHTML=body;
 }
 window.addEventListener('sunless:state',e=>{state=e.detail;if(pending?.action==='cancelRun'&&state.requests.some(r=>r.id===pending.id&&['cancelled','complete','failed'].includes(r.status))){pending=null;setNotice('Work stopped.');}refreshWork();syncEditMutationState();});
 window.addEventListener('sunless:runtime',renderHealth);
 window.addEventListener('sunless:runtime-cancelling',e=>{setNotice(e.detail.message||'Stopping this goal…');if(approval.open&&window.SunlessBridge.approvals.get(displayedApproval)?.requestId===e.detail.requestId)$('#approvalNotice').textContent=e.detail.message||'Stopping this goal…';});
 window.addEventListener('sunless:runtime-result',e=>{if(shadowScope)return;if(pending?.id===e.detail.requestId)pending=null;setNotice(e.detail.detail||'Sunless finished this goal.');renderDetail();});
 let lastHealthState='';
 window.addEventListener('sunless:core-state',()=>{
  if((shadowScope||bucket==='attention')&&scopeConnection()!==lastScopeConnection)refreshWork();
  else if((assignmentTrails.get(selected)||currentGoalAssignmentReview()||goalBreakdownViews.has(selected?.id))&&scopeConnection()!==lastTrailConnection)refreshWork();
 });
 window.addEventListener('sunless:assignment-pin',()=>{
  if(shadowScope?.pinToken)refreshWork();else renderDetail();
 });
 window.addEventListener('sunless:health',()=>{renderHealth();const h=window.SunlessBridge.health,key=[h?.disconnected,h?.ledgerStatus,h?.bridgeReady].join(':');if(editing){if(key!==lastHealthState){lastHealthState=key;renderList();}syncEditMutationState();return;}if(key!==lastHealthState){lastHealthState=key;refreshWork();}});
 window.addEventListener('sunless:request-result',e=>{
  const result=e.detail;
  if(result.type==='submitted'){setNotice(result.request?.provider==='grok-build'?'Sent to Grok Build. The response will appear here.':'Sent to Sunless. Delegation will appear as it happens.');return;}
  if(result.type==='error'&&result.runtimeError)setNotice(result.message||'Sunless could not perform this action.');
  if(!pending||result.requestId&&result.requestId!==pending.id)return;
  if(result.type==='requestChanged'){
   if(result.request){const index=state.requests.findIndex(r=>r.id===result.request.id);if(index>=0)state.requests[index]=result.request;}
   editing=false;setNotice(result.action==='retryGoal'?(result.request?.provider==='grok-build'?'Sent to Grok Build for another attempt.':'Sent to Sunless for another attempt.'):result.action==='cancelRun'?'Stopping this goal.':result.action==='cancelGoal'?'Goal cancelled.':'Goal saved.');
  }else{setNotice(result.message||'Could not save changes.');$('#workDetail').querySelectorAll('button').forEach(b=>b.disabled=false);}
  pending=null;renderList();renderDetail();
 });

 const approval=document.createElement('dialog');approval.id='runtimeApproval';approval.setAttribute('aria-labelledby','approvalTitle');approval.setAttribute('aria-describedby','approvalDescription');
 approval.innerHTML='<span class="eyebrow">SUNLESS NEEDS YOUR DECISION</span><h2 id="approvalTitle">Allow this action?</h2><p id="approvalContext" class="muted"></p><pre id="approvalDescription"></pre><p id="approvalNotice" role="status"></p><div class="dialog-actions"><button id="approvalDecline">Decline</button><button id="approvalAccept" class="primary">Allow once</button></div><button id="approvalStop" class="small-button">Stop this goal</button>';
 document.body.append(approval);let displayedApproval=null,approvalPending=false,approvalReturnFocus=null;
 function renderApproval(){
  const next=window.SunlessBridge.approvals.values().next().value;
  if(!next){displayedApproval=null;approvalPending=false;if(approval.open)approval.close();if(approvalReturnFocus?.isConnected)approvalReturnFocus.focus();approvalReturnFocus=null;return;}
  if(displayedApproval===next.approvalId)return;
  displayedApproval=next.approvalId;approvalPending=false;
  $('#approvalContext').textContent=`${next.kind||'Requested action'} · ${window.SunlessBridge.approvals.size} awaiting decision`;
  $('#approvalDescription').textContent=next.description||'An action requires your permission.';
  $('#approvalNotice').textContent='Only this action will be allowed. Decline to keep it from running.';
  approval.querySelectorAll('button').forEach(b=>b.disabled=false);
  if(!approval.open){approvalReturnFocus=document.activeElement;approval.showModal();}$('#approvalDecline').focus();
 }
 function decide(decision){
  if(approvalPending||!displayedApproval)return;
  if(!window.SunlessBridge.send({action:'respondApproval',approvalId:displayedApproval,decision})){$('#approvalNotice').textContent='Connection unavailable. Your decision was not sent.';return;}
  approvalPending=true;$('#approvalAccept').disabled=true;$('#approvalDecline').disabled=true;$('#approvalNotice').textContent='Sending your decision…';
 }
 $('#approvalAccept').onclick=()=>decide('accept');$('#approvalDecline').onclick=()=>decide('decline');
 $('#approvalStop').onclick=()=>{const item=window.SunlessBridge.approvals.get(displayedApproval);if(item&&window.SunlessBridge.send({action:'cancelRun',id:item.requestId})){$('#approvalStop').disabled=true;$('#approvalNotice').textContent='Stopping the goal…';}else $('#approvalNotice').textContent='Connection unavailable. The goal has not been stopped.';};
 approval.addEventListener('cancel',e=>{e.preventDefault();e.stopPropagation();$('#approvalNotice').textContent='Choose Allow once, Decline, or Stop this goal.';});
 window.addEventListener('sunless:approval',renderApproval);window.addEventListener('sunless:approvalResolved',renderApproval);
 window.addEventListener('sunless:request-result',e=>{if(e.detail.type==='error'&&approval.open&&(!e.detail.requestId||window.SunlessBridge.approvals.get(displayedApproval)?.requestId===e.detail.requestId)){approvalPending=false;approval.querySelectorAll('button').forEach(b=>b.disabled=false);$('#approvalNotice').textContent=e.detail.message||'Your decision could not be sent.';}});
 renderApproval();
 setInterval(refreshWork,60000);
 renderHealth();
})();
