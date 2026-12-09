// Browser-only regression fixtures: native messages are intercepted in memory.
// No native app, API keys, live ledger, or bridge writer is used.
// SUNLESS_PLAYWRIGHT_PATH=/path/to/playwright node tests/draft-submission.cjs
const assert = require('node:assert/strict');
const { chromium } = require(process.env.SUNLESS_PLAYWRIGHT_PATH || 'playwright');

const url = process.env.SUNLESS_UI_URL || 'http://127.0.0.1:8765';
const submitSelector = '#delegationForm button[type="submit"]';
const checks = [];
const errors = [];
let browser;

async function setup() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.install();
  await page.addInitScript(() => {
    window.__native = { sent: [], attempts: [], failSubmit: false, synchronousReceipt: false };
    window.webkit = { messageHandlers: { sunless: { postMessage(message) {
      const value = JSON.parse(JSON.stringify(message));
      window.__native.attempts.push(value);
      if (message.action === 'submitGoal' && window.__native.failSubmit) throw new Error('Mock unavailable bridge');
      window.__native.sent.push(value);
      if (message.action === 'submitGoal' && window.__native.synchronousReceipt) {
        const createdAt = new Date().toISOString();
        window.SunlessBridge.receive({
          type: 'submitted',
          requestId: value.id,
          spireScope: value.spireScope,
          request: { id: 'sync-receipt', goal: value.goal, hubs: value.hubs, provider: value.provider, createdAt, intake:'spire',
            spireAcceptance:{attemptToken:value.id,workspaceScope:value.spireScope,acceptedAt:createdAt} }
        });
      }
    } } } };
  });
  await page.goto(url);
  await page.evaluate(() => {
    SunlessBridge.receive({ type:'health', bridgeReady:true,ledgerStatus:'ready',spireScope:'a'.repeat(64) });
    SunlessBridge.receive({ type: 'state', ledgerFresh:true,spireScope:'a'.repeat(64),state: { revision: 1, tasks: [], requests: [], missions: [], events: [] } });
    SunlessBridge.receive({ type: 'runtime', status: 'ready' });
    SunlessUI.openCouncil();
  });
  return page;
}

async function run(name, callback) {
  const page = await setup();
  try {
    await callback(page);
    checks.push(name);
  } finally {
    await page.close();
  }
}

const receive = (page, message) => page.evaluate(message => SunlessBridge.receive(message), message);
const submissions = page => page.evaluate(() => window.__native.sent.filter(message => message.action === 'submitGoal'));
const savedDraft = page => page.evaluate(() => JSON.parse(localStorage.getItem('sunless-goal-draft')));
const hubs = page => page.locator('#delegationForm [name="destination"]:checked').evaluateAll(inputs => inputs.map(input => Number(input.value)));
const send = page => page.evaluate(() => document.querySelector('#delegationForm').requestSubmit());
const receipt = (sent, id = 'saved-goal') => {
  const createdAt = new Date().toISOString();
  return {
    type:'submitted',requestId:sent.id,spireScope:sent.spireScope,
    request:{id,goal:sent.goal,hubs:sent.hubs,provider:sent.provider,status:'queued',createdAt,intake:'spire',
      spireAcceptance:{attemptToken:sent.id,workspaceScope:sent.spireScope,acceptedAt:createdAt}}
  };
};
async function reopen(page) {
  await page.evaluate(() => {
    document.querySelector('#closePanel').click();
    SunlessUI.openCouncil();
  });
}
async function chooseCodex(page) {
  const providerDetails = page.locator('details.mission-provider');
  if (!(await providerDetails.evaluate(el => el.open))) {
    await providerDetails.locator('summary').click();
  }
  await page.locator('select[name="provider"]').selectOption('codex');
}
async function noAutoResend(page, expected) {
  await page.clock.fastForward(30000);
  await receive(page, { type: 'runtime', status: 'ready' });
  await receive(page, { type:'health',bridgeReady:true,ledgerStatus:'ready',spireScope:'a'.repeat(64) });
  await reopen(page);
  assert.equal((await submissions(page)).length, expected, 'time, bridge updates, and reopening must not resend');
}

