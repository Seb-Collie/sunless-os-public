'use strict';

const { describe, it, before, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');

async function flushAsyncWork() {
  for (let i = 0; i < 8; i++) {
    await Promise.resolve();
  }
}

function createFakeTimers() {
  let nextId = 1;
  const intervals = new Map();

  function setInterval(fn, ms) {
    const id = nextId++;
    intervals.set(id, { fn, ms, elapsed: 0 });
    return id;
  }

  function clearInterval(id) {
    intervals.delete(id);
  }

  function tick(deltaMs) {
    for (const entry of intervals.values()) {
      entry.elapsed += deltaMs;
      while (entry.elapsed >= entry.ms) {
        entry.elapsed -= entry.ms;
        entry.fn();
      }
    }
  }

  function reset() {
    intervals.clear();
  }

  return { setInterval, clearInterval, tick, reset };
}

describe('createSdkActivityControl', () => {
  /** @type {typeof import('../bridge/grok-build/sdk-activity.mjs').createSdkActivityControl} */
  let createSdkActivityControl;
  /** @type {ReturnType<typeof createFakeTimers>} */
  let fakeTimers;

  before(async () => {
    ({ createSdkActivityControl } = await import('../bridge/grok-build/sdk-activity.mjs'));
  });

  beforeEach(() => {
    fakeTimers = createFakeTimers();
  });

  afterEach(() => {
    if (fakeTimers) {
      fakeTimers.reset();
    }
  });

  function timerDeps(overrides = {}) {
    return {
      setInterval: fakeTimers.setInterval,
      clearInterval: fakeTimers.clearInterval,
      ...overrides,
    };
  }

  it('initial running observation uses heartbeat=true', async () => {
    const writes = [];
    const ctrl = createSdkActivityControl(
      { store: '/tmp/store', runId: 'run-1' },
      timerDeps({
        writeObservation: async (state, heartbeat) => {
          writes.push([state, heartbeat]);
        },
      }),
    );

    await ctrl.start();

    assert.equal(writes.length, 1);
    assert.deepEqual(writes[0], ['running', true]);

    try {
      ctrl.stop();
    } catch {
      /* best-effort */
    }
  });

  it('emits steady heartbeat ticks while running', async () => {
    const writes = [];
    const ctrl = createSdkActivityControl(
      { store: '/tmp/store', runId: 'run-1' },
      timerDeps({
        heartbeatMs: 1_000,
        writeObservation: async (state, heartbeat) => {
          writes.push([state, heartbeat]);
        },
      }),
    );

    await ctrl.start();
    assert.equal(writes.length, 1);
    assert.deepEqual(writes[0], ['running', true]);

    fakeTimers.tick(1_000);
    await flushAsyncWork();
    fakeTimers.tick(1_000);
    await flushAsyncWork();

    assert.ok(writes.length >= 3);
    for (const entry of writes.slice(1)) {
      assert.deepEqual(entry, ['running', true]);
    }
  });

  it('terminal clears heartbeat timer', async () => {
    const writes = [];
    const ctrl = createSdkActivityControl(
      { store: '/tmp/store', runId: 'run-1' },
      timerDeps({
        heartbeatMs: 1_000,
        writeObservation: async (state, heartbeat) => {
          writes.push([state, heartbeat]);
        },
      }),
    );

    await ctrl.start();
    await ctrl.terminal({ status: 'finished', id: 'run-1' });

    const afterTerminal = writes.length;
    assert.deepEqual(writes[writes.length - 1], ['completed', false]);

    fakeTimers.tick(60_000);
    await flushAsyncWork();

    assert.equal(writes.length, afterTerminal);
  });

  it('stop alone does not write a terminal state', async () => {
    const writes = [];
    const ctrl = createSdkActivityControl(
      { store: '/tmp/store', runId: 'run-1' },
      timerDeps({
        heartbeatMs: 1_000,
        writeObservation: async (state, heartbeat) => {
          writes.push([state, heartbeat]);
        },
      }),
    );

    await ctrl.start();
    ctrl.stop();

    fakeTimers.tick(60_000);
    await flushAsyncWork();

    const terminalStates = writes.map((w) => w[0]).filter((s) => s !== 'running');
    assert.deepEqual(terminalStates, []);
  });

  it('write rejection does not propagate or block progression', async () => {
    let callCount = 0;
    const writes = [];
    const ctrl = createSdkActivityControl(
      { store: '/tmp/store', runId: 'run-1' },
      timerDeps({
        heartbeatMs: 500,
        writeObservation: (state, heartbeat) => {
          callCount += 1;
          if (callCount === 1) {
            return Promise.reject(new Error('writer unavailable'));
          }
          writes.push([state, heartbeat]);
          return Promise.resolve();
        },
      }),
    );

    await assert.doesNotReject(async () => {
      await ctrl.start();
    });

    fakeTimers.tick(500);
    await flushAsyncWork();

    assert.ok(writes.some((w) => w[0] === 'running' && w[1] === true));

    await assert.doesNotReject(async () => {
      await ctrl.terminal({ status: 'failed', id: 'run-1' });
    });

    assert.deepEqual(writes[writes.length - 1], ['failed', false]);
  });

  it('terminal runs once and start cannot revive', async () => {
    const writes = [];
    const ctrl = createSdkActivityControl(
      { store: '/tmp/store', runId: 'run-1' },
      timerDeps({
        heartbeatMs: 1_000,
        writeObservation: async (state, heartbeat) => {
          writes.push([state, heartbeat]);
        },
      }),
    );

    await ctrl.start();
    await ctrl.terminal({ status: 'finished', id: 'run-1' });
    await ctrl.terminal({ status: 'failed', error: 'late', id: 'run-1' });

    const nonRunning = writes.filter((w) => w[0] !== 'running');
    assert.equal(nonRunning.length, 1);
    assert.deepEqual(nonRunning[0], ['completed', false]);

    const lenAfterTerminal = writes.length;
    await ctrl.start();
    fakeTimers.tick(60_000);
    await flushAsyncWork();

    assert.equal(writes.length, lenAfterTerminal);
  });

  it('terminal with matching outcome id records finished, failed, and cancelled', async () => {
    for (const [status, state] of [
      ['finished', 'completed'],
      ['failed', 'failed'],
      ['cancelled', 'cancelled'],
    ]) {
      const writes = [];
      const ctrl = createSdkActivityControl(
        { store: '/tmp/store', runId: 'accepted-key' },
        timerDeps({
          writeObservation: async (state, heartbeat) => {
            writes.push([state, heartbeat]);
          },
        }),
      );
      await ctrl.start();
      await ctrl.terminal({ status, id: 'accepted-key' });
      assert.deepEqual(writes[writes.length - 1], [state, false]);
      ctrl.stop();
    }
  });

  it('terminal with mismatched outcome id stops heartbeats and writes no terminal state', async () => {
    const writes = [];
    const ctrl = createSdkActivityControl(
      { store: '/tmp/store', runId: 'accepted-key' },
      timerDeps({
        heartbeatMs: 1_000,
        writeObservation: async (state, heartbeat) => {
          writes.push([state, heartbeat]);
        },
      }),
    );

    await ctrl.start();
    await ctrl.terminal({ status: 'finished', id: 'other-key' });

    const terminalStates = writes.map((w) => w[0]).filter((s) => s !== 'running');
    assert.deepEqual(terminalStates, []);

    const afterMismatch = writes.length;
    fakeTimers.tick(60_000);
    await flushAsyncWork();
    assert.equal(writes.length, afterMismatch);
  });

  it('terminal with missing outcome id does not emit terminal observation', async () => {
    const writes = [];
    const ctrl = createSdkActivityControl(
      { store: '/tmp/store', runId: 'accepted-key' },
      timerDeps({
        writeObservation: async (state, heartbeat) => {
          writes.push([state, heartbeat]);
        },
      }),
    );

    await ctrl.start();
    await ctrl.terminal({ status: 'finished' });

    const terminalStates = writes.map((w) => w[0]).filter((s) => s !== 'running');
    assert.deepEqual(terminalStates, []);
  });

  it('after id mismatch terminal, start does not revive heartbeats or writes', async () => {
    const writes = [];
    const ctrl = createSdkActivityControl(
      { store: '/tmp/store', runId: 'accepted-key' },
      timerDeps({
        heartbeatMs: 1_000,
        writeObservation: async (state, heartbeat) => {
          writes.push([state, heartbeat]);
        },
      }),
    );

    await ctrl.start();
    await ctrl.terminal({ status: 'failed', id: 'wrong' });
    const lenAfterMismatch = writes.length;

    await ctrl.start();
    fakeTimers.tick(60_000);
    await flushAsyncWork();

    assert.equal(writes.length, lenAfterMismatch);
    assert.deepEqual(
      writes.map((w) => w[0]).filter((s) => s !== 'running'),
      [],
    );
  });
});

describe('runOutcomeIdMatches', () => {
  /** @type {typeof import('../bridge/grok-build/sdk-activity.mjs').runOutcomeIdMatches} */
  let runOutcomeIdMatches;

  before(async () => {
    ({ runOutcomeIdMatches } = await import('../bridge/grok-build/sdk-activity.mjs'));
  });

  it('requires exact nonempty match', () => {
    assert.equal(runOutcomeIdMatches('a', { id: 'a' }), true);
    assert.equal(runOutcomeIdMatches('a', { id: 'b' }), false);
    assert.equal(runOutcomeIdMatches('a', { id: '' }), false);
    assert.equal(runOutcomeIdMatches('a', {}), false);
    assert.equal(runOutcomeIdMatches('', { id: 'a' }), false);
    assert.equal(runOutcomeIdMatches('a', null), false);
  });
});
