const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { setup } = require('./synthetic-workspace.cjs');
const fixtureRoot = path.join(__dirname, '../../cine_package/fixtures');
const read = file => JSON.parse(fs.readFileSync(path.join(fixtureRoot, file), 'utf8'));
const oracle = name => read('oracle_spline_single/' + name);
const replay = (scenario, name) => read('scenarios/scenario_' + scenario + '/' + name + '.json');
const extraction = oracle('extraction_display.json');
const geometry = extraction.vessel_geometry_display;
const baseline = oracle('results_happy_s0.json');
const screenshot = async (page, name) => {
  if (process.env.CINE_CAPTURE_BATCH_1C === '1') {
    await page.screenshot({ path: 'docs/screenshots/batch-1c-' + name + '.png', fullPage: true });
  }
};
const details = async page => {
  const panel = page.locator('#result-details');
  if (await panel.getAttribute('open') === null) await panel.locator('summary').click();
};
const view = async (page, name) => {
  await details(page);
  await page.locator('[data-view="' + name + '"]').click();
};
const setFrame = (page, index) => page.locator('#frame').evaluate((el, index) => {
  el.value = index;
  el.dispatchEvent(new Event('input'));
}, index);
const plot = page => page.locator('#cine-chart');
const trace = (page, name) => plot(page).evaluate((el, name) => el.data.find(t => t.name === name), name);

async function stageReplay(page, model, fixture) {
  await page.route('**/api/v1/jobs/*', async route => {
    const id = new URL(route.request().url()).pathname.split('/').at(-1);
    const job = model.jobs.A.find(entry => entry.job_id === id);
    if (!job || job.type !== fixture.type) return route.fallback();
    Object.assign(job, { ...fixture, case_id: 'A', job_id: id, analysis_version: model.cases.A.analysis_version,
      created_at: job.created_at });
    await route.fulfill({ json: job });
  });
}

function landmarkPixels(page) {
  const points = geometry.landmarks.map(item => geometry.centerline_px[item.centerline_index]).filter(Boolean);
  return page.locator('#viewer').evaluate((canvas, points) => {
    const ctx = canvas.getContext('2d');
    return points.map(({ x_px, y_px }) =>
      [...ctx.getImageData(Math.round(x_px), Math.round(y_px), 1, 1).data]);
  }, points);
}

async function displayedLandmark(page, point) {
  const shot = await page.locator('#viewer').screenshot();
  const size = await page.locator('#viewer').evaluate(canvas => ({ width: canvas.width, height: canvas.height }));
  return page.evaluate(async ({ png, point, width, height }) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + png;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width; canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const scale = Math.min(image.width / width, image.height / height);
    const x = Math.round((image.width - width * scale) / 2 + point.x_px * scale);
    const y = Math.round((image.height - height * scale) / 2 + point.y_px * scale);
    const pixels = ctx.getImageData(x - 2, y - 2, 5, 5).data;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] > 235 && pixels[i + 1] > 186 && pixels[i + 1] < 235 && pixels[i + 2] < 170) return true;
    }
    return false;
  }, { png: shot.toString('base64'), point, ...size });
}

