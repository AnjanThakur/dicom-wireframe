const { test, expect } = require('@playwright/test');
const { setup, deferred } = require('./synthetic-workspace.cjs');
const geometry = require('../../cine_package/fixtures/oracle_spline_single/extraction_display.json').vessel_geometry_display;
const canvas = page => page.locator('#viewer');
const surface = page => page.locator('#viewer-surface');
const play = page => page.locator('#play-cine');
const frameIndex = async page => Number((await page.locator('#frame-readout').textContent()).split(' of ')[0]) - 1;
const scrub = (page, frame) => page.locator('#frame').evaluate((input, value) => {
  input.value = value;
  input.dispatchEvent(new Event('input'));
}, frame);
const setAdjustment = (page, id, value) => page.locator(id).evaluate((input, value) => {
  input.value = value;
  input.dispatchEvent(new Event('input'));
}, value);
const setTool = (page, tool) => page.locator('[data-viewer-tool="' + tool + '"]').click();
const freezePlaybackClock = async page => {
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:00:15Z'));
};
const pixel = (page, point = { x_px: 256, y_px: 256 }) => canvas(page).evaluate((el, { x_px, y_px }) =>
  [...el.getContext('2d').getImageData(Math.round(x_px), Math.round(y_px), 1, 1).data], point);
const ready = page => expect.poll(async () => (await pixel(page))[3]).toBe(255);
const capture = async (page, name) => {
  if (process.env.CINE_CAPTURE_PHASE_2 === '1') {
    await page.screenshot({ path: 'docs/screenshots/phase-2-' + name + '.png', fullPage: true });
  }
};

// Compute the projection independently from the rendered, possibly transformed, element bounds.
async function sourceOnScreen(page, x, y) {
  return canvas(page).evaluate((el, { x, y }) => {
    const box = el.getBoundingClientRect();
    const fit = Math.min(box.width / el.width, box.height / el.height);
    return { x: box.left + (box.width - el.width * fit) / 2 + x * fit,
      y: box.top + (box.height - el.height * fit) / 2 + y * fit };
  }, { x, y });
}

async function pan(page, dx, dy) {
  const box = await surface(page).boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  await page.mouse.up();
}

async function shownLandmark(page, point) {
  const { x, y } = await sourceOnScreen(page, point.x_px, point.y_px);
  const shot = await page.screenshot({ clip: { x: Math.round(x) - 3, y: Math.round(y) - 3, width: 6, height: 6 } });
  const visible = await page.evaluate(async png => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + png;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ink = canvas.getContext('2d');
    ink.drawImage(image, 0, 0);
    const colors = ink.getImageData(0, 0, image.width, image.height).data;
    return colors.some((red, i) => i % 4 === 0 && red > 235 && colors[i + 1] > 186
      && colors[i + 1] < 235 && colors[i + 2] < 170);
  }, shot.toString('base64'));
  expect(visible).toBe(true);
}

test('play, pause, speed, frame buttons, end and replay follow acquisition FPS', async ({ page }) => {
  const m = await setup(page);
  m.cases.A.series[0].fps = 10;
  await m.open();
  await ready(page);
  await expect(page.locator('#cine-fps')).toHaveText('87 frames · 10 fps · 1.60 s');
  await expect(page.locator('#viewer-reference')).toHaveText('Reference frame 17');
  await page.clock.install();
  await play(page).click();
  await page.clock.fastForward(320);
  await expect.poll(() => frameIndex(page)).toBeGreaterThanOrEqual(19);
  await play(page).click();
  const paused = await frameIndex(page);
  await page.clock.fastForward(1000);
  expect(await frameIndex(page)).toBe(paused);
  await play(page).click();
  await page.locator('#cine-speed').selectOption('2');
  await page.clock.fastForward(230);
  await expect.poll(() => frameIndex(page)).toBeGreaterThanOrEqual(paused + 4);
  await page.locator('#previous-frame').click();
  await expect(play(page)).toHaveText('Play');
  const stepped = await frameIndex(page);
  await page.locator('#next-frame').click();
  expect(await frameIndex(page)).toBe(stepped + 1);
  await expect(page.locator('#viewer-reference')).toHaveText('Reference frame 17');
  await scrub(page, 84);
  await play(page).click();
  await page.clock.fastForward(300);
  await expect(page.locator('#frame-readout')).toHaveText('87 of 87');
  await expect(play(page)).toHaveText('Play');
  await expect(page.locator('#next-frame')).toBeDisabled();
  await play(page).click();
  await expect.poll(() => frameIndex(page)).toBeLessThan(10);
  await play(page).click();
  await page.locator('#reference-frame').click();
  await expect(page.locator('#landmark-key')).toBeVisible();
  await expect(page.locator('#frame-readout')).toHaveText('17 of 87');
});

