#!/usr/bin/env python3
"""Local event ledger for Sunless OS. No server, credentials, or network."""
import argparse, datetime, fcntl, json, os, pathlib, sys, tempfile, uuid
from locations import ROOT, live_store
from provider_router import AUTOMATIC
DEFAULT = live_store()
AGENTS = {'saint':0,'serpent':1,'nightmare':2,'fiend':3,'mimic':4,'wisp':5,'sunless':6}
HUBS = {0:1,1:2,2:5,3:4,4:3,5:2,6:0}
STATES = ['queued','working','blocked','complete','failed','cancelled']
def now(): return datetime.datetime.now(datetime.timezone.utc).isoformat()
from storage import mutate, read as read_ledger, valid_spire_attempt, valid_spire_workspace

def event(s,kind,task_id,detail):s['events'].append({'at':now(),'kind':kind,'taskId':task_id,'detail':detail})

def goal_fields(goal, hubs, provider='codex'):
    selected = [int(value) for value in hubs.split(',') if value]
    if (not goal.strip() or len(goal) > 2000 or provider not in AUTOMATIC
            or (provider == 'codex' and not selected) or any(value not in range(1, 6) for value in selected)
            or (provider == 'grok-build' and selected)):
        raise ValueError('Invalid goal or workspace selection')
    return goal.strip(), list(dict.fromkeys(selected))

def artifact_paths(paths):
    result = []
    for path in paths:
        resolved = pathlib.Path(path).resolve()
        if not resolved.is_relative_to(ROOT):
            raise ValueError('Artifact must be inside this project')
        if not resolved.is_file():
            raise ValueError('Artifact must be an existing file')
        if str(resolved) not in result:
            result.append(str(resolved))
    return result

def request_defaults(request):
    for key in ('taskIds', 'missionIds', 'artifacts', 'history', 'verificationStages'):
        request.setdefault(key, [])
    request.setdefault('provider', 'codex')
    request.setdefault('detail', '')
    request.setdefault('outcome', None)

def request_history(request, action):
    # Snapshot each explicit transition so retries retain prior outcomes and links.
    record = {key: request.get(key) for key in ('status', 'goal', 'hubs', 'provider', 'resolvedProvider', 'routingReason', 'detail', 'outcome', 'taskIds', 'missionIds', 'artifacts', 'owner', 'verificationStages')}
    record.update(at=now(), action=action)
    request['history'].append(json.loads(json.dumps(record)))

def change_request(state, request, action, detail):
    request['detail'] = detail
    request['updatedAt'] = now()
    request_history(request, action)
    event(state, action, request['id'], detail)
    return request