for (const dpr of [1, 2]) test(`UC04 canonical landmark and centerline pixel registration at DPR ${dpr}`, async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, deviceScaleFactor: dpr, viewport: { width: 1440, height: 820 } });
  try {
    const page = await context.newPage();
    const m = await setup(page);
    await m.open();
    const key = page.locator('#landmark-key');
    await expect(key).toBeVisible();
    const points = geometry.landmarks.map(item => geometry.centerline_px[item.centerline_index]).filter(Boolean);
    expect(points.length).toBeGreaterThan(3);
    // Default fitting removes the old side bands; expanded view still exercises letterboxing.
    const fittedAspect = await page.locator('#viewer').evaluate(canvas => {
      const rect = canvas.getBoundingClientRect();
      return Math.abs(rect.width / rect.height - canvas.width / canvas.height);
    });
    expect(fittedAspect).toBeLessThan(.01);
    expect(await displayedLandmark(page, points[0])).toBe(true);
    await page.locator('#viewer-expand').click();
    for (const viewport of [{ width: 1440, height: 820 }, { width: 892, height: 460 }]) {
      await page.setViewportSize(viewport);
      await expect(key).toBeVisible();
      expect((await landmarkPixels(page)).every(color => color[0] === 255 && color[1] === 213 && color[2] === 138)).toBe(true);
      const registration = await page.locator('#viewer').evaluate(async (canvas, geometry) => {
        const rect = canvas.getBoundingClientRect();
        const style = getComputedStyle(canvas);
        const original = new Image();
        original.src = '/api/v1/cases/A/series/s1/frames/16';
        await original.decode();
        const raw = document.createElement('canvas');
        raw.width = original.naturalWidth; raw.height = original.naturalHeight;
        const src = raw.getContext('2d');
        src.drawImage(original, 0, 0);
        const ctx = canvas.getContext('2d');
        let aligned = 0;
        for (const {x_px, y_px} of geometry.centerline_px) {
          const x = Math.round(x_px), y = Math.round(y_px);
          const before = src.getImageData(x, y, 1, 1).data;
          const after = ctx.getImageData(x, y, 1, 1).data;
          if (before[0] < 180 && after[1] > after[0] + 20) aligned++;
        }
        return { aligned, fit: style.objectFit, letterboxed: Math.abs(rect.width / rect.height - canvas.width / canvas.height) > .05 };
      }, geometry);
      expect(registration.aligned).toBeGreaterThan(4);
      expect(registration.fit).toBe('contain');
      expect(registration.letterboxed).toBe(true);
      // Measure the displayed landmark in screenshot pixels, including contain offsets and DPR.
      expect(await displayedLandmark(page, points[0])).toBe(true);
    }
    await page.locator('#viewer-expand').click();
    if (dpr === 1) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await key.locator('summary').click();
      await expect(key).toContainText(geometry.landmarks[0].landmark_id);
      await screenshot(page, 'landmarks');
    }
    await setFrame(page, 17);
    await expect(key).toBeHidden();
    await expect.poll(async () => (await landmarkPixels(page)).some(pixel => pixel[0] === 255 && pixel[1] === 213 && pixel[2] === 138)).toBe(false);
    await page.locator('#reference-frame').click();
    await expect(key).toBeVisible();
    await m.reselect();
    await expect(key).toBeHidden();
  } finally { await context.close(); }
});

test('UC04 diameter keeps supplied points, units and graph-to-image marker', async ({ page }) => {
  const m = await setup(page);
  await m.open(); await view(page, 'diameter');
  await expect(plot(page).locator('.g-ytitle')).toHaveText('Vessel diameter (mm)');
  await expect(plot(page).locator('.g-xtitle')).toHaveText('Distance along vessel (mm)');
  const diameter = await trace(page, 'Diameter');
  expect(diameter.x).toEqual(geometry.arc_length_mm);
  expect(diameter.y).toEqual(geometry.diameter_mm);
  const i = 30;
  const target = await plot(page).evaluate((el, i) => {
    const { xaxis, yaxis } = el._fullLayout;
    const rect = el.getBoundingClientRect();
    return { x: rect.left + xaxis._offset + xaxis.l2p(el.data[0].x[i]),
      y: rect.top + yaxis._offset + yaxis.l2p(el.data[0].y[i]) };
  }, i);
  await page.mouse.move(target.x, target.y);
  await expect(page.locator('#plot-position')).toBeVisible();
  await expect.poll(async () => page.locator('#viewer').evaluate((canvas, {x_px, y_px}) =>
    [...canvas.getContext('2d').getImageData(Math.round(x_px), Math.round(y_px), 1, 1).data],
    geometry.centerline_px[i])).toEqual([255, 242, 167, 255]);
  await screenshot(page, 'diameter');
});

