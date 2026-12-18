const { test, expect } = require('@playwright/test');
const { setup, deferred } = require('./synthetic-workspace.cjs');

const main = [[188, 138], [218, 176], [246, 215], [268, 258], [284, 301], [305, 345]];
const pending = [255, 242, 167, 255];
const accepted = [106, 235, 213, 255];
const branchColor = [255, 189, 131, 255];
const viewer = page => page.locator('#viewer');
const surface = page => page.locator('#viewer-surface');
const selected = page => page.locator('#selected-seed');
const count = page => page.locator('#point-count');
const confirm = page => page.locator('#confirm-seeds');
const capture = async (page, name) => {
  if (process.env.CINE_CAPTURE_PHASE_3 === '1') await page.screenshot({ path: 'docs/screenshots/phase-3-' + name + '.png', fullPage: true });
};

async function screen(page, [x, y]) {
  return viewer(page).evaluate((el, point) => {
    const rect = el.getBoundingClientRect();
    const scale = Math.min(rect.width / el.width, rect.height / el.height);
    return { x: rect.left + (rect.width - el.width * scale) / 2 + point.x * scale,
      y: rect.top + (rect.height - el.height * scale) / 2 + point.y * scale };
  }, { x, y });
}

async function clickPoint(page, point) {
  const target = await screen(page, point);
  await page.mouse.click(target.x, target.y);
}

async function pixel(page, [x, y]) {
  return viewer(page).evaluate((el, point) => [...el.getContext('2d').getImageData(point[0], point[1], 1, 1).data], [Math.round(x), Math.round(y)]);
}

async function dragPoint(page, from, to) {
  const start = await screen(page, from), end = await screen(page, to);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 7 });
  await page.mouse.up();
  return [start, end];
}

async function openDraft(page, options) {
  const model = await setup(page, options);
  await page.goto('/?case=A');
  await expect(page.locator('#edit-selection')).toBeEnabled();
  await page.locator('#edit-selection').click();
  await surface(page).scrollIntoViewIfNeeded();
  await expect.poll(async () => (await pixel(page, [256, 256]))[3]).toBe(255);
  return model;
}

async function addMain(page) {
  await surface(page).scrollIntoViewIfNeeded();
  for (const point of main) await clickPoint(page, point);
  await expect(count(page)).toHaveText('6 points');
}

const latestBody = model => model.hits.findLast(hit => hit.path.endsWith('/vessel-selection')).body;

