#!/usr/bin/env python3
"""Real paid model integration test through the native Spire, with isolated data."""
import json,os,pathlib,shutil,subprocess,tempfile
ROOT=pathlib.Path(__file__).resolve().parents[2]
APP=ROOT/'sunless-os/Sunless OS.app/Contents/MacOS/SunlessOS'

def main():
 import argparse
 parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--nested',action='store_true');args=parser.parse_args()
 directory=pathlib.Path(tempfile.mkdtemp(prefix='sunless-test-runtime-',dir='/private/tmp'))
 script=directory/'test.js';script.write_text((pathlib.Path(__file__).parent/('native-nested-runtime.js' if args.nested else 'native-runtime.js')).read_text())
 env=dict(os.environ,SUNLESS_TEST_STORE=str(directory),SUNLESS_UI_TEST_SCRIPT=str(script))
 result=subprocess.run([str(APP),'--verify-runtime'],env=env,capture_output=True,text=True,timeout=630)
 print(result.stdout,flush=True)
 if result.returncode:raise RuntimeError(f'Native verification failed: {result.stderr}; evidence: {directory}')
 expected={'helper-one.txt':'HELPER_ONE_OK','helper-two.txt':'HELPER_TWO_OK','parent-summary.txt':'SUNLESS_TEAM_OK'} if args.nested else {'castle-proof.txt':'SUNLESS_CASTLE_OK','forge-proof.txt':'SUNLESS_FORGE_OK'}
 for name,content in expected.items():
  assert (directory/'workspace'/name).read_text().strip()==content, name+' did not contain the expected real result'
 report=json.loads(next(line.removeprefix('UI_RESULT: ') for line in result.stdout.splitlines() if line.startswith('UI_RESULT: ')))
 report.update(store=str(directory),filesVerified=list(expected))
 evidence=ROOT/('reports/nested-runtime-e2e' if args.nested else 'reports/owned-runtime-e2e');evidence.mkdir(parents=True,exist_ok=True)
 (evidence/'result.json').write_text(json.dumps(report,indent=2))
 shutil.copyfile(directory/'state.json',evidence/'state.json')
 for name in expected:shutil.copyfile(directory/'workspace'/name,evidence/name)
 if (directory/'app-result.png').exists():shutil.copyfile(directory/'app-result.png',evidence/'app-result.png')
 print(json.dumps({'ok':True,'store':str(directory),'filesVerified':list(expected),'evidence':str(evidence)}),flush=True)

if __name__=='__main__':main()