for (const fps of [null, -1]) test(`missing or invalid FPS (${fps}) keeps manual navigation available`, async ({ page }) => {
  const m = await setup(page);
  m.cases.A.series[0].fps = fps;
  await m.open();
  await expect(play(page)).toBeDisabled();
  await expect(page.locator('#cine-fps')).toHaveText('87 frames · Frame rate unavailable');
  await surface(page).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#frame-readout')).toHaveText('18 of 87');
  await expect(page.locator('#landmark-key')).toBeHidden();
});

test('slow playback cannot show a mislabeled image and a seek supersedes it', async ({ page }) => {
  const m = await setup(page);
  m.cases.A.series[0].fps = 10;
  await m.open();
  const delayed = deferred(), started = deferred();
  const red = await page.evaluate(() => {
    const target = document.createElement('canvas');
    target.width = target.height = 512;
    const ink = target.getContext('2d');
    ink.fillStyle = 'red';
    ink.fillRect(0, 0, 512, 512);
    return target.toDataURL().split(',')[1];
  });
  await page.route('**/frames/25', async route => {
    started.resolve();
    await delayed.promise;
    await route.fulfill({ contentType: 'image/png', body: Buffer.from(red, 'base64') }).catch(() => {});
  });
  await page.route('**/frames/31', route => route.fulfill({ status: 404, json: {
    error: { code: 'RESOURCE.NOT_FOUND', message: 'This frame is unavailable.' },
  } }));
  await scrub(page, 24);
  await started.promise;
  await ready(page);
  await freezePlaybackClock(page);
  await play(page).evaluate(button => button.click());
  await page.clock.runFor(126);
  await expect(page.locator('#frame-readout')).toHaveText('26 of 87');
  await expect(page.locator('#frame-message')).toHaveText('Loading frame 26 · showing frame 25');
  expect((await pixel(page))[3]).toBe(255);
  await scrub(page, 30);
  await ready(page);
  await expect(play(page)).toHaveText('Play');
  delayed.resolve();
  await page.clock.fastForward(350);
  await expect(page.locator('#frame-readout')).toHaveText('31 of 87');
  expect(await pixel(page)).not.toEqual([255, 0, 0, 255]);
  await page.locator('#next-frame').click();
  await expect(page.locator('#frame-message')).toContainText('This frame is unavailable.');
  expect((await pixel(page))[3]).toBe(0);
  await page.locator('#next-frame').click();
  await ready(page);
  await expect(page.locator('#frame-readout')).toHaveText('33 of 87');
});

test('acquisition and case navigation stop playback and page cleanup removes its work', async ({ page }) => {
  const m = await setup(page, { twoSeries: true });
  m.cases.A.series[0].fps = m.cases.B.series[0].fps = 10;
  let frameCalls = 0;
  page.on('request', request => { if (request.url().includes('/frames/')) frameCalls++; });
  await m.open();
  await page.clock.install();
  await play(page).click();
  await page.clock.fastForward(200);
  await page.locator('#series').selectOption('s2');
  await expect(play(page)).toHaveText('Play');
  await expect(page.locator('#frame-readout')).toHaveText('1 of 87');
  await page.clock.fastForward(500);
  expect(await frameIndex(page)).toBe(0);
  await m.switch('B');
  await play(page).click();
  await page.clock.fastForward(200);
  await m.switch('A');
  await expect(play(page)).toHaveText('Play');
  await play(page).click();
  await page.clock.fastForward(220);
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  const index = await frameIndex(page);
  const requests = m.hits.length;
  const frames = frameCalls;
  await page.clock.fastForward(1500);
  expect(await frameIndex(page)).toBe(index);
  expect(m.hits.length).toBe(requests);
  expect(frameCalls).toBe(frames);
});

test('session expiry during playback clears the workspace and stops new frame requests', async ({ page }) => {
  const m = await setup(page);
  m.cases.A.series[0].fps = 10;
  await m.open();
  // M4 handles prefetch 401 globally too. Hold it until playback starts so this
  // retained scenario still exercises expiry DURING playback rather than setup.
  const expiry = deferred();
  await page.route('**/frames/21', async route => {
    await expiry.promise;
    await route.fulfill({ status: 401, json: {
      error: { code: 'AUTH.SESSION_EXPIRED', message: 'Cine session expired.' },
    } });
  });
  let frameRequests = 0;
  page.on('request', req => { if (req.url().includes('/frames/')) frameRequests++; });
  await scrub(page, 20);
  await ready(page);
  await expect(page.locator('#case-workspace')).toBeVisible();
  await freezePlaybackClock(page);
  await play(page).evaluate(button => button.click());
  expiry.resolve();
  await page.clock.runFor(126);
  await expect(page.locator('#case-workspace')).toBeHidden();
  const stoppedAt = frameRequests;
  await page.clock.fastForward(800);
  expect(frameRequests).toBe(stoppedAt);
});

