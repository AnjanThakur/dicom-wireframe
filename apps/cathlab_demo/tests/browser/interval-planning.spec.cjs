const { test, expect } = require('@playwright/test');
const { setup } = require('./synthetic-workspace.cjs');
const baseline = require('../../cine_package/fixtures/oracle_spline_single/results_happy_s0.json');
const handle = (page, key) => page.locator('[data-boundary="' + key + '_arc_mm"]');
const screenshot = async (page, name) => {
  if (process.env.CINE_CAPTURE_PHASE_5 === '1') await page.screenshot({ path: 'docs/screenshots/phase-5-' + name + '.png', fullPage: name !== 'dragging' });
};
async function open(page) {
  const model = await setup(page);
  await model.open(); await model.analyze();
  await page.locator('#plan-stent').click();
  await expect(handle(page, 'proximal')).toBeVisible();
  return model;
}
async function dragStart(page, key, dx) {
  await handle(page, key).scrollIntoViewIfNeeded();
  const box = await handle(page, key).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 35);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + dx, box.y + 35, { steps: 6 });
}
test('graph drag previews without requests and release evaluates exact endpoints after debounce', async ({ page }) => {
  const m = await open(page);
  const gets = m.count('GET', '/cases/A/results');
  const initialDistal = await page.locator('#distal').inputValue();
  await screenshot(page, 'initial');
  await dragStart(page, 'proximal', -18);
  await expect(page.locator('#evaluation-status')).toHaveText('Draft · not evaluated');
  await expect(page.locator('#residual')).toHaveText('');
  await expect(page.locator('#envelope')).toHaveText('');
  expect(m.count('POST', '/cases/A/landing-zone')).toBe(0);
  await expect(page.locator('#distal')).toHaveValue(initialDistal);
  const start = Number(await page.locator('#proximal').inputValue());
  await screenshot(page, 'dragging');
  await handle(page, 'proximal').evaluate(el => el.addEventListener('pointerup', () => performance.mark('interval-release'), { once: true, capture: true }));
  await page.mouse.up();
  await page.waitForTimeout(150);
  expect(m.count('POST', '/cases/A/landing-zone')).toBe(0);
  await expect.poll(() => m.count('POST', '/cases/A/landing-zone')).toBe(1);
  await expect(page.locator('#evaluation-status')).toHaveText('Evaluated interval');
  const delay = await page.evaluate(() => performance.getEntriesByType('resource').find(entry => entry.name.endsWith('/landing-zone')).startTime
    - performance.getEntriesByName('interval-release')[0].startTime);
  expect(delay).toBeGreaterThanOrEqual(300);
  const body = m.hits.find(hit => hit.path.endsWith('/landing-zone')).body;
  expect(body).toEqual({ proximal_arc_mm: start, distal_arc_mm: Number(initialDistal) });
  expect(m.count('GET', '/cases/A/results')).toBe(gets);
  await expect(page.locator('#landing-notices')).toContainText('Evaluated');
  await expect(page.locator('#residual')).toHaveText('edge');
  await screenshot(page, 'evaluation');
  await handle(page, 'distal').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#residual')).toHaveText('');
  await expect(page.locator('#evaluation-status')).toHaveText('Evaluated interval');
  expect(Number(await page.locator('#distal').inputValue())).toBeCloseTo(Number(initialDistal) + 0.1, 10);
  await page.locator('#reset-interval').click();
  await expect(page.locator('#proximal')).toHaveValue(String(baseline.landing_interval.proximal_arc_mm));
  await expect(page.locator('#distal')).toHaveValue(String(baseline.landing_interval.distal_arc_mm));
  await page.locator('#result-details > summary').click();
  await page.locator('[data-view="diameter"]').click();
  await expect(handle(page, 'proximal')).toBeVisible();
  await handle(page, 'proximal').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#proximal')).toHaveValue(String(baseline.landing_interval.proximal_arc_mm - 0.1));
});

