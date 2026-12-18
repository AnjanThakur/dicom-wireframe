const { test, expect } = require('@playwright/test');
const { setup, deferred } = require('./synthetic-workspace.cjs');

const unavailable = (route, status, message, remediation) =>
  route.fulfill({ status, json: { error: { code: 'SYSTEM.TEMPORARY', message, details: { remediation } } } });
const background = page => page.locator('#background-notices');

test('periodic health preserves 503 remediation and deduplicates identical failures', async ({ page }) => {
  await page.clock.install();
  const m = await setup(page);
  let healthCalls = 0, restored = false;
  await page.route('**/health', route => {
    healthCalls++;
    return restored ? route.fallback() : unavailable(route, 503, 'Health service unavailable.', 'Wait for the workstation to reconnect.');
  });
  await m.open();
  const notice = background(page).locator('.notice.info');
  await expect(notice).toContainText('Health service unavailable.');
  await expect(notice).toContainText('Wait for the workstation to reconnect.');
  await expect(page.locator('#run-analysis')).toBeDisabled();
  const original = await notice.elementHandle();
  await page.clock.fastForward(12000);
  await expect.poll(() => healthCalls).toBe(2);
  await expect(notice).toHaveCount(1);
  expect(await original.evaluate(node => node.isConnected)).toBe(true);
  restored = true;
  await page.clock.fastForward(12000);
  await expect(notice).toHaveCount(0);
  await expect(page.locator('#run-analysis')).toBeEnabled();
});

test('case lifecycle 502 uses the neutral envelope and leaves current job polling active', async ({ page }) => {
  const m = await setup(page);
  await m.open();
  m.running = true;
  await page.route('**/cases/A', route => unavailable(route, 502, 'Case status is temporarily unavailable.', 'Keep the case open.'));
  await page.locator('#run-analysis').click();
  await expect(background(page).locator('.notice.info')).toContainText('Keep the case open.');
  const notice = await background(page).locator('.notice').elementHandle();
  await expect(page.locator('#jobs')).toContainText('Running');
  await expect(background(page).locator('.notice')).toHaveCount(1);
  expect(await notice.evaluate(node => node.isConnected)).toBe(true);
  await m.switch('B');
  await expect(background(page)).toBeEmpty();
});

test('a delayed background badge 429 from an abandoned case is withheld', async ({ page }) => {
  const m = await setup(page);
  await m.open();
  const started = deferred(), release = deferred();
  await page.route('**/cases/A', async route => {
    started.resolve();
    await release.promise;
    await unavailable(route, 429, 'Old case was throttled.', 'Wait before trying again.').catch(() => {});
  }, { times: 1 });
  await page.locator('#run-analysis').click();
  await started.promise;
  await m.switch('B');
  release.resolve();
  await expect(background(page)).toBeEmpty();
});

test('failed conflict reconciliation preserves both the refusal and the background remediation', async ({ page }) => {
  const m = await setup(page);
  await m.open();
  let rejected = false;
  await page.route('**/cases/A/jobs', async route => {
    if (route.request().method() === 'POST') {
      rejected = true;
      await route.fulfill({ status: 409, json: { error: { code: 'STATE.ORDERING_VIOLATION', message: 'Extraction is not ready.' } } });
    } else if (rejected) await unavailable(route, 502, 'Job status could not be reconciled.', 'Check status again shortly.');
    else await route.fallback();
  });
  await page.locator('#run-analysis').click();
  await expect(page.locator('#analysis-action-notices')).toHaveText('Extraction is not ready.');
  await expect(background(page).locator('.notice.info')).toContainText('Check status again shortly.');
  await expect(page.locator('#run-analysis')).toBeDisabled();
});
