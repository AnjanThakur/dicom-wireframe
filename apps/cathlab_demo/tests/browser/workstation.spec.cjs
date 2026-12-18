const { test, expect } = require('@playwright/test');
const { setup, deferred } = require('./synthetic-workspace.cjs');
const extraction = require('../../cine_package/fixtures/oracle_spline_single/extraction_display.json');
const baseline = require('../../cine_package/fixtures/oracle_spline_single/results_happy_s0.json');
const shot = async (page, name) => {
  if (process.env.CINE_CAPTURE_PHASE_6 === '1') {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({path:`docs/screenshots/phase-6-after/${name}.png`,fullPage:true});
  }
};
async function handleAlignment(page) {
  return page.locator('[data-boundary="proximal_arc_mm"]').evaluate(button => {
    const graph = document.querySelector('#cine-chart'), box = graph.getBoundingClientRect();
    const handle = button.getBoundingClientRect();
    const axis = graph._fullLayout.xaxis;
    return Math.abs(handle.x + handle.width / 2 - (box.x + axis._offset + axis.l2p(Number(document.querySelector('#proximal').value))));
  });
}
for (const [width, height] of [[1280,720],[1366,768],[1920,1080],[760,900]]) test(`workstation workflow remains usable at ${width}x${height}`, async ({ page }) => {
  await page.setViewportSize({width,height});
  const m = await setup(page); await m.open(); await m.analyze();
  await expect(page.locator('#workflow')).toBeVisible();
  await expect(page.locator('#workflow button:visible')).toHaveCount(6);
  await expect(page.locator('[data-view="diameter"]')).toBeVisible();
  const frameBox=await page.locator('#viewer-surface').boundingBox();
  const stageBox=await page.locator('#image-stage').boundingBox();
  expect(Math.abs(stageBox.width-frameBox.width)).toBeLessThan(2);
  expect(Math.abs(stageBox.height-frameBox.height)).toBeLessThan(2);
  const trailingGap=await page.locator('#viewer-pane').evaluate(el=>{
    const children=[...el.children].map(child=>child.getBoundingClientRect()).filter(box=>box.height>0);
    return el.getBoundingClientRect().bottom-Math.max(...children.map(box=>box.bottom))-parseFloat(getComputedStyle(el).rowGap);
  });
  expect(trailingGap).toBeLessThan(2);
  await expect(page.locator('#result-details')).not.toHaveAttribute('open');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (width >= 1280) {
    await expect(page.locator('#frame-controls')).toBeInViewport();
    await expect(page.locator('#viewer-surface')).toBeInViewport({ratio: .9});
  }
  await expect(page.locator('#workflow')).toBeVisible();
  const posts = m.hits.filter(h => h.method === 'POST').length;
  await page.locator('#stage-extraction').click();
  await expect(page.locator('#cine-chart .g-ytitle')).toHaveText('Vessel diameter (mm)');
  await page.locator('#stage-physiology').click();
  await expect(page.locator('#cine-chart .g-ytitle')).toHaveText('Relative loss distribution');
  if (width >= 1600) await expect(page.locator('#diameter-chart')).toBeVisible();
  await page.locator('#stage-planning').click();
  await expect(page.locator('#stent-card')).toBeVisible();
  await expect.poll(() => handleAlignment(page)).toBeLessThan(1);
  await page.setViewportSize({width: width - 40, height});
  await expect.poll(() => handleAlignment(page)).toBeLessThan(1);
  await page.setViewportSize({width, height});
  await expect.poll(() => handleAlignment(page)).toBeLessThan(1);
  expect(m.hits.filter(h => h.method === 'POST')).toHaveLength(posts);
  await expect(page.locator('#cine-chart .ytick')).toHaveCount(0);
  await shot(page, `desktop-${width}-${height}`);
});

test('compact measurements and transit stepping retain supplied identities and exact parameters', async ({ page }) => {
  const m = await setup(page); await m.open(); await m.analyze();
  await page.locator('#plan-stent').click();
  await expect(page.locator('#proximal-value')).toHaveText(baseline.landing_interval.proximal_arc_mm.toFixed(2) + ' mm');
  expect(Number(await page.locator('#proximal').inputValue())).toBe(baseline.landing_interval.proximal_arc_mm);
  await page.locator('#result-details > summary').click();
  await page.locator('#display-precision').selectOption('full');
  await expect(page.locator('#proximal-value')).toHaveText(baseline.landing_interval.proximal_arc_mm + ' mm');
  await page.locator('[data-view="transit"]').click();
  await expect(page.locator('#sample-previous')).toBeDisabled();
  await page.locator('#sample-next').click();
  await expect(page.locator('#transit-sample')).toHaveValue('1');
  await expect(page.locator('#linked-fields')).toContainText('Sample arc fraction · ' + extraction.transit_display.samples[1].arc_fraction);
  await page.locator('#sample-previous').click();
  await expect(page.locator('#transit-sample')).toHaveValue('0');
  await page.locator('#stage-planning').click();
  await page.locator('#simulate').click();
  const body = m.hits.find(h => h.path.endsWith('/virtual-stent')).body;
  expect(body.proximal_arc_mm).toBe(baseline.landing_interval.proximal_arc_mm);
  expect(body.distal_arc_mm).toBe(baseline.landing_interval.distal_arc_mm);
});

