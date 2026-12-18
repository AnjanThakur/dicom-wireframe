const { test, expect } = require('@playwright/test');
const { setup, deferred } = require('./synthetic-workspace.cjs');

function reject(route, status, code, message, remediation) {
  return route.fulfill({ status, json: { error: { code, message, details: { remediation } } } });
}
const submitUpload = page => page.locator('#upload').setInputFiles({
  name: 'synthetic.dcm', mimeType: 'application/dicom', buffer: Buffer.from('synthetic'),
});
const scrub = (page, index) => page.locator('#frame').evaluate((input, index) => {
  input.value = index; input.dispatchEvent(new Event('input'));
}, index);
const switchCase = async (page, label) => {
  const menu = page.locator('#case-menu');
  if (await menu.getAttribute('open') === null) await menu.locator('summary').click();
  await page.getByRole('button', { name: label, exact: true }).click();
};

test('UC01 renders verbatim derived status and distinct case state badges', async ({ page }) => {
  const m = await setup(page);
  m.cases.A.derived_status = 'processing';
  m.cases.B.derived_status = 'empty';
  m.cases.C = { ...m.cases.B, case_id: 'C', label: 'Archived case', archived: true, derived_status: 'results_available' };
  m.cases.D = { ...m.cases.B, case_id: 'D', label: 'Completed case', derived_status: 'results_available' };
  await m.open();
  await expect(page.locator('#derived-status')).toHaveText('processing');
  await page.locator('#case-menu > summary').click();
  const badges = page.locator('#cases .case-state');
  await expect(badges).toHaveText(['processing', 'empty', 'results_available', 'results_available']);
  await expect(badges.nth(2)).toHaveAttribute('data-archived', 'true');
  const backgrounds = await badges.evaluateAll(nodes => nodes.map(node => getComputedStyle(node).backgroundColor));
  expect(new Set(backgrounds).size).toBe(4);
});

for (const status of ['passed_with_warnings', 'failed']) test(`UC02 advisory pre-check ${status} stays visible and permits selection`, async ({ page }) => {
  const m = await setup(page);
  m.jobs.A = [];
  m.cases.A.derived_status = 'needs_precheck';
  m.cases.A.series[0].precheck_status = 'not_run';
  await page.route('**/api/v1/jobs/A-*', async route => {
    const jid = route.request().url().split('/').at(-1);
    const j = m.jobs.A.find(job => job.job_id === jid);
    if (j.status === 'Queued') {
      Object.assign(j, { status: 'Running', stage: 'metadata_check', elapsed_seconds: 1.25 });
    } else {
      Object.assign(j, { status: status === 'failed' ? 'Failed' : 'Complete', reasons: [{
        code: 'TEST.WARN', severity: 'warning', user_message: 'Synthetic acquisition warning.',
        remediation: 'Review the acquisition settings.',
      }], outcome: { status: 'success' } });
      m.cases.A.series[0].precheck_status = status;
    }
    await route.fulfill({ json: j });
  });
  await page.goto('/?case=A');
  await page.locator('#precheck').click();
  await expect(page.locator('#jobs')).toContainText('Queued · position 1');
  await expect(page.locator('#jobs')).toContainText('Running · metadata_check · 1.25 s');
  await expect(page.locator('#jobs')).toContainText(status === 'failed' ? 'Failed' : 'Complete');
  await expect(page.locator('#jobs')).toContainText('Synthetic acquisition warning.');
  await expect(page.locator('#jobs')).toContainText('Review the acquisition settings.');
  await expect(page.locator('#precheck-advisory')).toContainText('Passing does not guarantee successful analysis.');
  await expect(page.locator('#jobs')).not.toContainText('%');
  await expect(page.locator('#trace-panel')).toBeVisible();
  await expect(page.locator('#derived-status')).toHaveText('needs_precheck');
});

test('UC07 Stage V uses the same real stage, elapsed and terminal display', async ({ page }) => {
  const m = await setup(page); await m.open(); await m.analyze();
  m.running = true;
  await page.locator('#plan-stent').click(); await page.locator('#simulate').click();
  await expect(page.locator('#jobs')).toContainText('Simulation · Queued · position 1');
  await expect(page.locator('#jobs')).toContainText('Simulation · Running · inversion · 2 s');
  m.running = false;
  await expect(page.locator('#jobs')).toContainText('Simulation · Complete');
  await expect(page.locator('#jobs')).not.toContainText('%');
});

test('UC02 canonical zero-based indices and missing-frame recovery', async ({ page }) => {
  const m = await setup(page); await m.open();
  await expect(page.locator('#frame-readout')).toHaveText('17 of 87');
  for (const index of [0, 86]) {
    const response = page.waitForResponse(r => r.url().endsWith('/frames/' + index) && r.ok());
    await scrub(page, index); await response;
    await expect(page.locator('#frame-readout')).toHaveText((index + 1) + ' of 87');
  }
  await page.locator('#reference-frame').click();
  await expect(page.locator('#frame-readout')).toHaveText('17 of 87');
  await page.route('**/frames/42', route => reject(route, 404, 'RESOURCE.NOT_FOUND', 'Synthetic frame missing.'));
  await scrub(page, 42);
  await expect(page.locator('#frame-message')).toContainText('Synthetic frame missing.');
  await expect(page.locator('#case-title')).toHaveText('Case A');
  await scrub(page, 43);
  await expect(page.locator('#frame-message')).toBeHidden();
});

