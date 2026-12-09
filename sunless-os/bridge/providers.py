"""Small single-job provider contract. The simulation never calls a model or runs tools."""
from dataclasses import dataclass
from typing import Callable, Protocol
import time
import json
from pathlib import Path
import shutil
import os
import subprocess
import sys
import tempfile

from bounded_verification import VERIFICATION_PROMPT_PREFIX


@dataclass(frozen=True)
class ProviderResult:
    summary: str


class JobProvider(Protocol):
    label: str

    def run(self, goal: str, check_cancel: Callable[[], None]) -> ProviderResult: ...


class SimulatedProvider:
    label = 'Simulated provider'

    def run(self, goal, check_cancel):
        # Keep progress observable in the native UI; let the cancellation check interrupt the wait.
        duration = 8 if goal == '[simulate cancellation]' else 1.8
        deadline = time.monotonic() + duration
        while time.monotonic() < deadline:
            check_cancel()
            time.sleep(.05)
        check_cancel()
        if goal == '[simulate failure]':
            raise ValueError('Intentional test failure. No external model was called.')
        if isinstance(goal, str) and goal.startswith(VERIFICATION_PROMPT_PREFIX):
            return ProviderResult(json.dumps({'verdict': 'verified', 'summary': 'Simulated verification passed.'}))
        return ProviderResult('Test completed. No external model was called.')


GROK_BUILD_GOAL = 'Verify Grok Build using the read-only fixture'


class GrokBuildReadOnlyProvider:
    """One approved read-only synthetic verification; never sends a Spire goal or project file."""
    label = 'Grok Build · live read-only'
    script = Path(__file__).with_name('grok-build') / 'read-only-smoke.mjs'

    def __init__(self, store=None):
        self.used = False
        self._ledger_store = Path(store).resolve() if store is not None else None

    def run(self, goal, check_cancel):
        if goal != GROK_BUILD_GOAL:
            raise ValueError('This verification build only accepts the synthetic read-only goal.')
        check_cancel()
        if self.used:
            raise ValueError('The approved live verification has already been attempted.')
        self.used = True
        return self._execute(check_cancel)

    def _execute(self, check_cancel, prompt=None):
        node = shutil.which('node') or '/usr/local/bin/node'
        command = [node, str(self.script)] + (['--text'] if prompt is not None else [])
        with tempfile.TemporaryDirectory(prefix='sunless-build-fixture-') as directory:
            popen_kw = dict(cwd=directory, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                            stderr=subprocess.DEVNULL, text=True)
            if prompt is not None and self._ledger_store is not None:
                child_env = os.environ.copy()
                child_env['SUNLESS_LEDGER_STORE'] = str(self._ledger_store)
                child_env['SUNLESS_BRIDGE_PYTHON'] = sys.executable
                popen_kw['env'] = child_env
            child = subprocess.Popen(command, **popen_kw)
            pending_input = prompt or ''
            try:
                deadline = time.monotonic() + 90
                while True:
                    check_cancel()
                    if time.monotonic() >= deadline:
                        raise TimeoutError('The provider did not confirm a result; do not retry automatically.')
                    try:
                        input_text, pending_input = pending_input, None
                        output, _ = child.communicate(input=input_text, timeout=.2)
                        break
                    except subprocess.TimeoutExpired:
                        pass
                check_cancel()
                lines = [line.removeprefix('SUNLESS_RESULT ') for line in output.splitlines()
                         if line.startswith('SUNLESS_RESULT ')]
                if len(lines) != 1:
                    raise ValueError('The SDK returned no confirmed result.')
                result = json.loads(lines[0])
                if child.returncode or not result.get('runId') or not result.get('summary'):
                    raise ValueError(result.get('error', 'The SDK did not confirm success.'))
                return ProviderResult(result['summary'])
            finally:
                if child.poll() is None:
                    child.terminate()
                    try:
                        child.communicate(timeout=5)
                    except subprocess.TimeoutExpired:
                        child.kill()
                        child.communicate()


class GrokBuildTextProvider(GrokBuildReadOnlyProvider):
    """Explicit opt-in, prompt only. No project files, hosted workspace, or tools."""
    label = 'Grok Build'

    def __init__(self, store=None):
        super().__init__(store)

    @classmethod
    def configured(cls):
        installed = cls.script.parent / 'node_modules/@cursor/sdk/package.json'
        signed_in = bool(os.environ.get('CURSOR_API_KEY')) or (Path.home()/'.cursor/sdk/auth.json').is_file()
        return installed.is_file() and signed_in

    def run(self, goal, check_cancel):
        if not isinstance(goal, str) or not goal.strip() or len(goal) > 2000:
            raise ValueError('Enter a valid Grok Build prompt.')
        check_cancel()
        return self._execute(check_cancel, prompt=goal)