for (const dpr of [1, 2]) test(`cursor zoom, pan, resize and reference overlay remain registered at DPR ${dpr}`, async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, deviceScaleFactor: dpr, viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    await setup(page);
    await page.goto('/?case=A');
    await expect(page.locator('#landmark-key')).toBeVisible();
    const landmark = geometry.centerline_px[geometry.landmarks[4].centerline_index];
    await shownLandmark(page, landmark);
    if (dpr === 1) await capture(page, 'default');
    const source = { x: 256, y: 286 };
    const before = await sourceOnScreen(page, source.x, source.y);
    await setTool(page, 'zoom');
    await page.mouse.move(before.x, before.y);
    const scroll = await page.evaluate(() => scrollY);
    await page.mouse.wheel(0, -120);
    await expect(page.locator('#viewer-zoom-value')).not.toHaveText('100%');
    const after = await sourceOnScreen(page, source.x, source.y);
    expect(Math.hypot(before.x - after.x, before.y - after.y)).toBeLessThan(1);
    expect(await page.evaluate(() => scrollY)).toBe(scroll);
    await page.locator('#viewer-zoom-in').click();
    await page.locator('#viewer-zoom-in').click();
    await shownLandmark(page, landmark);
    if (dpr === 1) await capture(page, 'zoomed');
    await setTool(page, 'pan');
    const prePan = await sourceOnScreen(page, landmark.x_px, landmark.y_px);
    await pan(page, 42, 28);
    const postPan = await sourceOnScreen(page, landmark.x_px, landmark.y_px);
    expect(postPan.x - prePan.x).toBeCloseTo(42, 0);
    expect(postPan.y - prePan.y).toBeCloseTo(28, 0);
    await shownLandmark(page, landmark);
    if (dpr === 1) await capture(page, 'panned');
    await page.setViewportSize({ width: 1100, height: 700 });
    await shownLandmark(page, landmark);
    await page.locator('#result-details summary').click();
    await page.locator('[data-view="diameter"]').click();
    const chart = page.locator('#cine-chart');
    await chart.scrollIntoViewIfNeeded();
    const index = 30;
    const target = await chart.evaluate((el, i) => {
      const { xaxis, yaxis } = el._fullLayout, rect = el.getBoundingClientRect();
      return { x: rect.left + xaxis._offset + xaxis.l2p(el.data[0].x[i]), y: rect.top + yaxis._offset + yaxis.l2p(el.data[0].y[i]) };
    }, index);
    await page.mouse.move(target.x, target.y);
    await expect(page.locator('#plot-position')).toBeVisible();
    await expect.poll(() => pixel(page, geometry.centerline_px[index])).toEqual([255, 242, 167, 255]);
    await scrub(page, 17);
    await expect(page.locator('#landmark-key')).toBeHidden();
    await page.locator('#reference-frame').click();
    await expect(page.locator('#landmark-key')).toBeVisible();
  } finally {
    await context.close();
  }
});

test('zoom and pan gestures add no seeds and transformed clicks submit original pixels with a locked draft', async ({ page }) => {
  const m = await setup(page);
  await m.open();
  await page.locator('#edit-selection').click();
  await ready(page);
  const viewport = await surface(page).boundingBox();
  // The fitted frame has no spare image gutters. An outside-surface click must add no seed.
  await page.mouse.click(viewport.x - 3, viewport.y + viewport.height / 2);
  await expect(page.locator('#point-count')).toHaveText('0 points');
  await setTool(page, 'zoom');
  await page.mouse.move(viewport.x + viewport.width / 2, viewport.y + viewport.height / 2);
  await page.mouse.wheel(0, -95);
  await page.mouse.click(viewport.x + viewport.width / 2, viewport.y + viewport.height / 2);
  await page.locator('#viewer-zoom-in').click();
  await setTool(page, 'pan');
  await pan(page, 16, 18);
  await expect(page.locator('#point-count')).toHaveText('0 points');
  await setTool(page, 'select');
  const points = [[235, 160], [225, 193], [215, 226], [200, 260], [186, 294], [174, 330]];
  for (const point of points) {
    const next = await sourceOnScreen(page, ...point);
    await page.mouse.click(next.x, next.y);
  }
  await expect(page.locator('#point-count')).toHaveText('6 points');
  await expect(play(page)).toBeDisabled();
  await expect(page.locator('#frame')).toBeDisabled();
  await scrub(page, 17);
  await expect(page.locator('#frame-readout')).toHaveText('17 of 87');
  await expect(page.locator('#viewer-reference')).toHaveText('Draft locked to frame 17');
  await page.locator('#confirm-seeds').click();
  await expect.poll(() => m.cases.A.analysis_version).toBe(2);
  const body = m.hits.find(hit => hit.path.endsWith('/vessel-selection')).body;
  expect(body.frame_index).toBe(16);
  expect(body.vessel_seeds).toHaveLength(6);
  body.vessel_seeds.forEach((seed, i) => {
    expect(Math.abs(seed.x_px - points[i][0])).toBeLessThan(1.2);
    expect(Math.abs(seed.y_px - points[i][1])).toBeLessThan(1.2);
  });
  await expect(page.locator('#frame')).toBeEnabled();
  await scrub(page, 17);
  await ready(page);
  expect(await pixel(page, { x_px: points[0][0], y_px: points[0][1] })).not.toEqual([106, 235, 213, 255]);
});