test('UC04 absent overlay and invalid diameter samples are safe and retain gaps', async ({ page }) => {
  const m = await setup(page);
  const data = structuredClone(extraction);
  data.series_id = 's1'; data.analysis_version = 1;
  data.vessel_geometry_display.centerline_px = null;
  data.vessel_geometry_display.diameter_mm[10] = null;
  await page.route('**/extraction?**', route => route.fulfill({ json: data }));
  await m.open();
  await expect(page.locator('#landmark-key')).toBeHidden();
  await view(page, 'diameter');
  await expect(plot(page)).toBeVisible();
  expect((await trace(page, 'Diameter')).y[10]).toBeNull();
  expect((await trace(page, 'Diameter')).connectgaps).toBe(false);
  await expect(page.locator('#notice')).toBeHidden();
});

test('UC04 TIC sample quality, supplied intensities and optional timings', async ({ page }) => {
  const m = await setup(page);
  const data = structuredClone(extraction);
  data.series_id = 's1'; data.analysis_version = 1;
  const samples = data.transit_display.samples;
  samples[1].quality = 'degraded'; samples[1].arrival_s = null;
  delete samples[1].time_to_peak_s;
  samples[2].quality = 'missing'; samples[2].tic = [];
  samples[2].arrival_s = samples[2].time_to_peak_s = samples[2].mean_transit_time_s = null;
  await page.route('**/extraction?**', route => route.fulfill({ json: data }));
  await m.open(); await view(page, 'transit');
  const panel = page.locator('#transit-meta');
  await expect(panel).toContainText('Quality · Good');
  await expect(panel).toContainText('Arc fraction · ' + samples[0].arc_fraction);
  await expect(panel).toContainText('Sample kind · ' + samples[0].kind.replaceAll('_', ' '));
  await expect(panel).toContainText('Arrival time · ' + samples[0].arrival_s + ' s');
  await expect(panel).toContainText('Time to peak · ' + samples[0].time_to_peak_s + ' s');
  await expect(panel).toContainText('Mean transit time · ' + samples[0].mean_transit_time_s + ' s');
  await expect(plot(page).locator('.g-ytitle')).toHaveText('Normalized contrast intensity');
  const tic = await trace(page, 'Contrast intensity');
  expect(tic.x).toEqual(data.transit_display.frame_indices.map(i => i / data.transit_display.fps));
  expect(tic.y).toEqual(samples[0].tic);
  const color = () => panel.evaluate(el => getComputedStyle(el).backgroundColor);
  const goodColor = await color();
  await page.locator('#transit-sample').selectOption('1');
  await expect(panel).toContainText('Quality · Degraded');
  await expect(panel).not.toContainText(/Arrival time|Time to peak/);
  expect(await color()).not.toBe(goodColor);
  await screenshot(page, 'tic');
  await page.locator('#transit-sample').selectOption('2');
  await expect(panel).toContainText('Quality · Missing');
  await expect(panel).not.toContainText(/Arrival time|Time to peak|Mean transit time/);
  await expect(plot(page)).toBeHidden();
  await expect(page.locator('#plot-note')).toHaveText('No intensity samples available.');
});