test('selection, single-drag history, deletion and branch edits preserve ordered identities', async ({ page }) => {
  const m = await openDraft(page);
  await addMain(page);
  await clickPoint(page, main[1]);
  await expect(selected(page)).toHaveValue('vessel:seed-2');
  await capture(page, 'selected-point');
  await dragPoint(page, main[1], [183, 200]);
  await expect(count(page)).toHaveText('6 points');
  await expect.poll(() => pixel(page, [183, 200])).toEqual(pending);
  expect(m.count('POST', '/cases/A/series/s1/vessel-selection')).toBe(0);
  await capture(page, 'edited-position');
  await surface(page).focus();
  await page.keyboard.press('Control+z');
  await expect.poll(() => pixel(page, main[1])).toEqual(pending);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(() => pixel(page, [183, 200])).toEqual(pending);
  await page.keyboard.press('Delete');
  await expect(confirm(page)).toBeDisabled();
  await expect(count(page)).toHaveText('5 points');
  await expect(selected(page).locator('option[value="vessel:seed-3"]')).toHaveText('Vessel point 2');
  await page.locator('#undo').click();
  await expect(selected(page).locator('option[value="vessel:seed-2"]')).toHaveText('Vessel point 2');
  await page.locator('#redo').click();
  await expect(count(page)).toHaveText('5 points');
  await page.locator('#undo').click();
  await page.locator('#branch-options summary').click();
  await page.locator('#seed-kind').selectOption('daughter_ostium');
  await page.locator('#branch-group').fill('2');
  await surface(page).scrollIntoViewIfNeeded();
  await clickPoint(page, [322, 211]);
  await expect(selected(page)).toHaveValue('branch:branch-seed-1');
  await expect(page.locator('#redo')).toBeDisabled();
  await dragPoint(page, [322, 211], [342, 224]);
  await expect.poll(() => pixel(page, [342, 224])).toEqual(branchColor);
  await page.locator('#selected-role').selectOption('proximal_daughter_direction');
  await page.locator('#selected-group').fill('operator-group');
  await page.locator('#selected-group').press('Tab');
  await page.locator('#undo').click();
  await expect(page.locator('#selected-group')).toHaveValue('branch-2');
  await page.locator('#redo').click();
  await expect(page.locator('#selected-group')).toHaveValue('operator-group');
  await capture(page, 'branch-editing');
  await page.locator('#reset-points').click();
  await expect(page.locator('#frame')).toBeEnabled();
  await page.locator('#next-frame').click();
  await page.locator('#undo').click();
  await expect(page.locator('#frame-readout')).toHaveText('17 of 87');
  await expect(page.locator('#frame')).toBeDisabled();
  await expect(page.locator('#play-cine')).toBeDisabled();
  await confirm(page).click();
  await expect(page.locator('#run-extraction')).toBeEnabled();
  const body = latestBody(m);
  expect(body.vessel_seeds.map(point => point.seed_id)).toEqual(main.map((_, i) => 'seed-' + (i + 1)));
  expect(body.vessel_seeds[1].x_px).toBeCloseTo(183, 0);
  expect(body.branch_seeds).toEqual([expect.objectContaining({
    branch_seed_id: 'branch-seed-1', role: 'proximal_daughter_direction', branch_group_id: 'operator-group',
    x_px: expect.any(Number), y_px: expect.any(Number),
  })]);
  expect(Math.abs(body.branch_seeds[0].x_px - 342)).toBeLessThan(1.2);
});

test('editing and cancelling restore accepted echo and prior artifacts without a new version', async ({ page }) => {
  const m = await openDraft(page);
  await addMain(page);
  await page.route('**/vessel-selection', async route => {
    const body = route.request().postDataJSON();
    body.vessel_seeds[0] = { seed_id: 'echoed-first', x_px: 196, y_px: 147 };
    m.cases.A.analysis_version = 2;
    await route.fulfill({ json: { ...body, accepted: true, analysis_version: 2, selection_hash: 'echo-2', validation: { valid: true } } });
  }, { times: 1 });
  await confirm(page).click();
  await expect(page.locator('#run-extraction')).toBeEnabled();
  await expect.poll(() => pixel(page, [196, 147])).toEqual(accepted);
  await page.locator('#run-extraction').click();
  await expect(page.locator('#result-tools')).toBeVisible({ timeout: 10000 });
  await page.locator('#edit-selection').click();
  await expect(count(page)).toHaveText('6 points');
  await expect(page.locator('#trace-guide')).toContainText('Unconfirmed draft');
  await expect(page.locator('#result-tools')).toBeHidden();
  await expect(page.locator('#cine-chart')).toBeHidden();
  await expect(page.locator('#landmark-key')).toBeHidden();
  await surface(page).scrollIntoViewIfNeeded();
  await dragPoint(page, [196, 147], [175, 188]);
  await expect.poll(() => pixel(page, [175, 188])).toEqual(pending);
  expect(m.cases.A.analysis_version).toBe(2);
  await page.locator('#cancel-selection').click();
  await expect(page.locator('#result-tools')).toBeVisible();
  await expect.poll(() => pixel(page, [196, 147])).toEqual(accepted);
  await page.locator('#edit-selection').click();
  await expect(page.locator('#undo')).toBeDisabled();
  await expect(selected(page).locator('option[value="vessel:echoed-first"]')).toHaveCount(1);
  expect(m.cases.A.analysis_version).toBe(2);
  await confirm(page).click();
  await expect(page.locator('#run-extraction')).toBeEnabled();
  expect(m.cases.A.analysis_version).toBe(3);
  expect(latestBody(m).vessel_seeds[0]).toEqual({ seed_id: 'echoed-first', x_px: 196, y_px: 147 });
  await expect(page.locator('#result-tools')).toBeHidden();
});

