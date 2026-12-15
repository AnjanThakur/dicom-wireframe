// Genuine browser gateway/Keycloak/synthetic-upstream proof. No interception or traces.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {chromium} from '@playwright/test';
const env=Object.fromEntries(readFileSync(new URL('../secrets/keycloak.env',import.meta.url),'utf8').split(/\r?\n/)
 .filter(x=>x && !x.startsWith('#')).map(x=>[x.slice(0,x.indexOf('=')),x.slice(x.indexOf('=')+1)]));
const origin='http://127.0.0.1:8443';
const docker=process.platform==='win32'?join(process.env.LOCALAPPDATA,'Programs','DockerDesktop','resources','bin','docker.exe'):'docker';
const hash=b=>createHash('sha256').update(b).digest('hex');
let browser,stage='browser sign-in';
const contexts=[];
const sensitive=[];
const started=new Date().toISOString();
async function login(username,password){
 const context=await browser.newContext(); contexts.push(context);
 const page=await context.newPage();
 page.on('request',request=>{const url=new URL(request.url()); if(url.origin===origin && url.pathname==='/auth/callback'){
  for(const name of ['code','state']){const value=url.searchParams.get(name); if(value)sensitive.push(value);}
 }});
 await page.goto(origin+'/auth/login');
 await page.locator('#username').fill(username); await page.locator('#password').fill(password);
 await page.locator('#kc-login').click(); await page.waitForURL(origin+'/',{timeout:20000});
 const identity=await page.evaluate(async()=>(await (await fetch('/api/v1/me')).json()));
 const csrf=await page.evaluate(async()=>(await (await fetch('/bootstrap')).json()).csrf_token);
 sensitive.push(csrf,...(await context.cookies(origin)).filter(c=>c.name==='session').map(c=>c.value));
 return {context,page,identity,csrf};
}
async function api(actor,path,method='GET',body){
 return actor.page.evaluate(async({path,method,body,csrf})=>{
  const r=await fetch(path,{method,headers:method==='GET'?{}:{'Content-Type':'application/json','X-CSRF-Token':csrf},
                 body:body===undefined?undefined:JSON.stringify(body)});
  return {status:r.status,headers:Object.fromEntries(r.headers),bytes:Array.from(new Uint8Array(await r.arrayBuffer()))};
 },{path,method,body,csrf:actor.csrf});
}
function invoke(args,input){
 const result=spawnSync(docker,args,{input,encoding:'utf8'});
 assert.equal(result.status,0); return result.stdout;
}
try {
 browser=await chromium.launch({headless:true});
 const a=await login('operator.one',env.CATHLAB_OPERATOR1_PASSWORD);
 assert.deepEqual(a.identity.roles,['operator']);
 const health=await api(a,'/api/v1/health');
 assert.equal(health.status,200); assert.equal(health.headers['x-cine-environment'],'synthetic');
 assert.equal((await api(a,'/api/v1/reason-codes')).status,200);
 console.log('PASS real Keycloak operator session reaches protected clinical health and reason registry');
 const cookie=(await a.context.cookies(origin)).find(c=>c.name==='session').value;
 const denied=await a.page.evaluate(async()=> (await fetch('/api/v1/cases',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status);
 assert.equal(denied,403);
 const made=await api(a,'/api/v1/cases','POST',{label:'Synthetic gateway verification'}); assert.equal(made.status,201);
 const ca=JSON.parse(Buffer.from(made.bytes).toString());
 console.log('PASS clinical mutation requires CSRF and creates an owner-bound synthetic case');
 stage='byte fidelity';
 const report=await api(a,'/api/v1/cases/'+ca.case_id+'/report'); assert.equal(report.status,200);
 const expected=readFileSync(new URL('../../../apps/auth_gateway/tests/data/report.sha256',import.meta.url),'utf8').trim();
 assert.equal(hash(Buffer.from(report.bytes)),expected);
 assert(report.headers['content-disposition'].includes('synthetic-report.json'));
 const frame=await api(a,'/api/v1/cases/'+ca.case_id+'/series/'+ca.series[0].series_id+'/frames/16');
 const original=readFileSync(new URL('../../../apps/cathlab_demo/cine_package/fixtures/oracle_spline_single/frames/frame_0016.png',import.meta.url));
 assert.equal(frame.status,200); assert.equal(hash(Buffer.from(frame.bytes)),hash(original));
 assert.equal((await a.context.cookies(origin)).find(c=>c.name==='session').value,cookie);
 console.log('PASS browser report and PNG hashes match fixtures; upstream cookie cannot replace session');
 stage='operator and administrator isolation';
 const b=await login('operator.two',env.CATHLAB_OPERATOR2_PASSWORD);
 assert.notEqual(a.identity.user_id,b.identity.user_id);
 const madeB=await api(b,'/api/v1/cases','POST',{label:'Synthetic B'}); assert.equal(madeB.status,201);
 const cb=JSON.parse(Buffer.from(madeB.bytes).toString());
 assert.equal((await api(b,'/api/v1/cases/'+ca.case_id+'/report')).status,403);
 assert.equal((await api(a,'/api/v1/cases/'+cb.case_id+'/series/'+cb.series[0].series_id+'/frames/16')).status,403);
 const admin=await login('admin.demo',env.CATHLAB_ADMIN_PASSWORD); assert.deepEqual(admin.identity.roles,['admin']);
 assert.equal((await api(admin,'/api/v1/cases/'+ca.case_id)).status,403);
 console.log('PASS distinct real operators and administrator cannot cross synthetic case ownership');
 stage='private service trust';
 const script=readFileSync(new URL('./verify-proxy-boundary.py',import.meta.url),'utf8');
 const output=invoke(['exec','-i','cine-auth-gateway','python','-'],script);
 assert(output.includes('PASS private upstream rejects replay'));
 console.log(output.trim());
 assert.equal(invoke(['port','cine-synthetic-clinical']).trim(),'');
 const networks=JSON.parse(invoke(['inspect','--format','{{json .NetworkSettings.Networks}}','cine-synthetic-clinical']));
 const network=Object.keys(networks)[0];
 const peerCode="import httpx; r=httpx.get('http://synthetic-clinical:8090/api/v1/health',trust_env=False); assert r.status_code==503; print('PASS another container on the private network cannot bypass assertion validation')";
 console.log(invoke(['run','--rm','--read-only','--cap-drop=ALL','--security-opt=no-new-privileges:true','--memory=128m','--cpus=1','--network',network,'cine-auth-gateway-test:m3','python','-c',peerCode]).trim());
 console.log('PASS synthetic upstream has no published host port');
 stage='local logout';
 for(const actor of [a,b,admin]){
  assert.equal((await api(actor,'/auth/logout','POST',{})).status,200);
  assert.equal((await api(actor,'/api/v1/health')).status,401);
 }
 console.log('PASS all three gateway logouts revoke clinical API access');
 stage='live clinical log redaction';
 const logs=spawnSync(docker,['logs','--since',started,'cine-auth-gateway'],{encoding:'utf8'});
 assert.equal(logs.status,0); const text=logs.stdout+logs.stderr;
 for(const value of [...Object.values(env),...sensitive,'Synthetic gateway verification','Synthetic B']){if(value)assert(!text.includes(value));}
 assert(!text.includes('HTTP Request:') && !text.includes('http://synthetic-clinical') && !text.includes('x-cine-assertion'));
 console.log('PASS live clinical gateway logs exclude secrets, callback parameters, identity assertions and payloads');
 console.log('M3 browser and private-network verification passed.');
} catch {
 console.error('FAIL M3 verification at '+stage+' (sensitive details suppressed)'); process.exitCode=1;
} finally {await browser?.close();}
