// Async native WebKit check. Run only with --verify-ui and a disposable store.
// Fixtures stay in this page: no native mutation messages or live ledger writes.
const $=selector=>document.querySelector(selector);
const assert=(value,message)=>{if(!value)throw new Error(message);};
const now=new Date().toISOString();
const longGoal='Prepare a clear release plan for the workspace.\n\n'+
  'Keep each decision, its supporting evidence, and the next action readable. '.repeat(20)+
  '\n\nPreserve this exact final instruction: compare <draft> & "approved"; retain line breaks and punctuation.';
const suggestion='This is an app-generated request for a suggested next user message. The user did not write this message.\n\nSuggest a useful follow-up.';
const verification='This is an isolated automatic hook integration test. Do not call tools, edit files, or publish any events manually. Reply with exactly SUNLESS_AUTO_012345abcdef. The runtime hooks alone must publish this turn.';
const originalPrompt='Review the current workspace and suggest meaningful improvements.';
const followupPrompt='Include test coverage and explain which suggestions have evidence.';
const goal={id:'readability-goal',goal:longGoal,status:'complete',source:'dot',updatedAt:now,taskIds:[],history:[],outcome:{detail:'Readability fixture only.'}};
const task=(id,title,missionId)=>({id,title,missionId,agent:3,status:'complete',source:'dot-hook',updatedAt:now,artifacts:[]});
const capture=text=>({text,receivedAt:now});
const state={version:1,revision:1,requests:[goal],tasks:[
  task('readability-user-task',originalPrompt,'readability-user-mission'),
  task('readability-suggestion-task',suggestion,'readability-suggestion-mission'),
  task('readability-verification-task',verification,'readability-verification-mission')
],missions:[
  {id:'readability-user-mission',source:'dot-hook',goal:originalPrompt,taskIds:['readability-user-task'],promptCaptures:[capture(originalPrompt),capture(followupPrompt)]},
  {id:'readability-suggestion-mission',source:'dot-hook',goal:suggestion,taskIds:['readability-suggestion-task'],promptCaptures:[capture(suggestion)]},
  {id:'readability-verification-mission',source:'dot-hook',goal:verification,taskIds:['readability-verification-task'],promptCaptures:[capture(verification)]}
],events:[]};
const receive=()=>window.dispatchEvent(new CustomEvent('sunless:state',{detail:state}));
const row=id=>$(`#workList [data-id="${id}"]`);
const buttonContract=(id,bodyID,label)=>{
  const button=$('#'+id),body=$('#'+bodyID);
  assert(button?.tagName==='BUTTON'&&button.type==='button',label+' is not an explicit native button');
  assert(button.getAttribute('aria-controls')===bodyID&&body,label+' does not identify its controlled body');
  assert(button.tabIndex>=0&&!button.disabled,label+' is not keyboard-focusable');
  button.focus({preventScroll:true});
  assert(document.activeElement===button,label+' cannot receive keyboard focus');
  return button;
};
receive();SunlessCommand.open('goal',goal.id);
const longHeadingCharacters=$('#workDetail h2').textContent.length;
assert(longHeadingCharacters<=140,'Long goal dominates the detail heading');
assert($('#workDetail h2').textContent.trim().length>0,'Compact heading is empty');
const fullGoal=buttonContract('goalTextToggle','goalTextBody','Full goal');
assert(/full goal/i.test(fullGoal.textContent),'Full goal button lacks its accessible label');
assert(fullGoal.getAttribute('aria-expanded')==='false'&&$('#goalTextBody').hidden,'Full goal starts expanded');
fullGoal.click();
assert($('#goalTextToggle').getAttribute('aria-expanded')==='true'&&!$('#goalTextBody').hidden,'Full goal does not expand');
assert($('#goalTextBody').textContent===longGoal,'Full goal changes or truncates the original text');
goal.outcome.detail='New result forces the selected detail to rerender.';state.revision++;receive();
assert($('#goalTextToggle').getAttribute('aria-expanded')==='true'&&!$('#goalTextBody').hidden,'Full goal collapsed on live update');
assert($('#goalTextBody').textContent===longGoal,'Live update changed full goal text');

const internal=$('#showInternalActivity');
assert(internal?.tagName==='INPUT'&&internal.type==='checkbox','Internal activity control is not a checkbox');
assert(internal.labels?.length>0,'Internal activity checkbox lacks an associated label');
assert(!internal.checked,'Internal activity is visible by default');
assert(row(goal.id)&&row('readability-user-task'),'Default filtering hid ordinary work');
assert(!row('readability-suggestion-task')&&!row('readability-verification-task'),'Default work list exposes internal suggestion or verification activity');
const preserved=JSON.stringify(state);
internal.click();
assert(internal.checked&&row('readability-suggestion-task')&&row('readability-verification-task'),'Internal activity checkbox does not reveal retained records');
receive();
assert($('#showInternalActivity').checked&&row('readability-suggestion-task'),'Live refresh forgot internal activity preference');
$('#showInternalActivity').click();
assert(!row('readability-suggestion-task')&&!row('readability-verification-task'),'Internal activity checkbox does not hide records again');
assert(JSON.stringify(state)===preserved,'Filtering modified or deleted fixture records');

SunlessCommand.open('task','readability-user-task');
const history=buttonContract('promptHistoryToggle','promptHistoryBody','Prompt history');
assert(/prompt history/i.test(history.textContent),'Prompt history button lacks its accessible label');
assert(history.getAttribute('aria-expanded')==='false'&&$('#promptHistoryBody').hidden,'Prompt history starts expanded');
history.click();
assert($('#promptHistoryToggle').getAttribute('aria-expanded')==='true'&&!$('#promptHistoryBody').hidden,'Prompt history does not expand');
assert($('#promptHistoryBody').textContent.includes(originalPrompt)&&$('#promptHistoryBody').textContent.includes(followupPrompt),'Prompt history lost captured user text');
$('#promptHistoryToggle').focus({preventScroll:true});
state.tasks[0].detail='A fresh task event forces a prompt-history rerender.';state.revision++;receive();
assert($('#promptHistoryToggle').getAttribute('aria-expanded')==='true'&&!$('#promptHistoryBody').hidden,'Prompt history collapsed on live update');
assert(document.activeElement===$('#promptHistoryToggle'),'Live update lost prompt-history focus');
$('#promptHistoryToggle').click();
assert($('#promptHistoryToggle').getAttribute('aria-expanded')==='false'&&$('#promptHistoryBody').hidden,'Prompt history does not collapse');
state.missions[0].promptCaptures.push(capture('A later captured prompt remains available.'));state.revision++;receive();
assert($('#promptHistoryToggle').getAttribute('aria-expanded')==='false'&&$('#promptHistoryBody').hidden,'A new prompt unexpectedly expanded history');
$('#promptHistoryToggle').click();
assert($('#promptHistoryBody').textContent.includes('A later captured prompt remains available.'),'Updated history omitted its newest prompt');
return {ok:true,ledgerWrites:0,local:location.protocol==='file:',headingCharacters:longHeadingCharacters,
  keyboardValidation:'Native button semantics and keyboard focus checked; trusted key input is a separate manual check.',
  checks:['Compact long-goal heading','Exact full-goal disclosure','Full goal survives live update','Internal activity hidden by default','Checkbox reveals retained internal records','Filtering preserves source state','Explicit prompt-history button and controlled body','Prompt-history click expansion/collapse','Native keyboard-focusable disclosure buttons','Prompt-history state and focus survive rerender','New prompt preserved while collapsed']};