test('pending draft blocks duplicate submission and exact validation copy keeps it editable', async ({ page }) => {
  const m = await openDraft(page);
  await addMain(page);
  const started = deferred(), finish = deferred();
  let attempts = 0;
  await page.route('**/vessel-selection', async route => {
    attempts++;
    started.resolve();
    await finish.promise;
    await route.fulfill({ status: 422, json: { error: {
      code: 'VALIDATION.SEED_OUT_OF_BOUNDS', message: 'One or more selected points are outside the image area.',
      details: { remediation: 'Move the affected points into the image and confirm again.' },
    } } });
  }, { times: 1 });
  await confirm(page).evaluate(el => { el.click(); el.click(); });
  await started.promise;
  await expect(page.locator('#trace-guide')).toContainText('Submitting draft');
  await expect(page.locator('#delete-seed')).toBeDisabled();
  await expect(page.locator('#cancel-selection')).toBeDisabled();
  await expect(confirm(page)).toBeDisabled();
  finish.resolve();
  const notices = page.locator('#selection-notices p');
  await expect(notices).toHaveText(['One or more selected points are outside the image area.',
    'Move the affected points into the image and confirm again.']);
  expect(attempts).toBe(1);
  expect(m.cases.A.analysis_version).toBe(1);
  await expect(confirm(page)).toBeEnabled();
  await capture(page, 'validation');
  await confirm(page).click();
  await expect(page.locator('#run-extraction')).toBeEnabled();
  await expect(page.locator('#trace-panel')).toBeHidden();
});

for (const destination of ['case', 'series']) test(`late selection echo cannot attach after a ${destination} switch`, async ({ page }) => {
  const m = await openDraft(page, { twoSeries: true });
  await addMain(page);
  const started = deferred(), release = deferred();
  await page.route('**/vessel-selection', async route => {
    const body = route.request().postDataJSON();
    started.resolve();
    await release.promise;
    await route.fulfill({ json: { ...body, accepted: true, validation: { valid: true }, selection_hash: 'old', analysis_version: 2 } }).catch(() => {});
  }, { times: 1 });
  await confirm(page).click();
  await started.promise;
  if (destination === 'case') await m.switch('B');
  else await page.locator('#series').selectOption('s2');
  release.resolve();
  if (destination === 'series') {
    await expect(page.locator('#series')).toHaveValue('s2');
    await expect(count(page)).toHaveText('0 points');
  }
  await expect(page.locator('#run-extraction')).toBeHidden();
  await expect(page.locator('#undo')).toBeDisabled();
  expect(m.cases.A.analysis_version).toBe(1);
});

test('pointer cancellation, off-image release and pan restore the pre-drag coordinates', async ({ page }) => {
  const m = await openDraft(page);
  await addMain(page);
  await surface(page).evaluate(el => el.addEventListener('pointerdown', event => { el.dataset.activeTestPointer = event.pointerId; }, { once: true }));
  const start = await screen(page, main[0]), target = await screen(page, [222, 155]);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 4 });
  await expect.poll(() => pixel(page, [222, 155])).toEqual(pending);
  await surface(page).evaluate(el => el.dispatchEvent(new PointerEvent('pointercancel',
    { pointerId: Number(el.dataset.activeTestPointer), bubbles: true })));
  await page.mouse.up();
  await expect.poll(() => pixel(page, main[0])).toEqual(pending);
  const box = await surface(page).boundingBox();
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(box.x - 6, start.y, { steps: 5 });
  await page.mouse.up();
  await expect(count(page)).toHaveText('6 points');
  await page.locator('#viewer-zoom-in').click();
  await page.locator('[data-viewer-tool="pan"]').click();
  const visual = await screen(page, main[0]);
  await page.mouse.move(visual.x, visual.y);
  await page.mouse.down();
  await page.mouse.move(visual.x + 28, visual.y + 26, { steps: 4 });
  await page.mouse.up();
  await page.locator('#undo').click();
  await expect(count(page)).toHaveText('5 points');
  await page.locator('#redo').click();
  await confirm(page).click();
  await expect(page.locator('#run-extraction')).toBeEnabled();
  expect(Math.abs(latestBody(m).vessel_seeds[0].x_px - main[0][0])).toBeLessThan(1.2);
});

