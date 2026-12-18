const { test, expect } = require('@playwright/test');
const fs = require('node:fs/promises');
const { setup, deferred } = require('./synthetic-workspace.cjs');
const fixture = name => require('../../cine_package/fixtures/' + name + '.json');
const baseline = fixture('oracle_spline_single/results_happy_s0');
const ledger = fixture('scenarios/scenario_01_happy_s0/12_provenance_200');
const virtual = name => fixture('scenarios/scenario_13_virtual_stent/' + name);
const landing = name => fixture('scenarios/scenario_14_landing_zone_drag/' + name);
const plot = page => page.locator('#cine-chart');
const screenshot = async (page, name) => {
  if (process.env.CINE_CAPTURE_BATCH_1D === '1') {
    await page.screenshot({ path: 'docs/screenshots/batch-1d-' + name + '.png', fullPage: true });
  }
};
const report = () => ({
  report_version: '0.1.0', exported_at: '2026-12-08T10:00:00Z', analysis_version: 1,
  results: { ...structuredClone(baseline), analysis_version: 1 }, provenance: ledger,
});

async function open(page, options) {
  const m = await setup(page, options);
  await page.goto('/?case=A');
  await expect(page.locator('#run-analysis')).toBeVisible();
  return m;
}

async function preview(page, start, end, { release = false, bypassRange = false } = {}) {
  await page.locator('#stent-card').evaluate((card, { start, end, release, bypassRange }) => {
    const a = card.querySelector('#proximal'), b = card.querySelector('#distal');
    // Normal range inputs clamp invalid values. Remove the constraints only to exercise the second guard.
    if (bypassRange) for (const input of [a, b]) { input.min = '-1000'; input.max = '1000'; }
    a.value = start;
    b.value = end;
    a.dispatchEvent(new Event('input'));
    if (release) a.dispatchEvent(new Event('change'));
  }, { start, end, release, bypassRange });
}

test('UC11 normal-mode provenance renders supplied audit fields and keeps scenario controls separate', async ({ page }) => {
  const m = await open(page);
  await expect(page.locator('#test-tools')).toBeHidden();
  await expect(page.locator('#developer')).toBeHidden();
  await expect(page.locator('#provenance')).toBeHidden();
  await page.route('**/provenance', route => route.fulfill({ json: ledger }));
  await m.analyze();
  await page.locator('#provenance').click();
  await expect(page.getByRole('heading', { name: 'Audit and traceability' })).toBeVisible();
  await expect(page.locator('#analysis-version')).toHaveText('Analysis version 1');
  await expect(page.locator('#ledger')).toContainText('Schema version · cine_volume');
  await expect(page.locator('#ledger')).toContainText(ledger.schema_versions.cine_volume);
  await expect(page.locator('#ledger')).toContainText(ledger.input_hashes.cine_volume);
  await expect(page.locator('#ledger')).toContainText(ledger.config_hash);
  await expect(page.locator('#audit-panel')).not.toContainText(/mmHg|delta_p|distal index|fused score/);
  await screenshot(page, 'provenance');
  await m.reselect();
  await expect(page.locator('#audit-panel')).toBeHidden();
  await expect(page.locator('#ledger')).toBeEmpty();
  await expect(page.locator('#report')).toBeHidden();
});

test('UC11 missing, null and malformed provenance exposes only safe supplied fields', async ({ page }) => {
  const m = await open(page);
  let response = {
    engine_version: 'engine:1', discrepancy_version: null, config_hash: 'C:\\dev\\internal',
    timestamp_utc: 'Traceback (most recent call last):', schema_versions: { valid: '0.3.0', '/etc/secret': '1' },
    input_hashes: { safe: 'sha256:abc123', bad: { path: '/secret' } }, stack: 'at run (/secret:1)',
  };
  await page.route('**/provenance', route => route.fulfill({
    contentType: 'application/json', body: JSON.stringify(response),
  }));
  await m.analyze();
  await page.locator('#provenance').click();
  await expect(page.locator('#ledger')).toContainText('sha256:abc123');
  await expect(page.locator('#ledger')).toContainText('engine:1');
  await expect(page.locator('#ledger')).not.toContainText(/Traceback|secret|internal|Discrepancy/);
  await expect(page.locator('#export-notices')).toContainText('Some provenance fields');
  await page.locator('#provenance').click();
  response = null;
  await page.locator('#provenance').click();
  await expect(page.locator('#export-notices')).toHaveText('Provenance is unavailable for this analysis.');
  await expect(page.locator('#ledger')).toBeHidden();
});

