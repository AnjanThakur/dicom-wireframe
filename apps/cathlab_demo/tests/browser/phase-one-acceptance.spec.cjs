const { test, expect } = require('@playwright/test');
const fs = require('node:fs/promises');
const { setup, deferred } = require('./synthetic-workspace.cjs');
const oracle = name => require('../../cine_package/fixtures/oracle_spline_single/' + name + '.json');
const original = (scenario, step) => require('../../cine_package/fixtures/scenarios/scenario_' + scenario + '/' + step + '.json');
const seed = oracle('vessel_selection_reference');
const chart = page => page.locator('#cine-chart');
const capture = async (page, name) => {
  if (process.env.CINE_CAPTURE_PHASE_1 === '1') {
    await page.screenshot({ path: 'docs/screenshots/phase-1-' + name + '.png', fullPage: true });
  }
};
const frame = (page, n) => page.locator('#frame').evaluate((input, n) => {
  input.value = n;
  input.dispatchEvent(new Event('input'));
}, n);
const waitForImage = page => expect.poll(() => page.locator('#viewer').evaluate(canvas =>
  canvas.getContext('2d').getImageData(256, 256, 1, 1).data[3])).toBe(255);

async function clickDetector(page, x, y) {
  await page.locator('#viewer').scrollIntoViewIfNeeded();
  const box = await page.locator('#viewer').boundingBox();
  const scale = Math.min(box.width / 512, box.height / 512);
  await page.mouse.click(box.x + (box.width - 512 * scale) / 2 + x * scale,
    box.y + (box.height - 512 * scale) / 2 + y * scale);
}

async function submitStageB(page, model, fixture) {
  await page.route('**/cases/A/jobs', async route => {
    if (route.request().method() !== 'POST') return route.fallback();
    const job = { ...fixture, case_id: 'A' };
    model.jobs.A.unshift(job);
    await route.fulfill({ status: 202, json: job });
  });
}