test('expanded letterbox ignores outside-image clicks and maps inside-image clicks to source pixels', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const m = await setup(page);
  await m.open();
  await page.locator('#edit-selection').click();
  await ready(page);
  await page.locator('#viewer-expand').click();
  await expect(page.locator('#viewer-dialog')).toHaveAttribute('open', '');
  const surfaceBox = await surface(page).boundingBox();
  const imageBox = await canvas(page).evaluate(el => {
    const box = el.getBoundingClientRect();
    const scale = Math.min(box.width / el.width, box.height / el.height);
    return { left: box.left + (box.width - el.width * scale) / 2,
      right: box.left + (box.width + el.width * scale) / 2 };
  });
  expect(imageBox.left - surfaceBox.x).toBeGreaterThan(4);
  expect(surfaceBox.x + surfaceBox.width - imageBox.right).toBeGreaterThan(4);
  await page.mouse.click(surfaceBox.x + 2, surfaceBox.y + surfaceBox.height / 2);
  await expect(page.locator('#point-count')).toHaveText('0 points');
  const target = { x_px: 235, y_px: 160 };
  const screen = await sourceOnScreen(page, target.x_px, target.y_px);
  await page.mouse.click(screen.x, screen.y);
  await expect(page.locator('#point-count')).toHaveText('1 point');
  await expect.poll(() => pixel(page, target)).toEqual([255, 242, 167, 255]);
});

test('display controls leave source PNG and annotations intact and expanded exit retains viewer state', async ({ page }) => {
  const m = await setup(page);
  await page.goto('/?case=A');
  await expect(page.locator('#landmark-key')).toBeVisible();
  const landmark = geometry.centerline_px[geometry.landmarks[4].centerline_index];
  const imageUrl = '/api/v1/cases/A/series/s1/frames/16';
  const sourcePixel = () => page.evaluate(async url => {
    const img = new Image();
    img.src = url;
    await img.decode();
    const raw = document.createElement('canvas');
    raw.width = img.width; raw.height = img.height;
    const ink = raw.getContext('2d');
    ink.drawImage(img, 0, 0);
    return [...ink.getImageData(60, 60, 1, 1).data];
  }, imageUrl);
  const source = await sourcePixel();
  const position = { x_px: 60, y_px: 60 };
  expect(await pixel(page, position)).toEqual(source);
  await setAdjustment(page, '#viewer-brightness', 73);
  const dim = await pixel(page, position);
  expect(dim).not.toEqual(source);
  await setAdjustment(page, '#viewer-contrast', 128);
  expect(await pixel(page, position)).not.toEqual(dim);
  expect(await sourcePixel()).toEqual(source);
  expect(await pixel(page, landmark)).toEqual([255, 213, 138, 255]);
  await capture(page, 'display-adjusted');
  await page.locator('#viewer-zoom-in').click();
  await setTool(page, 'pan');
  await pan(page, 0, 20);
  const element = await canvas(page).elementHandle();
  const transform = await canvas(page).evaluate(el => getComputedStyle(el).transform);
  await page.locator('#viewer-expand').click();
  await expect(page.locator('#viewer-dialog')).toBeVisible();
  await expect(page.locator('#frame-readout')).toHaveText('17 of 87');
  await expect(page.locator('#viewer-reference')).toHaveText('Reference frame 17');
  await shownLandmark(page, landmark);
  expect(await element.evaluate(el => el === document.querySelector('#viewer-dialog #viewer'))).toBe(true);
  await capture(page, 'expanded');
  await page.keyboard.press('Escape');
  await expect(page.locator('#viewer-dialog')).toBeHidden();
  await expect(page.locator('#viewer-expand')).toBeFocused();
  expect(await canvas(page).evaluate(el => getComputedStyle(el).transform)).toBe(transform);
  await expect(page.locator('#brightness-value')).toHaveText('73%');
  await expect(page.locator('#contrast-value')).toHaveText('128%');
  await page.locator('#viewer-reset').click();
  await expect(page.locator('#viewer-zoom-value')).toHaveText('100%');
  expect(await pixel(page, position)).toEqual(source);
  expect(m.hits.filter(hit => hit.method === 'POST')).toHaveLength(0);
});
