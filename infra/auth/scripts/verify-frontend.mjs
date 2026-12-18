// M4 live Keycloak + shipped workstation. No interception, traces or credential screenshots.
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { chromium } from '@playwright/test';
const env = Object.fromEntries(readFileSync(new URL('../secrets/keycloak.env',import.meta.url),'utf8')
  .split(/\r?\n/).filter(x=>x&&!x.startsWith('#')).map(x=>[x.slice(0,x.indexOf('=')),x.slice(x.indexOf('=')+1)]));
const origin='http://127.0.0.1:8443';
const evidence=resolve(process.env.M4_EVIDENCE_DIR||'tmp/m4-runtime/evidence'); mkdirSync(evidence,{recursive:true});
let browser, stage='readiness', checks=0;
const pass=text=>{ checks++; console.log('PASS '+text); };
try {
  browser=await chromium.launch({headless:true}); const context=await browser.newContext({viewport:{width:1440,height:900}});
  const page=await context.newPage(); const errors=[]; page.on('pageerror',()=>errors.push(true));
  page.on('console', message => {
    if (!['error','warning','warn'].includes(message.type())) return;
    const expected = message.text().startsWith('Failed to load resource')
      && (/\b(?:401|403)\b/.test(message.text()) || message.location().url.endsWith('/favicon.ico'));
    if (!expected) errors.push(true); // never log potentially sensitive console text
  });
  await page.goto(origin+'/'); await page.locator('#sign-in').waitFor({state:'visible'});
  assert.equal(new URL(page.url()).pathname,'/'); pass('anonymous workstation awaits explicit sign-in');
  stage='live login'; await page.locator('#sign-in').click(); await page.locator('#username').waitFor();
  await page.screenshot({path:join(evidence,'keycloak-login.png')});
  await page.locator('#username').fill('operator.one'); await page.locator('#password').fill(env.CATHLAB_OPERATOR1_PASSWORD);
  await page.locator('#kc-login').click(); await page.waitForURL(url=>url.origin===origin&&url.pathname==='/');
  await page.locator('#operator-identity').waitFor({state:'visible'});
  const me=await page.evaluate(async()=>(await(await fetch('/api/v1/me')).json()));
  assert.equal(await page.locator('#operator-identity').textContent(),me.display_name); pass('real Keycloak identity displayed from gateway /me');
  // Provision a deterministic transport fixture if needed; this is not a product
  // create/upload/analysis flow and never asserts clinical mutation support.
  const cid=await page.evaluate(async()=>{
    const list=await(await fetch('/api/v1/cases')).json(); if(list.cases.length)return list.cases[0].case_id;
    const b=await(await fetch('/bootstrap')).json(); const r=await fetch('/api/v1/cases',{method:'POST',
      headers:{'Content-Type':'application/json','X-CSRF-Token':b.csrf_token},body:'{"label":"Synthetic M4 fixture"}'});
    if(!r.ok)throw new Error('Synthetic provisioning unavailable'); return(await r.json()).case_id;
  });
  await page.goto(origin+'/?case='+encodeURIComponent(cid)); await page.locator('#case-workspace').waitFor({state:'visible'});
  await page.locator('#cine-chart .main-svg').first().waitFor({state:'visible'});
  assert.equal(await page.locator('#upload').isDisabled(),true); assert.equal(await page.locator('#report').isDisabled(),true);
  pass('owned synthetic case renders supplied image/diameter while unsupported actions stay disabled');
  stage='review interactions'; await page.locator('[data-view="transit"]').click();
  await page.locator('#transit-sample').waitFor({state:'visible'});
  assert((await page.locator('#transit-meta').textContent()).includes('Sample kind'));
  await page.locator('#sample-next').click(); pass('supplied contrast profile sample navigation works');
  await page.locator('[data-view="diameter"]').click(); await page.locator('#play-cine').click();
  await page.waitForFunction(()=>document.querySelector('#frame-readout').textContent.trim()!=='16 / 86');
  await page.locator('#play-cine').click(); await page.locator('#reference-frame').click();
  assert.equal(await page.locator('#frame-readout').textContent(),'16 / 86'); pass('actual supplied cine playback and reference return work');
  await page.screenshot({path:join(evidence,'keycloak-workspace.png')});
  stage='compact layout';
  await page.setViewportSize({width:1280,height:720});
  try {
    await page.waitForFunction(()=>document.documentElement.scrollWidth<=innerWidth+2
      &&document.querySelector('#image-stage').getBoundingClientRect().bottom<=innerHeight+2
      &&document.querySelector('#cine-chart').getBoundingClientRect().bottom<=innerHeight+2
      &&document.querySelector('#sign-out').getBoundingClientRect().right<=innerWidth+2, null, { timeout: 8000 });
  } catch {
    await page.screenshot({path:join(evidence,'keycloak-compact-failure.png')}); throw new Error('Compact layout failed.');
  }
  pass('1280x720 authenticated workstation keeps canvas, chart and sign-out inside viewport');
  await page.setViewportSize({width:1440,height:900});
  stage='cross-tab logout'; const other=await context.newPage(); await other.goto(origin+'/');
  await other.locator('#case-workspace').waitFor({state:'visible'});
  const oldCookie=(await context.cookies(origin)).find(c=>c.name==='session');
  await page.bringToFront();
  await page.locator('#sign-out').click(); await page.locator('#sign-in').waitFor({state:'visible'});
  await other.locator('#sign-in').waitFor({state:'visible'});
  assert.equal(await page.locator('main').textContent(),''); assert.equal(await other.locator('main').textContent(),'');
  pass('confirmed local sign-out clears both actual workstation tabs');
  await page.screenshot({path:join(evidence,'keycloak-signed-out.png')});
  const replay=await browser.newContext(); await replay.addCookies([oldCookie]);
  assert.equal((await replay.request.get(origin+'/api/v1/cases')).status(),401); await replay.close();
  pass('old session cookie cannot retrieve clinical resources');
  await page.goto(origin+'/demo-config'); await page.goBack(); await page.locator('#sign-in').waitFor({state:'visible'});
  assert.equal(await page.locator('#case-workspace').count(),0); pass('history restoration does not expose signed-out case');
  assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0); assert.equal(errors.length,0);
  pass('no browser storage credentials or page runtime errors');
  console.log(`M4 live frontend verification: ${checks} checks passed.`);
} catch {
  console.error('FAIL M4 live frontend verification at '+stage+' (sensitive details suppressed)'); process.exitCode=1;
} finally { await browser?.close(); }