test('S01 full normal-mode synthetic workflow with the shipped HTTP backend', async ({ page }) => {
  test.setTimeout(120000);
  const posts = [];
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().includes('/api/v1/')) posts.push(request);
  });
  await page.goto('/?case=case-0001');
  await expect(page.locator('#test-tools')).toBeHidden();
  await page.locator('#case-menu > summary').click();
  await page.locator('#case-label').fill('Phase 1 synthetic acceptance');
  const created = page.waitForResponse(r => r.url().endsWith('/api/v1/cases') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'New case' }).click();
  expect((await created).request().postDataJSON()).toEqual({ label: 'Phase 1 synthetic acceptance' });
  await expect(page.locator('#case-title')).toHaveText('Phase 1 synthetic acceptance');
  await expect(page.locator('#derived-status')).toHaveText('empty');
  await expect(page.locator('#precheck')).toBeHidden();
  await expect(page.locator('#simulate')).toBeHidden();
  const uploaded = page.waitForResponse(r => r.url().endsWith('/series') && r.request().method() === 'POST');
  await page.locator('#upload').setInputFiles({
    name: 'synthetic-transport-test.dcm', mimeType: 'application/dicom', buffer: Buffer.from('synthetic fixture input'),
  });
  const series = await (await uploaded).json();
  await expect(page.locator('#derived-status')).toHaveText('needs_precheck');
  await page.locator('#image-details summary').click();
  await expect(page.locator('#series-meta')).toHaveText(series.quality_metrics_display);
  await expect(page.locator('#precheck')).toBeEnabled();
  await page.locator('#precheck').click();
  await expect(page.locator('#jobs')).toContainText('Image check · Queued');
  await expect(page.locator('#jobs')).toContainText(/Image check · Running · quality_metrics · \d+([.]\d+)? s/);
  await expect(page.locator('#jobs')).toContainText('Image check · Complete');
  await expect(page.locator('#precheck-advisory')).toContainText('Pre-check: passed. Pre-check is advisory.');
  await expect(page.locator('#confirm-seeds')).toBeDisabled();
  for (const n of [0, 1, 15, 16, 17, 42, 85, 86, 16]) {
    await frame(page, n);
    await expect(page.locator('#frame-readout')).toHaveText((n + 1) + ' of 87');
  }
  await waitForImage(page);
  const first = seed.vessel_seeds[0];
  await clickDetector(page, first.x_px, first.y_px);
  const pixel = () => page.locator('#viewer').evaluate((canvas, point) =>
    [...canvas.getContext('2d').getImageData(Math.round(point.x_px), Math.round(point.y_px), 1, 1).data], first);
  await expect.poll(pixel).toEqual([255, 242, 167, 255]);
  for (const point of seed.vessel_seeds.slice(1, 5)) await clickDetector(page, point.x_px, point.y_px);
  await expect(page.locator('#point-count')).toHaveText('5 points');
  await expect(page.locator('#confirm-seeds')).toBeDisabled();
  await clickDetector(page, seed.vessel_seeds[5].x_px, seed.vessel_seeds[5].y_px);
  await expect(page.locator('#confirm-seeds')).toBeEnabled();
  const accepted = page.waitForResponse(r => r.url().endsWith('/vessel-selection'));
  await page.locator('#confirm-seeds').click();
  const response = await accepted;
  const sent = response.request().postDataJSON();
  const selected = await response.json();
  expect(sent.frame_index).toBe(16);
  expect(sent.branch_seeds).toEqual([]);
  expect(selected).toMatchObject({ accepted: true, validation: { valid: true }, vessel_seeds: sent.vessel_seeds, branch_seeds: [] });
  expect(selected.selection_hash).toBeTruthy();
  expect(sent.vessel_seeds.map(point => point.seed_id)).toEqual(seed.vessel_seeds.map((_, i) => 'seed-' + (i + 1)));
  for (const [i, point] of sent.vessel_seeds.entries()) {
    expect(Math.abs(point.x_px - seed.vessel_seeds[i].x_px)).toBeLessThan(2);
    expect(Math.abs(point.y_px - seed.vessel_seeds[i].y_px)).toBeLessThan(2);
  }
  await expect.poll(pixel).toEqual([106, 235, 213, 255]);
  await expect(page.locator('#run-extraction')).toBeEnabled();
  await page.reload();
  await expect(page.locator('#run-extraction')).toBeEnabled();
  await expect(page.locator('#frame')).toHaveValue(String(sent.frame_index));
  await page.locator('#edit-selection').click();
  await expect(page.locator('#point-count')).toHaveText(sent.vessel_seeds.length + ' points');
  await expect(page.locator('#selected-seed option')).toHaveCount(sent.vessel_seeds.length + 1);
  await page.locator('#cancel-selection').click();
  await expect(page.locator('#run-extraction')).toBeEnabled();
  await capture(page, 'trace');
  await page.locator('#run-extraction').click();
  await expect(page.locator('#jobs')).toContainText('Preparing the vessel · Complete', { timeout: 15000 });
  await expect(page.locator('#landmark-key')).toBeVisible();
  await page.locator('#landmark-key summary').click();
  await expect(page.locator('#landmark-key li')).toHaveCount(10);
  await page.locator('#result-details summary').click();
  await page.locator('[data-view="diameter"]').click();
  await expect(chart(page).locator('.g-ytitle')).toHaveText('Vessel diameter (mm)');
  await page.locator('[data-view="transit"]').click();
  await expect(chart(page).locator('.g-ytitle')).toHaveText('Normalized contrast intensity');
  await expect(page.locator('#transit-meta')).toContainText('Arc fraction');
  await capture(page, 'extraction');
  await expect(page.locator('#jobs')).toContainText('Analysis · Complete', { timeout: 25000 });
  await expect(page.locator('#derived-status')).toHaveText('results_available');
  await expect(page.locator('#plan-stent')).toBeEnabled();
  expect(posts.filter(r => r.url().endsWith('/jobs')).map(r => r.postDataJSON().type)).toEqual(['stage_a', 'stage_b']);
  await expect(chart(page).locator('.shapelayer path')).toBeVisible();
  await expect(chart(page).locator('.scatterlayer .trace')).toHaveCount(3);
  await expect(chart(page).locator('.ytick text')).toHaveCount(0);
  await expect(page.locator('#residual')).not.toBeEmpty();
  await capture(page, 'baseline');
  await page.locator('#plan-stent').click();
  const evaluate = page.waitForResponse(r => r.url().endsWith('/landing-zone'));
  await page.locator('#proximal').evaluate(el => {
    el.value = 25;
    el.dispatchEvent(new Event('input'));
    el.dispatchEvent(new Event('change'));
  });
  const evaluated = await (await evaluate).json();
  await expect(page.locator('#landing-clearance')).toHaveText('Clears focal region · ' + (evaluated.interval.clears_focal ? 'Yes' : 'No'));
  for (const diameter of ['3', '3.5']) {
    await page.locator('#stent-diameter').fill(diameter);
    await page.locator('#simulate').click();
    await expect(page.locator('#simulations option')).toHaveCount(diameter === '3' ? 2 : 3, { timeout: 12000 });
  }
  await page.locator('#simulations').selectOption({ index: 1 });
  await expect(chart(page).locator('.legendtext').filter({ hasText: /^Simulated$/ })).toBeVisible();
  await page.locator('#simulations').selectOption({ index: 2 });
  await expect(chart(page).locator('.legendtext').filter({ hasText: /^Simulated$/ })).toBeVisible();
  await capture(page, 'simulation');
  await page.locator('#provenance').click();
  await expect(page.locator('#ledger')).toContainText('Schema version');
  await capture(page, 'audit');
  await page.locator('#provenance').click();
  const artifact = page.waitForResponse(r => r.url().endsWith('/report'));
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#report').click()]);
  const bytes = await fs.readFile(await download.path());
  expect(bytes.equals(await (await artifact).body())).toBe(true);
  const report = JSON.parse(bytes);
  expect(report.analysis_version).toBe(selected.analysis_version);
  expect(report.results.analysis_version).toBe(selected.analysis_version);
  expect(download.suggestedFilename()).toBe(series.case_id + '-analysis-v' + selected.analysis_version + '.json');
  await page.locator('#provenance').click();
  const nextSelection = page.waitForResponse(r => r.url().endsWith('/vessel-selection'));
  await page.locator('#edit-selection').click();
  await waitForImage(page);
  for (const point of seed.vessel_seeds) await clickDetector(page, point.x_px, point.y_px);
  await page.locator('#confirm-seeds').click();
  expect((await (await nextSelection).json()).analysis_version).toBe(selected.analysis_version + 1);
  await expect(page.locator('#run-extraction')).toBeEnabled();
  for (const selector of ['#landmark-key', '#cine-chart', '#stent-card', '#provenance', '#report']) {
    await expect(page.locator(selector)).toBeHidden();
  }
  await expect(page.locator('#ledger')).toBeEmpty();
});