test('UC11 downloads original JSON bytes under the captured case and version', async ({ page }) => {
  const m = await open(page);
  const data = report();
  // A UTF-8 BOM and whitespace distinguish preserved bytes from JSON round-tripping.
  const raw = Buffer.from('\uFEFF' + JSON.stringify(data, null, '\t') + '\r\n');
  await page.route('**/report', route => route.fulfill({ contentType: 'application/json', body: raw }));
  await m.analyze();
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#report').click()]);
  expect(download.suggestedFilename()).toBe('A-analysis-v1.json');
  const bytes = await fs.readFile(await download.path());
  expect(bytes.equals(raw)).toBe(true);
  expect(JSON.parse(bytes.toString('utf8').slice(1)).results.curve.delta_p).toEqual(data.results.curve.delta_p);
  await expect(page.locator('#export-notices')).toBeEmpty();
});

test('UC11 rejects inconsistent or malformed artifacts and uses shared missing/service recovery', async ({ page }) => {
  const m = await open(page);
  let downloads = 0;
  page.on('download', () => downloads++);
  let response;
  await page.route('**/report', route => route.fulfill(response));
  await m.analyze();
  for (const data of [{ ...report(), analysis_version: 2 }, { ...report(), case_id: 'B' },
    { ...report(), results: { ...report().results, analysis_version: 2 } },
    { ...report(), results: { ...report().results, curve: { ...baseline.curve, delta_p: [] } } }]) {
    response = { json: data };
    await page.locator('#report').click();
    await expect(page.locator('#export-notices')).toContainText('invalid report');
  }
  response = { contentType: 'application/json', body: '{' };
  await page.locator('#report').click();
  await expect(page.locator('#notice')).toContainText('could not complete');
  response = { status: 404, json: { error: { code: 'RESOURCE.NOT_FOUND', message: 'Report unavailable.' } } };
  await page.locator('#report').click();
  await expect(page.locator('#notice')).toHaveText('Report unavailable.');
  await expect(page.locator('#case-title')).toHaveText('Case A');
  response = { status: 503, json: { error: { code: 'SYSTEM.WORKSTATION_UNAVAILABLE', message: 'Report service unavailable.' } } };
  await page.locator('#report').click();
  await expect(page.locator('#system-message')).toHaveText('Report service unavailable.');
  response = { status: 403, json: { error: { code: 'AUTHZ.NOT_OWNER', message: 'Case access revoked.' } } };
  await page.locator('#report').click();
  await expect(page.locator('#case-workspace')).toBeHidden();
  await expect(page.locator('#case-menu')).toHaveJSProperty('open', true);
  expect(downloads).toBe(0);
});

test('UC11 pending valid artifacts cannot cross acquisition or case changes', async ({ page }) => {
  const m = await open(page, { twoSeries: true });
  await m.analyze();
  for (const [kind, button] of [['provenance', '#provenance'], ['report', '#report']]) {
    const started = deferred(), release = deferred();
    await page.route('**/' + kind, async route => {
      started.resolve();
      await release.promise;
      await route.fulfill({ json: kind === 'report' ? report() : ledger }).catch(() => {});
    }, { times: 1 });
    let downloads = 0;
    page.on('download', () => downloads++);
    await page.locator(button).click();
    await started.promise;
    if (kind === 'provenance') await page.locator('#series').selectOption('s2');
    else await m.switch('B');
    release.resolve();
    await expect(page.locator('#result-tools')).toBeHidden();
    await expect(page.locator('#ledger')).toBeHidden();
    expect(downloads).toBe(0);
    if (kind === 'provenance') {
      await page.locator('#series').selectOption('s1');
      await expect(page.locator('#result-tools')).toBeVisible();
      await page.locator('#plan-stent').click();
      await expect(page.locator('#simulation-lineage')).toBeVisible();
      await expect(page.locator('#simulate')).toBeDisabled();
    }
  }
});