for (const [scenario, resultFile, terminalFile] of [
  ['01_happy_s0', '10_results_200', '09_stage_b_complete'],
  ['02_happy_s1', '05_results_200', '04_stage_b_complete'],
]) test(`UC05 ${scenario} initializes CI and landing band and exposes only position in rendered hover`, async ({ page }) => {
  const m = await setup(page);
  const result = replay(scenario, resultFile);
  await stageReplay(page, m, replay(scenario, terminalFile));
  await page.route('**/results?**', route => route.fulfill({ json: { ...result, analysis_version: 1 } }));
  await m.open(); await m.analyze();
  await expect(plot(page).locator('.scatterlayer .trace')).toHaveCount(3);
  const { data, shapes } = await plot(page).evaluate(el => ({ data: el.data, shapes: el.layout.shapes }));
  expect(data[0].y).toEqual(result.curve.ci_low);
  expect(data[1].y).toEqual(result.curve.ci_high);
  expect(data[1].fill).toBe('tonexty');
  expect(data[2].x).toEqual(result.curve.arc_length_mm);
  expect(data[2].y).toEqual(result.curve.delta_p);
  expect(shapes[0].x0).toBe(result.landing_interval.proximal_arc_mm);
  expect(shapes[0].x1).toBe(result.landing_interval.distal_arc_mm);
  await expect(plot(page).locator('.shapelayer path')).toBeVisible();
  await expect(page.locator('#stent-card')).toBeHidden();
  await expect(plot(page).locator('.ytick text')).toHaveCount(0);
  await expect(plot(page).locator('.g-ytitle')).toHaveText('Relative loss distribution');
  await expect(plot(page).locator('.legendtext')).toHaveText('Baseline');
  await plot(page).evaluate(el => Plotly.Fx.hover(el, [{ curveNumber: 2, pointNumber: 14 }]));
  await expect(plot(page).locator('.hovertext text')).toHaveText(/^\d+(\.\d+)? mm$/);
  await expect(page.locator('#case-workspace')).not.toContainText(/mmHg|Abstain|treatment recommended|distal index|fused score/i);
  if (scenario.startsWith('01')) {
    await screenshot(page, 'physiology');
    await page.locator('#plan-stent').click();
    await page.locator('#simulate').click();
    const legends = plot(page).locator('.legendtext');
    await expect(legends).toHaveCount(2);
    await expect(legends.filter({ hasText: /^Baseline$/ })).toBeVisible();
    await expect(legends.filter({ hasText: /^Simulated$/ })).toBeVisible();
    expect((await trace(page, 'Simulated')).line.dash).toBe('dash');
    await expect(plot(page).locator('.ytick text')).toHaveCount(0);
    await plot(page).evaluate(el => Plotly.Fx.hover(el, [{ curveNumber: 3, pointNumber: 14 }]));
    await expect(plot(page).locator('.hovertext text')).toHaveText(/^\d+(\.\d+)? mm$/);
  }
});

for (const [scenario, outcome, results] of [
  ['08_no_call', '01_stage_b_complete', '02_results_200'],
  ['09_partial_result', '01_stage_b_complete', '02_results_200'],
]) test(`UC05/08 ${scenario} renders only available fields and preserves valid capabilities`, async ({ page }) => {
  const m = await setup(page);
  const job = replay(scenario, outcome);
  const result = replay(scenario, results);
  await stageReplay(page, m, job);
  await page.route('**/results?**', route => route.fulfill({ json: { ...result, analysis_version: 1 } }));
  await m.open(); await m.analyze(); await details(page);
  await expect(plot(page)).toBeVisible();
  await expect(page.locator('#plan-stent')).toBeEnabled();
  if (scenario.startsWith('08')) {
    await expect(page.locator('#no-call')).toHaveText('No confident classification');
    await expect(page.locator('#no-call')).toBeVisible();
    await expect(page.locator('#no-call')).not.toHaveClass(/error/);
    await expect(page.locator('#envelope')).toBeVisible();
    await expect(page.locator('#jobs .error')).toHaveCount(0);
    await expect(page.locator('#run-analysis')).toBeHidden();
  } else {
    await expect(page.locator('#result-label')).toHaveText('Partial result');
    await expect(page.locator('#envelope')).toBeHidden();
    await expect(page.locator('#jobs')).toContainText(job.reasons[0].user_message);
    await expect(page.locator('#jobs')).toContainText(job.reasons[0].remediation);
  }
  await screenshot(page, scenario.slice(3));
});

test('UC05 explicit false, null and omitted envelope and residual stay distinct through landing evaluation', async ({ page }) => {
  const m = await setup(page);
  await page.route('**/results?**', route => route.fulfill({ json: { ...baseline, analysis_version: 1,
    envelope: { modifiable_edge: false, lever: null } } }));
  await m.open(); await m.analyze(); await details(page);
  await expect(page.locator('#envelope')).toHaveText('Modifiable edge · false');
  await page.locator('#plan-stent').click();
  let response = { envelope: null, residual: null };
  await page.route('**/landing-zone', route => route.fulfill({ json: response }));
  const change = value => page.locator('#proximal').evaluate((el, value) => {
    el.value = value;
    el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change'));
  }, value);
  await change(20);
  await expect(page.locator('#result-meta')).toBeHidden();
  response = { envelope: { lever: 'distal' } };
  await change(21);
  await expect(page.locator('#envelope')).toHaveText('Lever · distal');
  await expect(page.locator('#residual')).toBeHidden();
  await expect(plot(page)).toBeVisible();
});