test('S10 follows all four queue and running snapshots and refreshes the case badge only on lifecycle changes', async ({ page }) => {
  const m = await setup(page);
  const sequence = ['01_stage_b_queued_pos3', '02_stage_b_queued_pos1', '03_stage_b_running', '04_stage_b_running_later']
    .map(step => original('10_in_progress', step));
  await submitStageB(page, m, sequence[0]);
  let polls = 0;
  await page.route('**/jobs/job-b-010', async route => {
    const sample = sequence[Math.min(++polls, 3)];
    if (polls === 2) m.cases.A.derived_status = 'processing';
    await route.fulfill({ json: { ...sample, case_id: 'A' } });
  });
  await m.open();
  const start = m.count('GET', '/cases/A');
  m.cases.A.derived_status = 'queued';
  await page.locator('#run-analysis').click();
  await expect(page.locator('#jobs')).toContainText('Analysis · Queued · position 3');
  await expect(page.locator('#derived-status')).toHaveText('queued');
  await expect(page.locator('#jobs')).toContainText('Analysis · Queued · position 1');
  expect(m.count('GET', '/cases/A') - start).toBe(1);
  await expect(page.locator('#jobs')).toContainText('Analysis · Running · inversion · 42 s');
  await expect(page.locator('#derived-status')).toHaveText('processing');
  await expect(page.locator('#jobs')).toContainText('Analysis · Running · inversion · 121.7 s');
  expect(m.count('GET', '/cases/A') - start).toBe(2);
  await expect(page.locator('#jobs')).not.toContainText(/\d+%/);
  await expect(page.locator('#result-tools')).toBeHidden();
});