test('simultaneous profiles share persistent and temporary selection without fetching or rebuilding traces', async ({ page }) => {
  await page.setViewportSize({width:1920,height:1080});
  const m = await setup(page); await m.open(); await m.analyze();
  const companion = page.locator('#diameter-chart'); await expect(companion).toBeVisible();
  const gets = m.count('GET', '/cases/A/results');
  const data = await page.locator('#cine-chart').evaluate(el => JSON.stringify(el.data));
  await companion.evaluate(el => el.emit('plotly_click', {points:[{x:el.data[0].x[60]}]}));
  await expect(page.locator('#linked-fields')).toContainText('Centerline sample 60');
  await page.locator('#cine-chart').evaluate(el => el.emit('plotly_hover',{points:[{x:el.data.find(t=>t.name==='Baseline').x[80]}]}));
  await expect.poll(() => companion.evaluate(el => el.layout.shapes.find(s=>s.name==='linked-position').x0)).toBe(extraction.vessel_geometry_display.arc_length_mm[80]);
  await page.locator('#cine-chart').evaluate(el => el.emit('plotly_unhover'));
  await expect(page.locator('#linked-fields')).toContainText('Centerline sample 60');
  expect(await page.locator('#cine-chart').evaluate(el=>JSON.stringify(el.data))).toBe(data);
  expect(m.count('GET', '/cases/A/results')).toBe(gets);
  await page.locator('#plan-stent').click();
  const p = page.locator('[data-boundary="proximal_arc_mm"]');
  await p.focus(); await page.keyboard.press('ArrowLeft');
  await expect.poll(() => companion.evaluate(el=>el.layout.shapes.find(s=>s.type==='rect').x0)).toBe(baseline.landing_interval.proximal_arc_mm - .1);
  await shot(page, 'dual-linked-profiles');
});

test('thumbnail paging is bounded and delayed acquisition previews cannot cross a case change', async ({ page }) => {
  const m = await setup(page, {twoSeries:true});
  for(let n=3;n<=12;n++) m.cases.A.series.push({...m.cases.A.series[0],series_id:'s'+n});
  m.cases.B.series = [{...m.cases.B.series[0],series_id:'b1'}];
  const held = deferred(), started = deferred(); let active=0, peak=0;
  await page.route('**/api/v1/cases/A/series/*/frames/0', async route => {
    active++; peak=Math.max(peak,active); started.resolve(); await held.promise; active--;
    await route.fallback().catch(()=>{});
  });
  await m.open();
  await page.locator('.acquisition[data-series-id="s2"]').focus();
  await started.promise;
  await expect(page.locator('.acquisition')).toHaveCount(8);
  expect(peak).toBeLessThanOrEqual(2);
  await page.locator('#gallery-next').click();
  await expect(page.locator('.acquisition')).toHaveCount(4);
  await m.switch('B'); held.resolve();
  await expect(page.locator('.acquisition')).toHaveCount(1);
  await expect(page.locator('.acquisition')).toContainText('b1');
  await expect(page.locator('.acquisition img')).toHaveAttribute('alt','b1 frame 1');
  await expect(page.locator('.acquisition')).not.toContainText('s1');
});

for (const status of [401,403]) test(`thumbnail ${status} uses authoritative access recovery and clears protected views`, async ({ page }) => {
  const m=await setup(page,{twoSeries:true});
  const held=deferred(), started=deferred();
  await page.route('**/api/v1/cases/A/series/s2/frames/0',async route=>{
    started.resolve(); await held.promise;
    await route.fulfill({status,json:{error:{code:status===401?'AUTH.SESSION_EXPIRED':'AUTHZ.NOT_OWNER',message:'Synthetic preview access removed.'}}});
  });
  await m.open();
  await page.locator('.acquisition[data-series-id="s2"]').focus();
  await started.promise; held.resolve();
  await expect(page.locator('#case-workspace')).toBeHidden();
  await expect(page.locator('#notice')).toContainText('Synthetic preview access removed.');
  await expect(page.locator('#header-identity')).toBeEmpty();
  await expect(page.locator('.acquisition')).toHaveCount(0);
  expect(m.hits.filter(h=>h.method==='POST')).toHaveLength(0);
});

