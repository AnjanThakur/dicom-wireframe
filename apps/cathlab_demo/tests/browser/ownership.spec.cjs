const { test, expect } = require('@playwright/test');
const { setup, deferred } = require('./synthetic-workspace.cjs');

test('case detail A arriving after navigation to B cannot overwrite B', async ({ page }) => {
  const m = await setup(page); const h = m.hold('GET /cases/A');
  await page.goto('/?test=1&case=A'); await h.started.promise;
  await page.locator('#case-menu > summary').click();
  await page.getByRole('button', { name: 'Case B', exact: true }).click();
  await expect(page.locator('#case-title')).toHaveText('Case B');
  h.release.resolve(); await page.waitForTimeout(100);
  await expect(page.locator('#case-title')).toHaveText('Case B');
});

test('delayed extraction cannot follow a switch to a different acquisition', async ({ page }) => {
  const m = await setup(page, { twoSeries: true }); const h = m.hold('GET /cases/A/extraction');
  await page.goto('/?test=1&case=A'); await h.started.promise;
  await page.locator('#series').selectOption('s2'); h.release.resolve();
  await expect(page.locator('#series')).toHaveValue('s2');
  await expect(page.locator('#run-analysis')).toBeHidden();
  expect(m.count('POST', '/cases/A/jobs')).toBe(0);
});

test('old physiology response discarded after case change', async ({ page }) => {
  const m = await setup(page); await m.open(); const h = m.hold('GET /cases/A/results');
  await page.locator('#run-analysis').click(); await h.started.promise;
  await m.switch('B'); h.release.resolve();
  await expect(page.locator('#result-tools')).toBeHidden();
});

test('re-selection invalidates an in-flight physiology response', async ({ page }) => {
  const m = await setup(page); await m.open(); const h = m.hold('GET /cases/A/results');
  await page.locator('#run-analysis').click(); await h.started.promise;
  await m.reselect(); h.release.resolve(); await page.waitForTimeout(100);
  await expect(page.locator('#result-tools')).toBeHidden();
});

test('stale simulations cannot populate another case', async ({ page }) => {
  const m = await setup(page); await m.open(); await m.analyze();
  await page.locator('#plan-stent').click(); const h = m.hold('GET /cases/A/virtual-stents');
  await page.locator('#simulate').click(); await h.started.promise;
  await m.switch('B'); h.release.resolve();
  await expect(page.locator('#stent-card')).toBeHidden();
  await expect(page.locator('#result-tools')).toBeHidden();
});

test('landing evaluations are last-release-wins and context bound', async ({ page }) => {
  const m = await setup(page); await m.open(); await m.analyze(); await page.locator('#plan-stent').click();
  const h = m.hold('POST /cases/A/landing-zone');
  await page.locator('#proximal').evaluate(el => { el.value = 20; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); });
  await h.started.promise; m.holds.delete('POST /cases/A/landing-zone');
  await page.locator('#proximal').evaluate(el => { el.value = 21; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); });
  await expect(page.locator('#landing-notices')).toContainText('Evaluated 21');
  h.release.resolve(); await page.waitForTimeout(100);
  await expect(page.locator('#landing-notices')).toContainText('Evaluated 21');
  const h2 = m.hold('POST /cases/A/landing-zone');
  await page.locator('#proximal').evaluate(el => { el.value = 22; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); });
  await h2.started.promise; await m.switch('B'); h2.release.resolve();
  await expect(page.locator('#landing-notices')).toBeEmpty();
});

test('provenance and report responses cannot cross context changes', async ({ page }) => {
  const m = await setup(page); await m.open(); await m.analyze();
  const h = m.hold('GET /cases/A/provenance'); await page.locator('#provenance').click(); await h.started.promise;
  await m.switch('B'); h.release.resolve(); await expect(page.locator('#ledger')).toBeHidden();
  await m.switch('A'); await expect(page.locator('#result-tools')).toBeVisible();
  const report = m.hold('GET /cases/A/report'); let downloads = 0; page.on('download', () => downloads++);
  await page.locator('#report').click(); await report.started.promise;
  await m.switch('B'); report.release.resolve(); await page.waitForTimeout(150);
  expect(downloads).toBe(0);
});

test('automatic Stage B never follows Stage A into a new acquisition', async ({ page }) => {
  const m = await setup(page, { twoSeries: true }); await m.open(); await m.reselect();
  m.running = true; await page.locator('#run-extraction').click();
  await expect.poll(() => m.count('POST', '/cases/A/jobs')).toBe(1);
  await page.locator('#series').selectOption('s2'); m.running = false;
  await page.waitForTimeout(2600);
  expect(m.hits.filter(h => h.method === 'POST' && h.body?.type === 'stage_b')).toHaveLength(0);
});

test('automatic Stage B submits once for its original Stage A context', async ({ page }) => {
  const m = await setup(page); await m.open(); await m.reselect();
  await page.locator('#run-extraction').click(); await expect(page.locator('#result-tools')).toBeVisible({ timeout: 15000 });
  expect(m.hits.filter(h => h.method === 'POST' && h.body?.type === 'stage_b')).toHaveLength(1);
});

test('temporary poll interruptions recover without duplicate mutations', async ({ page }) => {
  const m = await setup(page); await m.open(); m.failPolls = 2;
  await page.locator('#run-analysis').click();
  await expect(page.locator('#system-message')).toContainText('Checking job status again automatically', { timeout: 8000 });
  await expect(page.locator('#result-tools')).toBeVisible({ timeout: 16000 });
  await expect(page.locator('#system-message')).toBeHidden();
  expect(m.count('POST', '/cases/A/jobs')).toBe(1);
});

