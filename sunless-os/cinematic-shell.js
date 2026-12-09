/* Presentation and navigation only. All activity is sourced from the local ledger. */
(() => {
  'use strict';
  const ui=window.SunlessUI;
  if(!ui)return;
  const $=s=>document.querySelector(s), hubs=ui.getHubs(), agents=ui.getAgents();
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const icons=['M12 3v18M5 17l7-14 7 14M5 17h14M8 12h8','M4 20V8l4 3V4l4 3 4-3v7l4-3v12ZM9 20v-5h6v5','M4 8l5-4 5 4-5 4ZM11 16l5-4 5 4-5 4ZM9 12l2 4','M3 8l9-5 9 5ZM5 10v8m5-8v8m4-8v8m5-8v8M3 21h18','M12 3l-8 9 8 9 8-9ZM8 12h8m-4-4v8','M2 20 9 5l5 10 3-7 5 12ZM9 5v15'];
  const icon=i=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round" aria-hidden="true"><path d="${icons[i]}"/></svg>`;
  const rail=document.createElement('nav');rail.id='workspaceRail';rail.setAttribute('aria-label','Workspaces');
  rail.innerHTML=`<button class="rail-home" aria-label="Dream Realm" title="Dream Realm">◈</button><span class="rail-divider"></span>${hubs.map((h,i)=>`<button data-room="${i}" aria-label="Enter ${esc(h.name)}" title="${esc(h.name)} · ${i+1}">${icon(i)}<span class="rail-tip">${esc(h.name)}<kbd>${i+1}</kbd></span></button>`).join('')}<span class="rail-bottom">S / OS</span>`;
  $('#app').append(rail);rail.querySelector('.rail-home').onclick=()=>ui.leaveWorkspace();
  rail.querySelectorAll('[data-room]').forEach(b=>b.onclick=()=>ui.enterWorkspace(+b.dataset.room));
  $('header').insertAdjacentHTML('beforeend','<nav id="viewNav" aria-label="Display mode"><button id="viewCommand" aria-controls="commandCenter">Command</button><button id="viewRealm" aria-current="page">Realm</button><button id="viewShadows" aria-expanded="true" aria-controls="shadowDock">Shadows <span>07</span></button><button id="viewActivity" aria-expanded="false" aria-controls="activityPanel">Activity</button></nav><button id="newGoal" class="primary">New goal <span>↗</span></button>');
  $('#viewCommand').onclick=()=>window.SunlessCommand?.open();
  $('#newGoal').onclick=()=>{ui.openCouncil();$('#missionGoal')?.focus();};$('#viewRealm').onclick=()=>ui.leaveWorkspace();
  $('.realm-title').innerHTML='<h1>Your realm.</h1>';
  const activity=document.createElement('aside');activity.id='activityPanel';activity.setAttribute('aria-labelledby','activityTitle');activity.hidden=true;
  activity.innerHTML='<div class="section-kicker"><span id="activityTitle">ACTIVITY</span><button id="closeActivity" aria-label="Close activity">×</button></div><div class="pulse-count"><strong id="workingCount">—</strong><span><span id="activityCountScope">Live status</span><br><span id="activityCountStatus">unavailable</span></span></div><div class="activity-divider"></div><div class="activity-heading">Recent work <span id="signalCount">PREVIEW</span></div><div id="activityFeed"></div><p id="activityAnnouncement" class="sr-only" role="status" aria-live="polite" aria-atomic="true"></p><button id="allAssignments">View all work <span>↗</span></button>';
  $('#app').append(activity);
  const activityNav=$('#viewActivity');
  let explicitActivityOpen=false;
  function showActivity(open){
    if(open&&document.body.classList.contains('command-open'))window.SunlessCommand?.hide();
    if(open)renderActivity({refreshOrder:true,announce:false});
    activity.hidden=!open;activityNav.setAttribute('aria-expanded',String(open));
    setActivityText($('#activityAnnouncement'),'');
  }
  function activityGeneral(){activity.dispatchEvent(new CustomEvent('sunless:activity-general'));}
  function dismissActivity(){
    if(activity.hidden)return;
    showActivity(false);
    // Scoped readers restore their checkpoint and focus here; ordinary Activity
    // retains the navigation button as its default keyboard return point.
    if(activity.dispatchEvent(new CustomEvent('sunless:activity-dismiss',{cancelable:true}))){
      activityNav.focus({preventScroll:true});
    }
  }
  window.SunlessActivityShell=Object.freeze({
    show(){
      if(explicitActivityOpen||!activity.isConnected||!activityNav.isConnected||document.querySelector('dialog[open]'))return false;
      // Use the existing nav's capture handlers to leave Core synchronously,
      // but don't toggle off an Activity pane concealed under the Core lane.
      explicitActivityOpen=true;
      try{activityNav.click();}finally{explicitActivityOpen=false;}
      return !activity.hidden&&getComputedStyle(activity).visibility==='visible';
    },
    hide(){
      if(activity.hidden)return false;
      // Trace suspends this view without dismissing its navigation checkpoint.
      showActivity(false);
      return true;
    },
  });
  $('#closeActivity').onclick=dismissActivity;
  $('#allAssignments').onclick=()=>{activityGeneral();showActivity(false);window.SunlessCommand?.open();};
  activity.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();dismissActivity();}});
  const dock=document.createElement('nav');dock.id='shadowDock';dock.setAttribute('aria-label','Inspect your shadows');
  dock.innerHTML=`<div class="dock-heading"><span>SHADOWS</span><span></span></div><div class="shadow-roster">${agents.map((a,i)=>`<button class="shadow-card" data-character="${i}" style="--character-accent:${a.color}" aria-label="Inspect ${a.name}"><span class="dock-portrait">${window.SunlessCharacters?.portrait(i)||''}</span><span class="dock-copy"><strong>${a.name}</strong><small>${a.role}</small></span><i class="dock-state" title="Awaiting events"></i></button>`).join('')}</div>`;
  const quick=document.createElement('nav');quick.id='compactWorkspaces';quick.setAttribute('aria-label','Choose a workspace');quick.innerHTML=hubs.map((h,i)=>`<button data-room="${i}">${icon(i)}<span>${esc(h.name)}<small>${esc(h.tag)}</small></span><span aria-hidden="true">↗</span></button>`).join('');$('#app').append(quick);quick.querySelectorAll('[data-room]').forEach(b=>b.onclick=()=>ui.enterWorkspace(+b.dataset.room));
  $('#app').append(dock);dock.querySelectorAll('[data-character]').forEach(b=>b.onclick=()=>ui.inspectShadow(+b.dataset.character));
  function toggle(button,target){const open=target.hidden;target.hidden=!open;button.setAttribute('aria-expanded',String(open));}
  $('#viewShadows').onclick=()=>toggle($('#viewShadows'),dock);activityNav.onclick=()=>{
    const opening=explicitActivityOpen||activity.hidden;
    if(!explicitActivityOpen)activityGeneral();
    showActivity(opening);
    if(opening)$('#closeActivity').focus({preventScroll:true});
  };
  const activityFeed=$('#activityFeed'),activityRows=new Map();
  const activityEmpty=document.createElement('div');activityEmpty.className='signal-empty';activityEmpty.innerHTML='<span>◌</span><p></p><small></small>';
  let activitySnapshot=null;
  function activityConnection(){
    return window.SunlessCoreEvents?.current?.connection??'unavailable';
  }
  function activityWorkingCount(tasks,model){
    return tasks.filter(task=>['working','claimed'].includes(task.status)&&!model.stale(task)).length;
  }
  function renderActivityHeader(state,working){
    const connection=activityConnection(),ledgerLoaded=!!state,liveCount=connection==='recent'&&ledgerLoaded;
    setActivityText($('#workingCount'),liveCount?String(working):'—');
    setActivityAttribute($('#viewActivity'),'data-working',liveCount&&working>0);
    setActivityText($('#signalCount'),!ledgerLoaded?'PREVIEW':connection==='recent'?'RECORDED':'SAVED');
    setActivityText($('#activityCountScope'),liveCount?'Local tasks':ledgerLoaded?'Saved work':'Live status');
    setActivityText($('#activityCountStatus'),liveCount?'working':ledgerLoaded?'unconfirmed':'unavailable');
  }
  function setActivityText(node,value){
    const text=String(value??'');if(node.textContent===text)return;
    // Retain text-node identity as well as the containing button when text changes.
    if(node.childNodes.length===1&&node.firstChild.nodeType===Node.TEXT_NODE)node.firstChild.data=text;else node.textContent=text;
  }
  function setActivityAttribute(node,name,value){const text=String(value);if(node.getAttribute(name)!==text)node.setAttribute(name,text);}
  function activityRow(task,model){
    let row=activityRows.get(task.id);
    if(!row){
      const button=document.createElement('button');button.type='button';button.className='signal';button.dataset.task=task.id;
      button.innerHTML='<span class="signal-state" aria-hidden="true"></span><span><strong><span class="signal-agent"></span> <em></em></strong><span class="signal-title"></span><small></small></span>';
      row={button,marker:button.querySelector('.signal-state'),agent:button.querySelector('.signal-agent'),status:button.querySelector('em'),title:button.querySelector('.signal-title'),time:button.querySelector('small')};
      button.onclick=()=>window.SunlessCommand?.open('task',task.id);activityRows.set(task.id,row);
    }
    setActivityText(row.agent,agents[task.agent]?.name||'Shadow');setActivityText(row.status,model.statusLabel(task,'task'));setActivityText(row.title,task.title);
    const timestamp=Date.parse(task.updatedAt||task.createdAt||'');
    setActivityText(row.time,Number.isFinite(timestamp)?new Date(timestamp).toLocaleString([],{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}):'Last recorded event');
    setActivityAttribute(row.marker,'data-status',model.stale(task)?'unknown':task.status);setActivityAttribute(row.marker,'data-category',model.category(task));
    return row;
  }
  function activityReader(refreshOrder,visible){
    const pinned=new Set(),focused=visible?document.activeElement?.closest?.('#activityFeed [data-task]'):null,selection=window.getSelection();let range=null;
    if(visible&&!refreshOrder){
      if(focused)pinned.add(focused.dataset.task);
      if(selection?.rangeCount&&!selection.isCollapsed){
        const selected=selection.getRangeAt(0);
        for(const button of activityFeed.querySelectorAll('[data-task]'))if(selected.intersectsNode(button))pinned.add(button.dataset.task);
        if(pinned.size)range={anchor:selection.anchorNode,anchorOffset:selection.anchorOffset,focus:selection.focusNode,focusOffset:selection.focusOffset};
      }
    }
    const anchor=focused||[...activityFeed.children].find(button=>pinned.has(button.dataset.task));
    return{pinned,focused,range,anchor,top:anchor?.getBoundingClientRect().top};
  }
  function restoreActivityReader(reader){
    const range=reader.range,selection=window.getSelection();
    if(range?.anchor?.isConnected&&range.focus?.isConnected){
      const limit=node=>node.nodeType===Node.TEXT_NODE?node.length:node.childNodes.length;
      const a=Math.min(range.anchorOffset,limit(range.anchor)),f=Math.min(range.focusOffset,limit(range.focus));
      if(selection.anchorNode!==range.anchor||selection.anchorOffset!==a||selection.focusNode!==range.focus||selection.focusOffset!==f)selection.setBaseAndExtent(range.anchor,a,range.focus,f);
    }
    const scroller=activityFeed.scrollHeight>activityFeed.clientHeight?activityFeed:activity;
    if(reader.anchor?.isConnected&&scroller.scrollHeight>scroller.clientHeight)scroller.scrollTop+=reader.anchor.getBoundingClientRect().top-reader.top;
    if(reader.focused&&!reader.focused.isConnected)(activityFeed.querySelector('[data-task]')||$('#allAssignments')).focus({preventScroll:true});
  }
  function renderActivity({refreshOrder=false,announce=true}={}){
    // Scoped history is not the generic Activity feed. Do not emit unrelated
    // live-region updates or repaint controls hidden by the scoped route.
    if(activity.dataset.activityScope==='shadow'){
      setActivityText($('#activityAnnouncement'),'');return;
    }
    const model=window.SunlessWork;if(!model)return;
    const state=window.SunlessBridge?.lastState,tasks=model.records(state||{}).filter(task=>task.kind==='task').sort((a,b)=>String(b.updatedAt||b.createdAt||'').localeCompare(String(a.updatedAt||a.createdAt||''))||a.id.localeCompare(b.id));
    const byId=new Map(tasks.map(task=>[task.id,task])),working=activityWorkingCount(tasks,model);
    renderActivityHeader(state,working);
    const visible=!activity.hidden&&!document.hidden&&getComputedStyle(activity).visibility==='visible';
    if(!visible)setActivityText($('#activityAnnouncement'),'');
    const reader=activityReader(refreshOrder,visible),order=Array(Math.min(3,tasks.length)).fill(null);
    // Pin a focused/selected record at its current index, including one displaced
    // from the latest three. Other slots still show genuine recent arrivals.
    [...activityFeed.querySelectorAll('[data-task]')].forEach((button,index)=>{if(reader.pinned.has(button.dataset.task)&&byId.has(button.dataset.task))order[index]=button.dataset.task;});
    const pinned=new Set(order.filter(Boolean));
    for(const task of tasks){if(pinned.has(task.id))continue;const index=order.indexOf(null);if(index<0)break;order[index]=task.id;}
    const wanted=order.filter(Boolean),wantedSet=new Set(wanted);
    for(const [id,row] of activityRows)if(!wantedSet.has(id)){row.button.remove();activityRows.delete(id);}
    if(wanted.length){
      activityEmpty.remove();
      wanted.forEach((id,index)=>{
        const button=activityRow(byId.get(id),model).button;let position=activityFeed.children[index];
        if(position===button)return;
        if(reader.pinned.has(id)){
          // Move neighboring rows around a reader; never detach the selected node.
          while(position&&position!==button){activityFeed.append(position);position=activityFeed.children[index];}
        }else activityFeed.insertBefore(button,position||null);
      });
    }else{
      setActivityText(activityEmpty.querySelector('p'),state?'The realm is quiet.':'Your realm, ready.');setActivityText(activityEmpty.querySelector('small'),state?'':'Open the native app to connect.');
      if(!activityEmpty.isConnected)activityFeed.append(activityEmpty);
    }
    restoreActivityReader(reader);
    if(state){
      // Timestamps, tool activity and age-derived labels are deliberately excluded:
      // they must not turn repeated snapshots or clock ticks into announcements.
      const snapshot=new Map(tasks.map(task=>[task.id,JSON.stringify([task.title,task.agent,task.status,task.source])]));
      if(activitySnapshot&&announce&&visible){
        const added=tasks.filter(task=>!activitySnapshot.has(task.id)),changed=tasks.filter(task=>activitySnapshot.has(task.id)&&activitySnapshot.get(task.id)!==snapshot.get(task.id));
        const removed=[...activitySnapshot.keys()].filter(id=>!snapshot.has(id));
        if(added.length||changed.length||removed.length){
          const summary=[added.length?`${added.length} new ${added.length===1?'task':'tasks'}`:'',changed.length?`${changed.length} ${changed.length===1?'task updated':'tasks updated'}`:'',removed.length?`${removed.length} ${removed.length===1?'task no longer listed':'tasks no longer listed'}`:''].filter(Boolean).join('. ');
          const latest=added[0]||changed[0],detail=latest?` ${agents[latest.agent]?.name||'Shadow'}: ${latest.title.slice(0,100)}. ${model.statusLabel(latest,'task')}.`:'';
          // An actual semantic change owns this single live-region mutation.
          $('#activityAnnouncement').textContent=summary+'.'+detail;
        }
      }
      activitySnapshot=snapshot;
    }
  }
  window.addEventListener('sunless:agent-states',e=>{
    for(const s of e.detail||[]){const b=dock.querySelector(`[data-character="${s.agent}"]`);if(!b)continue;b.dataset.status=s.status;const marker=b.querySelector('.dock-state');marker.title=s.status;b.setAttribute('aria-label',`Inspect ${agents[s.agent].name}, ${s.status}`);}
    renderActivity();
  });
  window.addEventListener('sunless:state',renderActivity);
  window.addEventListener('sunless:core-state',()=>{
    const model=window.SunlessWork;if(!model)return;
    const state=window.SunlessBridge?.lastState,tasks=model.records(state||{}).filter(task=>task.kind==='task');
    renderActivityHeader(state,activityWorkingCount(tasks,model));
  });
  window.addEventListener('sunless:workspace',e=>{
    const id=e.detail;document.body.dataset.workspace=id===null?'realm':String(id);
    document.documentElement.style.setProperty('--room-accent',id===null?'#d6c5a6':hubs[id].color);
    rail.querySelectorAll('[data-room]').forEach(b=>{if(+b.dataset.room===id)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
    $('#viewRealm').toggleAttribute('data-in-room',id!==null);
    if(id!==null){$('#workspaceBar').querySelector('.workspace-purpose')?.remove();const p=document.createElement('p');p.className='workspace-purpose';p.textContent=hubs[id].description;$('#workspaceBar').append(p);}
  });
  document.body.dataset.workspace='realm';
  document.addEventListener('keydown',e=>{if(e.defaultPrevented||e.isComposing||e.metaKey||e.ctrlKey||e.altKey||document.querySelector('dialog[open]')||document.body.classList.contains('command-open')||e.target.closest('input,textarea,select,[contenteditable="true"]'))return;if(/^[1-6]$/.test(e.key)){e.preventDefault();ui.enterWorkspace(Number(e.key)-1);}});
  $('#speed').setAttribute('aria-label','Animation speed');
  $('#pause').setAttribute('aria-pressed','false');$('#pause').addEventListener('click',()=>$('#pause').setAttribute('aria-pressed',String(document.documentElement.classList.contains('realm-paused'))));
  $('#realmMenu').innerHTML='Workspaces <span>⌘</span>';
  renderActivity();
})();