test('UC07 validates diameter boundaries and preserves the current baseline without unbound simulation', async ({ page }) => {
  const m = await open(page);
  await expect(page.locator('#simulate')).toBeHidden();
  await m.analyze();
  await page.locator('#plan-stent').click();
  for (const [diameter, allowed] of [['0.5', false], ['0.5001', true], ['6.0', true], ['6.001', false]]) {
    await page.locator('#stent-diameter').fill(diameter);
    if (allowed) await expect(page.locator('#simulate')).toBeEnabled();
    else await expect(page.locator('#simulate')).toBeDisabled();
  }
  expect(m.count('POST', '/cases/A/virtual-stent')).toBe(0);
  await m.reselect();
  await expect(page.locator('#simulate')).toBeHidden();
});

test('UC07 S13 replays Stage V and compares two returned parameter sets with persistent labels', async ({ page }) => {
  const m = await open(page);
  const first = fixture('oracle_spline_single/virtual_stent_examples').virtual_stents[0];
  const second = structuredClone(first);
  second.virtual_stent_id = 'second-parameter-set';
  second.params = { proximal_arc_mm: 26.344, distal_arc_mm: 41.001, stent_diameter_mm: 3.5 };
  second.analysis_version = 1;
  await page.route('**/virtual-stent', async route => {
    const queued = { ...virtual('01_submit_virtual_stent_202'), case_id: 'A' };
    m.jobs.A.unshift(queued);
    await route.fulfill({ status: 202, json: queued });
  }, { times: 1 });
  let polls = 0;
  const resume = deferred();
  await page.route('**/jobs/job-v-013', async route => {
    const job = m.jobs.A.find(item => item.job_id === 'job-v-013');
    if (++polls === 1) Object.assign(job, { status: 'Running', stage: 'forward_solve', elapsed_seconds: 2 });
    else {
      await resume.promise;
      Object.assign(job, virtual('02_stage_v_complete'), { case_id: 'A' });
    }
    await route.fulfill({ json: job });
  });
  let collection = virtual('03_virtual_stents_list_200');
  await page.route('**/virtual-stents', route => route.fulfill({ json: collection }));
  await m.analyze();
  await page.locator('#plan-stent').click();
  await preview(page, 38, 46);
  await page.locator('#simulate').click();
  await expect(page.locator('#jobs')).toContainText('Simulation · Queued · position 1');
  await expect(page.locator('#jobs')).toContainText(/Simulation.*Running.*forward_solve.*2 s/s);
  await expect(page.locator('#jobs')).not.toContainText(/\d+%/);
  await expect(page.locator('#proximal')).toBeEnabled();
  await expect(page.locator('#distal')).toBeEnabled();
  await preview(page, 20, 39, { release: true });
  await expect(page.locator('#landing-notices')).toContainText('Evaluated 20');
  resume.resolve();
  // S13 ships a 60-sample record while the canonical baseline has 200 samples.
  await expect(page.locator('#simulation-integrity')).toContainText('invalid simulation data');
  await expect(page.locator('#simulation-field')).toBeHidden();
  collection = { virtual_stents: [first, second] };
  await page.locator('#stent-diameter').fill('3.5');
  await page.locator('#simulate').click();
  await expect(page.locator('#simulations option')).toHaveCount(3);
  for (const record of [first, second]) {
    await page.locator('#simulations').selectOption(record.virtual_stent_id);
    await expect(plot(page).locator('.legendtext').filter({ hasText: /^Simulated$/ })).toBeVisible();
    await expect.poll(() => plot(page).evaluate(el => el.data.find(line => line.name === 'Simulated')?.y))
      .toEqual(record.simulated_curve.delta_p);
    expect(await plot(page).evaluate(el => el.data.filter(line => line.name).slice(-2).map(line => line.line.dash)))
      .toEqual(['solid', 'dash']);
    await page.locator('#plan-stent').click();
    await expect.poll(() => plot(page).evaluate(el => el.layout.shapes[0].x0)).toBe(record.params.proximal_arc_mm);
    await page.locator('#plan-stent').click();
  }
  // Owner-approved compact display uses two decimal places; parameter checks above remain exact.
  await expect(page.locator('#simulations')).toContainText('Ø 3.50 mm');
  await expect(page.locator('#case-workspace')).not.toContainText(/Post-stent|recommended diameter|mmHg/i);
  await screenshot(page, 'simulation');
});

