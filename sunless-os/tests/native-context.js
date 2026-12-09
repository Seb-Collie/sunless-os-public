// Native WebKit reading-context check. All records are isolated, in-page fixtures.
const $=selector=>document.querySelector(selector);
const assert=(value,message)=>{if(!value)throw new Error(message);};
const now=new Date().toISOString();
const goal={id:'context-goal',goal:'Native context fixture',status:'complete',source:'dot',updatedAt:now,taskIds:['context-task'],history:Array.from({length:24},(_,i)=>({id:`event-${i}`,status:'working',at:now,detail:`Recorded event ${i}. `+'Receipt text for reading-position verification. '.repeat(12)}))};
const state={revision:1,requests:[goal],tasks:[{id:'context-task',title:'Native linked task',status:'complete',source:'dot-hook',agent:3,updatedAt:now,artifacts:[]}],missions:[],events:[]};
const receive=()=>window.dispatchEvent(new CustomEvent('sunless:state',{detail:state}));
receive();SunlessCommand.open('goal',goal.id);
$('#workSearch').value='context';$('#workSearch').dispatchEvent(new Event('input'));
$('#workKind').value='goal';$('#workKind').dispatchEvent(new Event('change'));
$('#workFilters [data-bucket="finished"]').click();
const summary=$('.goal-history summary');$('.goal-history').open=true;summary.focus({preventScroll:true});
const receipt=$('[data-read-key="receipt:event-8"]');receipt.scrollIntoView({block:'center'});
const position=receipt.getBoundingClientRect().top;
receive();assert(summary===$('.goal-history summary'),'Unchanged native detail was replaced');
goal.history.push({id:'event-24',status:'complete',at:now,detail:'New recorded evidence. '.repeat(30)});receive();
assert($('.goal-history').open,'Native history collapsed');
assert(Math.abs($('[data-read-key="receipt:event-8"]').getBoundingClientRect().top-position)<2,'Native receipt moved');
assert(document.activeElement===$('.goal-history summary'),'Native evidence focus lost');
$('#workDetail [data-linked]').click();assert($('#workDetail h2').textContent==='Native linked task','Native linked navigation failed');
assert($('#workDetail').textContent.includes('Turn ended'),'Native hook semantics changed');
$('#workBack').click();assert($('#workSearch').value==='context'&&$('#workKind').value==='goal','Native Back lost filters');
assert($('.goal-history').open&&Math.abs($('[data-read-key="receipt:event-8"]').getBoundingClientRect().top-position)<2,'Native Back lost reading position');
assert(document.activeElement===$('.goal-history summary'),'Native Back lost focus');
const roomBefore=SunlessUI.getWorkspace();
$('#workFilters button').focus();document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'2',bubbles:true}));
assert(!$('#commandCenter').hidden&&SunlessUI.getWorkspace()===roomBefore,'Command shortcut escaped');
SunlessQuickFind.open();$('#quickClose').focus();document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'6',bubbles:true}));
assert(SunlessUI.getWorkspace()===roomBefore,'Finder shortcut escaped');SunlessQuickFind.close();
SunlessUI.enterWorkspace(4);
for(let id=0;id<7;id++){
 SunlessUI.inspectShadow(id);await new Promise(resolve=>setTimeout(resolve,40));const panel=$('#panel');
 assert(getComputedStyle(panel).getPropertyValue('--inspection-scene').includes('assets/interiors/'),'Native portrait theme missing');
 assert(getComputedStyle(panel).display==='grid','Native inspection layout unavailable');
 SunlessUI.closePanel();
}
return {ok:true,inspectionThemes:7,shortcutIsolation:true,local:location.protocol==='file:',ledgerWrites:0,checks:['Native unchanged detail preservation','Expanded history','Stable receipt position on update','Keyboard focus','Linked navigation and Back','Filters restored','Truthful turn-ended label']};
