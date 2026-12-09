const {test}=require('node:test');
const assert=require('node:assert/strict');
const model=require('../work-model.js');
const now=Date.parse('2026-12-07T12:00:00Z');
test('stale work needs attention without inventing an outcome',()=>{
 const record={status:'working',updatedAt:'2026-12-06T12:00:00Z'};
 assert.equal(model.category(record,now),'attention');assert.equal(model.statusLabel(record,'task',now),'Status unconfirmed');assert.equal(record.status,'working');
 assert.equal(model.category({...record,updatedAt:'2026-12-07T11:59:00Z'},now),'active');
});
test('automatic turn completion remains distinct from goal completion',()=>{
 const record={status:'complete',source:'dot-hook'};
 assert.equal(model.statusLabel(record,'task',now),'Turn ended');assert.equal(model.statusLabel(record,'goal',now),'Complete');
});
test('links resolve both tasks and whole missions without duplication',()=>{
 const state={tasks:[{id:'a',missionId:'m'},{id:'b',missionId:'m'},{id:'c'}],missions:[{id:'m',taskIds:['a','b']}]};
 assert.deepEqual(model.linkedTasks({taskIds:['a'],missionIds:['m']},state).map(t=>t.id),['a','b']);
});
test('filters search outcomes and artifacts and distinguish failure from finish',()=>{
 const items=[{id:'a',kind:'goal',title:'Build',status:'complete',outcome:{detail:'Released Atlas'}},{id:'b',kind:'task',title:'Check',status:'failed',artifacts:['/report.json']}];
 assert.equal(model.filter(items,{query:'atlas',bucket:'finished'}).length,1);
 assert.equal(model.filter(items,{query:'report',bucket:'attention',kind:'task'}).length,1);
 assert.equal(model.filter(items,{bucket:'finished',kind:'task'}).length,0);
});
test('legacy request records remain visible without migration',()=>{
 const items=model.records({requests:[{id:'old',goal:'Existing goal',status:'claimed',createdAt:'2026-12-06T12:00:00Z'}],tasks:[]});
 assert.equal(items[0].title,'Existing goal');assert.equal(model.category(items[0],now),'attention');
});
test('question replies display the answer without transport markup',()=>{
 const envelope='<send_user_message_question_reply>\n'+JSON.stringify([{question:'Question text',answer:'User answer'}])+'\n</send_user_message_question_reply>';
 assert.equal(model.displayPrompt(envelope),'User answer');
 assert.equal(model.displayPrompt('ordinary prompt\n'),'ordinary prompt');
 assert.equal(model.displayPrompt('<send_user_message_question_reply>broken</send_user_message_question_reply>'),'<send_user_message_question_reply>broken</send_user_message_question_reply>');
});
test('realm state keeps leaders distinct from helpers and carries real phase',()=>{
 const agents=[{hub:1}],updatedAt='2026-12-07T11:59:00Z';
 const tasks=[{id:'leader',agent:0,hub:1,depth:1,status:'working',phase:'delegating',updatedAt},{id:'helper',parentTaskId:'leader',agent:0,hub:1,depth:2,status:'working',phase:'writing',updatedAt:'2026-12-07T12:00:00Z'}];
 const [state]=model.agentStates(tasks,agents,now);
 assert.equal(state.taskId,'leader');assert.equal(state.phase,'delegating');assert.equal(state.children[0].id,'helper');assert.equal(state.children[0].phase,'writing');assert.equal(state.taskCount,2);
});
test('realm state never treats stale work as currently working',()=>{
 const tasks=[{id:'old',agent:0,status:'working',updatedAt:'2026-12-06T12:00:00Z',phase:'executing'}];
 const [state]=model.agentStates(tasks,[{hub:1}],now);
 assert.equal(state.status,'unknown');assert.equal(state.phase,'waiting');assert.equal(tasks[0].status,'working');
 const [queued]=model.agentStates([...tasks,{id:'new',agent:0,status:'queued',updatedAt:'2026-12-07T11:59:00Z'}],[{hub:1}],now);
 assert.equal(queued.taskId,'new');assert.equal(queued.status,'queued');
});
test('realm state uses latest terminal result and never invents helpers',()=>{
 const [state]=model.agentStates([{id:'failure',agent:0,status:'failed',updatedAt:'2026-12-06T12:00:00Z'},{id:'done',agent:0,status:'complete',updatedAt:'2026-12-07T12:00:00Z'}],[{hub:1}],now);
 assert.equal(state.status,'complete');assert.equal(state.taskCount,0);assert.deepEqual(state.children,[]);
 assert.equal(model.agentStates([],[{hub:1}],now)[0].status,'idle');
});
const suggestion='This is an app-generated request for a suggested next user message. The user did not write this message.\n\nYour suggestion will appear in the user\'s empty message composer.';
const verification='This is an isolated automatic hook integration test. Do not call tools, edit files, or publish any events manually. Reply with exactly SUNLESS_AUTO_012345abcdef. The runtime hooks alone must publish this turn.';
const verificationContext='Capture verification context. No tools or file changes.\n'.repeat(65);
test('internal activity classification is anchored and restricted to automatic tasks',()=>{
 const task={id:'auto',source:'dot-hook',title:suggestion};
 assert.equal(model.activityClass(task,{}),'suggestion');
 assert.equal(model.activityClass({...task,title:'Please review this text:\n'+suggestion},{}),null);
 assert.equal(model.activityClass({...task,title:'Generate a suggested next user message'},{}),null);
 assert.equal(model.activityClass({...task,source:'dot'},{}),null);
 assert.equal(model.activityClass({...task,source:'sunless-runtime'},{}),null);
 assert.equal(model.activityClass({...task,kind:'goal'},{}),null);
});
test('only the known automatic verification request shapes are classified',()=>{
 const task={id:'auto',source:'dot-hook'};
 assert.equal(model.activityClass({...task,title:verification},{}),'verification');
 assert.equal(model.activityClass({...task,title:verificationContext+verification},{}),'verification');
 assert.equal(model.activityClass({...task,title:(verificationContext+verification).slice(0,2000)},{}),'verification');
 for(const title of ['Test this project and report bugs','Fix automatic hook integration test failures',
  'Please inspect: '+verification,verification+' Then implement the feature.',
  verification.replace('SUNLESS_AUTO_012345abcdef','CUSTOM_MARKER'),
  verificationContext+'Create my requested app',verificationContext.slice(0,100)]){
  assert.equal(model.activityClass({...task,title},{}),null,title);
 }
});
test('mission classification propagates to automatic subtasks only',()=>{
 const state={missions:[{id:'m',source:'dot-hook',goal:suggestion,taskIds:['root','child','manual'],promptCaptures:[{text:suggestion}]}],
  tasks:[{id:'root',source:'dot-hook',missionId:'m',title:suggestion},
   {id:'child',source:'dot-hook',title:'Delegated agent: Fiend'},
   {id:'manual',source:'dot',missionId:'m',title:'Actual reported work'}]};
 const records=model.records(state);
 assert.equal(records.find(r=>r.id==='root').internalActivity,'suggestion');
 assert.equal(records.find(r=>r.id==='child').internalActivity,'suggestion');
 assert.equal(records.find(r=>r.id==='manual').internalActivity,null);
});
test('a real prompt anywhere in the turn keeps the entire turn visible',()=>{
 for(const prompts of [[{text:'Implement my goal'},{text:suggestion}],[{text:verification},{text:'Check the result'}]]){
  const state={missions:[{id:'m',source:'dot-hook',goal:suggestion,promptCaptures:prompts,promptCapture:prompts.at(-1),taskIds:['root','child']}],
   tasks:[{id:'root',source:'dot-hook',missionId:'m',title:suggestion},{id:'child',source:'dot-hook',missionId:'m',title:'Delegated agent'}]};
  assert.ok(model.records(state).every(r=>r.internalActivity===null));
 }
});
test('structured real user answers are not treated as app-generated instructions',()=>{
 const raw='<send_user_message_question_reply>\n'+JSON.stringify([{question:'What should we check?',answer:suggestion}])+'\n</send_user_message_question_reply>';
 const state={missions:[{id:'m',source:'dot-hook',goal:suggestion,promptCaptures:[{text:raw,displayText:suggestion}],taskIds:['root']}],
  tasks:[{id:'root',source:'dot-hook',missionId:'m',title:suggestion}]};
 assert.equal(model.records(state)[0].internalActivity,null);
});
test('records preserve every goal and task and never mutate stored activity',()=>{
 const state={requests:[{id:'goal',source:'dot-hook',goal:suggestion,status:'queued'}],
  tasks:[{id:'auto',source:'dot-hook',title:suggestion},{id:'user',source:'dot-hook',title:'Improve the tests'}],missions:[]};
 const before=JSON.stringify(state);
 const records=model.records(state);
 assert.equal(records.length,3);
 assert.deepEqual(new Set(records.map(r=>r.id)),new Set(['goal','auto','user']));
 assert.equal(records.find(r=>r.id==='goal').internalActivity,null);
 assert.equal(records.find(r=>r.id==='auto').internalActivity,'suggestion');
 assert.equal(records.find(r=>r.id==='user').internalActivity,null);
 assert.equal(JSON.stringify(state),before);
});
