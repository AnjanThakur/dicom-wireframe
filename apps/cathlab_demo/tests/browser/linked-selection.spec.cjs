const { test, expect } = require('@playwright/test');
const { setup } = require('./synthetic-workspace.cjs');
const extraction = require('../../cine_package/fixtures/oracle_spline_single/extraction_display.json');
const geometry = extraction.vessel_geometry_display;
async function imageClick(page, index) {
  await page.locator('#viewer').scrollIntoViewIfNeeded();
  const point = await page.locator('#viewer').evaluate((canvas, point) => {
    const box = canvas.getBoundingClientRect(), scale = Math.min(box.width / canvas.width, box.height / canvas.height);
    return { x: box.left + (box.width - canvas.width * scale) / 2 + point.x_px * scale,
      y: box.top + (box.height - canvas.height * scale) / 2 + point.y_px * scale };
  }, geometry.centerline_px[index]);
  await page.mouse.click(point.x, point.y);
}
async function shot(page, name) {
  if (process.env.CINE_CAPTURE_PHASE_4 === '1') await page.screenshot({ path: 'docs/screenshots/phase-4-' + name + '.png', fullPage: true });
}
test('image inspection persists across graph tabs, hover and frames without mutations', async ({ page }) => {
  const m = await setup(page); await m.open(); await m.analyze();
  const mutations = m.hits.filter(hit => hit.method === 'POST').length;
  // The owner-approved compact display is covered separately. This regression
  // continues to verify the exact supplied values through the full-precision view.
  await page.locator('#result-details summary').click();
  await page.locator('#display-precision').selectOption('full');
  await page.locator('[data-viewer-tool="inspect"]').click();
  await imageClick(page, 90);
  await expect(page.locator('#linked-fields')).toContainText('Centerline sample 90');
  await expect(page.locator('#linked-fields')).toContainText(String(geometry.diameter_mm[90]));
  await expect.poll(() => page.locator('#cine-chart').evaluate(el => el.layout.shapes.some(shape => shape.name === 'linked-position'))).toBe(true);
  await shot(page, 'image-to-graph');
  await page.locator('[data-view="diameter"]').click();
  const chart = page.locator('#cine-chart');
  await expect(chart.locator('.g-ytitle')).toHaveText('Vessel diameter (mm)');
  await chart.evaluate(el => el.emit('plotly_hover', { points: [{ x: el.data[0].x[30] }] }));
  await expect(page.locator('#linked-fields')).toContainText('Centerline sample 30');
  await chart.evaluate(el => el.emit('plotly_unhover'));
  await expect(page.locator('#linked-fields')).toContainText('Centerline sample 90');
  await chart.evaluate(el => el.emit('plotly_click', { points: [{ x: el.data[0].x[40] }] }));
  await expect(page.locator('#linked-fields')).toContainText('Centerline sample 40');
  await shot(page, 'graph-to-image');
  await page.locator('[data-view="results"]').click();
  await expect(chart.locator('.g-ytitle')).toHaveText('Relative loss distribution');
  await chart.scrollIntoViewIfNeeded();
  const target = await chart.evaluate(el => {
    const trace = el.data.find(trace => trace.name === 'Baseline'), rect = el.getBoundingClientRect();
    return { x: rect.left + el._fullLayout.xaxis._offset + el._fullLayout.xaxis.l2p(trace.x[70]),
      y: rect.top + el._fullLayout.yaxis._offset + el._fullLayout.yaxis.l2p(trace.y[70]) };
  });
  await page.mouse.click(target.x, target.y);
  await expect(page.locator('#linked-fields')).toContainText(String(geometry.arc_length_mm[70]));
  await expect(chart.locator('.ytick')).toHaveCount(0);
  await expect(page.locator('#linked-panel')).not.toContainText(/delta_p|mmHg|confidence|distal index/);
  await page.locator('#next-frame').click();
  await expect(page.locator('#landmark-key')).toBeHidden();
  await page.locator('#reference-frame').click();
  await expect(page.locator('#linked-fields')).toContainText('Centerline sample 70');
  await page.locator('#clear-linked').click();
  await expect(page.locator('#linked-panel')).toBeHidden();
  expect(m.hits.filter(hit => hit.method === 'POST')).toHaveLength(mutations);
});