def retry_request(state, request_id):
    from bounded_verification import already_attempted
    r = next((item for item in state['requests'] if item['id'] == request_id), None)
    if not r:
        raise ValueError('Unknown request')
    request_defaults(r)
    if not r['history']:
        request_history(r, 'legacy-state')
    if r['status'] not in ('failed', 'cancelled'):
        raise ValueError('Only failed or cancelled goals can be retried')
    if r.get('boundedVerification') and already_attempted(r):
        raise ValueError('This bounded verification goal cannot be retried')
    r['status'] = 'queued'
    r['outcome'] = None
    r.pop('owner', None)
    r.pop('claimedAt', None)
    return change_request(state, r, 'request-retried', 'Goal queued for another attempt')

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--store',default=str(DEFAULT));sub=p.add_subparsers(dest='command',required=True)
    start=sub.add_parser('start');start.add_argument('--id');start.add_argument('--agent',choices=AGENTS,required=True);start.add_argument('--title',required=True);start.add_argument('--mission');start.add_argument('--source',default='dot');start.add_argument('--detail',default='Task accepted');start.add_argument('--status',choices=STATES,default='working')
    update=sub.add_parser('update');update.add_argument('id');update.add_argument('--status',choices=STATES);update.add_argument('--detail',required=True);update.add_argument('--artifact',action='append',default=[])
    mission=sub.add_parser('mission');mission.add_argument('--id');mission.add_argument('--goal',required=True)
    for entrypoint in ('request', 'request-spire'):
        request = sub.add_parser(entrypoint)
        request.add_argument('--goal', required=True)
        request.add_argument('--hubs', required=True)
        request.add_argument('--provider', choices=sorted(AUTOMATIC), default='codex')
        if entrypoint == 'request-spire':
            # The bundled native Spire invokes this distinct transaction.
            # Ordinary CLI requests and provider records never receive a stamp.
            request.add_argument('--attempt-token', required=True)
            request.add_argument('--workspace-scope', required=True)
    sub.add_parser('status');sub.add_parser('requests')
    claim=sub.add_parser('claim');claim.add_argument('id');claim.add_argument('--owner')
    edit=sub.add_parser('request-edit');edit.add_argument('id');edit.add_argument('--goal',required=True);edit.add_argument('--hubs',required=True)
    cancel=sub.add_parser('request-cancel');cancel.add_argument('id')
    link=sub.add_parser('request-link');link.add_argument('id');link.add_argument('--task',action='append',default=[]);link.add_argument('--mission',action='append',default=[])
    outcome=sub.add_parser('request-outcome');outcome.add_argument('id');outcome.add_argument('--status',choices=['working','blocked','complete','failed'],required=True);outcome.add_argument('--detail',required=True);outcome.add_argument('--artifact',action='append',default=[])
    retry=sub.add_parser('request-retry');retry.add_argument('id')
    a=p.parse_args()
    if a.command in ['status','requests']:
        s=read_ledger(a.store)
        print(json.dumps(s.get('requests',[]) if a.command=='requests' else s,ensure_ascii=False));return
    def apply(s):
        if a.command in ('request', 'request-spire'):
            goal,hubs=goal_fields(a.goal,a.hubs,a.provider)
            r={'id':str(uuid.uuid4()),'goal':goal,'hubs':hubs,'provider':a.provider,'status':'queued','createdAt':now()}
            if a.command == 'request-spire':
                if not valid_spire_attempt(a.attempt_token) or not valid_spire_workspace(a.workspace_scope):
                    raise ValueError('Invalid Spire save attempt')
                if any(item.get('spireAcceptance', {}).get('attemptToken') == a.attempt_token
                       for item in s['requests']):
                    # Reject replay, even for identical content. A receipt
                    # lookup must never be mistaken for a new runtime launch.
                    raise ValueError('Duplicate Spire save attempt; review the recorded goal')
                r['intake'] = 'spire'
                r['spireAcceptance'] = {'attemptToken': a.attempt_token, 'acceptedAt': r['createdAt'],
                                        'workspaceScope': a.workspace_scope}
            request_defaults(r);s['requests'].append(r)
            return change_request(s,r,'request','Goal saved and queued')
        if a.command=='mission':
            mid=a.id or str(uuid.uuid4());existing=next((m for m in s['missions'] if m['id']==mid),None)
            if existing:return existing
            m={'id':mid,'goal':a.goal,'taskIds':[],'createdAt':now(),'source':'dot'};s['missions'].append(m);event(s,'mission',mid,a.goal);return m
        if a.command=='start':
            tid=a.id or str(uuid.uuid4());existing=next((t for t in s['tasks'] if t['id']==tid),None)
            if existing:return existing
            if a.mission and not any(m['id']==a.mission for m in s['missions']):raise ValueError('Unknown mission')
            t={'id':tid,'agent':AGENTS[a.agent],'title':a.title,'status':a.status,'detail':a.detail,'source':a.source,'missionId':a.mission,'createdAt':now(),'updatedAt':now(),'artifacts':[],'progress':None};s['tasks'].append(t)
            if a.mission:next(m for m in s['missions'] if m['id']==a.mission)['taskIds'].append(tid)
            event(s,'started',tid,a.detail);return t
        if a.command=='update':
            t=next((t for t in s['tasks'] if t['id']==a.id),None)
            if not t:raise ValueError('Unknown task')
            if a.status:t['status']=a.status
            t['detail']=a.detail;t['updatedAt']=now()
            for artifact in a.artifact:
                resolved=pathlib.Path(artifact).resolve()
                if not resolved.is_relative_to(ROOT):raise ValueError('Artifact must be inside this project')
                if not resolved.exists():raise ValueError('Artifact does not exist')
                if str(resolved) not in t['artifacts']:t['artifacts'].append(str(resolved))
            event(s,t['status'],t['id'],a.detail);return t
        if a.command=='claim' or a.command.startswith('request-'):
            r=next((r for r in s['requests'] if r['id']==a.id),None)
            if not r:raise ValueError('Unknown request')
            request_defaults(r)
            if not r['history']:request_history(r,'legacy-state')
            if a.command=='claim':
                if r['status']!='queued':raise ValueError('Request already claimed or no longer queued')
                if a.owner is not None and (not a.owner.strip() or len(a.owner)>200):raise ValueError('Invalid owner')
                r['status']='claimed';r['claimedAt']=now()
                if a.owner:r['owner']=a.owner.strip()
                return change_request(s,r,'claimed','Dot claimed the goal')
            if a.command=='request-edit':
                if r['status']!='queued':raise ValueError('Only queued goals can be edited')
                r['goal'],r['hubs']=goal_fields(a.goal,a.hubs,r['provider'])
                return change_request(s,r,'request-edited','Queued goal updated')
            if a.command=='request-cancel':
                if r['status']!='queued':raise ValueError('Only queued goals can be cancelled')
                r['status']='cancelled'
                return change_request(s,r,'request-cancelled','Queued goal cancelled')
            if a.command=='request-retry':
                return retry_request(s, a.id)
            if r['status'] not in ('claimed','working','blocked'):raise ValueError('Goal must be claimed, working, or blocked')
            if a.command=='request-link':
                if not a.task and not a.mission:raise ValueError('Provide at least one task or mission')
                if any(tid not in {t['id'] for t in s['tasks']} for tid in a.task):raise ValueError('Unknown task')
                if any(mid not in {m['id'] for m in s['missions']} for mid in a.mission):raise ValueError('Unknown mission')
                r['taskIds']=list(dict.fromkeys(r['taskIds']+a.task))
                r['missionIds']=list(dict.fromkeys(r['missionIds']+a.mission))
                return change_request(s,r,'request-linked','Goal linked to observed work')
            if a.command=='request-outcome':
                if not a.detail.strip() or len(a.detail)>4000:raise ValueError('Provide an outcome detail of 1–4000 characters')
                artifacts=artifact_paths(a.artifact)
                r['status']=a.status;r['artifacts']=list(dict.fromkeys(r['artifacts']+artifacts))
                r['outcome']={'status':a.status,'detail':a.detail.strip(),'at':now()} if a.status in ('complete','failed') else None
                return change_request(s,r,'request-'+a.status,a.detail.strip())
    try:print(json.dumps(mutate(a.store,apply),ensure_ascii=False))
    except (ValueError,OSError,json.JSONDecodeError) as e:p.exit(1,str(e)+'\n')
if __name__=='__main__':main()