for (const login of ['/sso/login', null]) test(`401 recovery with ${login ? 'configured' : 'unavailable'} sign-in`, async ({ page }) => {
  const m = await setup(page);
  await page.route('**/demo-config', route => route.fulfill({ json: { synthetic_mock: false, sign_in_url: login } }));
  if (login) await page.route('**/sso/login?**', route => route.fulfill({ body: 'Synthetic sign-in' }));
  await m.open();
  await page.route('**/api/v1/cases/A/jobs', route => reject(route, 401, 'AUTH.SESSION_EXPIRED', 'Session expired.'));
  await page.locator('#run-analysis').click();
  if (login) {
    await expect(page).toHaveURL(/\/sso\/login\?/);
    expect(new URL(page.url()).searchParams.get('return_to')).toBe('/?test=1&case=A');
  } else {
    await expect(page.locator('#notice')).toContainText('Sign-in is unavailable');
    await expect(page.locator('#case-workspace')).toBeHidden();
    await expect(page.locator('#cases button')).toHaveCount(0);
  }
});

for (const status of [403, 404]) test(`${status} case detail clears only the inaccessible case and opens the case list`, async ({ page }) => {
  const m = await setup(page); await m.open();
  await page.route('**/api/v1/cases/B', route => reject(route, status,
    status === 403 ? 'AUTHZ.NOT_OWNER' : 'RESOURCE.NOT_FOUND', 'Synthetic case unavailable.'));
  await switchCase(page, 'Case B');
  await expect(page.locator('#case-workspace')).toBeHidden();
  await expect(page.locator('#case-menu')).toHaveAttribute('open', '');
  await expect(page.locator('#cases').getByText('Case B')).toHaveCount(0);
  await expect(page.locator('#notice')).toHaveText('Synthetic case unavailable.');
  await switchCase(page, 'Case A');
  await expect(page.locator('#case-title')).toHaveText('Case A');
});

test('404 unrelated resource keeps the active case', async ({ page }) => {
  const m = await setup(page); await m.open(); await m.analyze();
  await page.route('**/cases/A/report', route => reject(route, 404, 'RESOURCE.NOT_FOUND', 'Report unavailable.'));
  await page.locator('#report').click();
  await expect(page.locator('#notice')).toHaveText('Report unavailable.');
  await expect(page.locator('#case-title')).toHaveText('Case A');
});

test('409 refreshes authoritative case/job state and blocks conflicting action', async ({ page }) => {
  const m = await setup(page); await m.open();
  const jobsBefore = m.count('GET', '/cases/A/jobs');
  await page.route('**/api/v1/cases/A/jobs', route => {
    if (route.request().method() === 'GET') return route.fallback();
    m.cases.A.derived_status = 'needs_vessel_selection';
    return reject(route, 409, 'STATE.ORDERING_VIOLATION', 'Selection is required.');
  });
  await page.locator('#run-analysis').click();
  await expect(page.locator('#analysis-action-notices')).toHaveText('Selection is required.');
  await expect(page.locator('#derived-status')).toHaveText('needs_vessel_selection');
  await expect(page.locator('#run-analysis')).toBeDisabled();
  expect(m.count('GET', '/cases/A/jobs')).toBeGreaterThan(jobsBefore);
});

for (const status of [413, 422]) test(`${status} upload feedback preserves supplied remediation inline`, async ({ page }) => {
  const m = await setup(page); await m.open();
  await page.route('**/cases/A/series', route => reject(route, status, 'UPLOAD.INVALID', 'Synthetic upload rejected.', 'Choose another file.'));
  await submitUpload(page);
  await expect(page.locator('#upload-notices')).toContainText('Synthetic upload rejected.');
  await expect(page.locator('#upload-notices')).toContainText('Choose another file.');
  await expect(page.locator('#upload')).toBeEnabled();
});

test('422 case creation keeps the typed label and provides inline feedback', async ({ page }) => {
  const m = await setup(page); await m.open();
  await page.route('**/api/v1/cases', route => route.request().method() === 'POST'
    ? reject(route, 422, 'VALIDATION.LABEL', 'Choose a different label.') : route.fallback());
  await page.locator('#case-menu > summary').click();
  await page.locator('#case-label').fill('Synthetic label');
  await page.locator('#create-case button').click();
  await expect(page.locator('#create-notices')).toHaveText('Choose a different label.');
  await expect(page.locator('#case-label')).toHaveValue('Synthetic label');
});

