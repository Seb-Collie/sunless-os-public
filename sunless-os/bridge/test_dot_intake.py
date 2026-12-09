"""Exercise the same owner-only socket protocol used by the Dot."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import uuid

from control import LocalControl, call
from providers import SimulatedProvider
from runtime import Runtime
import sunless


class DotIntakeTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='sunless-test-dot-intake-', dir='/private/tmp')
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)/'workspace'
        self.root.mkdir()
        self.store = Path(self.temp.name)/'store'
        self.events = []
        self.runtime = Runtime(self.store, self.root, self.events.append, provider=SimulatedProvider())
        self.addCleanup(self.runtime.close)
        self.control = LocalControl(self.runtime)
        self.addCleanup(self.control.close)

    def command(self, *args):
        return subprocess.run([sys.executable,'-B',str(Path(__file__).with_name('control.py')),
                               '--store',str(self.store),*args],capture_output=True,text=True,timeout=12)

    def test_auto_submit_wait_and_exact_retry(self):
        ident=str(uuid.uuid4())
        goal=Path(self.temp.name)/'goal.txt'
        goal.write_text('Draft a short thank-you note with DOT_LOCAL_FIXTURE')
        args=['submit','--goal-file',str(goal),'--id',ident,'--provider','auto']
        submitted=self.command(*args)
        self.assertEqual(submitted.returncode,0,submitted.stderr or submitted.stdout)
        result=self.command('wait','--id',ident,'--timeout','8')
        self.assertEqual(result.returncode,0,result.stderr or result.stdout)
        raw=json.loads(result.stdout)
        receipt=raw.get('job',raw)
        self.assertEqual(receipt.get('id',receipt.get('requestId')),ident)
        self.assertEqual(receipt['status'],'complete')
        self.assertEqual(receipt.get('resolvedProvider'),'grok-build')
        self.assertIn('No external model was called',receipt['outcome']['detail'])
        self.assertNotIn('DOT_LOCAL_FIXTURE',result.stdout)
        duplicate=self.command(*args)
        self.assertEqual(duplicate.returncode,0,duplicate.stderr or duplicate.stdout)
        self.assertTrue(json.loads(duplicate.stdout)['duplicate'])
        self.assertEqual(len(sunless.read_ledger(self.store)['requests']),1)

    def test_duplicate_changed_scope_and_manual_approval_are_rejected(self):
        ident=str(uuid.uuid4())
        submit={'action':'submit','id':ident,'provider':'auto','goal':'Draft a note','hubs':[]}
        self.assertTrue(call(self.store,submit)['ok'])
        self.assertFalse(call(self.store,{**submit,'provider':'grok-build'})['ok'])
        self.assertFalse(call(self.store,{'action':'approve','id':ident})['ok'])
        self.assertEqual(len(sunless.read_ledger(self.store)['requests']),1)

    def test_status_rejects_nonlocal_job_and_timeout_does_not_resubmit(self):
        ui_id=str(uuid.uuid4())
        job_id=str(uuid.uuid4())
        def existing(state):
            for ident, intake in ((ui_id,{}),(job_id,{'intake':'local-control'})):
                request={'id':ident,'goal':'Hidden text','hubs':[],'provider':'auto','status':'queued',**intake}
                sunless.request_defaults(request)
                state['requests'].append(request)
        sunless.mutate(self.store,existing)
        nonlocal_result=self.command('job','--id',ui_id)
        self.assertNotEqual(nonlocal_result.returncode,0)
        self.assertNotIn('Hidden text',nonlocal_result.stdout)
        unknown_result=self.command('job','--id',str(uuid.uuid4()))
        self.assertNotEqual(unknown_result.returncode,0)
        wait=self.command('wait','--id',job_id,'--timeout','1')
        self.assertEqual(wait.returncode,2,wait.stderr or wait.stdout)
        self.assertTrue(json.loads(wait.stdout)['timedOut'])
        self.assertEqual(len(sunless.read_ledger(self.store)['requests']),2)
