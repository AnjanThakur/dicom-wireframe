const { test, expect } = require('@playwright/test');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { resolve, join } = require('node:path');
const { readFileSync, mkdirSync } = require('node:fs');
const { createHash } = require('node:crypto');
const origin = 'http://127.0.0.1:8770';
const evidence = resolve(process.env.M4_EVIDENCE_DIR || 'tmp/m4-runtime/evidence');
let fixture, responses = [], waiting = [];
function next() { return responses.length ? Promise.resolve(responses.shift()) : new Promise(resolve => waiting.push(resolve)); }
async function command(action, fields = {}) {
  fixture.stdin.write(JSON.stringify({ action, ...fields }) + '\n');
  const response = await next();
  if (response.error) throw new Error('Private fixture command failed (details suppressed).');
  return response;
}
test.beforeAll(async () => {
  test.setTimeout(60000);
  mkdirSync(evidence, { recursive: true });
  const nativePython = process.env.CATHLAB_TEST_PYTHON;
  const docker = process.env.CATHLAB_DOCKER || 'docker';
  const args = nativePython ? ['-B', '-m', 'apps.auth_gateway.tests.browser_harness']
    : ['compose', '-f', 'infra/auth/compose.yaml', '-f', 'infra/auth/compose.gateway.yaml', '-f', 'infra/auth/compose.m3.yaml', '-f', 'infra/auth/compose.m4-test.yaml',
    'run', '--rm', '-T', '--no-deps', '--name', 'cine-m4-browser-fixture', '-p', '127.0.0.1:8770:8770', '-p', '127.0.0.1:8771:8771',
    '-e', 'CATHLAB_TEST_BIND=0.0.0.0', '-e', 'PRACTICE_ARCHIVE=' + (process.env.PRACTICE_ARCHIVE || 'false'), '-v', resolve('apps').replaceAll('\\','/') + ':/workspace/apps:ro',
    'gateway-test', 'python', '-m', 'apps.auth_gateway.tests.browser_harness'];
  fixture = spawn(nativePython || docker, args,
    { cwd: resolve('.'), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  createInterface({ input: fixture.stdout }).on('line', line => {
    try { const response = JSON.parse(line); if (waiting.length) waiting.shift()(response); else responses.push(response); } catch {}
  });
  fixture.stderr.on('data', () => {}); // no raw server exceptions/callback URLs in browser reports
  fixture.on('error', () => { while (waiting.length) waiting.shift()({ error: 'Fixture unavailable' }); });
  fixture.on('exit', code => { while (waiting.length) waiting.shift()({ error: 'Fixture exited', code }); });
  const ready = await next(); expect(ready.ready).toBe(true);
});
test.afterAll(async () => { if (fixture && fixture.exitCode === null) { await command('stop'); fixture.stdin.end(); } });
test.beforeEach(async () => { await command('reset'); });
async function login(page, subject = 'operator-A', roles = ['operator']) {
  await command('identity', { subject, roles });
  await page.goto(subject === 'operator-B' ? '/?case=case-B&view=review' : '/?case=case-A&view=review');
  await expect(page.locator('#sign-in')).toBeVisible();
  await page.locator('#sign-in').click();
  await expect(page.locator('#operator-identity')).toHaveText('Synthetic Operator');
  await expect(page.locator('#case-workspace')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#viewer')).toBeVisible({ timeout: 12000 });
  await expect.poll(() => page.locator('#viewer').evaluate(c=>c.getContext('2d').getImageData(Math.floor(c.width/2),Math.floor(c.height/2),1,1).data[3])).toBe(255);
}
async function closed(page) {
  await expect(page.locator('#auth-gate')).toBeVisible();
  await expect(page.locator('#sign-in')).toBeVisible();
  await expect(page.locator('main')).toBeEmpty();
  await expect(page.locator('#operator-identity')).toBeEmpty();
  await expect(page.locator('#cases')).toHaveCount(0);
}

test('sign-in leads to Dashboard, Cases and the selected case angiograms', async ({ page }) => {
  test.skip(process.env.PRACTICE_ARCHIVE === 'true', 'Artifact review path. The archive-mode training cine has separate coverage.');
  test.setTimeout(60000);
  const frames = [];
  let chartFetched = false;
  page.on('request', req => {
    if (/\/frames\//.test(req.url())) frames.push(req.url());
    if (req.url().endsWith('/assets/plotly.js')) chartFetched = true;
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in to CathLab' })).toBeVisible();
  await expect(page.locator('#operator-dashboard')).toBeHidden();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await expect(page.locator('#entry-preview-image')).toBeVisible({ timeout: 20000 });
  expect(frames).toHaveLength(1);
  expect(frames[0]).toContain('/cases/case-A/series/ser-case-A/frames/');
  await expect(page.locator('#case-workspace')).toBeHidden();
  await page.locator('#demo-import').click();
  await expect(page.locator('#operator-cases-title')).toBeFocused();
  const cases = page.locator('#case-directory');
  await expect(cases.getByRole('button')).toHaveCount(1, { timeout: 15000 });
  await expect(cases.locator('[data-case-id="case-B"]')).toHaveCount(0);
  await expect(page.locator('#case-angiograms').getByRole('button')).toHaveCount(1);
  await cases.locator('[data-case-id="case-A"]').click();
  const angiogram = page.locator('#case-angiograms').getByRole('button', { name: /Angiogram 1/ });
  await expect(angiogram).toBeVisible();
  await expect(page.locator('#entry-preview-image')).toBeVisible({ timeout: 15000 });
  expect(frames).toHaveLength(1);
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(900);
  await expect(angiogram).toHaveAttribute('aria-pressed', 'true');
  expect(frames).toHaveLength(1);
  expect(chartFetched).toBe(false);
  const scrubber = page.locator('#entry-preview-frame');
  const frameBefore = Number(await scrubber.inputValue());
  await scrubber.press('ArrowLeft');
  await expect(page.locator('#entry-preview-caption')).toContainText(`Frame ${frameBefore - 1} of`, { timeout: 15000 });
  expect(frames).toHaveLength(2);
  await expect(page.locator('#case-workspace')).toBeHidden();
  await page.getByRole('button', { name: 'Open angiogram', exact: true }).click();
  await expect(page.locator('#case-workspace')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#series')).toHaveValue('ser-case-A');
  await expect(page.locator('#frame')).toHaveValue(String(frameBefore - 2));
  await expect(page.locator('#cine-chart .main-svg').first()).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#workflow')).toBeHidden();
  await expect(page.locator('#acquisition-panel')).toBeHidden();
  const fit = await page.evaluate(() => {
    const content = document.querySelector('#analysis-panel .card-content');
    const chart = document.querySelector('#cine-chart');
    return [document.documentElement.scrollHeight <= innerHeight,
      content.scrollHeight <= content.clientHeight + 1,
      chart.getBoundingClientRect().bottom <= innerHeight + 1];
  });
  expect(fit).toEqual([true, true, true]);
  await page.locator('#demo-import').click();
  await expect(page.getByRole('heading', { name: 'Cases', exact: true })).toBeVisible();
  await expect(page.locator('#case-workspace')).toBeHidden();
  await expect(page).toHaveURL(origin + '/');
  await page.locator('#nav-dashboard').click();
  await expect(page.getByRole('button', { name: 'Resume angiogram', exact: true })).toBeVisible();
  await page.locator('#demo-import').click();
  const filter = page.getByRole('searchbox', { name: 'Find a case' });
  await expect(filter).toBeFocused();
  await filter.fill('No matching case');
  await expect(page.locator('#case-directory button')).toHaveCount(0);
  await filter.fill('case-A');
  await expect(page.locator('#case-directory button')).toHaveCount(1);
  await page.locator('#sign-out').click();
  await closed(page);
});

test('case worklist reflows long text and recovers an unavailable preview', async ({ page }) => {
  test.skip(process.env.PRACTICE_ARCHIVE === 'true', 'Artifact review path. The archive-mode training cine has separate coverage.');
  test.setTimeout(60000);
  await page.setViewportSize({ width: 320, height: 740 });
  const longName = 'A'.repeat(150);
  await page.route('**/api/v1/cases?*', async route => {
    const response = await route.fetch();
    const data = await response.json();
    data.cases[0].label = longName;
    await route.fulfill({ response, json: data });
  });
  let failPreview = true;
  await page.route('**/frames/*', async route => {
    if (failPreview) { failPreview = false; await route.abort(); }
    else await route.continue();
  });
  await page.goto('/');
  await page.locator('#sign-in').click();
  await page.locator('#demo-import').click();
  const row = page.locator('#case-directory').getByRole('button', { name: new RegExp(longName) });
  await expect(row).toBeVisible({ timeout: 15000 });
  await row.click();
  await page.locator('#case-angiograms').getByRole('button').click();
  const status = page.locator('#entry-preview-status');
  await expect(status).toContainText('Preview unavailable');
  await page.getByRole('button', { name: 'Retry preview' }).click();
  await expect(page.locator('#entry-preview-image')).toBeVisible({ timeout: 15000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await expect(page.getByRole('button', { name: 'Open angiogram', exact: true })).toBeEnabled();
});

test('synthetic physiology compares the traced and simulated vessel within the fixed workspace', async ({page}) => {
  test.skip(process.env.PRACTICE_ARCHIVE !== 'true', 'Requires the synthetic training study.');
  test.setTimeout(80000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?case=case-A');
  await page.locator('#sign-in').click();
  await page.locator('#demo-import').click();
  await page.locator('#case-directory [data-case-id="case-A"]').click();
  await expect(page.locator('#entry-preview-image')).toBeVisible();
  await page.locator('#entry-preview-frame').fill('29');
  await expect(page.locator('#entry-preview-caption')).toHaveText('Frame 29 of 87');
  await page.locator('#entry-open-angiogram').click();

  const panel = page.locator('#practice-resistance-panel');
  const physiology = page.locator('#practice-resistance-chart');
  const width = page.locator('#cine-chart');
  const controls = page.locator('#stent-card');
  await expect(panel).toBeHidden();
  await expect.poll(() => page.locator('#viewer').evaluate(canvas =>
    canvas.getContext('2d').getImageData(348, 131, 1, 1).data[3])).toBe(255);
  const surface = await page.locator('#viewer-surface').boundingBox();
  const side = Math.min(surface.width, surface.height);
  for (const [x,y] of [[345,124],[341,144],[335,164],[328,184],[319,202],[309,220],
    [287,243],[250,284],[210,326],[169,373],[129,425],[111,465]]) {
    await page.mouse.click(surface.x + surface.width / 2 + (x - 256) * side / 512,
      surface.y + surface.height / 2 + (y - 256) * side / 512);
  }
  await page.locator('#confirm-seeds').click();
  const simulated = page.locator('#practice-resistance-simulated');
  await expect(panel.getByText('Baseline model', {exact:true})).toBeVisible();
  await expect(simulated).toBeHidden();
  await expect(physiology.locator('.ytick')).toHaveCount(0);
  const plan = await controls.boundingBox();
  await page.locator('#practice-target-width').fill('18');
  await page.locator('#simulate').click();
  await expect(simulated).toBeVisible();
  await expect.poll(() => physiology.evaluate(graph => graph.data?.length ?? 0)).toBe(2);
  expect(await physiology.evaluate(graph => {
    const [baseline, simulated] = graph.data;
    return simulated.line.dash === 'dash'
      && simulated.y.some((value, i) => value !== null && value < baseline.y[i]);
  })).toBe(true);
  const target = await physiology.evaluate(graph => {
    const { xaxis, yaxis } = graph._fullLayout;
    const rect = graph.getBoundingClientRect();
    const { x, y } = graph.data[0];
    const i = y.findIndex((value, index) => index > 25 && index < 75 && Number.isFinite(value));
    return {
      x: rect.left + xaxis._offset + xaxis.l2p(x[i]),
      y: rect.top + yaxis._offset + yaxis.l2p(y[i]),
    };
  });
  await page.mouse.move(target.x, target.y);
  await expect.poll(() => width.evaluate(graph =>
    graph.layout.shapes.find(shape => shape.name === 'linked-position')?.line.dash)).toBe('dot');
  await page.mouse.click(target.x, target.y);
  await expect(page.locator('#plot-position')).toContainText('px along trace');
  await expect.poll(() => physiology.evaluate(graph =>
    graph.layout.shapes.find(shape => shape.name === 'linked-position')?.line.dash)).toBe('solid');
  expect(await controls.boundingBox()).toEqual(plan);

  for (const [width, height] of [[1440,900], [1280,720], [1024,650]]) {
    await page.setViewportSize({width, height});
    await expect.poll(() => page.evaluate(() => {
      const main = document.querySelector('#cine-chart');
      const model = document.querySelector('#practice-resistance-chart');
      const content = document.querySelector('#analysis-panel > .card-content');
      return {
        stacked: main.getBoundingClientRect().bottom <= model.getBoundingClientRect().top + 1,
        modelFits: model.getBoundingClientRect().bottom <= content.getBoundingClientRect().bottom + 1
          && model.getBoundingClientRect().right <= content.getBoundingClientRect().right + 1,
        plotsResized: [main, model].every(plot => Math.abs(plot._fullLayout?.width - plot.clientWidth) <= 1
          && Math.abs(plot._fullLayout?.height - plot.clientHeight) <= 1),
        contentFits: content.scrollHeight <= content.clientHeight + 1,
        pageFits: document.documentElement.scrollHeight <= innerHeight + 1,
      };
    }), {message: 'Both charts fit at ' + width + ' × ' + height}).toEqual({
      stacked: true, modelFits: true, plotsResized: true, contentFits: true, pageFits: true,
    });
    if (process.env.CATHLAB_SCREENSHOTS) {
      await page.screenshot({path:join(process.env.CATHLAB_SCREENSHOTS, 'synthetic-physiology-' + width + '.png')});
    }
    expect(await page.locator('#cine-chart').evaluate(plot => plot._fullLayout.yaxis._length)).toBeGreaterThanOrEqual(110);
    expect(await physiology.evaluate(plot => plot._fullLayout.yaxis._length)).toBeGreaterThanOrEqual(56);
  }
  await page.locator('#practice-target-width').fill('19');
  await expect(simulated).toBeHidden();
  await expect.poll(() => physiology.evaluate(graph => graph.data?.length ?? 0)).toBe(1);
  await page.locator('#demo-import').click();
  await expect(panel).toBeHidden();
  expect(errors).toEqual([]);
});

test('selected training cine frame starts untraced and keeps trace and simulation through page navigation', async ({ page }) => {
  test.skip(process.env.PRACTICE_ARCHIVE !== 'true', 'Requires the training cine and case worklist');
  test.setTimeout(120000);
  expect((await page.request.get('/practice/frame.png')).status()).toBe(401);
  const mutations = [];
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname.startsWith('/api/v1/')) mutations.push(request.url());
  });
  await page.goto('/?case=trace-practice');
  await page.locator('#sign-in').click();
  await expect(page.getByRole('heading', {name:'Cases',exact:true})).toBeVisible();
  await expect(page.locator('#entry-preview-image')).toBeVisible();
  await page.locator('#entry-preview-frame').fill('29');
  await expect(page.locator('#entry-preview-caption')).toHaveText('Frame 29 of 87');
  await page.locator('#entry-open-angiogram').click();
  await expect(page.locator('#header-identity')).toHaveText('Synthetic training study · Frame 29');
  await expect(page.locator('body')).toHaveAttribute('data-practice-fixed', '');
  const back = page.locator('#page-back');
  const forward = page.locator('#page-forward');
  await expect(page.locator('#demo-analyze')).toHaveAttribute('aria-current', 'step');
  await expect(page.locator('#point-count')).toHaveText('0 points');
  await expect(page.locator('#practice-physiology-demo')).toBeDisabled();
  await expect(page.locator('#confirm-seeds')).toBeDisabled();
  await expect(page.locator('#cine-chart')).toBeHidden();
  await expect.poll(() => page.locator('#viewer').evaluate(c => c.getContext('2d').getImageData(348, 131, 1, 1).data[3])).toBe(255);
  const surface = await page.locator('#viewer-surface').boundingBox();
  const size = await page.locator('#viewer').evaluate(c => [c.width, c.height]);
  const scale = Math.min(surface.width / size[0], surface.height / size[1]);
  const origin = [surface.x + (surface.width - size[0] * scale) / 2, surface.y + (surface.height - size[1] * scale) / 2];
  for (const [x, y] of [[345, 124], [341, 144], [335, 164], [328, 184], [319, 202], [309, 220], [287, 243], [250, 284]]) {
    await page.mouse.click(origin[0] + x * scale, origin[1] + y * scale);
  }
  await expect(page.locator('#point-count')).toHaveText('8 points');
  await back.click();
  await expect(page.locator('#entry-preview-caption')).toHaveText('Frame 29 of 87');
  await forward.click();
  await expect(page.locator('#point-count')).toHaveText('8 points');
  await page.locator('#confirm-seeds').click();
  const profile = page.locator('#cine-chart');
  await expect(profile.locator('.main-svg').first()).toBeVisible();
  const chart = await page.locator('#analysis-panel').boundingBox();
  const plan = await page.locator('#stent-card').boundingBox();
  await page.getByLabel('Demo physiology scenario').selectOption('high');
  await expect(page.locator('#review-demo-landing')).toBeEnabled();
  await page.locator('#review-demo-landing').click();
  await expect(page.locator('#proximal')).toBeFocused();
  await page.getByLabel('Demo physiology scenario').selectOption('abstain');
  await expect(page.locator('#practice-physiology-status')).toHaveText('Analysis inconclusive');
  await expect(page.locator('#demo-explanation')).toContainText('educational only');
  await expect(page.locator('#review-demo-landing')).toBeDisabled();
  expect(await page.locator('#analysis-panel').boundingBox()).toEqual(chart);
  expect(await page.locator('#stent-card').boundingBox()).toEqual(plan);
  await expect(page.locator('#simulate')).toBeDisabled();
  await page.locator('#proximal').fill(String(await profile.evaluate(el => el.data[0].x.at(-1) * 0.62)));
  await expect(page.locator('#simulate')).toBeEnabled();
  expect(await profile.evaluate(el => el.data[0].y.some(Number.isFinite))).toBe(true);
  await page.getByRole('button', { name: 'Details', exact: true }).click();
  await expect(page.locator('#practice-inline-help')).toBeVisible();
  await expect(page.locator('#review-details')).toBeHidden();
  await page.getByRole('button', { name: 'Details', exact: true }).click();
  await page.locator('#practice-target-width').fill('17');
  await page.locator('#simulate').click();
  await page.locator('#demo-compare').click();
  await expect(page.getByRole('heading', { name: 'Measured vessel' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Simulated widening' })).toBeVisible();
  await expect(page.locator('#comparison-gain-chart .main-svg').first()).toBeVisible();
  await expect(page.locator('#image-comparison')).toBeHidden();
  expect(mutations).toEqual([]);
  await page.locator('#practice-target-width').fill('18');
  await expect(page.locator('#practice-inline-comparison')).toBeHidden();
  await page.locator('#simulate').click();
  await page.locator('#demo-compare').click();
  await expect(page.locator('#comparison-settings')).toContainText('18.0 px');
  await back.click();
  await expect(page.locator('#practice-inline-comparison')).toBeHidden();
  await expect(page.locator('#practice-target-width')).toHaveValue('18');
  await forward.click();
  await expect(page.locator('#comparison-settings')).toContainText('18.0 px');
  await page.locator('#demo-import').click();
  await page.locator('#entry-preview-frame').fill('30');
  await expect(page.locator('#entry-preview-caption')).toHaveText('Frame 30 of 87');
  await page.locator('#entry-open-angiogram').click();
  await expect(page.locator('#point-count')).toHaveText('0 points');
  await expect(page.locator('#cine-chart')).toBeHidden();
});

test('imports a multi-frame DICOM, traces the selected frame, and keeps all three panes fixed', async ({ page }) => {
  test.setTimeout(60000);
  const { dicom } = await command('practice_dicom', { branch: true });
  const endpoint = '/practice/dicom/0';
  const invalidFile = { name: 'invalid.dcm', mimeType: 'application/dicom', buffer: Buffer.from('invalid image') };
  expect((await page.request.post(endpoint, { data: invalidFile.buffer, headers: {'Content-Type': 'application/dicom'} })).status()).toBe(401);
  await page.goto('/');
  await page.locator('#sign-in').click();
  await page.locator('#demo-import').click();
  const browse = async file => {
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Browse Files', exact: true }).click();
    await (await chooser).setFiles(file);
  };
  await browse(invalidFile);
  await expect(page.locator('#practice-upload-status')).toHaveText('Choose a readable DICOM file.');
  await browse({ name: 'synthetic.dcm', mimeType: 'application/dicom', buffer: Buffer.from(dicom, 'base64') });
  await expect(page.locator('#entry-preview-caption')).toHaveText('Frame 1 of 2', { timeout: 15000 });
  await expect(page.locator('#entry-quality-rate')).toHaveText('15 fps · reported');
  await expect(page.locator('#entry-quality-pixels')).toHaveText('Processing intent tagged');
  await expect(page.locator('#entry-quality-angles')).toHaveText('1 angle pair recorded');
  await expect(page.locator('#entry-quality-wash-in')).toHaveText('Not assessed');
  await page.locator('#entry-preview-frame').press('End');
  await expect(page.locator('#entry-preview-caption')).toHaveText('Frame 2 of 2', { timeout: 15000 });
  await page.getByRole('button', { name: 'Analyze selected frame', exact: true }).click();
  await expect(page.locator('#header-identity')).toHaveText('Imported DICOM · Frame 2');
  await expect(page.locator('#practice-physiology-status')).toHaveText('Geometry only');
  await expect(page.locator('#practice-physiology-demo')).toBeHidden();
  await expect(page.locator('#point-count')).toHaveText('0 points');
  await expect(page.locator('#trace-panel')).toBeVisible();
  await expect(page.locator('#stent-card')).toBeHidden();
  const surface = await page.locator('#viewer-surface').boundingBox();
  const size = await page.locator('#viewer').evaluate(canvas => [canvas.width, canvas.height]);
  const scale = Math.min(surface.width / size[0], surface.height / size[1]);
  const left = surface.x + (surface.width - size[0] * scale) / 2;
  const top = surface.y + (surface.height - size[1] * scale) / 2;
  for (const [x, y] of [[345, 124], [341, 144], [335, 164], [328, 184], [319, 202], [309, 220], [287, 243], [250, 284]]) {
    await page.mouse.click(left + (x + 8) * scale, top + y * scale);
  }
  await page.locator('#selected-seed').selectOption({ label: 'Vessel point 5' });
  await page.getByRole('button', { name: 'Start branch here' }).click();
  for (const [x, y] of [[334,215], [350,231], [371,250], [395,267], [420,282]]) {
    await page.mouse.click(left + (x + 8) * scale, top + y * scale);
  }
  await expect(page.locator('#point-count')).toHaveText('8 main · 5 branch');
  await page.locator('#confirm-seeds').click();
  await expect(page.locator('#cine-chart .main-svg').first()).toBeVisible();
  expect(await page.locator('#cine-chart').evaluate(el => el.data[0].y.some(Number.isFinite))).toBe(true);
  const mainChart = page.locator('#cine-chart');
  const wholeRange = await mainChart.evaluate(el => el.layout.xaxis.range);
  await expect(page.getByText('Main vessel · points 1–8', { exact: true })).toBeVisible();
  await expect(page.locator("#cine-chart").getByText('Branch 1 · from 5', { exact: true })).toBeVisible();
  expect(await mainChart.evaluate(plot => plot.data.find(line => line.xaxis === 'x2').x[0])).toBe(0);
  await expect(page.locator('#stent-card')).toBeVisible();
  await expect(page.locator('#simulate')).toBeDisabled();
  await expect(page.locator('#landing-notices')).toContainText('Missing edges');
  await page.locator('#proximal').fill(String(wholeRange[1] * 0.63));
  await page.locator('#practice-target-width').fill('18');
  await expect(page.locator('#simulate')).toBeEnabled();
  await page.locator('#simulate').click();
  await page.locator('#demo-compare').click();
  await expect(page.locator('#practice-inline-comparison')).toBeVisible();
  await expect(page.locator('#comparison-gain-chart .main-svg').first()).toBeVisible();
  await expect(page.locator('#comparison-title')).toHaveText('Main vessel stent comparison');
  expect(await page.locator('#comparison-chart').evaluate(el => el.layout.xaxis.range)).toEqual(wholeRange);
  await expect(page.locator('#viewer')).toBeHidden();
  await expect(page.locator('#comparison-measured')).toBeVisible();
  await expect(page.locator('#comparison-simulated')).toBeVisible();
  await expect(page.locator('#stent-card')).toBeVisible();
  for (const [width, height] of [[1917, 910], [1440, 900], [1280, 720], [1024, 650]]) {
    await page.setViewportSize({width, height});
    await expect.poll(() => page.evaluate(() => {
      const plan = document.querySelector('#stent-card');
      const planBox = plan.getBoundingClientRect();
      const chart = document.querySelector('#analysis-panel').getBoundingClientRect();
      const image = document.querySelector('#image-column').getBoundingClientRect();
      const gain = document.querySelector('#comparison-gain-chart').getBoundingClientRect();
      const simulate = document.querySelector('#simulate').getBoundingClientRect();
      return {
        pageFits: document.documentElement.scrollHeight <= innerHeight,
        planFits: plan.scrollHeight <= plan.clientHeight,
        planBelowChart: planBox.top >= chart.bottom && planBox.width === chart.width,
        comparisonReplacesViewer: chart.width > image.width,
        simulateVisible: simulate.bottom <= planBox.bottom,
        chartFits: gain.height > 0 && gain.bottom <= chart.bottom,
      };
    }), {message: width + 'x' + height}).toEqual({
      pageFits: true, planFits: true, planBelowChart: true, comparisonReplacesViewer: true,
      simulateVisible: true, chartFits: true,
    });
  }
});

test('saves two DICOM angiograms under one case and restores them after a fresh sign-in', async ({ page, browser }) => {
  test.skip(process.env.PRACTICE_ARCHIVE !== 'true', 'Requires the opt-in practice archive');
  test.setTimeout(90000);
  const first = await command('practice_dicom', { shift: 8 });
  const second = await command('practice_dicom', { shift: 24 });
  await page.goto('/');
  await page.locator('#sign-in').click();
  await page.locator('#demo-import').click();
  await expect(page.locator('#case-list-count')).toContainText('available', {timeout: 15000});
  await page.getByRole('button', {name:'New case', exact:true}).click();
  await page.getByLabel('Case label', {exact:true}).fill('Practice patient 01');
  await page.getByRole('button', {name:'Create case', exact:true}).click();
  await expect(page.locator('#practice-case-status')).toContainText('Study created.', {timeout: 15000});
  const row = page.locator('#case-directory button').filter({hasText:'Practice patient 01'});
  await expect(row).toHaveAttribute('aria-pressed','true');
  const caseId = await row.getAttribute('data-case-id');
  for (const [index, source] of [first, second, first].entries()) {
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', {name:'Browse Files', exact:true}).click();
    await (await chooser).setFiles({name:'sample.dcm',mimeType:'application/dicom',buffer:Buffer.from(source.dicom,'base64')});
    await expect(page.locator('#practice-upload-status')).toContainText('Angiogram saved', {timeout: 15000});
    await expect(page.locator('#case-angiograms button')).toHaveCount(Math.min(index+1,2));
  }
  const record = await (await page.request.get('/api/v1/cases/' + caseId)).json();
  const [a, b] = record.series.map(series => '/api/v1/cases/' + caseId + '/series/' + series.series_id + '/frames/1');
  expect(createHash('sha256').update(await (await page.request.get(a)).body()).digest('hex'))
    .not.toBe(createHash('sha256').update(await (await page.request.get(b)).body()).digest('hex'));

  const reopened = await browser.newPage();
  try {
    await reopened.goto('/');
    await reopened.locator('#sign-in').click();
    await reopened.locator('#demo-import').click();
    await reopened.locator(`#case-directory [data-case-id="${caseId}"]`).click();
    await expect(reopened.locator('#case-angiograms button')).toHaveCount(2);
    await reopened.getByRole('button', {name:/Angiogram 2/}).click();
    await expect(reopened.locator('#entry-preview-caption')).toHaveText('Frame 2 of 2');
    await expect(reopened.locator('#entry-quality-pixels')).toHaveText('Presentation only', {timeout: 12000});
    await expect(reopened.locator('#entry-quality-angles')).toHaveText('2 angle pairs recorded');
    await reopened.getByRole('button', {name:'Analyze selected frame', exact:true}).click();
    await expect(reopened.locator('#header-identity')).toHaveText('Practice patient 01 · Frame 2');
    await expect(reopened.locator('#point-count')).toHaveText('0 points');
    await expect(reopened.locator('#stent-card')).toBeHidden();
    await expect(reopened.locator('#viewer-surface')).toBeVisible();
  } finally { await reopened.close(); }

  const other = await browser.newPage();
  try {
    await login(other, 'operator-B');
    const list = await (await other.request.get('/api/v1/cases')).json();
    expect(list.cases.some(item => item.case_id === caseId)).toBe(false);
    expect((await other.request.get(a)).status()).toBe(403);
    const workspace = `/practice/archive/${caseId}/${record.series[0].series_id}/workspace`;
    expect((await other.request.get(workspace)).status()).toBe(403);
    expect((await other.request.get(workspace.replace(/workspace$/, 'quality'))).status()).toBe(403);
  } finally { await other.close(); }
});

test('restores saved trace and stent history per angiogram without moving the controls', async ({ page, browser }) => {
  test.skip(process.env.PRACTICE_ARCHIVE !== 'true', 'Requires the opt-in practice archive');
  test.setTimeout(90000);
  const source = await command('practice_dicom', { branch: true });
  await page.setViewportSize({width:1024,height:650});
  await page.goto('/');
  await page.locator('#sign-in').click();
  await page.locator('#demo-import').click();
  await page.locator('#case-directory [data-case-id="case-A"]').click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', {name:'Browse Files', exact:true}).click();
  await page.evaluate(() => dispatchEvent(new Event('blur')));
  await expect(page.locator('#operator-cases')).toBeVisible();
  await (await chooser).setFiles({name:'sample.dcm',mimeType:'application/dicom',buffer:Buffer.from(source.dicom,'base64')});
  await expect(page.locator('#practice-upload-status')).toContainText('Angiogram saved');
  await expect(page.locator('#entry-preview-caption')).toHaveText('Frame 1 of 2');
  await page.locator('#entry-preview-frame').press('End');
  await expect(page.locator('#entry-preview-caption')).toHaveText('Frame 2 of 2');
  await page.getByRole('button', {name:'Analyze selected frame', exact:true}).click();
  await expect(page.locator('#practice-save-status')).toHaveText('Auto-save on', {timeout: 15000});
  const toolbarBeforeTrace = await page.locator('#viewer-toolbar').boundingBox();
  const surface = await page.locator('#viewer-surface').boundingBox();
  const size = await page.locator('#viewer').evaluate(canvas => [canvas.width,canvas.height]);
  const scale = Math.min(surface.width / size[0], surface.height / size[1]);
  const left = surface.x + (surface.width - size[0] * scale) / 2;
  const top = surface.y + (surface.height - size[1] * scale) / 2;
  for (const [x,y] of [[345,124],[341,144],[335,164],[328,184],[319,202],[309,220],[287,243],[250,284]]) {
    await page.mouse.click(left + (x + 8) * scale, top + y * scale);
  }
  await page.locator('#selected-seed').selectOption({ label: 'Vessel point 5' });
  await page.getByRole('button', { name: 'Start branch here' }).click();
  for (const [x, y] of [[334,215], [350,231], [371,250], [395,267], [420,282]]) {
    await page.mouse.click(left + (x + 8) * scale, top + y * scale);
  }
  await expect(page.locator('#point-count')).toHaveText('8 main · 5 branch');
  await expect(page.locator('#practice-save-status')).toHaveText('Saved');
  const reopened = await browser.newPage({viewport:{width:1024,height:650}});
  const openSaved = async () => {
    await reopened.goto('/');
    await reopened.locator('#sign-in').click();
    await reopened.locator('#demo-import').click();
    await reopened.locator('#case-directory [data-case-id="case-A"]').click();
    await reopened.getByRole('button', {name:/Angiogram 2/}).click();
    await expect(reopened.locator('#entry-preview-caption')).toHaveText('Frame 2 of 2');
    await reopened.getByRole('button', {name:'Analyze selected frame', exact:true}).click();
    await expect(reopened.locator('#practice-save-status')).toHaveText('Saved work restored', {timeout: 15000});
  };
  try {
    await openSaved();
    await expect(reopened.locator('#point-count')).toHaveText('8 main · 5 branch');
    expect(await reopened.locator('#viewer-toolbar').boundingBox()).toEqual(toolbarBeforeTrace);
    await reopened.locator('#confirm-seeds').click();
    await expect(reopened.locator('#cine-chart .main-svg').first()).toBeVisible();
    await expect(reopened.locator('#simulate')).toBeDisabled();
    await reopened.locator('#proximal').fill(String(await reopened.locator('#cine-chart').evaluate(el => el.data[0].x.at(-1) * 0.63)));
    await reopened.locator('#practice-target-width').fill('18');
    await reopened.locator('#simulate').click();
    const controls = await reopened.locator('#stent-card').boundingBox();
    const plot = await reopened.locator('#analysis-panel').boundingBox();
    await reopened.locator('#practice-add-stent').click();
    await expect(reopened.locator('#practice-stent-select')).toHaveValue('2');
    await expect(reopened.locator('#landing-notices')).toContainText('Stent 2');
    expect(await reopened.locator('#stent-card').boundingBox()).toEqual(controls);
    expect(await reopened.locator('#analysis-panel').boundingBox()).toEqual(plot);
    expect(await reopened.evaluate(() => {
      const plan = document.querySelector('#stent-card');
      const toolbar = document.querySelector('#viewer-toolbar');
      return [document.documentElement.scrollHeight - innerHeight,
        plan.scrollHeight - plan.clientHeight, toolbar.scrollHeight - toolbar.clientHeight];
    })).toEqual([0, 0, 0]);
    await reopened.locator('#practice-target-width').fill('14');
    await reopened.locator('#simulate').click();
    await expect(reopened.locator('#simulations')).toHaveValue('2');
    const active = reopened.getByLabel('Active vessel', { exact: true });
    const compare = reopened.getByLabel('Compare with', { exact: true });
    await active.selectOption('side-1');
    await expect(compare).toHaveValue('main');
    await reopened.locator('#practice-target-width').fill('18');
    await reopened.locator('#simulate').click();
    await expect(reopened.locator('#simulations')).toHaveValue('1');
    await expect(reopened.locator('#practice-save-status')).toHaveText('Saved');
    await reopened.locator('#sign-out').click();
    await expect(reopened.locator('#sign-in')).toBeVisible();
    await openSaved();
    await expect(active).toHaveValue('side-1');
    await expect(compare).toHaveValue('main');
    await expect(reopened.locator('#practice-target-width')).toHaveValue('18');
    await expect(reopened.locator('#simulations')).toHaveValue('1');
    await active.selectOption('main');
    await expect(reopened.locator('#simulations')).toHaveValue('2');
    await reopened.locator('#cine-chart').press('ArrowRight');
    await expect(reopened.locator('#plot-position')).toContainText('Projected width');
    await expect(reopened.getByLabel('Selected vessel width charts')).toBeVisible();
    await expect(reopened.locator("#cine-chart").getByText('Branch 1 · from 5', { exact: true })).toBeVisible();
    const branchBefore = await reopened.locator('#cine-chart').evaluate(chart => chart.data.find(line => line.xaxis === 'x2').y);
    await expect(reopened.locator('#practice-save-status')).toHaveText('Saved');
    await reopened.locator('#demo-compare').click();
    const comparison = reopened.locator('#comparison-gain-chart');
    await expect(comparison.locator('.main-svg').first()).toBeVisible();
    const gainBefore = await comparison.evaluate(chart => chart.data[0].y);
    await reopened.locator('#sign-out').click();
    await expect(reopened.locator('#sign-in')).toBeVisible();
    await openSaved();
    await expect(reopened.locator('#practice-stent-select')).toHaveValue('2');
    await expect(reopened.locator('#simulations')).toHaveValue('2');
    await expect(reopened.locator("#cine-chart").getByText('Branch 1 · from 5', { exact: true })).toBeVisible();
    expect(await reopened.locator('#cine-chart').evaluate(chart => chart.data.find(line => line.xaxis === 'x2').y)).toEqual(branchBefore);
    await reopened.locator('#demo-compare').click();
    await expect(comparison.locator('.main-svg').first()).toBeVisible();
    expect(await comparison.evaluate(chart => chart.data[0].y)).toEqual(gainBefore);
    await reopened.locator('#back-from-comparison').click();
    const layout = () => reopened.evaluate(() => {
      const bounds = id => {
        const { x, y, width, height } = document.getElementById(id).getBoundingClientRect();
        return [x, y, width, height];
      };
      return ['viewer-surface', 'viewer-toolbar', 'chart-stage', 'stent-card'].map(bounds);
    });
    const fullView = await layout();
    await reopened.getByRole('button', {name:'Edit walls',exact:true}).click();
    await expect(reopened.locator('#viewer-zoom-value')).toHaveText('400%');
    expect(await layout()).toEqual(fullView);
    expect(await reopened.evaluate(() => {
      const ids = ['viewer-toolbar', 'stent-card'];
      return [document.documentElement.scrollHeight - innerHeight,
        ...ids.map(id => { const el = document.getElementById(id); return el.scrollHeight - el.clientHeight; })];
    })).toEqual([0, 0, 0]);
    await expect(reopened.locator('dialog[open]')).toHaveCount(0);
    await reopened.getByRole('button', {name:'Vessel wall 2',exact:true}).press('ArrowRight');
    await reopened.getByRole('button', {name:'Apply walls',exact:true}).click();
    await expect(reopened.locator('#practice-save-status')).toHaveText('Saved');
    await expect(reopened.locator('#simulation-field')).toBeHidden();
    const corrected = await reopened.locator('#cine-chart').evaluate(chart => chart.data[0].y);
    await reopened.locator('#sign-out').click();
    await expect(reopened.locator('#sign-in')).toBeVisible();
    await openSaved();
    await expect(reopened.locator('#practice-stent-select')).toHaveValue('2');
    await expect(reopened.locator('#simulation-field')).toBeHidden();
    expect(await reopened.locator('#cine-chart').evaluate(chart => chart.data[0].y)).toEqual(corrected);
  } finally { await reopened.close(); }
});

test('session expiry clears an open study library and its frame preview', async ({ page }) => {
  await login(page);
  await page.getByRole('button', { name: 'Details', exact: true }).click();
  await page.getByRole('button', { name: 'Studies', exact: true }).click();
  const library = page.getByRole('dialog', { name: 'Studies' });
  await expect(library.getByRole('navigation', { name: 'Available study list' })).toBeVisible();
  await expect(library.locator('#library-image')).toBeVisible();
  await command('advance', { seconds: 901 });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await closed(page);
  await expect(library).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Studies', exact: true })).toBeHidden();
});
async function moduleRequest(page, path, options = {}, type = 'json') {
  return page.evaluate(async ({ path, options, type }) => {
    const { createApiClient } = await import('/assets/api-client.mjs');
    const { createSession } = await import('/assets/session.mjs');
    const bootstrap = await (await fetch('/bootstrap')).json();
    const auth = { enabled: true, capture: () => 0, owns: () => true, prepare(url, method, headers) {
      if (!['GET', 'HEAD'].includes(method)) headers.set('X-CSRF-Token', bootstrap.csrf_token);
    } };
    const client = createApiClient(createSession({ epoch: 0 }), () => {}, fetch, auth);
    try {
      const value = await client(path, options, '/api/v1', type);
      if (type === 'artifact') return { bytes: Array.from(new Uint8Array(await value.blob.arrayBuffer())) };
      return { value };
    } catch (error) { return { status: error.status, message: error.message, infrastructure: error.infrastructure }; }
  }, { path, options, type });
}

test('anonymous shell contains no clinical data and protected APIs deny access', async ({ page }) => {
  const clinical = []; page.on('request', r => { if (/\/api\/v1\/(?!me)/.test(r.url())) clinical.push(r.url()); });
  await page.goto('/?case=case-A'); await expect(page.locator('#sign-in')).toBeVisible();
  expect(clinical).toEqual([]); await expect(page.locator('#case-workspace')).toHaveCount(0);
  expect((await page.request.get('/api/v1/cases')).status()).toBe(401);
  await page.screenshot({ path: join(evidence, 'signed-out.png') });
});
test('gateway login returns to the selected case and renders actual canvas and supplied diameter', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/?case=case-A&view=review'); await page.locator('#sign-in').click();
  await expect(page.locator('#case-workspace')).toBeVisible({ timeout: 15000 });
  await expect(page).toHaveURL(/case=case-A/);
  await expect(page.locator('#operator-identity')).toHaveText('Synthetic Operator');
  await expect(page.locator('#cine-chart .main-svg').first()).toBeVisible({ timeout: 15000 });
  expect(await page.locator('#viewer').evaluate(c => c.width > 0 && c.height > 0)).toBe(true);
  expect(errors).toEqual([]); expect(await page.title()).toBe('CathLab | Cine Physiology');
  await page.screenshot({ path: join(evidence, 'authenticated-workspace.png') });
});
test('owner list and operator B denial cover cases, frames, jobs and artifacts', async ({ page }) => {
  await login(page, 'operator-B');
  const list = await page.request.get('/api/v1/cases'); expect((await list.json()).cases.map(c => c.case_id)).toEqual(['case-B']);
  for (const path of ['/cases/case-A', '/cases/case-A/series/ser-case-A/frames/16', '/jobs/job-case-A',
    '/cases/case-A/extraction', '/cases/case-A/results', '/cases/case-A/provenance', '/cases/case-A/report']) {
    expect((await page.request.get('/api/v1' + path)).status()).toBe(403);
  }
});
test('admin role does not grant cross-owner access', async ({ page }) => {
  await command('identity', { subject: 'administrator', roles: ['admin'] });
  await page.goto('/'); await page.locator('#sign-in').click();
  await expect(page.locator('#operator-identity')).toHaveText('Synthetic Operator');
  expect((await page.request.get('/api/v1/cases/case-A')).status()).toBe(403);
  expect((await (await page.request.get('/api/v1/cases')).json()).cases).toEqual([]);
});
test('JSON module mutation sends CSRF once through actual gateway', async ({ page }) => {
  await login(page); const result = await moduleRequest(page, '/cases', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"label":"Synthetic transport probe"}' });
  expect(result.value.case_id).toMatch(/^case-/);
  const stats = await command('stats'); expect(stats.calls.filter(c => c.method === 'POST' && c.target === '/api/v1/cases')).toHaveLength(1);
});
test('multipart module mutation retains native boundary and exact uploaded bytes', async ({ page }) => {
  test.skip(process.env.PRACTICE_ARCHIVE === 'true', 'Transport fixture only. Archive uploads use the saved DICOM scenarios.');
  await login(page);
  const result = await page.evaluate(async () => {
    const { createApiClient } = await import('/assets/api-client.mjs'); const { createSession } = await import('/assets/session.mjs');
    const { csrf_token } = await (await fetch('/bootstrap')).json();
    const form = new FormData(); form.append('file', new Blob(['SYNTHETIC MULTIPART DATA']), 'synthetic.dcm');
    let sent;
    const client = createApiClient(createSession({epoch:0}), () => {}, async (url, options) => {
      const req = new Request(new URL(url, location.origin), options); sent = new Uint8Array(await req.clone().arrayBuffer());
      const r = await fetch(req); return r;
    }, { capture:()=>0, owns:()=>true, prepare:(url,method,headers)=>headers.set('X-CSRF-Token',csrf_token) });
    await client('/cases/case-A/series', { method:'POST', body:form, headers:{'Content-Type':'application/json'} });
    return Array.from(sent);
  });
  const stats = await command('stats'); const receipt = stats.calls.find(c=>c.method==='POST'&&c.target.endsWith('/series'));
  expect(receipt.sha256).toBe(createHash('sha256').update(Buffer.from(result)).digest('hex'));
  expect(Buffer.from(result).toString()).toContain('SYNTHETIC MULTIPART DATA');
});
test('bare 403 frame denial remains neutral and does not remove case ownership', async ({ page }) => {
  await login(page); await command('fault', {path:'/frames/40', status:403});
  await page.locator('#frame').fill('40'); await page.locator('#frame').dispatchEvent('input');
  await expect(page.locator('#frame-message')).toBeVisible();
  await expect(page.locator('#case-workspace')).toBeVisible();
  expect(await page.locator('#cases button').count()).toBe(1);
  await page.screenshot({ path: join(evidence, 'neutral-transport-error.png') });
});
test('missing and invalid CSRF are neutral denials, not ownership loss', async ({ page }) => {
  await login(page);
  for (const token of ['', 'x'.repeat(43)]) {
    const result = await page.evaluate(async token => { const r=await fetch('/api/v1/cases',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':token},body:'{}'}); return {status:r.status, body:await r.text()}; }, token);
    expect(result.status).toBe(403); expect(result.body).not.toContain('AUTHZ.NOT_OWNER');
  }
  await expect(page.locator('#case-workspace')).toBeVisible();
});
test('expiry during foreground frame load clears decoded and rendered content', async ({ page }) => {
  await login(page); await command('fault',{path:'/frames/60',status:401});
  await page.locator('#frame').evaluate(input=>{ input.value='60'; input.dispatchEvent(new Event('input')); });
  await closed(page);
});
test('thumbnail 401 clears the authenticated workspace', async ({ page }) => {
  // The first request is the foreground frame. Gallery thumbnail loading makes
  // the second request; only that response is denied.
  await command('fault',{path:'/frames/16',status:401,after:1});
  const foreground = page.waitForResponse(r => r.url().endsWith('/frames/16') && r.status() === 200);
  await page.goto('/?case=case-A'); await page.locator('#sign-in').click();
  await foreground;
  await page.getByRole('button', { name: 'Details', exact: true }).click();
  await closed(page);
});
test('expiry during playback stops protected requests', async ({ page }) => {
  await login(page); await command('advance',{seconds:901}); await page.locator('#play-cine').click();
  await closed(page); const before=(await command('stats')).calls.length;
  await page.waitForTimeout(600); expect((await command('stats')).calls.length).toBe(before);
});
test('expiry during polling stops case-level owned work', async ({ page }) => {
  await command('running',{value:true}); await login(page); await command('advance',{seconds:901});
  await closed(page);
});
test('temporary polling interruption recovers without mutation submissions', async ({ page }) => {
  await command('running',{value:true}); await login(page);
  await command('fault',{path:'/api/v1/jobs/',status:503});
  await expect(page.locator('#system-message')).toContainText('Connection interrupted');
  await command('clear_faults'); await expect(page.locator('#system-message')).toBeHidden();
  expect((await command('stats')).calls.filter(c=>c.method==='POST')).toHaveLength(0);
});
test('deliberate interaction renews server idle time, background reads do not', async ({ page }) => {
  await login(page); const before=(await command('stats')).sessions[0][0];
  await command('advance',{seconds:60}); await page.locator('#open-review-details').click();
  await expect.poll(async()=> (await command('stats')).sessions[0][0]).not.toBe(before);
  const renewed=(await command('stats')).sessions[0][0];
  await page.request.get('/api/v1/health'); await page.request.get('/api/v1/cases');
  expect((await command('stats')).sessions[0][0]).toBe(renewed);
});
test('background playback and polling do not renew idle lifetime', async ({ page }) => {
  await login(page); await page.locator('#play-cine').click(); await page.waitForTimeout(250);
  const before=(await command('stats')).sessions[0][0];
  await command('advance',{seconds:901}); await closed(page);
  expect((await command('stats')).sessions[0][0]).toBe(before);
});
test('absolute expiry remains authoritative after activity', async ({ page }) => {
  await login(page); const box=await page.locator('#open-review-details').boundingBox();
  await command('advance',{seconds:28801});
  await page.mouse.click(box.x+box.width/2,box.y+box.height/2); await closed(page);
});
test('logout clears UI, revokes cookie and rejects replay', async ({ page, browser }) => {
  await login(page); const cookie=(await page.context().cookies()).find(c=>c.name==='session');
  await page.locator('#sign-out').click(); await closed(page);
  const replay=await browser.newContext(); await replay.addCookies([cookie]);
  expect((await replay.request.get(origin+'/api/v1/cases')).status()).toBe(401); await replay.close();
});
test('logout propagates to another tab without tokens or clinical data', async ({ page }) => {
  await login(page); const other=await page.context().newPage(); await other.goto('/');
  await expect(other.locator('#entry-preview-image')).toBeVisible({ timeout: 15000 });
  await page.bringToFront();
  await page.locator('#sign-out').click(); await closed(page); await closed(other);
  expect(await page.evaluate(()=>localStorage.length+sessionStorage.length)).toBe(0); await other.close();
});
test('Back Forward and reload cannot restore protected content after logout', async ({ page }) => {
  await login(page); await page.goto('/demo-config'); await page.goBack();
  // Browser history may restore the signed-in dashboard instead of a deep link.
  await expect(page.locator('#operator-identity')).toHaveText('Synthetic Operator', { timeout: 15000 });
  await expect(page.locator('#case-workspace:visible, #operator-dashboard:visible')).toHaveCount(1);
  await page.locator('#sign-out').click(); await closed(page);
  await page.goto('/demo-config'); await page.goBack(); await expect(page.locator('#sign-in')).toBeVisible();
  await expect(page.locator('#case-workspace')).toHaveCount(0);
  await page.reload(); await expect(page.locator('#sign-in')).toBeVisible();
});
test('ordinary focus loss stays visible and hidden tabs verify before restoration', async ({ page }) => {
  await login(page);
  // Headless Chromium keeps these tabs visible. Exercise native lifecycle event
  // handlers explicitly; no product state hook or network interception is used.
  await command('auth_fault', { path: '/api/v1/me', delay: 0.2 });
  const verification = page.waitForResponse(r => r.url().endsWith('/bootstrap') && r.status() === 200);
  await page.evaluate(() => { dispatchEvent(new Event('focus')); dispatchEvent(new Event('blur')); });
  await expect(page.locator('#case-workspace')).toBeVisible();
  await (await verification).finished();
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.locator('html')).toHaveAttribute('data-session', 'pending');
  await expect(page.locator('#case-workspace')).toBeHidden();
  await command('advance', { seconds: 901 });
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await closed(page);
});
test('persisted page lifecycle clears before caching and reloads authoritative session on restore', async ({ page }) => {
  await login(page);
  // Playwright disables native BFCache in this headless profile. Exercise the
  // persisted event branch explicitly and report that limit, not a native hit.
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
  await closed(page);
  await command('advance', { seconds: 901 });
  const reloaded = page.waitForEvent('domcontentloaded');
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await reloaded;
  await expect(page.locator('#sign-in')).toBeVisible();
  await expect(page.locator('#case-workspace')).toHaveCount(0);
});
for (const [kind, path] of [['extraction', '/extraction'], ['case list', '/api/v1/cases']]) test(`delayed prior-operator ${kind} cannot repopulate after logout and user switch`, async ({ page }) => {
  test.setTimeout(50000);
  const delay = process.platform === 'win32' && process.env.CATHLAB_TEST_PYTHON ? 1.8 : 0.9;
  await command('fault', { path, delay });
  const requestStarted = page.waitForRequest(request => {
    const target = new URL(request.url()).pathname;
    return kind === 'extraction' ? target.endsWith(path) : target === path;
  });
  await page.goto(kind === 'extraction' ? '/?case=case-A' : '/'); await page.locator('#sign-in').click();
  await expect(page.locator('#operator-identity')).toHaveText('Synthetic Operator');
  await requestStarted;
  await page.locator('#sign-out').click(); await closed(page);
  await command('clear_faults'); await command('identity',{subject:'operator-B'});
  await page.locator('#sign-in').click();
  await page.locator('#demo-import').click();
  await page.locator('#case-directory [data-case-id="case-B"]').click();
  await page.locator('#case-angiograms').getByRole('button', { name: /Angiogram 1/ }).click();
  await page.locator('#entry-open-angiogram').click();
  await expect(page.locator('#series')).toHaveValue('ser-case-B', { timeout: 15000 });
  await page.waitForTimeout(delay * 1000 + 200); await expect(page.locator('#series')).toHaveValue('ser-case-B');
});
test('unconfirmed logout retains workspace, provider failure still revokes locally', async ({ page }) => {
  await login(page); await command('auth_fault',{path:'/auth/logout',status:503});
  await page.locator('#sign-out').click(); await expect(page.locator('#notice')).toContainText('Sign-out was not confirmed');
  await expect(page.locator('#case-workspace')).toBeVisible();
});
test('provider sign-out outage does not undo confirmed local revocation', async ({ page }) => {
  await login(page); await command('provider',{mode:'logout_down'});
  await page.locator('#sign-out').click(); await closed(page);
  await expect(page.locator('#auth-status')).toContainText('Provider sign-out may be unavailable');
});
test('authenticated report transport preserves exact bytes including full arrays', async ({ page }) => {
  await login(page); const result=await moduleRequest(page,'/cases/case-A/report',{},'artifact');
  const expected=readFileSync(resolve('apps/auth_gateway/tests/data/report.sha256'),'utf8').trim().split(/\s/)[0];
  expect(createHash('sha256').update(Buffer.from(result.bytes)).digest('hex')).toBe(expected);
  expect(JSON.parse(Buffer.from(result.bytes).toString()).results.curve.delta_p.length).toBeGreaterThan(10);
});
test('interrupted report stream fails rather than constructing an artifact', async ({ page }) => {
  await login(page); await command('stream',{mode:'broken'});
  const result=await moduleRequest(page,'/cases/case-A/report',{},'artifact'); expect(result.bytes).toBeUndefined();
});
test('mutation timeout has unknown outcome and is never replayed', async ({ page }) => {
  await login(page);
  const nativeWindows = process.platform === 'win32' && process.env.CATHLAB_TEST_PYTHON;
  await command('delay', { seconds: nativeWindows ? 5 : 2 });
  const result=await moduleRequest(page,'/cases',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"label":"Unknown outcome"}'});
  expect(result.status).toBe(503); expect(result.message).toContain('unknown');
  await page.waitForTimeout(2200); expect((await command('stats')).calls.filter(c=>c.method==='POST'&&c.target==='/api/v1/cases')).toHaveLength(1);
});
test('bootstrap infrastructure outage fails closed without authentication redirect loop', async ({ page }) => {
  await command('auth_fault',{path:'/api/v1/me',status:503});
  await page.goto('/'); await expect(page.locator('#auth-status')).toContainText('verification is unavailable');
  expect(new URL(page.url()).pathname).toBe('/'); await expect(page.locator('#case-workspace')).toHaveCount(0);
});
test('unsupported fixture operations are disabled and test controls remain isolated', async ({ page }) => {
  await login(page); await expect(page.locator('#capability-notice')).toContainText('Synthetic artifact review only');
  for (const id of ['upload','precheck','edit-selection','run-extraction','run-analysis']) await expect(page.locator('#'+id)).toBeDisabled();
  await expect(page.locator('#test-tools')).toBeHidden(); await expect(page.locator('#developer')).toBeHidden();
  expect((await page.request.get('/__mock__/state')).status()).toBe(404);
  expect((await page.request.get('/assets/practice.mjs')).status()).toBe(200);
  await expect(page.locator('#report')).toBeDisabled();
});

test('page history restores the selected case, preview frame, and workspace', async ({ page }) => {
  test.skip(process.env.PRACTICE_ARCHIVE === 'true', 'Artifact review path. The archive-mode training cine has separate coverage.');
  await page.setViewportSize({ width: 1024, height: 650 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Page navigation' });
  const back = nav.getByRole('button', { name: 'Back', exact: true });
  const forward = nav.getByRole('button', { name: 'Forward', exact: true });
  await expect(back).toBeDisabled();
  await page.locator('#demo-import').click();
  await expect(page.getByRole('heading', { name: 'Cases', exact: true })).toBeVisible();
  await back.click();
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
  await forward.click();
  await expect(page.getByRole('heading', { name: 'Cases', exact: true })).toBeVisible();
  await page.locator('#case-directory [data-case-id="case-A"]').click();
  const scrubber = page.locator('#entry-preview-frame');
  await expect(page.locator('#entry-preview-image')).toBeVisible();
  const before = Number(await scrubber.inputValue());
  await scrubber.press('ArrowLeft');
  await expect(page.locator('#entry-preview-caption')).toContainText('Frame ' + (before - 1) + ' of');
  await page.getByRole('button', { name: 'Open angiogram', exact: true }).click();
  await expect(page.locator('#case-workspace')).toBeVisible();
  await expect(page.locator('#frame')).toHaveValue(String(before - 2));
  await back.click();
  await expect(page.getByRole('heading', { name: 'Cases', exact: true })).toBeVisible();
  await expect(page.locator('#case-directory [data-case-id="case-A"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#entry-preview-caption')).toContainText('Frame ' + (before - 1) + ' of');
  await forward.click();
  await expect(page.locator('#case-workspace')).toBeVisible();
  await expect(page.locator('#frame')).toHaveValue(String(before - 2));
  await expect(forward).toBeDisabled();

  await page.getByRole('button', { name: 'Details', exact: true }).click();
  const details = page.getByRole('dialog', { name: 'Review details', exact: true });
  await expect(details.getByRole('navigation', { name: 'Page navigation' })).toBeVisible();
  await back.click();
  await expect(details).toBeHidden();
  await forward.click();
  await expect(details).toBeVisible();
  await back.click();
  await expect(details).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(650);
});

test('research workstation keeps navigation and analysis accessible across display sizes', async ({page}) => {
  test.skip(process.env.PRACTICE_ARCHIVE !== 'true', 'Uses the training cine worklist.');
  test.setTimeout(150000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const sizes = [[1440,900],[1920,1080],[1600,650],[1280,720],[1024,768],[820,1024],[390,844]];
  async function checkLayout(name) {
    for (const [width,height] of sizes) {
      await page.setViewportSize({width,height});
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const layout = await page.evaluate(() => {
        const controls = [...document.querySelectorAll('.topbar button')].filter(button => button.offsetWidth);
        return {
          covered: controls.filter(button => {
            const rect = button.getBoundingClientRect();
            return !button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
          }).map(button => button.id),
          width: document.documentElement.scrollWidth,
          height: document.documentElement.scrollHeight
        };
      });
      const label = name + ' at ' + width;
      if (width >= 1000 && !['Dashboard', 'Cases'].includes(name)) {
        const pane = await page.evaluate(() => {
          const image = document.querySelector('#image-column').getBoundingClientRect();
          const tasks = document.querySelector('#analysis-column').getBoundingClientRect();
          return { imageX:image.x, right:tasks.right, widthDifference:Math.abs(image.width-tasks.width), topDifference:Math.abs(image.y-tasks.y) };
        });
        expect.soft(pane.imageX, label).toBeGreaterThan(width / 2);
        expect.soft(pane.right, label).toBeLessThan(pane.imageX);
        expect.soft(pane.widthDifference, label).toBeLessThan(2);
        expect.soft(pane.topDifference, label).toBeLessThan(2);
      }
      if (width >= 1000 && name === 'Analyze') {
        await expect.poll(() => page.locator('#cine-chart').evaluate(plot =>
          plot._fullLayout?.yaxis?._length ?? 0), {message: label}).toBeGreaterThanOrEqual(160);
        await expect.poll(() => page.locator('#cine-chart').evaluate(plot =>
          Math.abs((plot._fullLayout?.height ?? 0) - document.querySelector('#chart-stage').clientHeight)),
        {message: label + ' chart fits its pane'}).toBeLessThanOrEqual(1);
      }
      if (width >= 1000 && name === 'Compare') {
        const panes = await page.evaluate(() => {
          const rect = selector => {
            const {x, y, right, bottom, width, height} = document.querySelector(selector).getBoundingClientRect();
            return {x, y, right, bottom, width, height};
          };
          return {
            measured: rect('.comparison-images .comparison-card:first-child'),
            simulated: rect('.comparison-images .comparison-card:last-child'),
            width: rect('.comparison-plots .comparison-card:first-child'),
            change: rect('.comparison-plots .comparison-card:last-child'),
            imageHeight: rect('#comparison-measured').height,
          };
        });
        expect.soft(panes.width.right, label).toBeLessThan(panes.measured.x);
        expect.soft(panes.change.right, label).toBeLessThan(panes.simulated.x);
        // Plan controls are above the two plots on the left; both plan images
        // occupy the stable right pane, rather than matching each plot row.
        expect.soft(panes.measured.bottom, label).toBeLessThan(panes.simulated.y);
        expect.soft(panes.width.bottom, label).toBeLessThan(panes.change.y);
        expect.soft(panes.width.width / panes.measured.width, label).toBeGreaterThan(.8);
        expect.soft(panes.width.width / panes.measured.width, label).toBeLessThan(1.2);
        expect.soft(panes.imageHeight, label).toBeGreaterThanOrEqual(120);
        for (const chart of ['#comparison-chart', '#comparison-gain-chart']) {
          await expect.poll(() => page.locator(chart).evaluate(plot =>
            plot._fullLayout?.yaxis?._length ?? 0), {message: label + ' ' + chart}).toBeGreaterThanOrEqual(95);
        }
      }
      if (process.env.CATHLAB_SCREENSHOTS) {
        await page.screenshot({path:join(process.env.CATHLAB_SCREENSHOTS, name + '-' + width + '.png'),fullPage:true});
      }
      expect.soft(layout.covered, label).toEqual([]);
      expect.soft(layout.width, label).toBeLessThanOrEqual(width);
      if (width >= 1024) expect.soft(layout.height, label).toBeLessThanOrEqual(height + 1);
    }
    await page.setViewportSize({width:1440,height:900});
  }
  await page.goto('/');
  await page.locator('#sign-in').click();
  await expect(page.locator('#entry-preview-image')).toBeVisible();
  await expect(page.locator('#dashboard-case-list button').first()).toBeVisible();
  await checkLayout('Dashboard');
  await page.locator('#demo-import').click();
  await page.locator('#case-directory [data-case-id="case-A"]').click();
  await expect(page.locator('#entry-preview-image')).toBeVisible();
  await checkLayout('Cases');
  await page.locator('#preview-play').click();
  await expect.poll(async () => Number(await page.locator('#entry-preview-frame').inputValue())).toBeGreaterThan(44);
  if (await page.locator('#preview-play').textContent() === 'Pause') await page.locator('#preview-play').click();
  await page.locator('#entry-preview-frame').fill('29');
  await expect(page.locator('#entry-preview-caption')).toHaveText('Frame 29 of 87', {timeout:15000});
  await page.locator('#demo-analyze').click();
  await expect(page.locator('#header-identity')).toHaveText('Synthetic training study · Frame 29', {timeout:15000});
  await expect(page.locator('#viewer')).toBeVisible();
  await expect.poll(() => page.locator('#viewer').evaluate(c => c.getContext('2d').getImageData(348,131,1,1).data[3])).toBe(255);
  await expect(page.locator('[data-viewer-tool="pan"]')).toHaveCount(0);
  for (const [width,height] of [[1280,720],[1440,900]]) {
    await page.setViewportSize({width,height});
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const before = await page.locator('#viewer-surface').boundingBox();
    await page.locator('#view-options > summary').click();
    await expect(page.locator('#viewer-brightness')).toBeVisible();
    const opened = await page.locator('#viewer-surface').boundingBox();
    expect(opened.width).toBeCloseTo(before.width, 0);
    expect(opened.height).toBeCloseTo(before.height, 0);
    await page.locator('#viewer-zoom-in').click();
    await expect(page.locator('#viewer-zoom-value')).not.toHaveText('100%');
    await page.locator('#viewer-reset').click();
    await expect(page.locator('#viewer-zoom-value')).toHaveText('100%');
    await page.locator('#view-options > summary').click();
    await expect(page.locator('#viewer-brightness')).toBeHidden();
    const closed = await page.locator('#viewer-surface').boundingBox();
    expect(closed.width).toBeCloseTo(before.width, 0);
    expect(closed.height).toBeCloseTo(before.height, 0);
  }
  const surface = await page.locator('#viewer-surface').boundingBox();
  const side = Math.min(surface.width,surface.height);
  for (const [x,y] of [[345,124],[341,144],[335,164],[328,184],[319,202],[309,220],[287,243],[250,284],[210,326],[169,373],[129,425],[111,465]]) {
    await page.mouse.click(surface.x + surface.width/2 + (x-256)*side/512, surface.y + surface.height/2 + (y-256)*side/512);
  }
  await checkLayout('Trace');
  await page.getByRole('button', {name:'Move right', exact:true}).click();
  await page.locator('#undo').click();
  await page.locator('#confirm-seeds').click();
  await expect(page.locator('#cine-chart .main-svg').first()).toBeVisible();
  await expect(page.locator('#proximal')).toBeHidden();
  await expect(page.locator('#distal')).toBeHidden();
  const boundaryBefore = await page.locator('#proximal').inputValue();
  await expect(page.locator('#boundary-details')).toHaveCount(0);
  await expect(page.locator('#practice-dip-choice')).toHaveCount(0);
  await expect(page.locator('#display-options, #analysis-info')).toHaveCount(0);
  await expect(page.locator('#practice-contours, #practice-markers')).toHaveCount(0);
  await page.locator('#practice-target-width').fill('');
  await page.locator('#practice-target-width').press('Tab');
  await expect(page.locator('#simulate')).toBeDisabled();
  await expect(page.locator('#landing-notices')).not.toContainText('Use the suggested width or enter your own target width.');
  await page.locator('[data-image-handle="start"]').press('ArrowRight');
  await expect(page.locator('#proximal')).not.toHaveValue(boundaryBefore);
  await page.locator('#practice-target-width').fill('18');
  await page.locator('#simulate').click({timeout:4000});
  await expect(page.locator('#simulations')).toHaveValue('1');
  await checkLayout('Analyze');
  await page.locator('#practice-target-width').fill('19');
  await page.locator('#simulate').click();
  await expect(page.locator('#simulations')).toHaveValue('2');
  await page.locator('#demo-compare').click();
  await expect(page.locator('#comparison-chart .main-svg').first()).toBeVisible();
  await page.locator('#comparison-plan-a').selectOption('1');
  await page.locator('#comparison-plan-b').selectOption('2');
  await expect(page.locator('#comparison-plan-a-title')).toContainText('Simulated 1');
  await expect(page.locator('#comparison-plan-b-title')).toContainText('Simulated 2');
  const exported = page.waitForEvent('download');
  await page.locator('#comparison-report').click();
  const stream = await (await exported).createReadStream();
  let reportText = ''; for await (const chunk of stream) reportText += chunk.toString();
  expect(reportText).toContain('Plan A · Simulated 1');
  expect(reportText).toContain('Plan B · Simulated 2');
  await checkLayout('Compare');
  await page.locator('#nav-dashboard').click();
  await page.locator('#dashboard-resume').click();
  await expect(page.locator('#simulations')).toHaveValue('2');
  expect(errors).toEqual([]);
});


test('case management creates, renames, archives and restores an owned case', async ({page}) => {
  test.skip(process.env.PRACTICE_ARCHIVE !== 'true', 'Requires case management.');
  await page.goto('/');
  await page.locator('#sign-in').click();
  await page.locator('#demo-import').click();
  await page.locator('#show-new-case').click();
  await expect(page.locator('#practice-new-case')).toBeVisible();
  await page.locator('#page-back').click();
  await expect(page.locator('#practice-new-case')).toBeHidden();
  await page.locator('#page-forward').click();
  await expect(page.locator('#practice-new-case')).toBeVisible();
  await page.locator('#practice-case-label').fill('Follow-up study');
  await page.locator('#practice-create-case').click();
  await expect(page.locator('#practice-case-status')).toContainText('Study created.', {timeout:15000});
  await expect(page.locator('#case-angiograms-label')).toHaveText('Follow-up study');
  await page.locator('#manage-selected-case').click();
  await page.locator('#manage-case-label').fill('Follow-up study renamed');
  await page.locator('#save-case-name').click();
  const row = page.locator('#case-directory button').filter({hasText:'Follow-up study renamed'});
  await expect(row).toBeVisible();
  await page.locator('#manage-selected-case').click();
  await page.locator('#toggle-case-archive').click();
  await expect(page.locator('#practice-case-status')).toContainText('Study archived.');
  await expect(row).toHaveCount(0);
  await page.locator('#show-archived-cases').check();
  await expect(row).toContainText('Archived');
  await row.click();
  await page.locator('#manage-selected-case').click();
  await expect(page.locator('#toggle-case-archive')).toHaveText('Restore study');
  await page.locator('#toggle-case-archive').click();
  await expect(page.locator('#practice-case-status')).toContainText('Study restored.');
  await page.locator('#show-archived-cases').uncheck();
  await expect(row).toBeVisible();
});

test('study acquisition gate requires an explicit current pass and rejects uncertain checks', async ({page}) => {
  let status = 'not_run';
  await page.route('**/api/v1/cases**', async route => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch();
    if (!response.headers()['content-type']?.includes('application/json')) return route.fulfill({response});
    const body = await response.json();
    const records = body.cases || (body.case_id ? [body] : []);
    for (const record of records) for (const series of record.series || []) series.precheck_status = status;
    await route.fulfill({response, json:body});
  });
  await page.goto('/'); await page.locator('#sign-in').click();
  for (const value of ['not_run', 'running', 'failed', 'passed_with_warnings', 'passed']) {
    status = value;
    await page.goto('/');
    await expect(page.locator('#entry-preview-image')).toBeVisible({timeout:15000});
    await expect(page.locator('#entry-open-angiogram'))[value === 'passed' ? 'toBeEnabled' : 'toBeDisabled']();
    await expect(page.locator('#demo-analyze'))[value === 'passed' ? 'toBeEnabled' : 'toBeDisabled']();
  }
  await expect(page.locator('#entry-analysis-gate')).toHaveText('Acquisition check passed');
  await expect(page.locator('#case-filter')).toHaveCount(0);
});

test('persistent patients manage multiple study links, survive reload and isolate operators', async ({page,browser}) => {
  test.skip(process.env.PRACTICE_ARCHIVE !== 'true', 'Requires the persistent development archive.');
  // Hold the initial directory reads while allowing the Manage patient choices.
  // Linking must refresh the selected patient's studies even before the directory has loaded.
  let releaseDirectory;
  const firstDirectory = new Promise(resolve => { releaseDirectory = resolve; });
  page.once('close', releaseDirectory);
  await page.route('**/api/v1/cases?*', async route => {
    const url = new URL(route.request().url());
    if (route.request().method() === 'GET' && url.searchParams.get('limit') === '50') await firstDirectory;
    await route.continue();
  });
  await page.goto('/'); await page.locator('#sign-in').click();
  await page.locator('#demo-import').click();
  await page.locator('#new-patient').click();
  await page.locator('#patient-reference').fill('SYN-PATIENT-01');
  await page.locator('#patient-label').fill('Synthetic patient');
  await page.locator('#patient-save').click();
  await expect(page.locator('#patient-status')).toHaveText('Patient saved.');
  const patientId = await page.locator('#patient-select').inputValue();
  expect(patientId).toMatch(/^patient-[a-f0-9]{32}$/);
  const missingCsrf = await page.request.post('/practice/archive/patients', {
    headers:{Origin:origin}, data:{reference:'CSRF-REJECTED',label:'Synthetic rejected request'},
  });
  expect(missingCsrf.status()).toBe(403);
  await expect(page.locator('#case-directory button')).toHaveCount(0);
  await page.locator('#manage-patient').click();
  await page.locator('#patient-study-select').selectOption('case-A');
  await page.locator('#patient-link').click();
  try {
    await expect(page.locator('#case-directory button[data-case-id="case-A"]')).toBeVisible();
    await expect(page.locator('#case-directory button')).toHaveCount(1);
  } finally {
    releaseDirectory();
  }
  await page.locator('#show-new-case').click();
  await page.locator('#practice-case-label').fill('Synthetic follow-up');
  await page.locator('#practice-create-case').click();
  await expect(page.locator('#case-directory button')).toHaveCount(2);
  await page.reload(); await page.locator('#demo-import').click();
  await page.locator('#patient-select').selectOption(patientId);
  await expect(page.locator('#case-directory button')).toHaveCount(2);
  await page.locator('#manage-patient').click();
  await page.locator('#patient-label').fill('Synthetic patient updated');
  await page.locator('#patient-save').click();
  await expect(page.locator('#patient-select option:checked')).toContainText('updated');
  await command('identity', {subject:'operator-B',roles:['operator']});
  const other = await browser.newContext();
  const second = await other.newPage();
  try {
    await second.goto('/'); await second.locator('#sign-in').click();
    await second.locator('#demo-import').click();
    await expect(second.locator('#patient-select option')).toHaveCount(1);
    const attempt = await second.evaluate(async id => {
      const bootstrap = await (await fetch('/bootstrap')).json();
      return (await fetch('/practice/archive/patients/'+id,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':bootstrap.csrf_token},body:JSON.stringify({reference:'FOREIGN',label:'Foreign update'})})).status;
    }, patientId);
    expect(attempt).toBe(404);
  } finally { await other.close(); }
});
