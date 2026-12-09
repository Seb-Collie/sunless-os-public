import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
const WRITER_SCRIPT = join(MODULE_DIR, '..', 'external_activity.py');
export const SDK_ACTIVITY_LABEL = 'Grok Build task';
const HEARTBEAT_MS = 12_000;
const WRITER_CHILD_MS = 750;

function terminalStateForOutcome(outcome) {
  if (!outcome || typeof outcome !== 'object') return null;
  const status = outcome.status;
  if (status === 'finished') return 'completed';
  if (status === 'cancelled') return 'cancelled';
  if (status === 'failed' || outcome.error) return 'failed';
  return null;
}

/** @param {string} acceptedRunId @param {{ id?: string } | null | undefined} outcome */
export function runOutcomeIdMatches(acceptedRunId, outcome) {
  if (typeof acceptedRunId !== 'string' || acceptedRunId.length === 0) return false;
  const outcomeId = outcome?.id;
  if (typeof outcomeId !== 'string' || outcomeId.length === 0) return false;
  return acceptedRunId === outcomeId;
}

export function spawnActivityWrite({ python, store, runId, state, heartbeat = false }, deps = {}) {
  const spawnFn = deps.spawn ?? spawn;
  const clearTimeoutFn = deps.clearTimeout ?? clearTimeout;
  const setTimeoutFn = deps.setTimeout ?? setTimeout;
  const writerChildMs = Math.min(deps.writerChildMs ?? WRITER_CHILD_MS, WRITER_CHILD_MS);
  return new Promise((resolve) => {
    const executable = python || 'python3';
    const args = [
      WRITER_SCRIPT,
      '--store',
      store,
      'write',
      '--source',
      'sdk',
      '--task-id',
      runId,
      '--label',
      SDK_ACTIVITY_LABEL,
      '--state',
      state,
    ];
    if (heartbeat) args.push('--heartbeat');
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    let child;
    try {
      child = spawnFn(executable, args, { stdio: 'ignore', shell: false });
    } catch {
      finish(false);
      return;
    }
    const killTimer = setTimeoutFn(() => {
      try {
        child.kill();
      } catch {
        /* ignore */
      }
      finish(false);
    }, writerChildMs);
    child.on('error', () => {
      clearTimeoutFn(killTimer);
      finish(false);
    });
    child.on('close', (code) => {
      clearTimeoutFn(killTimer);
      finish(code === 0);
    });
  });
}

/**
 * @param {{ store: string, runId: string, python?: string }} options
 * Caller must pass an accepted SDK run id and a configured ledger store path only.
 */
export function createSdkActivityControl(options, deps = {}) {
  const { store, runId, python } = options;
  if (!store || !runId) {
    return { start: async () => {}, terminal: async () => {}, stop: () => {} };
  }
  const write = deps.writeObservation
    ?? ((state, heartbeat) => spawnActivityWrite({ python, store, runId, state, heartbeat }, deps));
  const setIntervalFn = deps.setInterval ?? setInterval;
  const clearIntervalFn = deps.clearInterval ?? clearInterval;
  const heartbeatMs = deps.heartbeatMs ?? HEARTBEAT_MS;
  let heartbeatTimer = null;
  let stopped = false;
  let terminalized = false;

  const safeWrite = async (state, heartbeat) => {
    try {
      await write(state, heartbeat);
    } catch {
      /* ignore */
    }
  };

  const stopHeartbeats = () => {
    stopped = true;
    if (heartbeatTimer !== null) {
      clearIntervalFn(heartbeatTimer);
      heartbeatTimer = null;
    }
  };

  const start = async () => {
    if (terminalized) return;
    stopHeartbeats();
    stopped = false;
    await safeWrite('running', true);
    if (stopped || terminalized) return;
    heartbeatTimer = setIntervalFn(() => {
      if (!stopped && !terminalized) void safeWrite('running', true);
    }, heartbeatMs);
  };

  const terminal = async (outcome) => {
    if (terminalized) return;
    terminalized = true;
    stopHeartbeats();
    if (!runOutcomeIdMatches(runId, outcome)) return;
    const state = terminalStateForOutcome(outcome);
    if (state) await safeWrite(state, false);
  };

  return { start, terminal, stop: stopHeartbeats };
}