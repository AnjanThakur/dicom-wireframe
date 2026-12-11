const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const fixture = name => JSON.parse(fs.readFileSync(path.join(__dirname, '../../cine_package/fixtures/oracle_spline_single', name)));
const clone = value => structuredClone(value);
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };

// Every test drives the shipped page. Only transport is substituted; no product test hooks.
async function setup(page, { twoSeries = false } = {}) {
  const extraction = fixture('extraction_display.json');
  const baseline = fixture('results_happy_s0.json');
  const virtual = fixture('virtual_stent_examples.json').virtual_stents[0];
  const seed = fixture('vessel_selection_reference.json');
  const model = { hits: [], jobs: {}, holds: new Map(), failPolls: 0, running: false, cancelledComplete: false,
    cases: Object.fromEntries(['A', 'B'].map(id => [id, { case_id: id, label: `Case ${id}`, analysis_version: 1,
      derived_status: 'extraction_complete', archived: false, active_notices: [], created_at: '2026-01-01',
      series: Array.from({ length: twoSeries ? 2 : 1 }, (_, n) => ({ ...fixture('series_meta.json'),
        case_id: id, series_id: `s${n + 1}`, precheck_status: 'passed' })) }])) };
  for (const id of ['A', 'B']) model.jobs[id] = [{ job_id: `${id}-a`, case_id: id, type: 'stage_a',
    status: 'Complete', analysis_version: 1, reasons: [], created_at: '2026-01-01',
    outcome: { status: 'success', has_curve: false } }];
  let serial = 0;
  await page.route('**/api/v1/**', async route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname.replace('/api/v1', '');
    const method = req.method();
    const hit = { method, path: p, body: req.postDataJSON?.() };
    model.hits.push(hit);
    const hold = model.holds.get(`${method} ${p}`);
    let result, status = 200;
    const id = p.split('/')[2], record = model.cases[id];
    if (p === '/me') result = { user_id: 'synthetic' };
    else if (p === '/reason-codes') result = { codes: {} };
    else if (p === '/health') result = { status: 'ok', compute_available: true };
    else if (p === '/cases') result = { cases: Object.values(model.cases) };
    else if (/^\/cases\/[^/]+$/.test(p)) result = clone(record);
    else if (p.endsWith('/archive')) { record.archived = true; result = clone(record); }
    else if (p.endsWith('/vessel-selection')) {
      record.analysis_version++;
      result = { ...hit.body, accepted: true, validation: { valid: true, reasons: [] },
        analysis_version: record.analysis_version, selection_hash: 'opaque' };
    } else if (p.endsWith('/extraction')) {
      result = { ...clone(extraction), series_id: 's1', analysis_version: record.analysis_version };
    } else if (p.endsWith('/results')) result = { ...clone(baseline), analysis_version: record.analysis_version };
    else if (p.endsWith('/virtual-stents')) result = { virtual_stents: [{ ...clone(virtual), analysis_version: record.analysis_version }] };
    else if (p.endsWith('/landing-zone')) result = { interval: hit.body,
      residual: { category: 'edge', confidence: .5 }, envelope: { modifiable_edge: true, lever: 'proximal' },
      notices: [{ user_message: `Evaluated ${hit.body.proximal_arc_mm}`, severity: 'info' }] };
    else if (p.endsWith('/provenance')) result = { engine_version: `engine-${id}`, input_hashes: { source: id } };
    else if (p.endsWith('/report')) result = { analysis_version: record.analysis_version, results: clone(baseline), provenance: { source: id } };
    else if (p.endsWith('/jobs') || p.endsWith('/virtual-stent') || p.endsWith('/precheck')) {
      if (method === 'GET') result = { jobs: clone(model.jobs[id]) };
      else {
        const type = hit.body?.type || (p.endsWith('/precheck') ? 'precheck' : 'stage_v');
        const job = { job_id: `${id}-${++serial}`, case_id: id, type, status: 'Queued', reasons: [],
          queue_position: 1, analysis_version: record.analysis_version, created_at: `2026-02-${String(serial).padStart(2, '0')}` };
        model.jobs[id].unshift(job); result = clone(job); status = 202;
      }
    } else if (p.startsWith('/jobs/')) {
      const jid = p.split('/')[2];
      const job = Object.values(model.jobs).flat().find(j => j.job_id === jid);
      if (method === 'POST') {
        job.status = model.cancelledComplete ? 'Complete' : 'Cancelled';
        job.outcome = { status: 'success', has_curve: true }; result = clone(job);
      } else {
        if (model.failPolls > 0) { model.failPolls--; await route.abort('connectionfailed'); return; }
        if (!['Complete', 'Cancelled'].includes(job.status)) {
          job.status = model.running ? 'Running' : 'Complete';
          job.stage = 'inversion'; job.elapsed_seconds = 2;
          job.outcome = { status: 'success', has_curve: job.type !== 'stage_a' };
        }
        result = clone(job);
      }
    } else if (p.includes('/frames/')) { await route.continue(); return; }
    else { status = 404; result = { error: { message: 'Synthetic missing resource' } }; }
    // Snapshot response BEFORE delay, allowing old versions/cases to arrive last.
    if (hold) { hold.started.resolve(); await hold.release.promise; }
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(result) }).catch(() => {});
  });
  // Serve real canonical synthetic pixels for arbitrary synthetic case/series URLs.
  await page.route('**/api/v1/cases/*/series/*/frames/*', async route => {
    const n = Number(new URL(route.request().url()).pathname.split('/').at(-1));
    await route.fulfill({ contentType: 'image/png', body: fs.readFileSync(path.join(__dirname,
      '../../cine_package/fixtures/oracle_spline_single/frames', `frame_${String(n).padStart(4, '0')}.png`)) });
  });
  model.hold = key => { const h = { started: deferred(), release: deferred() }; model.holds.set(key, h); return h; };
  model.count = (method, p) => model.hits.filter(h => h.method === method && h.path === p).length;
  model.switch = async id => {
    await page.locator('#case-menu > summary').click();
    await page.getByRole('button', { name: `Case ${id}`, exact: true }).click();
    await expect(page.locator('#case-title')).toHaveText(`Case ${id}`);
  };
  model.open = async () => { await page.goto('/?test=1&case=A'); await expect(page.locator('#run-analysis')).toBeVisible(); };
  model.analyze = async () => {
    await page.locator('#run-analysis').click();
    await expect(page.locator('#result-tools')).toBeVisible();
  };
  model.reselect = async () => {
    await page.locator('#edit-selection').click();
    const box = await page.locator('#viewer').boundingBox();
    for (let i = 0; i < 6; i++) await page.mouse.click(box.x + box.width * (.3 + i * .05), box.y + box.height * (.3 + i * .05));
    await page.locator('#confirm-seeds').click();
    await expect.poll(() => model.cases.A.analysis_version).toBe(2);
  };
  return model;
}