test('diameter graph with an unverified arc domain keeps interval handles unavailable', async ({ page }) => {
  const m = await setup(page);
  const extraction = structuredClone(require('../../cine_package/fixtures/oracle_spline_single/extraction_display.json'));
  extraction.vessel_geometry_display.arc_length_mm = extraction.vessel_geometry_display.arc_length_mm.map(x => x * 2);
  await page.route('**/api/v1/cases/A/extraction?*', route => route.fulfill({
    json: { ...extraction, series_id: 's1', analysis_version: 1 }
  }));
  await m.open(); await m.analyze();
  const before = await page.locator('#viewer').evaluate(el => el.toDataURL());
  await page.locator('#plan-stent').click();
  await expect(handle(page, 'proximal')).toBeVisible();
  await page.locator('#result-details > summary').click();
  await page.locator('[data-view="diameter"]').click();
  await expect.poll(() => page.locator('#cine-chart').evaluate(el => el.data[0].name)).toBe('Diameter');
  await expect(handle(page, 'proximal')).toBeHidden();
  expect(await page.locator('#cine-chart').evaluate(el => el.layout.shapes.some(x => x.type === 'rect'))).toBe(false);
  await expect(page.locator('#proximal')).toBeEnabled();
  expect(await page.locator('#viewer').evaluate(el => el.toDataURL())).toBe(before);
});

test('a returned evaluation with different endpoints is withheld from the current draft', async ({ page }) => {
  await open(page);
  await page.route('**/api/v1/cases/A/landing-zone', route => route.fulfill({ json: {
    interval: { proximal_arc_mm: 0, distal_arc_mm: 1, clears_focal: true },
    residual: { category: 'diffuse' }, envelope: { modifiable_edge: true }
  } }));
  await handle(page, 'distal').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#evaluation-status')).toHaveText('Evaluation unavailable');
  await expect(page.locator('#landing-clearance')).toBeHidden();
  await expect(page.locator('#residual')).toHaveText('');
  await expect(page.locator('#envelope')).toHaveText('');
  await expect(page.locator('#landing-notices')).toContainText('invalid interval evaluation');
});
test('cancelled and invalid boundary gestures restore valid drafts without inspecting or evaluating', async ({ page }) => {
  const m = await open(page);
  const initial = await page.locator('#proximal').inputValue();
  await handle(page, 'proximal').evaluate(el => el.addEventListener('pointerdown', e => { el.dataset.testId = e.pointerId; }, { once: true }));
  await dragStart(page, 'proximal', -12);
  await handle(page, 'proximal').evaluate(el => el.dispatchEvent(new PointerEvent('pointercancel', { pointerId: Number(el.dataset.testId) })));
  await page.mouse.up();
  await expect(page.locator('#proximal')).toHaveValue(initial);
  await dragStart(page, 'proximal', 400);
  await page.mouse.up();
  await expect(page.locator('#proximal')).toHaveValue(initial);
  expect(m.count('POST', '/cases/A/landing-zone')).toBe(0);
  await expect(page.locator('#linked-panel')).toBeHidden();
});
test('simulation parameter identity stays fixed while proposed interval changes', async ({ page }) => {
  const m = await open(page);
  m.running = true;
  await page.locator('#simulate').click();
  const submission = m.hits.find(hit => hit.path.endsWith('/virtual-stent')).body;
  await dragStart(page, 'distal', 22);
  await page.mouse.up();
  await expect(page.locator('#landing-notices')).toContainText('Evaluated');
  expect(submission.distal_arc_mm).toBe(baseline.landing_interval.distal_arc_mm);
  expect(Number(await page.locator('#distal').inputValue())).toBeGreaterThan(submission.distal_arc_mm);
  m.running = false;
  await expect(page.locator('#simulation-field')).toBeVisible({ timeout: 5000 });
  await expect(page.locator('#simulation-interval')).toContainText('Simulated interval');
  await expect(page.locator('#interval-overlay-label')).toContainText('Proposed');
  await expect(page.locator('#interval-overlay-label')).toContainText('Simulated');
  await screenshot(page, 'simulation');
});