for (const completes of [false, true]) test(`cancellation race uses polled ${completes ? 'Complete' : 'Cancelled'} state`, async ({ page }) => {
  const m = await setup(page); await m.open(); m.running = true; m.cancelledComplete = completes;
  await page.locator('#run-analysis').click(); await page.getByRole('button', { name: 'Cancel analysis' }).click();
  if (completes) await expect(page.locator('#result-tools')).toBeVisible();
  else await expect(page.locator('#jobs')).toContainText('Cancelled');
  expect(m.hits.filter(h => h.method === 'GET' && h.path.startsWith('/jobs/')).length).toBeGreaterThan(0);
  expect(m.count('POST', '/cases/A/jobs')).toBe(1);
});

test('archive stops pending polling and does not trigger automatic follow-up', async ({ page }) => {
  const m = await setup(page); await m.open(); m.running = true;
  await page.locator('#run-analysis').click();
  await page.locator('#case-menu > summary').click(); await page.locator('#archive').click();
  await expect(page.locator('#case-status')).toHaveText('Archived');
  const polls = m.hits.filter(h => h.path.startsWith('/jobs/')).length;
  await page.waitForTimeout(3500);
  expect(m.hits.filter(h => h.path.startsWith('/jobs/')).length).toBe(polls);
});

test('page cleanup stops timers; double click never duplicates submission', async ({ page }) => {
  const m = await setup(page); await m.open(); m.running = true;
  await page.locator('#run-analysis').evaluate(el => { el.click(); el.click(); });
  await expect.poll(() => m.count('POST', '/cases/A/jobs')).toBe(1);
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  const count = m.hits.length; await page.waitForTimeout(3500); expect(m.hits.length).toBe(count);
});

test('late frame decode cannot overwrite a newer frame', async ({ page }) => {
  const m = await setup(page); await m.open();
  const h = { started: deferred(), release: deferred() };
  const red = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = c.height = 512;
    const ctx = c.getContext('2d'); ctx.fillStyle = '#ff0000'; ctx.fillRect(0, 0, 512, 512);
    return c.toDataURL().split(',')[1];
  });
  await page.route('**/api/v1/cases/A/series/s1/frames/0', async route => {
    h.started.resolve(); await h.release.promise;
    await route.fulfill({ contentType: 'image/png', body: Buffer.from(red, 'base64') });
  });
  await page.locator('#frame').evaluate(el => { el.value = 0; el.dispatchEvent(new Event('input')); });
  await h.started.promise;
  await page.locator('#frame').evaluate(el => { el.value = 5; el.dispatchEvent(new Event('input')); });
  await expect(page.locator('#frame-readout')).toHaveText('6 of 87');
  h.release.resolve(); await page.waitForTimeout(150);
  expect(await page.locator('#viewer').evaluate(el => Array.from(el.getContext('2d').getImageData(0, 0, 1, 1).data)))
    .not.toEqual([255, 0, 0, 255]);
});

test('pending mutation response cannot attach a job to another case or be replayed', async ({ page }) => {
  const m = await setup(page); await m.open(); const h = m.hold('POST /cases/A/jobs');
  await page.locator('#run-analysis').click(); await h.started.promise;
  await m.switch('B'); h.release.resolve(); await page.waitForTimeout(100);
  await expect(page.locator('#jobs')).not.toContainText('Analysis');
  await expect(page.locator('#result-tools')).toBeHidden();
  expect(m.count('POST', '/cases/A/jobs')).toBe(1);
});

test('unknown public jobs block acquisition actions without inventing series metadata', async ({ page }) => {
  const m = await setup(page, { twoSeries: true });
  m.jobs.A.unshift({ job_id: 'unknown', case_id: 'A', analysis_version: 1, type: 'stage_b',
    status: 'Running', reasons: [], created_at: '2026-03-01' }); m.running = true;
  await page.goto('/?test=1&case=A');
  await expect(page.locator('#jobs')).toContainText('acquisition unverified');
  await expect(page.locator('#run-analysis')).toBeHidden();
  await page.locator('#series').selectOption('s2');
  await expect(page.locator('#jobs')).toContainText('acquisition unverified');
  expect(m.count('POST', '/cases/A/jobs')).toBe(0);
});

test('session expiry clears owned outputs and stops subsequent work', async ({ page }) => {
  const m = await setup(page); await m.open(); m.running = true;
  await page.route('**/api/v1/jobs/*', route => route.fulfill({ status: 401,
    contentType: 'application/json', body: JSON.stringify({ error: { code: 'AUTH.SESSION_EXPIRED', message: 'Session expired.' } }) }));
  await page.locator('#run-analysis').click();
  await expect(page.locator('#case-workspace')).toBeHidden();
  const count = m.hits.length; await page.waitForTimeout(3500); expect(m.hits.length).toBe(count);
});

test('multi-acquisition simulation remains disabled because records lack acquisition identity', async ({ page }) => {
  const m = await setup(page, { twoSeries: true }); await m.open(); await m.analyze();
  await page.locator('#plan-stent').click();
  await expect(page.locator('#simulate')).toBeDisabled();
  await expect(page.locator('#simulate')).toHaveAttribute('title', /no verified acquisition association/);
  expect(m.count('POST', '/cases/A/virtual-stent')).toBe(0);
});