test('inspection hover uses lightweight shapes, listener counts stay bounded and absent data stays unavailable', async ({ page }) => {
  const m = await setup(page);
  const artifact = structuredClone(extraction);
  artifact.vessel_geometry_display.diameter_mm[90] = null;
  artifact.transit_display.samples = [];
  await page.route('**/extraction?**', route => route.fulfill({ json: { ...artifact, series_id: 's1', analysis_version: 1 } }));
  await m.open();
  await page.locator('[data-viewer-tool="inspect"]').click();
  await imageClick(page, 90);
  await expect(page.locator('#linked-fields')).toContainText('Diameter unavailable');
  await expect(page.locator('#linked-fields')).toContainText('Associated transit sample unavailable');
  const before = await page.locator('#linked-fields').textContent();
  const box = await page.locator('#viewer-surface').boundingBox();
  await page.mouse.click(box.x + 5, box.y + 5);
  await expect(page.locator('#linked-fields')).toHaveText(before);
  await page.locator('#result-details summary').click();
  await page.locator('[data-view="diameter"]').click();
  const chart = page.locator('#cine-chart');
  await expect(chart.locator('.g-ytitle')).toHaveText('Vessel diameter (mm)');
  const result = await chart.evaluate(async el => {
    const original = Plotly.react;
    let calls = 0;
    Plotly.react = (...args) => { calls++; return original(...args); };
    for (let i = 30; i < 40; i++) el.emit('plotly_hover', { points: [{ x: el.data[0].x[i] }] });
    await new Promise(resolve => requestAnimationFrame(resolve));
    Plotly.react = original;
    return { calls };
  });
  expect(result).toEqual({ calls: 0 });
  await chart.evaluate(el => {
    const on = el.on;
    el.testRegistrations = 0;
    el.on = (...args) => { el.testRegistrations++; return on.apply(el, args); };
  });
  await page.locator('[data-view="transit"]').click();
  await page.locator('[data-view="diameter"]').click();
  await expect(chart.locator('.g-ytitle')).toHaveText('Vessel diameter (mm)');
  expect(await chart.evaluate(el => el.testRegistrations)).toBe(0);
  expect(m.hits.filter(hit => hit.method === 'POST')).toHaveLength(0);
});
test('TIC and landmark selection use spatial fractions and are suppressed during draft editing', async ({ page }) => {
  const m = await setup(page); await m.open();
  await page.locator('#landmark-key summary').click();
  await page.locator('#landmark-key button').first().click();
  await expect(page.locator('#linked-fields')).toContainText('proximal reference');
  await expect(page.locator('#linked-fields')).not.toContainText(geometry.landmarks[0].landmark_id);
  await page.locator('#result-details summary').click();
  await page.locator('[data-view="transit"]').click();
  await page.locator('#transit-sample').selectOption('1');
  await expect(page.locator('#linked-fields')).toContainText('Sample arc fraction · ' + extraction.transit_display.samples[1].arc_fraction);
  await expect(page.locator('#linked-fields')).toContainText('Sample arc fraction');
  await page.locator('#cine-chart').evaluate(el => el.emit('plotly_click', { points: [{ x: 3 }] }));
  await expect(page.locator('#linked-fields')).toContainText('Sample arc fraction · ' + extraction.transit_display.samples[1].arc_fraction);
  await page.locator('#edit-selection').click();
  await expect(page.locator('#linked-panel')).toBeHidden();
});
for (const dpr of [1, 2]) test(`inspection uses transformed image coordinates at DPR ${dpr}`, async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, deviceScaleFactor: dpr });
  try {
    const page = await context.newPage(), m = await setup(page); await m.open();
    await page.locator('#viewer-zoom-in').click();
    await page.locator('[data-viewer-tool="pan"]').click();
    const box = await page.locator('#viewer-surface').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 10, box.y + box.height / 2 + 10);
    await page.mouse.up();
    await page.setViewportSize({ width: 1100, height: 800 });
    await page.locator('[data-viewer-tool="inspect"]').click();
    await imageClick(page, 90);
    await expect(page.locator('#linked-fields')).toContainText('Centerline sample 90');
    await page.locator('#viewer-expand').click();
    await imageClick(page, 90);
    await expect(page.locator('#linked-fields')).toContainText('Centerline sample 90');
    await page.keyboard.press('Escape');
    await m.switch('B');
    await expect(page.locator('#linked-panel')).toBeHidden();
  } finally { await context.close(); }
});
