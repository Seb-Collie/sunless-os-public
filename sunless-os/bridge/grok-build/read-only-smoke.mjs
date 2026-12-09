import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { Agent, Cursor, JsonlLocalAgentStore, readOnlyFs, tempFs } from '@cursor/sdk';
import { createSdkActivityControl, runOutcomeIdMatches } from './sdk-activity.mjs';

const root = process.cwd();
const textMode=process.argv.includes('--text');
const proof = 'SUNLESS-' + randomUUID();
const ledgerStore = process.env.SUNLESS_LEDGER_STORE;
let agent, run, interrupted = false;
let activityControl = null;
/** @type {string | undefined} */
let acceptedRunId;
const UNCONFIRMED_OUTCOME = 'The SDK did not confirm the read-only test outcome.';
process.on('SIGTERM', () => { interrupted = true; void run?.cancel().catch(() => {}); });

function safeError(error) {
  const value = String(error?.message || '');
  if (/\b(401|403)\b|unauthori[sz]ed|authentication/i.test(value)) return 'SDK authorization was rejected.';
  if (/\b429\b|quota|usage limit|rate limit/i.test(value)) return 'Grok Build did not have usage available for this test.';
  return 'The SDK did not complete the read-only test.';
}

try {
  const authorization = await Cursor.auth.status();
  if (authorization.status !== 'logged-in' && !process.env.CURSOR_API_KEY) {
    throw { safe: 'Authorize the Grok Build SDK before using this provider.' };
  }
  if (interrupted) throw { safe: 'Stopped before contacting Grok Build.' };
  const prompt = textMode ? readFileSync(0,'utf8') : 'Read /fixture.txt. Return only the exact verification marker from that file.';
  if (!prompt.trim() || [...prompt].length > 2000) throw { safe: 'The prompt is empty or too long.' };
  agent = await Agent.create({
    model: { id: 'composer-2.5' },
    tools: textMode ? [] : ['read'],
    local: {
      cwd: root, store: new JsonlLocalAgentStore(join(root, 'sdk-state')),
      fs: readOnlyFs(tempFs(textMode ? {} : { '/fixture.txt': 'The test verification marker is ' + proof + '.\n' })),
      settingSources: [], loadParentRules: false, enableAgentRetries: false,
    },
  });
  if (interrupted) throw { safe: 'Stopped before submitting the test.' };
  run = await agent.send(prompt);
  acceptedRunId = typeof run?.id === 'string' && run.id.length > 0 ? run.id : undefined;
  if (!acceptedRunId) throw { safe: UNCONFIRMED_OUTCOME };
  if (ledgerStore) {
    activityControl = createSdkActivityControl({
      store: ledgerStore,
      runId: acceptedRunId,
      python: process.env.SUNLESS_BRIDGE_PYTHON,
    });
    await activityControl.start();
  }
  if (interrupted) await run.cancel();
  let outcome;
  try {
    outcome = await run.wait();
  } finally {
    if (activityControl) {
      if (outcome !== undefined) await activityControl.terminal(outcome);
      else activityControl.stop();
    }
  }
  if (!runOutcomeIdMatches(acceptedRunId, outcome)) {
    throw { safe: UNCONFIRMED_OUTCOME };
  }
  if (outcome.status !== 'finished') {
    throw { safe: interrupted ? 'Read-only test was stopped.' : safeError(outcome.error) };
  }
  const answer = String(outcome.result || '').trim();
  if (!answer || (!textMode && !answer.includes(proof))) {
    throw { safe: 'Grok Build responded but did not return the verification marker.' };
  }
  console.log('SUNLESS_RESULT ' + JSON.stringify({
    summary: textMode ? answer.slice(0, 3700) : 'Live read-only test passed: Grok Build read the synthetic fixture and returned its exact marker.',
    runId: acceptedRunId,
  }));
} catch (error) {
  if (activityControl) activityControl.stop();
  console.log('SUNLESS_RESULT ' + JSON.stringify({ error: error?.safe || safeError(error) }));
  process.exitCode = 1;
} finally {
  if (activityControl) activityControl.stop();
  if (agent) await agent[Symbol.asyncDispose]();
}