test('S11 cancel response waits for the job endpoint to confirm cancellation', async ({ page }) => {
  const m = await setup(page);
  const running = original('11_cancelled', '01_stage_b_running');
  const cancelled = original('11_cancelled', '02_cancel_response_200');
  await submitStageB(page, m, running);
  const authoritative = deferred();
  const polled = deferred();
  let requested = false;
  await page.route('**/jobs/job-b-011/cancel', async route => {
    requested = true;
    await route.fulfill({ json: { ...cancelled, case_id: 'A' } });
  });
  await page.route('**/jobs/job-b-011', async route => {
    if (requested) {
      polled.resolve();
      await authoritative.promise;
    }
    const entry = m.jobs.A.find(item => item.job_id === running.job_id);
    Object.assign(entry, requested ? cancelled : running, { case_id: 'A' });
    await route.fulfill({ json: entry });
  });
  await m.open();
  await page.locator('#run-analysis').click();
  await expect(page.locator('#jobs')).toContainText('inversion · 55 s');
  await page.getByRole('button', { name: 'Cancel analysis', exact: true }).click();
  await polled.promise;
  await expect(page.locator('#jobs')).toContainText('Analysis · Running');
  await expect(page.locator('#jobs')).not.toContainText('Analysis cancelled.');
  authoritative.resolve();
  await expect(page.locator('#jobs')).toContainText('Analysis cancelled.', { timeout: 8000 });
  await expect(page.locator('#result-tools')).toBeHidden();
});

test('S16 rejects letterbox clicks and replays both official validation messages without losing the draft', async ({ page }) => {
  const m = await setup(page);
  await m.open();
  await page.locator('#edit-selection').click();
  await waitForImage(page);
  await clickDetector(page, -15, 200);
  await expect(page.locator('#point-count')).toHaveText('0 points');
  for (const point of seed.vessel_seeds) await clickDetector(page, point.x_px, point.y_px);
  for (const step of ['01_too_few_seeds_422', '02_out_of_bounds_422']) {
    const fixture = original('16_invalid_selection', step);
    await page.route('**/vessel-selection', route => route.fulfill({ status: 422, json: fixture }), { times: 1 });
    await page.locator('#confirm-seeds').click();
    await expect(page.locator('#selection-notices')).toHaveText(fixture.error.message);
    await expect(page.locator('#point-count')).toHaveText('6 points');
    await expect(page.locator('#undo')).toBeEnabled();
  }
});

