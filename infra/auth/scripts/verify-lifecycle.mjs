// Real OIDC browser sessions against an explicitly isolated loopback Keycloak deployment.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const gateway = new URL(process.env.M5_GATEWAY_ORIGIN || 'http://127.0.0.1:8443');
const provider = new URL(process.env.M5_KEYCLOAK_ORIGIN || 'http://127.0.0.1:8080');
for (const url of [gateway, provider]) assert.equal(url.hostname, '127.0.0.1');
assert.equal(process.env.M5_ISOLATED_REALM, 'cathlab');
const fixtureFile = process.env.M5_TEST_SETTINGS;
const fixture = fixtureFile ? JSON.parse(readFileSync(fixtureFile, 'utf8')) : null;
const testEnv = fixture ? null : Object.fromEntries(
  readFileSync(new URL('../secrets/keycloak.env', import.meta.url), 'utf8').split(/\r?\n/)
    .filter(line => line && !line.startsWith('#')).map(line => {
      const index = line.indexOf('=');
      return [line.slice(0, index), line.slice(index + 1)];
    }));
const adminPassword = fixture?.keycloak_admin ?? testEnv?.KC_BOOTSTRAP_ADMIN_PASSWORD;
const passwords = {
  'operator.one': fixture?.test_password ?? testEnv?.CATHLAB_OPERATOR1_PASSWORD,
  'operator.two': fixture?.test_password ?? testEnv?.CATHLAB_OPERATOR2_PASSWORD,
};
const realmPath = '/admin/realms/cathlab';

async function eventually(check, timeout = 45000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  assert.fail('Expected lifecycle state was not observed');
}

let step = 'readiness';
let browser, admin, firstUser, adminRole;
let granted = false, disabled = false;
async function changeRole(method) {
  const reply = await admin(`/users/${firstUser.id}/role-mappings/realm`, {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify([adminRole]),
  });
  assert.equal(reply.status, 204);
}
async function setEnabled(enabled) {
  const reply = await admin(`/users/${firstUser.id}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled }),
  });
  assert.equal(reply.status, 204);
}

try {
  await eventually(async () => (await fetch(new URL('/realms/cathlab/.well-known/openid-configuration', provider)).catch(() => null))?.ok);
  const configuration = await fetch(new URL('/demo-config', gateway), { redirect: 'error' });
  assert.ok(configuration.ok);
  const profile = await configuration.json();
  assert.equal(profile.auth_mode, 'oidc');
  assert.equal(profile.synthetic_upstream, true);
  const tokenResponse = await fetch(new URL('/realms/master/protocol/openid-connect/token', provider), {
    method: 'POST', body: new URLSearchParams({ grant_type: 'password', client_id: 'admin-cli',
      username: 'kc-bootstrap-admin', password: adminPassword }),
  });
  assert.ok(tokenResponse.ok);
  const { access_token: access } = await tokenResponse.json();
  admin = (path, options = {}) => fetch(new URL(realmPath + path, provider), {
    redirect: 'error', ...options, headers: { Authorization: 'Bearer ' + access, ...options.headers },
  });
  const users = await admin('/users?username=operator.one&exact=true');
  [firstUser] = await users.json();
  adminRole = await (await admin('/roles/admin')).json();
  const roles = await (await admin(`/users/${firstUser.id}/role-mappings/realm`)).json();
  assert.ok(firstUser?.enabled && roles.some(role => role.name === 'operator') && !roles.some(role => role.name === 'admin'));

  browser = await chromium.launch({ headless: true });
  async function login(name) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(new URL('/auth/login', gateway).href);
    await page.locator('#username').fill(name);
    await page.locator('#password').fill(passwords[name]);
    await page.locator('#kc-login').click();
    // On a fresh realm this reaches the gateway through the actual authorization-code callback.
    await page.waitForURL(url => url.origin === gateway.origin && url.pathname === '/');
    assert.equal((await context.request.get(new URL('/api/v1/me', gateway).href)).status(), 200);
    return { context, page };
  }
  const identity = actor => actor.context.request.get(new URL('/api/v1/me', gateway).href);
  step = 'independent Keycloak sessions';
  const first = await login('operator.one');
  const other = await login('operator.two');
  assert.notEqual((await (await identity(first)).json()).user_id, (await (await identity(other)).json()).user_id);
  console.log('PASS actual Keycloak operator accounts have separate gateway identities');

  step = 'role change and rotation';
  await changeRole('POST'); granted = true;
  await eventually(async () => (await (await identity(first)).json()).roles?.includes('admin'));
  await changeRole('DELETE'); granted = false;
  await eventually(async () => JSON.stringify((await (await identity(first)).json()).roles) === '["operator"]');
  console.log('PASS actual Keycloak role grant and removal propagate across consecutive refreshes');

  step = 'operator case isolation';
  const caseRoute = new URL('/api/v1/cases', gateway).href;
  // Uses the synthetic authorization-aware upstream only.
  const bootstrap = await first.context.request.get(new URL('/bootstrap', gateway).href);
  const created = await first.context.request.post(caseRoute, { data: { label: 'Synthetic M5 lifecycle fixture' },
    headers: { Origin: gateway.origin, 'Content-Type': 'application/json',
      'X-CSRF-Token': (await bootstrap.json()).csrf_token } });
  assert.equal(created.status(), 201);
  const caseId = (await created.json()).case_id;
  const cases = await other.context.request.get(caseRoute);
  assert.equal(cases.status(), 200);
  assert.ok(!(await cases.json()).cases.some(item => item.case_id === caseId));
  assert.equal((await other.context.request.get(caseRoute + '/' + encodeURIComponent(caseId))).status(), 403);
  console.log('PASS authenticated second operator cannot list or open the first operator’s synthetic case');

  step = 'provider logout';
  const duplicate = await login('operator.one');
  assert.equal((await admin(`/users/${firstUser.id}/logout`, { method: 'POST' })).status, 204);
  await eventually(async () => (await identity(first)).status() === 401 && (await identity(duplicate)).status() === 401);
  assert.equal((await identity(other)).status(), 200);
  console.log('PASS actual Keycloak logout revokes both same-user sessions and preserves the other operator');

  step = 'disabled account';
  const disabledActor = await login('operator.one');
  await setEnabled(false); disabled = true;
  await eventually(async () => (await identity(disabledActor)).status() === 401);
  assert.equal((await identity(other)).status(), 200);
  await setEnabled(true); disabled = false;
  console.log('PASS a disabled Keycloak account loses access while another operator remains signed in');
} catch {
  console.error('FAIL local Keycloak lifecycle check at ' + step + ' (request and credential details suppressed)');
  process.exitCode = 1;
} finally {
  try {
    if (granted) await changeRole('DELETE');
    if (disabled) await setEnabled(true);
  } catch {
    console.error('The isolated test account needs manual restoration.');
    process.exitCode = 1;
  }
  await browser?.close();
}
