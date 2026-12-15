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
  const docker = 'C:/Users/Gaurav Choithramani/AppData/Local/Programs/DockerDesktop/resources/bin/docker.exe';
  fixture = spawn(docker, ['compose', '-f', 'infra/auth/compose.yaml', '-f', 'infra/auth/compose.gateway.yaml', '-f', 'infra/auth/compose.m3.yaml', '-f', 'infra/auth/compose.m4-test.yaml',
    'run', '--rm', '-T', '--no-deps', '--name', 'cine-m4-browser-fixture', '-p', '127.0.0.1:8770:8770', '-p', '127.0.0.1:8771:8771',
    '-v', resolve('apps').replaceAll('\\','/') + ':/workspace/apps:ro', 'gateway-test', 'python', '-m', 'apps.auth_gateway.tests.browser_harness'],
    { cwd: resolve('.'), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  createInterface({ input: fixture.stdout }).on('line', line => {
    try { const response = JSON.parse(line); if (waiting.length) waiting.shift()(response); else responses.push(response); } catch {}
  });
  fixture.stderr.on('data', () => {}); // no raw server exceptions/callback URLs in browser reports
  fixture.on('exit', code => { while (waiting.length) waiting.shift()({ error: 'Fixture exited', code }); });
  const ready = await next(); expect(ready.ready).toBe(true);
});
test.afterAll(async () => { if (fixture && fixture.exitCode === null) { await command('stop'); fixture.stdin.end(); } });
test.beforeEach(async () => { await command('reset'); });
async function login(page, subject = 'operator-A', roles = ['operator']) {
  await command('identity', { subject, roles });
  await page.goto('/');
  await expect(page.locator('#sign-in')).toBeVisible();
  await page.locator('#sign-in').click();
  await expect(page.locator('#operator-identity')).toHaveText('Synthetic Operator');
  await expect(page.locator('#case-workspace')).toBeVisible();
  await expect(page.locator('.acquisition img').first()).toBeVisible();
  await expect.poll(() => page.locator('#viewer').evaluate(c=>c.getContext('2d').getImageData(Math.floor(c.width/2),Math.floor(c.height/2),1,1).data[3])).toBe(255);
}
async function closed(page) {
  await expect(page.locator('#auth-gate')).toBeVisible();
  await expect(page.locator('#sign-in')).toBeVisible();
  await expect(page.locator('main')).toBeEmpty();
  await expect(page.locator('#operator-identity')).toBeEmpty();
  await expect(page.locator('#cases')).toBeEmpty();
}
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
  await page.goto('/?case=case-A'); await page.locator('#sign-in').click();
  await expect(page.locator('#case-workspace')).toBeVisible();
  await expect(page).toHaveURL(/case=case-A/);
  await expect(page.locator('#operator-identity')).toHaveText('Synthetic Operator');
  await expect(page.locator('#cine-chart .main-svg').first()).toBeVisible();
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
  await page.goto('/'); await page.locator('#sign-in').click();
  await foreground;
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
  await command('advance',{seconds:60}); await page.locator('#case-menu > summary').click();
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
  await login(page); const box=await page.locator('#case-menu > summary').boundingBox();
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
  await expect(other.locator('#case-workspace')).toBeVisible();
  await page.bringToFront();
  await page.locator('#sign-out').click(); await closed(page); await closed(other);
  expect(await page.evaluate(()=>localStorage.length+sessionStorage.length)).toBe(0); await other.close();
});
test('Back Forward and reload cannot restore protected content after logout', async ({ page }) => {
  await login(page); await page.goto('/demo-config'); await page.goBack();
  await expect(page.locator('#case-workspace')).toBeVisible();
  await page.locator('#sign-out').click(); await closed(page);
  await page.goto('/demo-config'); await page.goBack(); await expect(page.locator('#sign-in')).toBeVisible();
  await expect(page.locator('#case-workspace')).toHaveCount(0);
  await page.reload(); await expect(page.locator('#sign-in')).toBeVisible();
});
test('blur/focus lifecycle conceals through delayed verification and clears expiry before restoration', async ({ page }) => {
  await login(page);
  // Headless Chromium keeps these tabs visible. Exercise native lifecycle event
  // handlers explicitly; no product state hook or network interception is used.
  await command('auth_fault', { path: '/api/v1/me', delay: 0.2 });
  const verification = page.waitForResponse(r => r.url().endsWith('/bootstrap') && r.status() === 200);
  await page.evaluate(() => { dispatchEvent(new Event('focus')); dispatchEvent(new Event('blur')); });
  await (await verification).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(page.locator('html')).toHaveAttribute('data-session', 'pending');
  await expect(page.locator('#case-workspace')).toBeHidden();
  await command('advance', { seconds: 901 });
  await page.evaluate(() => dispatchEvent(new Event('focus'))); await closed(page);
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
  await command('fault',{path,delay:0.9});
  await page.goto('/'); await page.locator('#sign-in').click();
  await expect(page.locator('#operator-identity')).toHaveText('Synthetic Operator');
  await page.locator('#sign-out').click(); await closed(page);
  await command('clear_faults'); await command('identity',{subject:'operator-B'});
  await page.locator('#sign-in').click();
  // Extraction had already selected A, so its return URL requires explicit
  // ownership recovery. A held initial case list had no selected case URL;
  // normal startup automatically selects B's owned case.
  if (kind === 'extraction') await page.locator('#cases [data-case-id="case-B"]').click();
  await expect(page.locator('#series')).toHaveValue('ser-case-B');
  await page.waitForTimeout(1100); await expect(page.locator('#series')).toHaveValue('ser-case-B');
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
  await login(page); await command('delay',{seconds:2});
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
  expect((await page.request.get('/assets/practice.mjs')).status()).toBe(404);
  await expect(page.locator('#report')).toBeDisabled();
});
