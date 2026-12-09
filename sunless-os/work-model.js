/* Shared, side-effect-free interpretation of recorded work. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.SunlessWork=api;})(globalThis,()=>{
 'use strict';
 const staleAfter=15*60*1000;
 function stale(item,now=Date.now()){
  return ['working','claimed'].includes(item.status)&&(!Number.isFinite(Date.parse(item.updatedAt||item.claimedAt||item.createdAt))||now-Date.parse(item.updatedAt||item.claimedAt||item.createdAt)>staleAfter);
 }
 function attentionReason(item,now=Date.now()){
  if(item.status==='blocked'||item.status==='failed')return item.status;
  return stale(item,now)?'unconfirmed':null;
 }
 function category(item,now=Date.now()){
  if(attentionReason(item,now))return 'attention';
  if(item.status==='queued')return 'queued';
  if(['complete','cancelled'].includes(item.status))return 'finished';
  return 'active';
 }
 function statusLabel(item,kind='goal',now=Date.now()){
  if(stale(item,now))return 'Status unconfirmed';
  if(kind==='task'&&item.source==='dot-hook'&&item.status==='complete')return 'Turn ended';
  return ({claimed:'Claimed',working:'Working',blocked:'Blocked',complete:'Complete',failed:'Failed',cancelled:'Cancelled',queued:'Queued'})[item.status]||'Unknown';
 }
 function displayPrompt(value){
  const raw=String(value??'').replace(/\r\n/g,'\n').replace(/[\r\n]+$/,'');
  const match=raw.match(/^<send_user_message_question_reply>([\s\S]*)<\/send_user_message_question_reply>$/);
  if(match){try{const items=JSON.parse(match[1]);if(Array.isArray(items)&&items.length&&items.every(item=>item&&typeof item.answer==='string'))return items.map(item=>item.answer.replace(/[\r\n]+$/,'')).join('\n\n');}catch{}}
  return raw;
 }
 const suggestionPreamble='This is an app-generated request for a suggested next user message. The user did not write this message.';
 const verificationContext='Capture verification context. No tools or file changes.\n';
 const longVerificationContext=verificationContext.repeat(65);
 const verificationPrompt=/^This is an isolated automatic hook integration test\. Do not call tools, edit files, or publish any events manually\. Reply with exactly SUNLESS_AUTO_[0-9a-f]{12}\. The runtime hooks alone must publish this turn\.$/;
 function promptActivityClass(value){
  if(typeof value!=='string')return null;
  const text=value.replace(/\r\n/g,'\n').replace(/[\r\n]+$/,'');
  if(text===suggestionPreamble||text.startsWith(suggestionPreamble+'\n'))return 'suggestion';
  if(verificationPrompt.test(text))return 'verification';
  if(text.startsWith(longVerificationContext)&&verificationPrompt.test(text.slice(longVerificationContext.length)))return 'verification';
  // Older hook captures retain only the first 2,000 characters. Recognize the
  // exact repeated preamble emitted by verify_automatic.py, never "test" keywords.
  if(text.length===2000&&text===longVerificationContext.slice(0,2000))return 'verification';
  return null;
 }
 function captureActivityClass(record,fallback){
  const captures=Array.isArray(record?.promptCaptures)?record.promptCaptures.slice():[];
  if(record?.promptCapture&&typeof record.promptCapture==='object')captures.push(record.promptCapture);
  const classes=(captures.length?captures.map(c=>c?.text):[fallback]).map(promptActivityClass);
  // A turn can receive several real steering messages. One user prompt keeps
  // the entire turn visible, including its hook-created child assignments.
  return classes.length&&classes.every(Boolean)?classes[classes.length-1]:null;
 }
 function activityClass(item,state){
  if(item?.source!=='dot-hook'||item.kind==='goal'||typeof item.title!=='string')return null;
  const mission=(state?.missions||[]).find(m=>m&&((item.missionId&&m.id===item.missionId)||(m.taskIds||[]).includes(item.id)));
  if(mission)return mission.source==='dot-hook'?captureActivityClass(mission,mission.goal):null;
  return captureActivityClass(item,item.title);
 }
 function records(state){
  return [...(state?.requests||[]).filter(r=>r&&typeof r.id==='string'&&typeof r.goal==='string').map(r=>({...r,kind:'goal',title:r.goal,internalActivity:null})),...(state?.tasks||[]).filter(t=>t&&typeof t.id==='string'&&typeof t.title==='string').map(t=>({...t,title:t.source==='dot-hook'?displayPrompt(t.title):t.title,kind:'task',internalActivity:activityClass(t,state)}))].sort((a,b)=>String(b.updatedAt||b.createdAt||'').localeCompare(String(a.updatedAt||a.createdAt||'')));
 }
 function resultCaptures(item){
  const captures=[],seen=new Set();
  for(const capture of [...(Array.isArray(item?.resultCaptures)?item.resultCaptures:[]),item?.resultCapture]){
   if(!capture||typeof capture.text!=='string'||!capture.text.trim())continue;
   const key=capture.sha256||capture.text;if(seen.has(key))continue;
   seen.add(key);captures.push(capture);
  }
  return captures;
 }
 function resultText(item){return resultCaptures(item).map(capture=>capture.text).join('\n\n');}
 function linkedTasks(goal,state){
  const missionIds=new Set(goal.missionIds||[]), ids=new Set(goal.taskIds||[]);
  for(const mission of state?.missions||[])if(missionIds.has(mission.id))for(const id of mission.taskIds||[])ids.add(id);
  return (state?.tasks||[]).filter(t=>ids.has(t.id)||missionIds.has(t.missionId));
 }
 function filter(items,{bucket='all',kind='all',query='',reason='all'}={},now=Date.now()){
  const needle=query.trim().toLocaleLowerCase();
  return items.filter(r=>(bucket==='all'||category(r,now)===bucket)&&
   (bucket!=='attention'||reason==='all'||attentionReason(r,now)===reason)&&
   (kind==='all'||r.kind===kind)&&
   (!needle||[r.title,r.detail,r.resultDetail,r.outcome?.detail,resultText(r),...(r.artifacts||[])].filter(Boolean).join(' ').toLocaleLowerCase().includes(needle)));
 }
 function agentStates(tasks,agents,now=Date.now()){
  const phases=new Set(['planning','delegating','reading','writing','executing','waiting','reviewing','monitoring']);
  const recent=(a,b)=>String(b.updatedAt||b.createdAt||'').localeCompare(String(a.updatedAt||a.createdAt||''));
  const visual=t=>({...t,status:stale(t,now)?'unknown':t.status});
  const choose=list=>list.find(t=>t.status==='working'&&!stale(t,now))||list.find(t=>t.status==='blocked')||list.find(t=>t.status==='queued')||list[0];
  return agents.map((agent,index)=>{
   const relevant=tasks.filter(t=>t.agent===index).sort(recent),leaders=relevant.filter(t=>(t.depth||0)<2);
   const task=choose(leaders.length?leaders:relevant),status=task?visual(task).status:'idle';
   const children=task?tasks.filter(t=>t.parentTaskId===task.id).sort(recent).map(visual):[];
   const current=relevant.filter(t=>['working','claimed','blocked','queued'].includes(t.status));
   return {agent:index,hub:task?.hub??agent.hub,status,phase:status==='unknown'?'waiting':phases.has(task?.phase)?task.phase:status==='working'?(index===6?'planning':'executing'):'waiting',taskId:task?.id||null,source:task?.source||null,title:task?.title||'',detail:task?.detail||'No active task',activity:task?.activity||null,children,taskCount:current.length,attentionCount:current.filter(t=>t.status==='blocked'||stale(t,now)).length};
  });
 }
 return {displayPrompt,resultCaptures,resultText,activityClass,staleAfter,stale,attentionReason,category,statusLabel,records,linkedTasks,filter,agentStates};
});