test('422 vessel validation leaves draft seeds editable', async ({ page }) => {
  const m = await setup(page); await m.open();
  await page.route('**/vessel-selection', route => reject(route, 422, 'VALIDATION.SEEDS', 'Adjust the synthetic seeds.'));
  await page.locator('#edit-selection').click();
  const box = await page.locator('#viewer').boundingBox();
  for (let i = 0; i < 6; i++) await page.mouse.click(box.x + box.width * (.3 + i * .05), box.y + box.height * (.3 + i * .05));
  await page.locator('#confirm-seeds').click();
  await expect(page.locator('#selection-notices')).toHaveText('Adjust the synthetic seeds.');
  await expect(page.locator('#confirm-seeds')).toBeEnabled();
  await expect(page.locator('#point-count')).toHaveText('6 points');
});

test('422 landing and simulation validation stays next to editable controls', async ({ page }) => {
  const m = await setup(page); await m.open(); await m.analyze(); await page.locator('#plan-stent').click();
  await page.route('**/landing-zone', route => reject(route, 422, 'VALIDATION.INTERVAL', 'Adjust the interval.'));
  await page.route('**/virtual-stent', route => reject(route, 422, 'VALIDATION.DIAMETER', 'Adjust the diameter.'));
  await page.locator('#proximal').evaluate(input => { input.value = 20; input.dispatchEvent(new Event('input')); input.dispatchEvent(new Event('change')); });
  await expect(page.locator('#landing-notices')).toHaveText('Adjust the interval.');
  await page.locator('#stent-diameter').fill('3.5');
  await page.locator('#simulate').click();
  await expect(page.locator('#simulation-notices')).toHaveText('Adjust the diameter.');
  await expect(page.locator('#stent-diameter')).toHaveValue('3.5');
});

test('503 and malformed responses render neutral service feedback', async ({ page }) => {
  const m = await setup(page); await m.open();
  await page.route('**/cases/A/series', route => route.fulfill({ status: 422, body: '<html>private gateway response</html>' }));
  await submitUpload(page);
  await expect(page.locator('#upload-notices .info')).toHaveText('The service could not complete the request.');
  await page.route('**/cases/A/jobs', route => route.request().method() === 'POST'
    ? reject(route, 503, 'SYSTEM.WORKSTATION_UNAVAILABLE', 'Synthetic service unavailable.') : route.fallback());
  await page.locator('#run-analysis').click();
  await expect(page.locator('#system-message')).toHaveText('Synthetic service unavailable.');
  await expect(page.locator('#system-message')).not.toHaveClass(/error/);
  await expect(page.locator('#run-analysis')).toBeDisabled();
});

test('a late 403 mutation failure cannot clear a different case', async ({ page }) => {
  const m = await setup(page); await m.open();
  const pending = deferred(), release = deferred();
  await page.route('**/cases/A/series', async route => {
    pending.resolve(); await release.promise; await reject(route, 403, 'AUTHZ.NOT_OWNER', 'Old case denied.');
  });
  await submitUpload(page); await pending.promise;
  await switchCase(page, 'Case B'); await expect(page.locator('#case-title')).toHaveText('Case B');
  const received = page.waitForResponse(r => r.url().endsWith('/cases/A/series') && r.status() === 403);
  release.resolve();
  await received;
  await expect(page.locator('#case-title')).toHaveText('Case B');
  await expect(page.locator('#notice')).toBeHidden();
});

test('403 in an open case removes its visible data and closes its controls', async ({ page }) => {
  const m = await setup(page); await m.open(); await m.analyze();
  await page.route('**/cases/A/report', route => reject(route, 403, 'AUTHZ.NOT_OWNER', 'Case access was revoked.'));
  await page.locator('#report').click();
  await expect(page.locator('#case-workspace')).toBeHidden();
  await expect(page.locator('#cases').getByText('Case A')).toHaveCount(0);
  await expect(page.locator('#notice')).toHaveText('Case access was revoked.');
});

test('422 pre-check and analysis errors stay next to their respective controls', async ({ page }) => {
  const m = await setup(page);
  m.cases.A.series[0].precheck_status = 'not_run';
  m.jobs.A = [];
  await page.route('**/precheck', route => reject(route, 422, 'VALIDATION.ACQUISITION', 'Review the selected acquisition.'));
  await page.goto('/?case=A');
  await page.locator('#precheck').click();
  await expect(page.locator('#acquisition-notices')).toHaveText('Review the selected acquisition.');
  await expect(page.locator('#precheck')).toBeEnabled();
  await switchCase(page, 'Case B');
  await page.route('**/cases/B/jobs', route => route.request().method() === 'POST'
    ? reject(route, 422, 'VALIDATION.ANALYSIS', 'Check the analysis input.') : route.fallback());
  await page.locator('#run-analysis').click();
  await expect(page.locator('#analysis-action-notices')).toHaveText('Check the analysis input.');
  await expect(page.locator('#run-analysis')).toBeEnabled();
});