test('accepted reselection clears interval paint and rejects a pending evaluation', async ({ page }) => {
  const m = await open(page);
  const { intervalSegments } = await import('../../web/interval-overlay.mjs');
  const extraction = require('../../cine_package/fixtures/oracle_spline_single/extraction_display.json');
  const point = intervalSegments(extraction.vessel_geometry_display, baseline.landing_interval, 512, 512)[0].start;
  const pending = m.hold('POST /cases/A/landing-zone');
  await handle(page, 'distal').focus();
  await page.keyboard.press('ArrowRight');
  await pending.started.promise;
  await m.reselect();
  await expect(page.locator('#run-extraction')).toBeEnabled();
  const response = page.waitForResponse(r => r.url().endsWith('/landing-zone'));
  pending.release.resolve();
  await (await response).finished();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await expect(handle(page, 'proximal')).toBeHidden();
  await expect(page.locator('#interval-overlay-label')).toBeHidden();
  await expect(page.locator('#stent-card')).toBeHidden();
  await expect(page.locator('#landing-notices')).toBeEmpty();
  await expect.poll(() => page.locator('#viewer').evaluate((el, p) => {
    const [r, g, b] = el.getContext('2d').getImageData(Math.round(p.x_px), Math.round(p.y_px), 1, 1).data;
    return r === g && g === b;
  }, point)).toBe(true);
});
for (const dpr of [1, 2]) test(`reference interval paint remains registered under viewer transforms at DPR ${dpr}`, async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, deviceScaleFactor: dpr });
  try {
    const page = await context.newPage(); await open(page);
    const canvas = page.locator('#viewer');
    const changed = () => canvas.evaluate(el => {
      const pixels = el.getContext('2d').getImageData(0, 0, el.width, el.height).data;
      let n = 0;
      for (let i = 0; i < pixels.length; i += 4) if (pixels[i] > 170 && pixels[i + 1] > 60 && pixels[i + 1] < 190 && pixels[i + 2] < 150) n++;
      return n;
    });
    await expect.poll(changed).toBeGreaterThan(30);
    await page.locator('#viewer-zoom-in').click();
    await page.locator('[data-viewer-tool="pan"]').click();
    const box = await page.locator('#viewer-surface').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 8, box.y + box.height / 2 + 8);
    await page.mouse.up();
    await page.setViewportSize({ width: 1100, height: 800 });
    await page.locator('#viewer-expand').click();
    await expect.poll(changed).toBeGreaterThan(30);
    const { intervalSegments } = await import('../../web/interval-overlay.mjs');
    const extraction = require('../../cine_package/fixtures/oracle_spline_single/extraction_display.json');
    const endpoint = intervalSegments(extraction.vessel_geometry_display, baseline.landing_interval, 512, 512)[0].start;
    const position = await canvas.evaluate((el, point) => {
      const box = el.getBoundingClientRect(), scale = Math.min(box.width / el.width, box.height / el.height);
      return { x: box.left + (box.width - el.width * scale) / 2 + point.x_px * scale,
        y: box.top + (box.height - el.height * scale) / 2 + point.y_px * scale };
    }, endpoint);
    const png = await page.screenshot({ clip: { x: Math.floor(position.x) - 8, y: Math.floor(position.y) - 8, width: 16, height: 16 } });
    const orange = await page.evaluate(async bytes => {
      const image = new Image(); image.src = 'data:image/png;base64,' + bytes; await image.decode();
      const c = document.createElement('canvas'); c.width = image.width; c.height = image.height;
      const ink = c.getContext('2d'); ink.drawImage(image, 0, 0);
      return ink.getImageData(0, 0, c.width, c.height).data.some((value, i, data) =>
        i % 4 === 0 && value > 170 && data[i + 1] > 60 && data[i + 1] < 190 && data[i + 2] < 150);
    }, png.toString('base64'));
    expect(orange).toBe(true);
    await page.keyboard.press('Escape');
    await page.locator('#next-frame').click();
    await expect(page.locator('#frame-message')).toBeHidden();
    await expect.poll(changed).toBe(0);
    await page.locator('#reference-frame').click();
    await expect.poll(changed).toBeGreaterThan(30);
    if (dpr === 1) await screenshot(page, 'vessel-region');
  } finally { await context.close(); }
});