test('case detail A arriving after navigation to B cannot overwrite B', async ({ page }) => {
  const m = await setup(page); const h = m.hold('GET /cases/A');
  await page.goto('/?test=1&case=A'); await h.started.promise;
  await page.locator('#case-menu > summary').click();
  await page.getByRole('button', { name: 'Case B', exact: true }).click();
  await expect(page.locator('#case-title')).toHaveText('Case B');
  h.release.resolve(); await page.waitForTimeout(100);
  await expect(page.locator('#case-title')).toHaveText('Case B');
});

test('delayed extraction cannot follow a switch to a different acquisition', async ({ page }) => {
  const m = await setup(page, { twoSeries: true }); const h = m.hold('GET /cases/A/extraction');
  await page.goto('/?test=1&case=A'); await h.started.promise;
  await page.locator('#series').selectOption('s2'); h.release.resolve();
  await expect(page.locator('#series')).toHaveValue('s2');
  await expect(page.locator('#run-analysis')).toBeHidden();
  expect(m.count('POST', '/cases/A/jobs')).toBe(0);
});

test('old physiology response discarded after case change', async ({ page }) => {
  const m = await setup(page); await m.open(); const h = m.hold('GET /cases/A/results');
  await page.locator('#run-analysis').click(); await h.started.promise;
  await m.switch('B'); h.release.resolve();
  await expect(page.locator('#result-tools')).toBeHidden();
});

test('re-selection invalidates an in-flight physiology response', async ({ page }) => {
  const m = await setup(page); await m.open(); const h = m.hold('GET /cases/A/results');
  await page.locator('#run-analysis').click(); await h.started.promise;
  await m.reselect(); h.release.resolve(); await page.waitForTimeout(100);
  await expect(page.locator('#result-tools')).toBeHidden();
});

