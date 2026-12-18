const { expect } = require('@playwright/test');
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
    const hit = { method, path: p, body: req.headers()['content-type']?.includes('application/json') ? req.postDataJSON() : null };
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
    else { status = 404; result = { error: { code: 'RESOURCE.NOT_FOUND', message: 'Synthetic missing resource' } }; }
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
    await expect(page.locator('#result-tools')).toBeVisible({ timeout: 15000 });
  };
  model.reselect = async () => {
    await page.locator('#edit-selection').click();
    await page.locator('#viewer').scrollIntoViewIfNeeded();
    const box = await page.locator('#viewer').boundingBox();
    for (let i = 0; i < 6; i++) await page.mouse.click(box.x + box.width * (.3 + i * .05), box.y + box.height * (.3 + i * .05));
    await page.locator('#confirm-seeds').click();
    await expect.poll(() => model.cases.A.analysis_version).toBe(2);
  };
  return model;
}

module.exports = { setup, deferred };
