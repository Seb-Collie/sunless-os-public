#!/usr/bin/env python3
"""Real local-runtime → trusted hooks → ledger → native app test.

Never invokes hook.py or the ledger mutation CLI. Creates only an ephemeral,
read-only test turn and asks the model to return a unique marker without tools.
Uses the signed runtime bundled with the desktop app, not a shell PATH alias.
"""
import argparse,json,pathlib,subprocess,uuid,time,sys,hashlib
from check_connection import inspect, check_native
from sunless import DEFAULT, read_ledger
ROOT=pathlib.Path(__file__).resolve().parents[2]
RUNTIME=pathlib.Path('/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex')
APP=ROOT/'sunless-os/Sunless OS.app/Contents/MacOS/SunlessOS'
def verify_native(task_id, report, result_digest):
    result=subprocess.run([str(APP),'--verify'],capture_output=True,text=True,timeout=25)
    lines=[line.split('VERIFY_RESULT: ',1)[1] for line in result.stdout.splitlines() if line.startswith('VERIFY_RESULT: ')]
    if result.returncode or not lines:raise RuntimeError('Native verification did not return a result')
    native=json.loads(lines[-1])
    if not any(t['id']==task_id and t['status']=='complete' for t in native.get('automaticTasks',[])):raise RuntimeError('Native app did not ingest this automatic completion')
    observed=next(t for t in native['automaticTasks'] if t['id']==task_id)
    if not any(r.get('sha256')==result_digest for r in observed.get('resultCaptures',[])):
        raise RuntimeError('Native app did not ingest the actual final response')
    checked=check_native(dict(report),native)
    if not checked.get('nativePromptReceived'):raise RuntimeError('Native app did not ingest the exact prompt capture')
    return {'bridge':native.get('bridge'),'taskId':task_id,'status':'complete','promptReceived':checked['nativePromptReceived'],'resultReceived':True}
def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--verify-existing-marker',help='Verify a previously executed real test marker without creating another turn')
    parser.add_argument('--long-prompt',action='store_true',help='Verify full prompt identity beyond the 2,000-character display preview')
    args=parser.parse_args()
    marker=args.verify_existing_marker or 'SUNLESS_AUTO_'+uuid.uuid4().hex[:12]
    matched=None
    prompt='This is an isolated automatic hook integration test. Do not call tools, edit files, or publish any events manually. Reply with exactly '+marker+'. The runtime hooks alone must publish this turn.'
    if args.long_prompt:
        prompt=('Capture verification context. No tools or file changes.\n'*65)+prompt
    if not args.verify_existing_marker:
        run=subprocess.run([str(RUNTIME),'exec','--ephemeral','--json','--color','never','--sandbox','read-only','--cd',str(ROOT),prompt],capture_output=True,text=True,timeout=90)
        matched=False
        for line in run.stdout.splitlines():
            try: item=json.loads(line).get('item',{})
            except ValueError: continue
            if item.get('type')=='agent_message' and item.get('text','').strip()==marker:matched=True
        if run.returncode or not matched:raise RuntimeError('Real runtime turn failed or returned a different marker')
    deadline=time.monotonic()+10
    task=None
    while time.monotonic()<deadline:
        state=read_ledger(DEFAULT)
        report=inspect(state,prompt)
        ids=set(report['automaticTaskIds'])
        task=next((t for t in state['tasks'] if t['id'] in ids and t.get('source')=='dot-hook' and t['status']=='complete'),None)
        if task:break
        time.sleep(.2)
    if not task:raise RuntimeError('No automatic completion arrived for the real test marker')
    result_digest=hashlib.sha256(marker.encode('utf-8')).hexdigest()
    if not any(r.get('sha256')==result_digest and r.get('text')==marker for r in task.get('resultCaptures',[])):
        raise RuntimeError('Turn ended but its actual final response was not captured')
    result={'marker':marker,'modelReplyMatched':matched,'automaticTaskId':task['id'],'automaticSource':task['source'],'promptMatch':report['promptMatch'],'promptCharacters':len(prompt),'native':verify_native(task['id'],report,result_digest),'manualPublishing':False}
    print(json.dumps(result,indent=2))
if __name__=='__main__':
    try:main()
    except (RuntimeError,OSError,ValueError,subprocess.TimeoutExpired) as exc:
        print('Automatic verification failed: '+str(exc),file=sys.stderr);sys.exit(1)
