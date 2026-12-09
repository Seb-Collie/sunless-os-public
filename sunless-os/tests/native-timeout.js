const until=async(predicate,message)=>{const end=Date.now()+15000;while(Date.now()<end){if(predicate())return;await new Promise(r=>setTimeout(r,50));}throw new Error(message);};
await until(()=>window.SunlessBridge.health?.bridgeReady,'Bridge not ready');
document.querySelector('#newGoal').click();document.querySelector('#missionGoal').value='Locked fixture';document.querySelector('#delegationForm').requestSubmit();
await until(()=>document.querySelector('#delegateStatus').textContent.includes('timed out'),'Held ledger lock did not time out');
if(document.querySelector('#delegationForm button[type="submit"]').disabled)throw new Error('Submit remains locked after timeout');
return {ok:true,checks:['held lock timeout','submit recovers after timeout']};