test('UC07 withholds malformed simulation records and escalates an invalid collection', async ({ page }) => {
  const m = await open(page);
  const good = fixture('oracle_spline_single/virtual_stent_examples').virtual_stents[0];
  const mutated = (id, tweak) => { const item = structuredClone(good); item.virtual_stent_id = id; tweak(item); return item; };
  let data = { virtual_stents: [good,
    mutated('false', item => { item.labeled_simulated = false; }),
    mutated('missing', item => { delete item.labeled_simulated; }),
    mutated('axis', item => { item.simulated_curve.arc_length_mm[1] += 0.01; }),
    mutated('delta', item => { item.simulated_curve.delta_p.pop(); }),
    mutated('confidence-band', item => { item.simulated_curve.ci_high.pop(); }),
    mutated('params', item => { item.params = null; }), null] };
  await page.route('**/virtual-stents', route => route.fulfill({ json: data }));
  await m.analyze();
  await page.locator('#plan-stent').click();
  await page.locator('#simulate').click();
  await expect(page.locator('#simulation-integrity')).toContainText('invalid simulation data');
  await expect(page.locator('#simulations option')).toHaveCount(2);
  data = { virtual_stents: {} };
  await page.locator('#simulate').click();
  await expect(page.locator('#simulation-field')).toBeHidden();
  await expect(plot(page).locator('.legendtext')).toHaveText('Baseline');
  await expect(page.locator('#simulation-integrity')).toContainText('invalid simulation data');
});

test('UC06 S14 previews locally and submits on release after 300 ms without refetching results', async ({ page }) => {
  const m = await open(page);
  const hits = [];
  const covering = landing('01_drag_covers_focal'), short = landing('02_drag_too_short');
  await page.route('**/landing-zone', route => {
    const interval = route.request().postDataJSON();
    hits.push(interval);
    const source = hits.length % 2 ? covering : short;
    return route.fulfill({ json: { ...source, interval: { ...source.interval, ...interval } } });
  });
  await m.analyze();
  const resultGets = m.count('GET', '/cases/A/results');
  await page.locator('#plan-stent').click();
  await preview(page, 24, 39);
  await preview(page, 25, 40);
  await preview(page, 26.344, 41.001);
  await expect.poll(() => plot(page).evaluate(el => el.layout.shapes[0].x0)).toBe(26.344);
  await page.waitForTimeout(340);
  expect(hits).toHaveLength(0);
  await page.clock.install();
  await page.locator('#proximal').evaluate(el => el.dispatchEvent(new Event('change')));
  await page.clock.runFor(290);
  expect(hits).toHaveLength(0);
  await page.clock.runFor(20);
  await expect(page.locator('#landing-clearance')).toHaveText('Clears focal region · Yes');
  expect(hits).toEqual([{ proximal_arc_mm: 26.344, distal_arc_mm: 41.001 }]);
  await preview(page, 31.3, 35.3, { release: true });
  await page.clock.runFor(310);
  await expect(page.locator('#landing-clearance')).toHaveText('Clears focal region · No');
  await expect(page.locator('#landing-notices')).toHaveText(short.notices[0].user_message);
  await expect(page.locator('#result-details summary')).toBeVisible();
  await page.locator('#result-details summary').click();
  await expect(page.locator('#envelope')).toHaveText('Modifiable edge · false');
  await expect(page.locator('#residual')).toHaveText('in stent focal');
  await expect(page.locator('#notice')).toBeHidden();
  expect(m.count('GET', '/cases/A/results')).toBe(resultGets);
  expect(hits).toHaveLength(2);
  expect(await plot(page).evaluate(el => el.data.find(line => line.name === 'Baseline').y)).toEqual(baseline.curve.delta_p);
  await screenshot(page, 'landing');
  for (const original of [covering, short]) {
    const { proximal_arc_mm: start, distal_arc_mm: end, clears_focal: clears } = original.interval;
    await preview(page, start, end, { release: true });
    await page.clock.runFor(310);
    await expect(page.locator('#landing-clearance')).toHaveText('Clears focal region · ' + (clears ? 'Yes' : 'No'));
    expect(hits.at(-1)).toEqual({ proximal_arc_mm: start, distal_arc_mm: end });
  }
  for (const change of [[50, 35], [-1, 35], [30, 1000]]) {
    await preview(page, ...change, { release: true, bypassRange: true });
    await page.clock.runFor(310);
  }
  expect(hits).toHaveLength(4);
  await expect(plot(page)).toBeVisible();
});
