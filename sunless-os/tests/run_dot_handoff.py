#!/usr/bin/env python3
"""Submit through the CLI; independently verify the packaged Command view."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import uuid

SOURCE = Path(__file__).resolve().parents[1]
CONTROL = SOURCE / 'bridge/control.py'


def run(app, live):
    with tempfile.TemporaryDirectory(dir='/private/tmp', prefix='sunless-test-dot-e2e-') as directory:
        store = Path(directory)
        job_id = str(uuid.uuid4())
        goal = store/'goal.txt'
        goal.write_text('Reply with the exact words SUNLESS DOT HELLO.' if live else 'Draft a short thank-you note.')
        check = store/'test.js'
        check.write_text((SOURCE/'tests/native-dot-handoff.js').read_text().replace('__TEST_JOB_UUID__',job_id)
                         .replace('__TEST_RESULT__','SUNLESS DOT HELLO' if live else 'No external model was called'))
        env = dict(os.environ,SUNLESS_TEST_STORE=directory,SUNLESS_UI_TEST_SCRIPT=str(check))
        options = [] if live else ['--simulate-provider']
        with subprocess.Popen([str(app),'--verify-runtime',*options],env=env,
                              stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True) as process:
            try:
                def call(*args):
                    return subprocess.run([sys.executable,'-B',str(CONTROL),'--store',directory,*args],
                                          capture_output=True,text=True,timeout=26)
                deadline = time.monotonic() + 10
                while time.monotonic() < deadline and process.poll() is None:
                    status = call('status')
                    if status.returncode == 0:
                        response = json.loads(status.stdout)
                        if response['ready'] and 'job-receipt' in response['features']:
                            break
                    time.sleep(.15)
                else:
                    raise RuntimeError('Packaged post-upgrade bridge did not become ready.')
                submit = call('submit','--provider','auto','--goal-file',str(goal),'--id',job_id)
                if submit.returncode:
                    raise RuntimeError('Submission was not acknowledged; no automatic resend.')
                if json.loads(submit.stdout).get('requestId') != job_id:
                    raise RuntimeError('Submission receipt had the wrong job ID.')
                receipt = call('wait','--id',job_id,'--timeout','22')
                if receipt.returncode:
                    status_only = json.loads(receipt.stdout) if receipt.stdout.lstrip().startswith('{') else {}
                    raise RuntimeError('The matching job receipt did not confirm completion: ' +
                                       str(status_only.get('status') or status_only.get('error',{}).get('code') or receipt.returncode))
                job = json.loads(receipt.stdout)
                if job.get('status') != 'complete' or job.get('resolvedProvider') != 'grok-build':
                    raise RuntimeError('Unexpected outcome: ' + str(job.get('status')))
                output, errors = process.communicate(timeout=25)
                if process.returncode:
                    raise RuntimeError(output + errors)
                report = json.loads(next(line.removeprefix('UI_RESULT: ') for line in output.splitlines()
                                         if line.startswith('UI_RESULT: ')))
                assert report['jobId'] == job_id and report['displayedInCommand']
                print(json.dumps(dict(report,live=live,cliReceiptVerified=True)))
            finally:
                if process.poll() is None:
                    process.terminate()
                    try:
                        process.wait(timeout=8)
                    except subprocess.TimeoutExpired:
                        process.kill()
                        process.wait()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--app', type=Path, required=True)
    parser.add_argument('--live', action='store_true', help='One billable synthetic text run; requires authorization')
    args = parser.parse_args()
    run(args.app,args.live)