test('X06 complete-indeterminate keeps terminal reasons and starts a new trace without submitting', async ({ page }) => {
  const m = await setup(page);
  const reason = { code: 'TEST.INDETERMINATE', severity: 'error', origin: 'fusion',
    user_message: 'Synthetic analysis did not produce usable output.', remediation: 'Choose a new vessel selection.' };
  await stageReplay(page, m, { type: 'stage_b', status: 'Complete', reasons: [reason],
    outcome: { status: 'indeterminate', has_curve: false, has_residual: false, has_envelope: false } });
  await m.open(); await page.locator('#run-analysis').click();
  await expect(page.locator('#jobs [data-outcome=indeterminate] .info')).toContainText(reason.user_message);
  await expect(page.locator('#jobs')).toContainText(reason.remediation);
  await expect(page.locator('#system-message')).toBeHidden();
  await expect(page.locator('#result-tools')).toBeHidden();
  expect(m.count('GET', '/cases/A/results')).toBe(0);
  await screenshot(page, 'indeterminate');
  await page.locator('#new-analysis').click();
  await expect(page.locator('#confirm-seeds')).toBeVisible();
  expect(m.count('POST', '/cases/A/jobs')).toBe(1);
});

for (const [scenario, file] of [
  ['05_stage_a_tic_failed', '02_stage_a_failed'],
  ['06_stage_a_diameter_failed', '01_stage_a_failed'],
  ['15_hashgate_failure', '01_stage_a_failed_hashgate'],
]) test(`UC09 ${scenario} preserves reasons and blocks the stopped chain`, async ({ page }) => {
  const m = await setup(page);
  const job = replay(scenario, file);
  await stageReplay(page, m, job);
  await m.open(); await m.reselect(); await page.locator('#run-extraction').click();
  const hashgate = scenario.startsWith('15');
  const reason = page.locator(hashgate ? '#jobs .info' : '#jobs .hard_stop');
  await expect(reason).toContainText(job.reasons[0].user_message);
  await expect(reason).toContainText(job.reasons[0].remediation);
  await expect(page.locator('#run-analysis')).toBeHidden();
  await expect(page.locator('#result-tools')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Retry', exact: false })).toHaveCount(0);
  expect(m.hits.filter(hit => hit.method === 'POST' && hit.body?.type === 'stage_b')).toHaveLength(0);
  if (!hashgate) await expect(page.locator('#edit-selection')).toBeEnabled();
  if (scenario.startsWith('05')) {
    await screenshot(page, 'hard-stop');
    await m.switch('B'); await m.switch('A');
    await expect(reason).toContainText(job.reasons[0].user_message);
    await page.locator('#edit-selection').click();
    await expect(reason).toContainText(job.reasons[0].user_message);
    const box = await page.locator('#viewer').boundingBox();
    for (let i = 0; i < 6; i++) await page.mouse.click(box.x + box.width * (.3 + i * .05), box.y + box.height * (.3 + i * .05));
    await page.locator('#confirm-seeds').click();
    await expect.poll(() => m.cases.A.analysis_version).toBe(3);
    await expect(reason).toHaveCount(0);
    await expect(page.locator('#run-extraction')).toBeEnabled();
  }
});

test('UC09 S07 inversion failure keeps diameter and TIC available', async ({ page }) => {
  const m = await setup(page);
  const job = replay('07_inversion_failed', '02_stage_b_failed');
  await stageReplay(page, m, job);
  await m.open(); await page.locator('#run-analysis').click();
  await expect(page.locator('#jobs .error')).toContainText(job.reasons[0].user_message);
  await expect(page.locator('#jobs')).toContainText(job.reasons[0].remediation);
  await expect(page.locator('#system-message')).toBeHidden();
  await expect(page.locator('#result-tools')).toBeHidden();
  await view(page, 'diameter');
  await expect(plot(page).locator('.g-ytitle')).toHaveText('Vessel diameter (mm)');
  await view(page, 'transit');
  await expect(page.locator('#transit-meta')).toContainText('Quality · Good');
});

for (const [scenario, file] of [
  ['03_precheck_low_fps', '02_precheck_complete_warning'],
  ['04_precheck_motion', '01_precheck_complete_warning'],
]) test(`UC02 ${scenario} replays original advisory reasons`, async ({ page }) => {
  const m = await setup(page);
  m.jobs.A = [];
  m.cases.A.series[0].precheck_status = 'not_run';
  const job = replay(scenario, file);
  await page.route('**/api/v1/jobs/*', async route => {
    const id = new URL(route.request().url()).pathname.split('/').at(-1);
    const local = m.jobs.A.find(entry => entry.job_id === id);
    if (!local || local.type !== 'precheck') return route.fallback();
    Object.assign(local, { ...job, case_id: 'A', job_id: id, analysis_version: 1 });
    m.cases.A.series[0].precheck_status = 'passed_with_warnings';
    await route.fulfill({ json: local });
  });
  await page.goto('/?case=A');
  await page.locator('#precheck').click();
  await expect(page.locator('#jobs .warning')).toContainText(job.reasons[0].user_message);
  await expect(page.locator('#jobs')).toContainText(job.reasons[0].remediation);
  await expect(page.locator('#trace-panel')).toBeVisible();
});

test('S12 terminal infrastructure timeout keeps its exact copy and neutral treatment', async ({ page }) => {
  const m = await setup(page);
  const job = replay('12_system_failure', '02_stage_b_failed_timeout');
  await stageReplay(page, m, job);
  await m.open(); await page.locator('#run-analysis').click();
  await expect(page.locator('#jobs .info')).toContainText(job.reasons[0].user_message);
  await expect(page.locator('#jobs .info')).toContainText(job.reasons[0].remediation);
  await expect(page.locator('#jobs .error')).toHaveCount(0);
  await expect(page.locator('#result-tools')).toBeHidden();
});

test('UC05 a partial outcome with a residual and no curve preserves that residual', async ({ page }) => {
  const m = await setup(page);
  await stageReplay(page, m, { type: 'stage_b', status: 'Complete', reasons: [],
    outcome: { status: 'partial', has_curve: false, has_residual: true, has_envelope: false } });
  await page.route('**/results?**', route => route.fulfill({ json: { analysis_version: 1,
    outcome_status: 'partial', residual: { category: 'diffuse', confidence: .5 }, curve: null, envelope: null, landing_interval: null } }));
  await m.open(); await page.locator('#run-analysis').click();
  await expect(page.locator('#result-label')).toHaveText('Partial result');
  await details(page);
  await expect(page.locator('#residual')).toHaveText('diffuse');
  await expect(plot(page)).toBeHidden();
  await expect(page.locator('#envelope')).toBeHidden();
  await expect(page.locator('#plan-stent')).toBeHidden();
});

test('UC04 an acquisition and case switch clears the former reference overlay', async ({ page }) => {
  const m = await setup(page, { twoSeries: true });
  m.jobs.B = [];
  await m.open();
  await expect(page.locator('#landmark-key')).toBeVisible();
  await page.locator('#series').selectOption('s2');
  await expect(page.locator('#landmark-key')).toBeHidden();
  await setFrame(page, 16);
  await expect.poll(async () => (await landmarkPixels(page)).some(p => p[0] === 255 && p[1] === 213 && p[2] === 138)).toBe(false);
  await page.locator('#series').selectOption('s1');
  await expect(page.locator('#landmark-key')).toBeVisible();
  await m.switch('B');
  await expect(page.locator('#landmark-key')).toBeHidden();
  await setFrame(page, 16);
  await expect.poll(async () => (await landmarkPixels(page)).some(p => p[0] === 255 && p[1] === 213 && p[2] === 138)).toBe(false);
});