test('workflow keyboard navigation starts no jobs and draft mode suppresses old interpretation', async ({ page }) => {
  const m = await setup(page); await m.open(); await m.analyze();
  const posts=m.hits.filter(h=>h.method==='POST').length;
  await page.locator('#case-menu > summary').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#case-menu')).not.toHaveAttribute('open');
  await expect(page.locator('#case-menu > summary')).toBeFocused();
  await page.locator('[data-viewer-tool="inspect"]').click();
  await page.locator('#stage-review').focus(); await page.keyboard.press('Enter');
  await expect(page.locator('#provenance')).toBeFocused();
  await page.locator('#stage-trace').click();
  await expect(page.locator('[data-viewer-tool="select"]')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#trace-panel')).toBeVisible();
  await expect(page.locator('#stage-planning')).toBeDisabled();
  await expect(page.locator('#result-meta')).toBeHidden();
  await expect(page.locator('#confirm-seeds')).toBeDisabled();
  await page.locator('#cancel-selection').click();
  await expect(page.locator('[data-viewer-tool="inspect"]')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#trace-panel')).toBeHidden();
  await expect(page.locator('#result-meta')).toBeVisible();
  expect(m.hits.filter(h=>h.method==='POST')).toHaveLength(posts);
});

test('core workstation text contrast, control targets and focus indicators remain usable', async ({ page }) => {
  const m=await setup(page); await m.open(); await m.analyze();
  const results=await page.evaluate(() => {
    function rgb(value) { return value.match(/[\d.]+/g).slice(0,3).map(Number); }
    function light(values) { const v=values.map(n=>{n/=255;return n<=.04045?n/12.92:((n+.055)/1.055)**2.4;}); return .2126*v[0]+.7152*v[1]+.0722*v[2]; }
    return ['#case-title','#workflow-help','#plan-stent','#case-menu > summary','#stage-physiology'].map(selector=>{
      const el=document.querySelector(selector); let parent=el,bg;
      while(parent) { bg=getComputedStyle(parent).backgroundColor;if(bg!=='rgba(0, 0, 0, 0)'&&bg!=='transparent')break;parent=parent.parentElement; }
      const a=light(rgb(getComputedStyle(el).color)),b=light(rgb(bg));
      return {selector,ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};
    });
  });
  for(const item of results) expect(item.ratio, item.selector).toBeGreaterThanOrEqual(4.5);
  for(const button of await page.locator('#viewer-toolbar button, #frame-controls button').all()) {
    if(!await button.isVisible()) continue;
    const box=await button.boundingBox(); expect(box.width).toBeGreaterThanOrEqual(24);expect(box.height).toBeGreaterThanOrEqual(24);
  }
  await page.locator('[data-viewer-tool="inspect"]').focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('[data-viewer-tool="pan"]')).toBeFocused();
  expect(await page.locator('[data-viewer-tool="pan"]').evaluate(el=>getComputedStyle(el).outlineStyle)).not.toBe('none');
});


test('desktop workspace stays fixed while task controls remain visible', async ({ page }) => {
  await page.setViewportSize({width:1366,height:768});
  const m=await setup(page); await m.open(); await m.analyze();
  await page.evaluate(()=>window.scrollTo(0,220));
  expect(await page.evaluate(()=>scrollY)).toBe(0);
  await page.locator('#plan-stent').click();
  await expect(page.locator('#stent-diameter')).toBeInViewport({ratio:1});
  await expect(page.locator('#simulate')).toBeInViewport({ratio:1});
  await expect(page.locator('#frame-controls')).toBeInViewport({ratio:1});
  await page.setViewportSize({width:760,height:900});
  expect(await page.locator('#analysis-column').evaluate(el=>getComputedStyle(el).position)).toBe('static');
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(m.hits.filter(h=>h.path.endsWith('/virtual-stent'))).toHaveLength(0);
});

test('practice opens with five visible direct workflow steps and an uncropped canvas', async ({ page }) => {
  await page.setViewportSize({width:1366,height:768});
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Practice angiogram',exact:true})).toBeVisible();
  await expect(page.locator('#workflow')).toBeVisible();
  await expect(page.locator('#stage-trace')).toHaveAttribute('aria-current','step');
  await expect(page.locator('#analysis-panel')).toBeHidden();
  await expect(page.locator('#workflow button:visible')).toHaveCount(5);
  await page.locator('#stage-case').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#case-menu')).toHaveAttribute('open');
  await page.keyboard.press('Escape');
  await expect(page.locator('#case-menu')).not.toHaveAttribute('open');
  const box=await page.locator('#viewer-surface').boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(460);
  const fit=await page.locator('#viewer').evaluate(el=>getComputedStyle(el).objectFit);
  expect(fit).toBe('contain');
  await page.screenshot({path:'tmp/ui-layout-practice.png',fullPage:true});
});
