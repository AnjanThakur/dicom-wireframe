// Actual browser flow through M2, with live M1 Keycloak. No interception.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync,spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {chromium} from '@playwright/test';
const env=Object.fromEntries(readFileSync(new URL('../secrets/keycloak.env',import.meta.url),'utf8')
 .split(/\r?\n/).filter(x=>x && !x.startsWith('#')).map(x=>[x.slice(0,x.indexOf('=')),x.slice(x.indexOf('=')+1)]));
const origin='http://127.0.0.1:8443';
let browser;
let stage="gateway readiness";
const sensitive=[];
const started=new Date().toISOString();
const docker=process.platform==='win32'?join(process.env.LOCALAPPDATA,'Programs','DockerDesktop','resources','bin','docker.exe'):'docker';
try {
 let ready=false;
 for(let i=0;i<100;i++){try{if((await fetch(origin+'/')).ok){ready=true;break;}}catch{} await new Promise(r=>setTimeout(r,100));}
 assert(ready); stage='Keycloak sign-in and callback';
 browser=await chromium.launch({headless:true});
 const context=await browser.newContext();
 const page=await context.newPage();
 page.on('request',request=>{const url=new URL(request.url()); if(url.origin===origin && url.pathname==='/auth/callback'){
  for(const name of ['code','state']){const value=url.searchParams.get(name);if(value)sensitive.push(value);}
 }});
 await page.goto(origin+'/auth/login');
 await page.locator('#username').fill('operator.one');
 await page.locator('#password').fill(env.CATHLAB_OPERATOR1_PASSWORD);
 await page.locator('#kc-login').click();
 await page.waitForURL(origin+'/',{timeout:20000});
 console.log('PASS actual Keycloak authorization code + PKCE callback through gateway');
 const cookies=await context.cookies(origin);
 const session=cookies.find(c=>c.name==='session');
 assert(session?.secure && session.httpOnly && session.path==='/' && session.sameSite==='Lax');
 assert(!cookies.some(c=>c.name==='login_binding'));
 assert(!(await page.evaluate(()=>document.cookie)).includes('session='));
 console.log('PASS contract session cookie attributes and HttpOnly isolation');
 stage='gateway identity';
 const me=await page.evaluate(async()=>{const r=await fetch('/api/v1/me');return {status:r.status,body:await r.json()};});
 assert.equal(me.status,200); assert.deepEqual(Object.keys(me.body).sort(),['display_name','roles','user_id']);
 assert.deepEqual(me.body.roles,['operator']); assert(me.body.user_id.startsWith('oidc:'));
 console.log('PASS gateway-owned exact /me schema and approved operator role');
 stage='bootstrap';
 const csrf=await page.evaluate(async()=>(await (await fetch('/bootstrap')).json()).csrf_token);
 stage='gateway restart';
 if(process.argv.includes('--restart')) {
  execFileSync(docker,['restart','cine-auth-gateway'],{stdio:['ignore','pipe','pipe']});
  let ready=false;
  for(let i=0;i<100;i++){try{const r=await fetch(origin+'/');if(r.ok){ready=true;break;}}catch{} await new Promise(r=>setTimeout(r,100));}
  assert(ready); await page.goto(origin+'/');
  const persisted=await page.evaluate(async()=>{const r=await fetch('/api/v1/me');return {status:r.status,body:await r.json()};});
  assert.equal(persisted.status,200); assert.deepEqual(persisted.body,me.body);
  console.log('PASS application session survived actual gateway container/process restart');
 }
 stage='browser logout';
 const denied=await page.evaluate(async()=> (await fetch('/auth/logout',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).status);
 assert.equal(denied,403);
 console.log('PASS browser logout without CSRF denied');
 const logout=await page.evaluate(async csrf=>(await fetch('/auth/logout',{method:'POST',headers:{'content-type':'application/json','X-CSRF-Token':csrf},body:'{}'})).status,csrf);
 assert.equal(logout,200);
 assert(!(await context.cookies(origin)).some(c=>c.name==='session'));
 assert.equal(await page.evaluate(async()=>(await fetch('/api/v1/me')).status),401);
 console.log('PASS CSRF-protected POST logout and subsequent /me 401');
 const replay=await browser.newContext();
 await replay.addCookies([session]);
 const replayPage=await replay.newPage(); await replayPage.goto(origin+'/');
 assert.equal(await replayPage.evaluate(async()=>(await fetch('/api/v1/me')).status),401);
 console.log('PASS revoked cookie replay denied after gateway logout');
 assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
 console.log('PASS no browser local/session storage credentials');
 stage='provider SSO logout';
 await page.goto(origin+'/auth/login');
 await page.locator('#username').waitFor({state:'visible',timeout:15000});
 console.log('PASS provider SSO ended; subsequent sign-in requires credentials');
 stage='live gateway log redaction';
 const logs=spawnSync(docker,['logs','--since',started,'cine-auth-gateway'],{encoding:'utf8'});
 assert.equal(logs.status,0);
 const output=logs.stdout+logs.stderr;
 for(const value of [...Object.values(env),session.value,csrf,...sensitive]){if(value)assert(!output.includes(value));}
 assert(!output.includes('HTTP Request:'));
 console.log('PASS live gateway logs exclude callback codes/state, credentials, session and CSRF values');
 console.log('Gateway browser verification passed.');
} catch {
 // Playwright errors can include complete callback URLs; deliberately suppress.
 console.error('FAIL gateway browser verification at '+stage+' (sensitive diagnostic details suppressed)');
 process.exitCode=1;
} finally {await browser?.close();}