test('S17 ordering conflict needs a fresh verified extraction and an explicit new Analyze click', async ({ page }) => {
  const m = await setup(page);
  await m.open();
  const path = '/cases/A/jobs';
  const fixture = original('17_ordering_violation', '01_submit_stage_b_409');
  let submissions = 0;
  await page.route('**' + path, async route => {
    if (route.request().method() !== 'POST') return route.fallback();
    if (++submissions !== 1) return route.fallback();
    m.cases.A.derived_status = 'ready_for_analysis';
    await route.fulfill({ status: 409, json: fixture });
  });
  await page.locator('#run-analysis').click();
  await expect(page.locator('#analysis-action-notices')).toContainText(fixture.error.message);
  await expect(page.locator('#run-analysis')).toBeDisabled();
  await page.locator('#recheck-analysis').click();
  await expect(page.locator('#analysis-action-notices')).toContainText('has not confirmed');
  m.cases.A.derived_status = 'extraction_complete';
  const wrong = { ...oracle('extraction_display'), analysis_version: 1, series_id: 's2' };
  await page.route('**/extraction?**', route => route.fulfill({ json: wrong }), { times: 1 });
  await page.locator('#recheck-analysis').click();
  await expect(page.locator('#analysis-action-notices')).toContainText('has not confirmed');
  await expect(page.locator('#run-analysis')).toBeDisabled();
  await page.locator('#recheck-analysis').click();
  await expect(page.locator('#run-analysis')).toBeEnabled();
  expect(submissions).toBe(1);
  await page.locator('#run-analysis').click();
  await expect(page.locator('#result-tools')).toBeVisible();
  expect(submissions).toBe(2);
});

test('S14 exact backend endpoint survives moving only the opposite slider', async ({ page }) => {
  const m = await setup(page);
  await m.open();
  await m.analyze();
  await page.locator('#plan-stent').click();
  const initial = oracle('results_happy_s0').landing_interval;
  await expect(page.locator('#proximal')).toHaveValue(String(initial.proximal_arc_mm));
  await expect(page.locator('#distal')).toHaveValue(String(initial.distal_arc_mm));
  await page.locator('#proximal').evaluate(el => {
    el.value = 25;
    el.dispatchEvent(new Event('input'));
    el.dispatchEvent(new Event('change'));
  });
  await expect(page.locator('#landing-notices')).toContainText('Evaluated 25');
  expect(m.hits.find(hit => hit.path.endsWith('/landing-zone')).body).toEqual({
    proximal_arc_mm: 25, distal_arc_mm: initial.distal_arc_mm,
  });
});

test('S12 original unavailable submission is neutral and starts no job', async ({ page }) => {
  const m = await setup(page);
  await m.open();
  const fixture = original('12_system_failure', '01_submit_503');
  await page.route('**/cases/A/jobs', route => route.request().method() === 'POST'
    ? route.fulfill({ status: 503, json: fixture }) : route.fallback());
  await page.locator('#run-analysis').click();
  await expect(page.locator('#system-message')).toContainText(fixture.error.message);
  await expect(page.locator('#notice')).toBeHidden();
  await expect(page.locator('#result-tools')).toBeHidden();
  expect(m.jobs.A).toHaveLength(1);
});

test('UC02 scrubs all 87 positions with asynchronous image requests', async ({ page }) => {
  const m = await setup(page);
  const loaded = new Set();
  page.on('response', response => {
    const match = /\/frames\/(\d+)$/.exec(response.url());
    if (match && response.ok()) loaded.add(Number(match[1]));
  });
  await m.open();
  for (let n = 0; n < 87; n++) {
    expect(await page.locator('#frame').evaluate((input, index) => {
      input.value = index;
      input.dispatchEvent(new Event('input'));
      return document.querySelector('#frame-readout').textContent;
    }, n)).toBe((n + 1) + ' of 87');
  }
  await expect.poll(() => loaded.size).toBe(87);
  await waitForImage(page);
  await page.locator('#reference-frame').click();
  await expect(page.locator('#frame-readout')).toHaveText('17 of 87');
});

