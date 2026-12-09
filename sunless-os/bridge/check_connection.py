#!/usr/bin/env python3
"""Read-only check of one exact message through automatic hooks and native UI.

An isolated runtime test cannot satisfy this check for another message/chat.
No events are written and no existing chat history is accessed.
"""
import argparse,datetime,hashlib,json,pathlib,subprocess,sys
from hook import normalize_prompt, prompt_answers
from sunless import DEFAULT, read_ledger
ROOT=pathlib.Path(__file__).resolve().parents[2]
def inspect(state, message, mission_id=None, received_after=None):
    normalized=normalize_prompt(message)
    digest=hashlib.sha256(normalized.encode('utf-8')).hexdigest()
    def recent(value):
        if received_after is None:return True
        try:
            return datetime.datetime.fromisoformat(value.replace('Z','+00:00')) >= datetime.datetime.fromisoformat(received_after.replace('Z','+00:00'))
        except (ValueError,TypeError,AttributeError):return False
    matches=[]
    accepted_digests=[]
    def is_answer(capture):
        if digest in capture.get('answerDigests',[]):return True
        raw=normalize_prompt(capture.get('text',''))
        if capture.get('truncated') or hashlib.sha256(raw.encode('utf-8')).hexdigest()!=capture.get('sha256'):return False
        return normalized in prompt_answers(raw)
    for mission in state.get('missions',[]):
        if mission.get('source')!='dot-hook' or mission_id and mission.get('id')!=mission_id:continue
        captures=mission.get('promptCaptures',[])
        if not captures and isinstance(mission.get('promptCapture'),dict):captures=[mission['promptCapture']]
        if any(c.get('sha256')==digest and recent(c.get('receivedAt')) for c in captures):
            matches.append((mission,'full_digest'))
        elif any(is_answer(c) and recent(c.get('receivedAt')) for c in captures):
            matches.append((mission,'structured_answer'))
            accepted_digests.extend(c['sha256'] for c in captures if is_answer(c) and recent(c.get('receivedAt')) and c.get('sha256'))
        elif any(c.get('legacy') and normalize_prompt(c.get('text',''))==normalized and recent(c.get('receivedAt')) for c in captures):
            matches.append((mission,'normalized_text'))
        elif not captures and normalize_prompt(mission.get('goal',''))==normalized and recent(mission.get('createdAt')):
            matches.append((mission,'normalized_text'))
    ids={tid for m,_ in matches for tid in m.get('taskIds',[])}
    tasks=[t for t in state.get('tasks',[]) if t.get('source')=='dot-hook' and t.get('id') in ids]
    return {'exactMessageReceived':bool(matches and tasks),'automaticTaskIds':[t['id'] for t in tasks],
            'missionIds':[m['id'] for m,_ in matches if 'id' in m],
            'promptSha256':digest,'normalizedMessage':normalized,'acceptedPromptDigests':accepted_digests,
            'promptMatch':'full_digest' if any(kind=='full_digest' for _,kind in matches) else 'structured_answer' if any(kind=='structured_answer' for _,kind in matches) else 'normalized_text' if matches else None,
            'statuses':{t['id']:t['status'] for t in tasks},'nativeReceived':None,'manualPublishing':False}
def check_native(report, native):
    ids={t['id'] for t in native.get('automaticTasks',[])}
    report['nativeReceived']=bool(report['automaticTaskIds']) and set(report['automaticTaskIds']).issubset(ids)
    report['nativePromptReceived']=None
    if 'automaticMissions' in native:
        matches=[m for m in native['automaticMissions'] if m.get('id') in report.get('missionIds',[])]
        def prompt_matches(mission):
            captures=mission.get('promptCaptures',[]) or []
            if any(p.get('sha256')==report.get('promptSha256') for p in captures):return True
            if report.get('promptMatch')=='structured_answer':return any(p.get('sha256') in report.get('acceptedPromptDigests',[]) for p in captures)
            if report.get('promptMatch')=='full_digest':return False
            return (any(p.get('legacy') and normalize_prompt(p.get('text',''))==report.get('normalizedMessage') for p in captures)
                    or normalize_prompt(mission.get('goal',''))==report.get('normalizedMessage'))
        report['nativePromptReceived']=bool(matches) and any(prompt_matches(m) for m in matches)
        report['nativeReceived']=report['nativeReceived'] and report['nativePromptReceived']
    return report

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--message',required=True,help='Exact submitted user message, not a separate test marker')
    p.add_argument('--native',action='store_true',help='Run the bundled app’s read-only diagnostic')
    p.add_argument('--mission-id',help='Restrict to one observed hook mission')
    p.add_argument('--received-after',help='Require prompt receipt at or after this ISO timestamp')
    a=p.parse_args()
    state=read_ledger(DEFAULT)
    report=inspect(state,a.message,a.mission_id,a.received_after)
    if a.native:
        run=subprocess.run([str(ROOT/'sunless-os/Sunless OS.app/Contents/MacOS/SunlessOS'),'--verify'],capture_output=True,text=True,timeout=25)
        records=[line.split('VERIFY_RESULT: ',1)[1] for line in run.stdout.splitlines() if line.startswith('VERIFY_RESULT: ')]
        if run.returncode or not records:raise RuntimeError('Native diagnostic did not return a result')
        report=check_native(report,json.loads(records[-1]))
    report['result']='pass' if report['exactMessageReceived'] and (not a.native or report['nativeReceived']) else 'fail'
    report.pop('normalizedMessage',None)
    print(json.dumps(report,indent=2));return 0 if report['result']=='pass' else 1
if __name__=='__main__':
    try:sys.exit(main())
    except (ValueError,OSError,RuntimeError,subprocess.TimeoutExpired) as error:
        print('Connection check could not finish: '+str(error),file=sys.stderr);sys.exit(2)