async function rasterDistance(page, source, dpr) {
  const point = await screen(page, [source.x_px, source.y_px]);
  const origin = { x: Math.floor(point.x) - 5, y: Math.floor(point.y) - 5 };
  const clip = await page.screenshot({ clip: { ...origin, width: 10, height: 10 } });
  const centroid = await page.evaluate(async png => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + png;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width; canvas.height = image.height;
    const ink = canvas.getContext('2d');
    ink.drawImage(image, 0, 0);
    const data = ink.getImageData(0, 0, image.width, image.height).data;
    let x = 0, y = 0, n = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] < 140 && data[i + 1] > 220 && data[i + 2] > 187 && data[i + 2] < 230) {
        x += (i / 4) % image.width + 0.5;
        y += Math.floor(i / 4 / image.width) + 0.5;
        n++;
      }
    }
    return n ? { x: x / n, y: y / n } : null;
  }, clip.toString('base64'));
  expect(centroid).not.toBeNull();
  return Math.hypot(centroid.x - (point.x - origin.x) * dpr, centroid.y - (point.y - origin.y) * dpr);
}

for (const dpr of [1, 2]) test(`measures transformed drag placement and raster registration at DPR ${dpr}`, async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, deviceScaleFactor: dpr, viewport: { width: 1440, height: 950 } });
  try {
    const page = await context.newPage();
    const m = await openDraft(page);
    await addMain(page);
    await page.locator('#viewer-zoom-in').click();
    await page.locator('#viewer-zoom-in').click();
    await page.locator('[data-viewer-tool="pan"]').click();
    const center = await screen(page, [260, 238]);
    await page.mouse.move(center.x, center.y);
    await page.mouse.down();
    await page.mouse.move(center.x + 35, center.y + 20, { steps: 4 });
    await page.mouse.up();
    await page.locator('[data-viewer-tool="select"]').click();
    await page.setViewportSize({ width: 1160, height: 830 });
    await surface(page).scrollIntoViewIfNeeded();
    await surface(page).evaluate(el => {
      el.testPointerSamples = [];
      for (const type of ['pointerdown', 'pointerup']) el.addEventListener(type, event =>
        el.testPointerSamples.push({ x: event.clientX, y: event.clientY }));
    });
    const target1 = [210, 222], target2 = [264, 272];
    const input1 = await dragPoint(page, main[1], target1);
    await page.locator('#viewer-expand').click();
    await expect(page.locator('#viewer-dialog')).toBeVisible();
    const input2 = await dragPoint(page, main[2], target2);
    const delivered = await surface(page).evaluate(el => el.testPointerSamples);
    expect(delivered).toHaveLength(4);
    const input = [...input1, ...input2];
    const rounding = Math.max(...input.map((point, i) =>
      Math.max(Math.abs(point.x - delivered[i].x), Math.abs(point.y - delivered[i].y))));
    await page.keyboard.press('Escape');
    await expect(page.locator('#viewer-dialog')).toBeHidden();
    await expect(count(page)).toHaveText('6 points');
    await confirm(page).click();
    await expect(page.locator('#run-extraction')).toBeEnabled();
    await surface(page).scrollIntoViewIfNeeded();
    const body = latestBody(m);
    const deltas = [[1, target1], [2, target2]].map(([i, [x, y]]) =>
      Math.max(Math.abs(body.vessel_seeds[i].x_px - x), Math.abs(body.vessel_seeds[i].y_px - y)));
    const max = Math.max(...deltas);
    expect(max).toBeLessThan(1.2);
    const raster = await rasterDistance(page, body.vessel_seeds[2], dpr);
    expect(raster).toBeLessThan(2);
    console.log(`DPR ${dpr}: input difference ${rounding.toExponential(3)} CSS px/axis; source placement ${max.toExponential(3)} px/axis; raster centroid ${raster.toFixed(4)} device px`);
  } finally {
    await context.close();
  }
});
