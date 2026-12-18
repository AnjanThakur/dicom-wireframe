const {test,expect}=require('@playwright/test');
const {setup}=require('./synthetic-workspace.cjs');
async function fits(page) {
  await expect.poll(()=>page.evaluate(()=>{
    const doc=document.documentElement;
    return doc.scrollHeight<=innerHeight+1 && doc.scrollWidth<=innerWidth+1;
  })).toBe(true);
  for(const selector of ['#analysis-column','#analysis-panel > .card-content']) {
    await expect.poll(()=>page.locator(selector).evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThanOrEqual(1);
  }
  if(await page.locator('#frame-controls').isVisible()) await expect(page.locator('#frame-controls')).toBeInViewport({ratio:1});
}
for(const [width,height] of [[1280,720],[1366,768],[1920,985],[1920,1080]]) test(`all normal clinical views fit one viewport at ${width}x${height}`,async({page})=>{
  await page.setViewportSize({width,height});
  const m=await setup(page);await m.open();
  await expect(page.locator('[data-view="results"]')).toBeDisabled();
  await expect(page.locator('[data-view="diameter"]')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#cine-chart')).toBeVisible();
  await expect(page.locator('#cine-chart .g-ytitle')).toHaveText('Vessel diameter (mm)');
  await fits(page);
  await m.analyze();
  const posts=m.hits.filter(h=>h.method==='POST').length;
  for(const view of ['diameter','transit','results']) {
    await page.locator(`[data-view="${view}"]`).click();
    await fits(page);
    if(view==='transit') {
      await expect.poll(()=>page.locator('#cine-chart .g-ytitle').evaluate(el=>{
        const label=el.getBoundingClientRect(),graph=document.querySelector('#cine-chart').getBoundingClientRect();
        return label.top>=graph.top-1 && label.bottom<=graph.bottom+1;
      })).toBe(true);
      for(const field of await page.locator('#transit-meta p').all()) await expect(field).toBeInViewport({ratio:1});
      await expect(page.locator('#sample-next')).toBeInViewport({ratio:1});
      await page.locator('#sample-next').click();await fits(page);
      await page.locator('#play-cine').click();
      await expect(page.locator('#play-cine')).toHaveAttribute('aria-pressed','true');
      await page.locator('#play-cine').click();
    }
  }
  await page.locator('#frame').evaluate(el=>{el.value=35;el.dispatchEvent(new Event('input'));});
  await expect(page.locator('#reference-frame')).toBeInViewport({ratio:1});
  await page.locator('#reference-frame').click();
  await page.locator('#plan-stent').click();
  await fits(page);
  await expect.poll(()=>page.locator('#stent-card').evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThanOrEqual(1);
  for(const id of ['proximal','distal','reset-interval','stent-diameter','simulate']) await expect(page.locator('#'+id)).toBeInViewport({ratio:1});
  expect(m.hits.filter(h=>h.method==='POST')).toHaveLength(posts);
});

test('practice planning fits a 1280x720 workstation without panel scrolling',async({page})=>{
  await page.setViewportSize({width:1280,height:720});await page.goto('/');
  await expect(page.getByRole('heading',{name:'Practice angiogram',exact:true})).toBeVisible();
  await expect.poll(()=>page.locator('#viewer').evaluate(el=>el.getContext('2d').getImageData(348,131,1,1).data[3])).toBe(255);
  const box=await page.locator('#viewer-surface').boundingBox();
  const size=await page.locator('#viewer').evaluate(el=>({w:el.width,h:el.height}));
  const scale=Math.min(box.width/size.w,box.height/size.h);
  const x=box.x+(box.width-size.w*scale)/2,y=box.y+(box.height-size.h*scale)/2;
  for(const point of [[345,124],[328,184],[309,220],[250,284],[169,373],[111,465]]) await page.mouse.click(x+point[0]*scale,y+point[1]*scale);
  await page.getByRole('button',{name:'Analyze',exact:true}).click();
  await expect(page.locator('#cine-chart')).toBeVisible();
  await page.locator('#plan-stent').click();await page.locator('#practice-target-width').fill('13.2');await page.locator('#simulate').click();
  await fits(page);
  await expect.poll(()=>page.locator('#stent-card').evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThanOrEqual(1);
  await expect(page.locator('#simulate')).toBeInViewport({ratio:1});
});