test('stale simulations cannot populate another case', async ({ page }) => {
  const m = await setup(page); await m.open(); await m.analyze();
  await page.locator('#plan-stent').click(); const h = m.hold('GET /cases/A/virtual-stents');
  await page.locator('#simulate').click(); await h.started.promise;
  await m.switch('B'); h.release.resolve();
  await expect(page.locator('#stent-card')).toBeHidden();
  await expect(page.locator('#result-tools')).toBeHidden();
});

test('landing evaluations are last-release-wins and context bound', async ({ page }) => {
  const m = await setup(page); await m.open(); await m.analyze(); await page.locator('#plan-stent').click();
  const h = m.hold('POST /cases/A/landing-zone');
  await page.locator('#proximal').evaluate(el => { el.value = 20; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); });
  await h.started.promise; m.holds.delete('POST /cases/A/landing-zone');
  await page.locator('#proximal').evaluate(el => { el.value = 21; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); });
  await expect(page.locator('#landing-notices')).toContainText('Evaluated 21');
  h.release.resolve(); await page.waitForTimeout(100);
  await expect(page.locator('#landing-notices')).toContainText('Evaluated 21');
  const h2 = m.hold('POST /cases/A/landing-zone');
  await page.locator('#proximal').evaluate(el => { el.value = 22; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); });
  await h2.started.promise; await m.switch('B'); h2.release.resolve();
  await expect(page.locator('#landing-notices')).toBeEmpty();
});

test('provenance and report responses cannot cross context changes', async ({ page }) => {
  const m = await setup(page); await m.open(); await m.analyze();
  const h = m.hold('GET /cases/A/provenance'); await page.locator('#provenance').click(); await h.started.promise;
  await m.switch('B'); h.release.resolve(); await expect(page.locator('#ledger')).toBeHidden();
  await m.switch('A'); await expect(page.locator('#result-tools')).toBeVisible();
  const report = m.hold('GET /cases/A/report'); let downloads = 0; page.on('download', () => downloads++);
  await page.locator('#report').click(); await report.started.promise;
  await m.switch('B'); report.release.resolve(); await page.waitForTimeout(150);
  expect(downloads).toBe(0);
});

test('automatic Stage B never follows Stage A into a new acquisition', async ({ page }) => {
  const m = await setup(page, { twoSeries: true }); await m.open(); await m.reselect();
  m.running = true; await page.locator('#run-extraction').click();
  await expect.poll(() => m.count('POST', '/cases/A/jobs')).toBe(1);
  await page.locator('#series').selectOption('s2'); m.running = false;
  await page.waitForTimeout(2600);
  expect(m.hits.filter(h => h.method === 'POST' && h.body?.type === 'stage_b')).toHaveLength(0);
});

test('automatic Stage B submits once for its original Stage A context', async ({ page }) => {
  const m = await setup(page); await m.open(); await m.reselect();
  await page.locator('#run-extraction').click(); await expect(page.locator('#result-tools')).toBeVisible({ timeout: 15000 });
  expect(m.hits.filter(h => h.method === 'POST' && h.body?.type === 'stage_b')).toHaveLength(1);
});

test('temporary poll interruptions recover without duplicate mutations', async ({ page }) => {
  const m = await setup(page); await m.open(); m.failPolls = 2;
  await page.locator('#run-analysis').click();
  await expect(page.locator('#system-message')).toContainText('Checking job status again automatically', { timeout: 8000 });
  await expect(page.locator('#result-tools')).toBeVisible({ timeout: 16000 });
  await expect(page.locator('#system-message')).toBeHidden();
  expect(m.count('POST', '/cases/A/jobs')).toBe(1);
});

for (const completes of [false, true]) test(`cancellation race uses polled ${completes ? 'Complete' : 'Cancelled'} state`, async ({ page }) => {
  const m = await setup(page); await m.open(); m.running = true; m.cancelledComplete = completes;
  await page.locator('#run-analysis').click(); await page.getByRole('button', { name: 'Cancel analysis' }).click();
  if (completes) await expect(page.locator('#result-tools')).toBeVisible();
  else await expect(page.locator('#jobs')).toContainText('Cancelled');
  expect(m.hits.filter(h => h.method === 'GET' && h.path.startsWith('/jobs/')).length).toBeGreaterThan(0);
  expect(m.count('POST', '/cases/A/jobs')).toBe(1);
});