(async () => {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    await run('newer text and workspaces survive delayed success in UI and saved draft', async page => {
      await chooseCodex(page);
      await page.locator('#missionGoal').fill('First goal A');
      await send(page);
      const [sent] = await submissions(page);
      await page.locator('#missionGoal').fill('New unsent draft B');
      await page.locator('[name="destination"][value="2"]').uncheck();
      await receive(page, receipt(sent));
      assert.equal(await page.locator('#viewAcceptedInCommand').isHidden(), false);
      assert.equal(await page.locator('#missionGoal').inputValue(), 'New unsent draft B');
      assert.deepEqual(await hubs(page), [1, 3, 4, 5]);
      assert.deepEqual(await savedDraft(page), { goal: 'New unsent draft B', hubs: [1, 3, 4, 5], provider: 'codex' });
      assert.equal(await page.locator(submitSelector).isDisabled(), false);
      await noAutoResend(page, 1);
      assert.equal(await page.locator('#missionGoal').inputValue(), 'New unsent draft B');
    });

    await run('workspace-only changes preserve the unchanged text as a newer draft', async page => {
      await chooseCodex(page);
      await page.locator('#missionGoal').fill('Workspace revision');
      await send(page);
      const [sent] = await submissions(page);
      await page.locator('[name="destination"][value="5"]').uncheck();
      await receive(page, receipt(sent));
      assert.equal(await page.locator('#missionGoal').inputValue(), 'Workspace revision');
      assert.deepEqual(await savedDraft(page), { goal: 'Workspace revision', hubs: [1, 2, 3, 4], provider: 'codex' });
    });

    await run('pending state survives reopening and requestSubmit cannot duplicate it', async page => {
      await page.locator('#missionGoal').fill('One pending submission');
      await send(page);
      assert.equal(await page.locator(submitSelector).isDisabled(), true);
      await reopen(page);
      assert.equal(await page.locator(submitSelector).isDisabled(), true);
      assert.equal(await page.locator(submitSelector).getAttribute('aria-busy'), 'true');
      await send(page);
      // The guard must live in submission state, independently of disabled DOM.
      await page.locator(submitSelector).evaluate(button => { button.disabled = false; });
      await send(page);
      assert.equal((await submissions(page)).length, 1);
      await reopen(page);
      await noAutoResend(page, 1);
      assert.equal(await page.locator(submitSelector).isDisabled(), true);
      assert.equal(await page.locator(submitSelector).getAttribute('aria-busy'), 'false');
      assert.match(await page.locator('#delegateStatus').textContent(), /Save unconfirmed/);
    });

    await run('unrelated and runtime errors cannot unlock a pending save', async page => {
      await page.locator('#missionGoal').fill('Still saving');
      await send(page);
      const [sent] = await submissions(page);
      for (const message of [
        { type: 'error', requestId: 'different-goal', message: 'Unrelated failure' },
        { type: 'error', message: 'Unscoped failure' },
        { type: 'runtimeError', requestId: sent.id, message: 'Runtime failure' }
      ]) {
        await receive(page, message);
        assert.equal(await page.locator(submitSelector).isDisabled(), true);
        assert.equal(await page.locator('#delegateStatus').textContent(), 'Sending…');
      }
      assert.equal((await submissions(page)).length, 1);
    });

    await run('matching nonce error unlocks while preserving draft and never auto retries', async page => {
      await page.locator('#missionGoal').fill('Keep this after a save failure');
      await send(page);
      const [sent] = await submissions(page);
      assert.equal(typeof sent.id, 'string');
      assert(sent.id.length > 0);
      await receive(page, { type:'error',requestId:sent.id,spireScope:sent.spireScope,submitOutcome:'not-saved',message:'Mock save failed' });
      assert.equal(await page.locator(submitSelector).isDisabled(), false);
      assert.equal(await page.locator('#delegateStatus').textContent(), 'Mock save failed');
      assert.equal(await page.locator('#missionGoal').inputValue(), 'Keep this after a save failure');
      assert.equal((await savedDraft(page)).goal, 'Keep this after a save failure');
      await noAutoResend(page, 1);
      // A deliberate retry is allowed and must get a fresh correlation nonce.
      await send(page);
      const sentAgain = await submissions(page);
      assert.equal(sentAgain.length, 2);
      assert.notEqual(sentAgain[1].id, sent.id);
    });

    await run('consumed receipt cannot clear or unlock a new identical submission', async page => {
      await page.locator('#missionGoal').fill('Same words');
      await send(page);
      const [first] = await submissions(page);
      const oldReceipt = receipt(first, 'first-receipt');
      await receive(page, oldReceipt);
      assert.equal(await page.locator('#missionGoal').inputValue(), '');
      await page.locator('#missionGoal').fill('Same words');
      await receive(page, oldReceipt);
      assert.equal(await page.locator('#missionGoal').inputValue(), 'Same words');
      await send(page);
      const second = (await submissions(page))[1];
      await receive(page, oldReceipt);
      assert.equal(await page.locator('#missionGoal').inputValue(), 'Same words');
      assert.equal((await savedDraft(page)).goal, 'Same words');
      assert.equal(await page.locator(submitSelector).isDisabled(), true);
      await receive(page, receipt(second, 'second-receipt'));
      assert.equal(await page.locator('#missionGoal').inputValue(), '');
      assert.equal(await page.locator(submitSelector).isDisabled(), false);
      assert.equal((await submissions(page)).length, 2);
    });

    await run('throwing postMessage keeps text and selected workspaces without automatic resend', async page => {
      await chooseCodex(page);
      await page.locator('#missionGoal').fill('Keep my unsent draft');
      await page.locator('[name="destination"][value="3"]').uncheck();
      await page.evaluate(() => { window.__native.failSubmit = true; });
      await send(page);
      assert.equal(await page.locator(submitSelector).isDisabled(), true);
      assert.deepEqual(await savedDraft(page), { goal: 'Keep my unsent draft', hubs: [1, 2, 4, 5], provider: 'codex' });
      assert.equal(await page.locator('#missionGoal').inputValue(), 'Keep my unsent draft');
      assert.match(await page.locator('#delegateStatus').textContent(), /Save unconfirmed/);
      await noAutoResend(page, 0);
      assert.equal(await page.evaluate(() => window.__native.attempts.filter(message => message.action === 'submitGoal').length), 1);
    });

    await run('unchanged successful draft clears while retaining workspace selection', async page => {
      await chooseCodex(page);
      await page.locator('#missionGoal').fill('  Trimmed submission  ');
      await page.locator('[name="destination"][value="4"]').uncheck();
      await send(page);
      const [sent] = await submissions(page);
      assert.equal(sent.goal, 'Trimmed submission');
      const message = receipt(sent);
      message.request.hubs = [5, 3, 2, 1, 1];
      await receive(page, message);
      assert.deepEqual(await savedDraft(page), { goal: '', hubs: [1, 2, 3, 5] });
      assert.deepEqual(await hubs(page), [1, 2, 3, 5]);
      assert.equal(await page.locator('#missionGoal').inputValue(), '');
      assert.equal(await page.locator(submitSelector).isDisabled(), false);
    });

    await run('synchronous successful bridge callback does not leave pending state stuck', async page => {
      await page.evaluate(() => { window.__native.synchronousReceipt = true; });
      await page.locator('#missionGoal').fill('Immediate response');
      await send(page);
      assert.equal(await page.locator('#missionGoal').inputValue(), '');
      assert.equal(await page.locator(submitSelector).isDisabled(), false);
      assert.equal((await submissions(page)).length, 1);
    });

    await run('accepted save shows View in Command only after verify, not while sending or rejected', async page => {
      const viewBtn = page.locator('#viewAcceptedInCommand');
      await page.locator('#missionGoal').fill('Track in command');
      await send(page);
      assert.equal(await viewBtn.isHidden(), true);
      const [sent] = await submissions(page);
      await receive(page, { type:'error',requestId:sent.id,spireScope:sent.spireScope,submitOutcome:'not-saved',message:'Rejected save' });
      assert.equal(await viewBtn.isHidden(), true);
      await send(page);
      const sentAgain = (await submissions(page))[1];
      await receive(page, receipt(sentAgain, 'receipt-track-01'));
      assert.equal(await viewBtn.isHidden(), false);
      assert.match(await page.locator('#delegateStatus').textContent(), /Track it in Command/);
    });

    await run('View in Command opens exact saved goal id via SunlessCommand', async page => {
      await page.evaluate(() => {
        window.__commandOpens = [];
        window.SunlessCommand = {
          open(kind, id) {
            window.__commandOpens.push({ kind, id });
          }
        };
      });
      await page.locator('#missionGoal').fill('Open me in command');
      await send(page);
      const [sent] = await submissions(page);
      const savedId = 'goal-receipt-exact-id';
      await receive(page, receipt(sent, savedId));
      await page.locator('#viewAcceptedInCommand').click();
      const opens = await page.evaluate(() => window.__commandOpens);
      assert.equal(opens.length, 1);
      assert.deepEqual(opens[0], { kind: 'goal', id: savedId });
    });

    await run('delayed identical payload with wrong requestId cannot clear pending or expose View in Command', async page => {
      const viewBtn = page.locator('#viewAcceptedInCommand');
      await page.locator('#missionGoal').fill('Pending correlation');
      await send(page);
      const [sent] = await submissions(page);
      const stale = receipt(sent, 'stale-ledger-id');
      stale.requestId = 'not-this-pending-id';
      await receive(page, stale);
      assert.equal(await page.locator(submitSelector).isDisabled(), true);
      assert.equal(await viewBtn.isHidden(), true);
      assert.equal(await page.locator('#missionGoal').inputValue(), 'Pending correlation');
      await receive(page, receipt(sent, 'acked-ledger-id'));
      assert.equal(await viewBtn.isHidden(), false);
      assert.equal(await page.locator(submitSelector).isDisabled(), false);
    });

    await run('stale and duplicate receipts cannot replace View in Command target', async page => {
      await page.locator('#missionGoal').fill('First target');
      await send(page);
      const [first] = await submissions(page);
      await receive(page, receipt(first, 'keep-this-receipt'));
      await page.locator('#missionGoal').fill('New unsent after success');
      await receive(page, receipt(first, 'keep-this-receipt'));
      await receive(page, {
        type: 'submitted',
        requestId: 'orphan-ui-id',
        request: { id: 'unrelated-receipt', goal: 'First target', hubs: first.hubs, provider: first.provider }
      });
      await page.evaluate(() => {
        window.__commandOpens = [];
        window.SunlessCommand = { open(kind, id) { window.__commandOpens.push({ kind, id }); } };
      });
      await page.locator('#viewAcceptedInCommand').click();
      assert.deepEqual(await page.evaluate(() => window.__commandOpens), [{ kind: 'goal', id: 'keep-this-receipt' }]);
    });

    await run('View in Command click is safe when SunlessCommand API is absent', async page => {
      await page.locator('#missionGoal').fill('No command api');
      await send(page);
      const [sent] = await submissions(page);
      await receive(page, receipt(sent, 'no-api-receipt'));
      const notice = await page.locator('#delegateStatus').textContent();
      await page.evaluate(() => { delete window.SunlessCommand; });
      await page.locator('#viewAcceptedInCommand').click();
      assert.equal(await page.locator('#delegateStatus').textContent(), notice);
    });

    async function seedReceiptInCommand(page, sent, savedId, goalText) {
      await receive(page, receipt(sent, savedId));
      await receive(page, {
        type: 'state',
        state: {
          revision: 2,
          tasks: [],
          missions: [],
          events: [],
          requests: [{
            id: savedId,
            goal: goalText || sent.goal,
            hubs: sent.hubs,
            provider: sent.provider,
            status: 'queued',
            updatedAt: new Date().toISOString(),
            taskIds: []
          }]
        }
      });
    }

    await run('Escape from View-in-Command detail returns to Spire draft with keyboard', async page => {
      await chooseCodex(page);
      await page.locator('#missionGoal').fill('Saved goal line');
      await send(page);
      const [sent] = await submissions(page);
      await page.locator('#missionGoal').fill('In-progress draft after save');
      const savedId = 'spire-return-goal-id';
      await seedReceiptInCommand(page, sent, savedId, 'Saved goal line');
      await page.locator('#viewAcceptedInCommand').click();
      assert.equal(await page.evaluate(() => document.body.classList.contains('command-open')), true);
      assert.equal(await page.locator('#commandCenter').isVisible(), true);
      await page.keyboard.press('Escape');
      assert.equal(await page.evaluate(() => document.body.classList.contains('command-open')), false);
      assert.equal(await page.locator('#delegationForm').isVisible(), true);
      assert.equal(await page.locator('#missionGoal').inputValue(), 'In-progress draft after save');
      assert.equal(
        await page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName),
        'missionGoal'
      );
    });

    await run('Escape after View in Command focuses submit when composer has no draft text', async page => {
      await page.locator('#missionGoal').fill('Cleared after save');
      await send(page);
      const [sent] = await submissions(page);
      await seedReceiptInCommand(page, sent, 'spire-return-empty', 'Cleared after save');
      assert.equal(await page.locator('#missionGoal').inputValue(), '');
      await page.locator('#viewAcceptedInCommand').click();
      await page.locator('#workDetail').focus();
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#delegationForm').isVisible(), true);
      assert.equal(
        await page.evaluate(() => document.activeElement === document.querySelector('#delegationForm button[type="submit"]')),
        true
      );
    });

    await run('ordinary Command entry Escape still focuses global Command nav', async page => {
      await page.evaluate(() => {
        document.querySelector('#closePanel').click();
      });
      const savedId = 'ordinary-command-goal';
      await receive(page, {
        type: 'state',
        state: {
          revision: 3,
          tasks: [],
          missions: [],
          events: [],
          requests: [{
            id: savedId,
            goal: 'Opened without spire receipt',
            status: 'queued',
            updatedAt: new Date().toISOString(),
            taskIds: []
          }]
        }
      });
      await page.evaluate((id) => SunlessCommand.open('goal', id), savedId);
      await page.locator('#workDetail').focus();
      await page.keyboard.press('Escape');
      assert.equal(await page.evaluate(() => document.body.classList.contains('command-open')), false);
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'viewCommand');
      assert.equal(await page.evaluate(() => document.querySelector('#panel').hidden), true);
      assert.equal(await page.locator('#delegationForm').isVisible(), false);
    });

    assert.deepEqual(errors, [], 'browser should not emit JavaScript errors');
    console.log(JSON.stringify({ result: 'PASS', checks, nativeMessagesMocked: true, ledgerWrites: 0, pageErrors: errors }, null, 2));
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