test('UC03 checks typed branch grouping and renders accepted server echo instead of draft coordinates', async ({ page }) => {
  const m = await setup(page);
  await m.open();
  await page.locator('#edit-selection').click();
  await waitForImage(page);
  for (const point of seed.vessel_seeds) await clickDetector(page, point.x_px, point.y_px);
  await page.locator('#branch-options summary').click();
  await page.locator('#seed-kind').selectOption('daughter_ostium');
  await page.locator('#branch-group').fill('2');
  await clickDetector(page, 225, 230);
  let submitted;
  let accepted = false;
  await page.route('**/vessel-selection', async route => {
    submitted = route.request().postDataJSON();
    const echo = structuredClone(submitted);
    echo.vessel_seeds[0].x_px = 355;
    echo.vessel_seeds[0].y_px = 135;
    if (accepted) m.cases.A.analysis_version = 2;
    await route.fulfill({ json: { ...echo, analysis_version: 2, accepted: true,
      selection_hash: 'opaque', validation: { valid: accepted, reasons: [] } } });
  });
  await page.locator('#confirm-seeds').click();
  await expect(page.locator('#selection-notices')).toHaveText('The service did not confirm this vessel selection.');
  await expect(page.locator('#point-count')).toHaveText('6 points');
  await expect(page.locator('#run-extraction')).toBeHidden();
  accepted = true;
  await page.locator('#confirm-seeds').click();
  await expect(page.locator('#run-extraction')).toBeEnabled();
  expect(submitted.branch_seeds[0]).toMatchObject({ role: 'daughter_ostium', branch_group_id: 'branch-2' });
  await expect.poll(() => page.locator('#viewer').evaluate(canvas =>
    [...canvas.getContext('2d').getImageData(355, 135, 1, 1).data])).toEqual([106, 235, 213, 255]);
});

test('malformed baseline length is withheld with integrity feedback', async ({ page }) => {
  const m = await setup(page);
  const baseline = oracle('results_happy_s0');
  await page.route('**/results?**', route => route.fulfill({ json: {
    ...baseline, curve: { ...baseline.curve, ci_high: [0] },
  } }));
  await m.open();
  await page.locator('#run-analysis').click();
  await expect(page.locator('#analysis-action-notices')).toContainText('could not be verified');
  // Invalid physiology is withheld while the independently verified extraction remains available.
  await expect(chart(page).locator('.g-ytitle')).toHaveText('Vessel diameter (mm)');
  const traces = await chart(page).evaluate(el => el.data.map(trace => ({ name: trace.name, y: trace.y })));
  expect(traces.map(trace => trace.name)).toEqual(['Diameter']);
  expect(traces[0].y).toEqual(oracle('extraction_display').vessel_geometry_display.diameter_mm);
  await expect(page.locator('[data-view="results"]')).toBeDisabled();
  await expect(page.locator('#result-tools')).toBeHidden();
  await expect(page.locator('#result-meta')).toBeHidden();
  await expect(page.locator('#transit-meta')).toBeHidden();
});

test('reload leaves old jobs case-level and does not resubmit computation', async ({ page }) => {
  const m = await setup(page);
  await m.open();
  await m.analyze();
  const submitted = m.count('POST', '/cases/A/jobs');
  await page.reload();
  await expect(page.locator('#jobs')).toContainText('Case job (acquisition unverified) · Complete');
  await expect(page.locator('#result-tools')).toBeHidden();
  await expect(page.locator('#run-analysis')).toBeEnabled();
  expect(m.count('POST', '/cases/A/jobs')).toBe(submitted);
});

test('a late transition badge cannot replace the selected case badge', async ({ page }) => {
  const m = await setup(page);
  await m.open();
  m.cases.A.derived_status = 'queued';
  m.cases.B.derived_status = 'needs_vessel_selection';
  const badge = m.hold('GET /cases/A');
  await page.locator('#run-analysis').click();
  await badge.started.promise;
  await m.switch('B');
  badge.release.resolve();
  await expect(page.locator('#derived-status')).toHaveText('needs_vessel_selection');
  expect(m.count('POST', '/cases/A/jobs')).toBe(1);
});