test('archive stops pending polling and does not trigger automatic follow-up', async ({ page }) => {
  const m = await setup(page); await m.open(); m.running = true;
  await page.locator('#run-analysis').click();
  await page.locator('#case-menu > summary').click(); await page.locator('#archive').click();
  await expect(page.locator('#case-status')).toHaveText('Archived');
  const polls = m.hits.filter(h => h.path.startsWith('/jobs/')).length;
  await page.waitForTimeout(3500);
  expect(m.hits.filter(h => h.path.startsWith('/jobs/')).length).toBe(polls);
});

test('page cleanup stops timers; double click never duplicates submission', async ({ page }) => {
  const m = await setup(page); await m.open(); m.running = true;
  await page.locator('#run-analysis').evaluate(el => { el.click(); el.click(); });
  await expect.poll(() => m.count('POST', '/cases/A/jobs')).toBe(1);
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  const count = m.hits.length; await page.waitForTimeout(3500); expect(m.hits.length).toBe(count);
});

test('late frame decode cannot overwrite a newer frame', async ({ page }) => {
  const m = await setup(page); await m.open();
  const h = { started: deferred(), release: deferred() };
  const red = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = c.height = 512;
    const ctx = c.getContext('2d'); ctx.fillStyle = '#ff0000'; ctx.fillRect(0, 0, 512, 512);
    return c.toDataURL().split(',')[1];
  });
  await page.route('**/api/v1/cases/A/series/s1/frames/0', async route => {
    h.started.resolve(); await h.release.promise;
    await route.fulfill({ contentType: 'image/png', body: Buffer.from(red, 'base64') });
  });
  await page.locator('#frame').evaluate(el => { el.value = 0; el.dispatchEvent(new Event('input')); });
  await h.started.promise;
  await page.locator('#frame').evaluate(el => { el.value = 5; el.dispatchEvent(new Event('input')); });
  await expect(page.locator('#frame-readout')).toHaveText('6 of 87');
  h.release.resolve(); await page.waitForTimeout(150);
  expect(await page.locator('#viewer').evaluate(el => Array.from(el.getContext('2d').getImageData(0, 0, 1, 1).data)))
    .not.toEqual([255, 0, 0, 255]);
});

test('pending mutation response cannot attach a job to another case or be replayed', async ({ page }) => {
  const m = await setup(page); await m.open(); const h = m.hold('POST /cases/A/jobs');
  await page.locator('#run-analysis').click(); await h.started.promise;
  await m.switch('B'); h.release.resolve(); await page.waitForTimeout(100);
  await expect(page.locator('#jobs')).not.toContainText('Analysis');
  await expect(page.locator('#result-tools')).toBeHidden();
  expect(m.count('POST', '/cases/A/jobs')).toBe(1);
});

test('unknown public jobs block acquisition actions without inventing series metadata', async ({ page }) => {
  const m = await setup(page, { twoSeries: true });
  m.jobs.A.unshift({ job_id: 'unknown', case_id: 'A', analysis_version: 1, type: 'stage_b',
    status: 'Running', reasons: [], created_at: '2026-03-01' }); m.running = true;
  await page.goto('/?test=1&case=A');
  await expect(page.locator('#jobs')).toContainText('acquisition unverified');
  await expect(page.locator('#run-analysis')).toBeHidden();
  await page.locator('#series').selectOption('s2');
  await expect(page.locator('#jobs')).toContainText('acquisition unverified');
  expect(m.count('POST', '/cases/A/jobs')).toBe(0);
});

test('session expiry clears owned outputs and stops subsequent work', async ({ page }) => {
  const m = await setup(page); await m.open(); m.running = true;
  await page.route('**/api/v1/jobs/*', route => route.fulfill({ status: 401,
    contentType: 'application/json', body: JSON.stringify({ error: { code: 'AUTH.SESSION_EXPIRED', message: 'Session expired.' } }) }));
  await page.locator('#run-analysis').click();
  await expect(page.locator('#case-workspace')).toBeHidden();
  const count = m.hits.length; await page.waitForTimeout(3500); expect(m.hits.length).toBe(count);
});

test('multi-acquisition simulation remains disabled because records lack acquisition identity', async ({ page }) => {
  const m = await setup(page, { twoSeries: true }); await m.open(); await m.analyze();
  await page.locator('#plan-stent').click();
  await expect(page.locator('#simulate')).toBeDisabled();
  await expect(page.locator('#simulate')).toHaveAttribute('title', /no verified acquisition association/);
  expect(m.count('POST', '/cases/A/virtual-stent')).toBe(0);
});
