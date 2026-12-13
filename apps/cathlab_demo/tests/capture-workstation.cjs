const { chromium } = require('@playwright/test');
const { setup } = require('./browser/synthetic-workspace.cjs');
const fs = require('node:fs');
const label = process.argv[2] || 'after';
if (!['before','after'].includes(label)) throw new Error('Choose before or after.');
const { execFileSync } = require('node:child_process');
const original = new Map();
async function prepare(page) {
 if(label !== 'before') return;
 await page.route('**/*', route => {
  const p = new URL(route.request().url()).pathname;
  const name = p === '/' ? 'cine.html' : p.startsWith('/assets/') ? p.split('/').at(-1) : null;
  if(!['cine.html','cine.js','cine.css','styles.css','viewer-overlay.mjs'].includes(name)) return route.fallback();
  if(!original.has(name)) original.set(name,execFileSync('git',['show','eb378de:apps/cathlab_demo/web/'+name]));
  return route.fulfill({body:original.get(name),contentType:name.endsWith('.html')?'text/html':name.endsWith('.css')?'text/css':'text/javascript'});
 });
}
const dir = `docs/screenshots/phase-6-${label}`;
fs.mkdirSync(dir, { recursive: true });
(async () => {
 const browser = await chromium.launch();
 const page = await browser.newPage({baseURL:'http://127.0.0.1:8766',viewport:{width:1366,height:768}});
 await prepare(page);
 const m = await setup(page);
 const shot = async name => { await page.evaluate(() => window.scrollTo(0,0)); await page.screenshot({path:`${dir}/${name}.png`,fullPage:true}); console.log(name); };
 await m.open(); await page.locator('#frame-message').waitFor({state:'hidden'});
 await page.locator('#case-menu > summary').click(); await shot('case-acquisition');
 await page.locator('#case-menu > summary').click(); await shot('cine');
 await page.locator('#result-details > summary').click();
 await page.locator('[data-view="diameter"]').click(); await shot('extraction-diameter');
 await page.locator('[data-view="transit"]').click(); await shot('extraction-tic');
 await m.analyze(); await shot('physiology');
 await page.locator('[data-viewer-tool="inspect"]').click();
 const point = require('../cine_package/fixtures/oracle_spline_single/extraction_display.json').vessel_geometry_display.centerline_px[70];
 await page.locator('#viewer').scrollIntoViewIfNeeded();
 const box = await page.locator('#viewer').boundingBox(), scale = Math.min(box.width/512,box.height/512);
 await page.mouse.click(box.x+(box.width-512*scale)/2+point.x_px*scale, box.y+(box.height-512*scale)/2+point.y_px*scale); await shot('linked-inspection');
 await page.locator('#plan-stent').click(); await shot('landing');
 await page.locator('#simulate').click(); await page.locator('#simulation-field').waitFor(); await shot('simulation');
 await page.locator('#provenance').click(); await page.locator('#audit-panel').waitFor(); await shot('provenance-report');
 await page.locator('#edit-selection').click();
 await page.locator('[data-viewer-tool=select]').click();
 async function clickPixel(p) {
  await page.locator('#viewer').scrollIntoViewIfNeeded();
  const b = await page.locator('#viewer').boundingBox(), scale=Math.min(b.width/512,b.height/512);
  await page.mouse.click(b.x+(b.width-512*scale)/2+p.x_px*scale,b.y+(b.height-512*scale)/2+p.y_px*scale);
 }
 const seeds=require('../cine_package/fixtures/oracle_spline_single/vessel_selection_reference.json').vessel_seeds;
 for(const seed of seeds) await clickPixel(seed);
 await shot('tracing');
 await page.locator('#branch-options > summary').click(); await page.locator('#seed-kind').selectOption('daughter_ostium'); await page.locator('#branch-group').fill('2');
 await clickPixel({x_px:seeds[2].x_px+18,y_px:seeds[2].y_px-14}); await shot('branch-editing');
 for (const scenario of ['no-call','missing-degraded','hard-stop']) {
  const p = await browser.newPage({baseURL:'http://127.0.0.1:8766',viewport:{width:1366,height:768}});
  await prepare(p);
  const model = await setup(p);
  const root = '../cine_package/fixtures/';
  if (scenario === 'no-call') {
   const data = require(root+'scenarios/scenario_08_no_call/02_results_200.json');
   await p.route('**/api/v1/cases/A/results?*', route=>route.fulfill({json:{...data,analysis_version:1}}));
   await model.open(); await model.analyze(); await p.locator('#no-call').waitFor();
  } else if (scenario === 'missing-degraded') {
   const data = structuredClone(require(root+'oracle_spline_single/extraction_display.json'));
   data.transit_display.samples[0].quality='missing'; data.transit_display.samples[1].quality='degraded';
   await p.route('**/api/v1/cases/A/extraction?*', route=>route.fulfill({json:{...data,series_id:'s1',analysis_version:1}}));
   await model.open(); await p.locator('#result-details > summary').click(); await p.locator('[data-view="transit"]').click();
   await p.locator('#transit-meta').waitFor();
   await p.screenshot({path:`${dir}/missing-data.png`,fullPage:true}); console.log('missing-data');
   await p.locator('#transit-sample').selectOption('1'); await p.locator('#transit-meta').waitFor();
  } else {
   const data = require(root+'scenarios/scenario_05_stage_a_tic_failed/02_stage_a_failed.json');
   await p.route('**/api/v1/jobs/*', async route=>{
    const id=new URL(route.request().url()).pathname.split('/').at(-1), job=model.jobs.A.find(j=>j.job_id===id);
    if(!job||job.type!=='stage_a') return route.fallback();
    Object.assign(job,{...data,case_id:'A',job_id:id,analysis_version:model.cases.A.analysis_version,created_at:job.created_at});
    await route.fulfill({json:job});
   });
   await model.open(); await model.reselect(); await p.locator('#run-extraction').click(); await p.locator('#jobs .hard_stop').waitFor();
  }
  await p.screenshot({path:`${dir}/${scenario}.png`,fullPage:true}); console.log(scenario); await p.close();
 }
 await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
