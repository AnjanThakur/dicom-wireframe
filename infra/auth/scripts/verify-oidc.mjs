#!/usr/bin/env node
// Local M1 acceptance probe for the Keycloak development IdP.
//
// This script is not a gateway and is not product authentication code. It uses
// a real Chromium browser to complete an Authorization Code + PKCE S256 flow,
// validates the returned tokens against the realm JWKS, proves that the SSO
// session persists, proves that logout invalidates it, and exercises the
// realm's brute-force lockout/reset path. It never prints credentials, codes or
// tokens.

import { chromium } from '@playwright/test';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.resolve(__dirname, '..', 'secrets', 'keycloak.env');
const ISSUER = 'http://127.0.0.1:8080/realms/cathlab';
const CLIENT_ID = 'cathlab-gateway';
const REDIRECT_URI = 'http://127.0.0.1:8443/auth/callback';
const POST_LOGOUT_URI = 'http://127.0.0.1:8443/';
const USERNAME = 'operator.one';
const ADMIN_BASE = 'http://127.0.0.1:8080/admin/realms/cathlab';

function fail(message) {
  throw new Error(message);
}

function assert(condition, message) {
  if (!condition) fail(message);
}

function loadEnv(file) {
  const values = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match) values[match[1]] = match[2];
  }
  return values;
}

function base64url(bytes) {
  return Buffer.from(bytes).toString('base64url');
}

function randomValue() {
  return base64url(crypto.randomBytes(32));
}

function pkcePair() {
  const verifier = base64url(crypto.randomBytes(48));
  const challenge = base64url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

function decodeJwt(token) {
  const parts = token.split('.');
  assert(parts.length === 3, 'token is not a compact JWT');
  return {
    header: JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')),
    payload: JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')),
    signed: `${parts[0]}.${parts[1]}`,
    signature: parts[2],
  };
}

function realmRoles(payload) {
  return payload.realm_access?.roles ?? [];
}

async function fetchJson(url, options) {
  const response = await fetch(url, options);
  const body = await response.json().catch(() => ({}));
  return { response, body };
}

async function verifyJwt(token, jwks, { nonce, requireAudience = true } = {}) {
  const decoded = decodeJwt(token);
  assert(decoded.header.alg === 'RS256', 'unexpected token signing algorithm');
  const jwk = jwks.keys.find((key) => key.kid === decoded.header.kid);
  assert(jwk, 'token signing key not found in realm JWKS');
  const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const signatureValid = crypto.verify(
    'RSA-SHA256',
    Buffer.from(decoded.signed),
    publicKey,
    Buffer.from(decoded.signature, 'base64url'),
  );
  assert(signatureValid, 'token signature verification failed');
  assert(decoded.payload.iss === ISSUER, 'token issuer does not match discovery issuer');
  assert(decoded.payload.exp > Math.floor(Date.now() / 1000), 'token is expired');
  if (requireAudience) {
    const audiences = Array.isArray(decoded.payload.aud)
      ? decoded.payload.aud
      : [decoded.payload.aud];
    assert(audiences.includes(CLIENT_ID), 'token audience does not include the gateway client');
  }
  if (nonce) assert(decoded.payload.nonce === nonce, 'ID token nonce mismatch');
  return decoded.payload;
}

async function waitForCallbackRequest(startIndex, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (callbackRequests.length > startIndex) return callbackRequests[startIndex];
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  fail('callback was not received by the local capture listener');
}

async function navigateToAuthorization(page, { prompt, state, nonce, verifier, challenge }) {
  const url = new URL(discovery.authorization_endpoint);
  url.searchParams.set('client_id', CLIENT_ID);
  url.searchParams.set('redirect_uri', REDIRECT_URI);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid profile email');
  url.searchParams.set('state', state);
  url.searchParams.set('nonce', nonce);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  if (prompt) url.searchParams.set('prompt', prompt);
  await page.goto(url.toString(), { waitUntil: 'domcontentloaded' });
}

async function exchangeCode(code, verifier) {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: CLIENT_ID,
    client_secret: env.CATHLAB_GATEWAY_CLIENT_SECRET,
    code,
    redirect_uri: REDIRECT_URI,
    code_verifier: verifier,
  });
  const { response, body: payload } = await fetchJson(discovery.token_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!response.ok) {
    fail(`token exchange failed with HTTP ${response.status}${payload.error ? ` (${payload.error})` : ''}`);
  }
  assert(payload.id_token && payload.access_token, 'token response is missing required tokens');
  return payload;
}

async function introspect(token) {
  const body = new URLSearchParams({
    token,
    client_id: CLIENT_ID,
    client_secret: env.CATHLAB_GATEWAY_CLIENT_SECRET,
  });
  const { response, body: payload } = await fetchJson(discovery.introspection_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  assert(response.ok, `introspection failed with HTTP ${response.status}`);
  return payload;
}

async function getAdminToken() {
  const body = new URLSearchParams({
    client_id: 'admin-cli',
    username: 'kc-bootstrap-admin',
    password: env.KC_BOOTSTRAP_ADMIN_PASSWORD,
    grant_type: 'password',
  });
  const { response, body: payload } = await fetchJson(
    'http://127.0.0.1:8080/realms/master/protocol/openid-connect/token',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    },
  );
  assert(response.ok && payload.access_token, 'could not obtain local admin token');
  return payload.access_token;
}

async function clearBruteForce(adminToken) {
  const response = await fetch(`${ADMIN_BASE}/attack-detection/brute-force/users`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert(
    response.ok || response.status === 204,
    `could not clear brute-force state (HTTP ${response.status})`,
  );
}

async function adminJson(adminToken, path) {
  const response = await fetch(`${ADMIN_BASE}${path}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  const body = await response.json().catch(() => ({}));
  assert(response.ok, `admin request failed: ${path || '/'} (HTTP ${response.status})`);
  return body;
}

async function verifyRealmConfiguration(adminToken) {
  const realm = await adminJson(adminToken, '');
  assert(realm.realm === 'cathlab' && realm.enabled === true, 'realm is not enabled');
  assert(realm.registrationAllowed === false, 'registration is not disabled');
  assert(
    realm.bruteForceProtected === true && realm.failureFactor === 5,
    'brute-force policy is not enabled with the expected threshold',
  );
  assert(
    realm.passwordPolicy.includes('length(14)') &&
      realm.passwordPolicy.includes('notUsername') &&
      realm.passwordPolicy.includes('passwordHistory(5)'),
    'password policy is missing an expected rule',
  );
  assert(
    realm.otpPolicyType === 'totp' &&
      realm.otpPolicyDigits === 6 &&
      realm.otpPolicyPeriod === 30,
    'TOTP policy is not configured',
  );
  assert(realm.accessTokenLifespan <= 300, 'access token lifespan exceeds 5 minutes');
  assert(realm.ssoSessionIdleTimeout <= 1800, 'SSO idle timeout exceeds 30 minutes');
  assert(realm.revokeRefreshToken === true, 'refresh-token revocation is not enabled');

  const roles = await adminJson(adminToken, '/roles');
  const roleNames = new Set(roles.map((role) => role.name));
  assert(roleNames.has('operator') && roleNames.has('admin'), 'expected realm roles are missing');

  const expectedUsers = new Map([
    ['operator.one', 'operator'],
    ['operator.two', 'operator'],
    ['admin.demo', 'admin'],
  ]);
  const users = await adminJson(adminToken, '/users?max=100');
  assert(users.length === expectedUsers.size, 'unexpected synthetic user count');
  for (const user of users) {
    const expectedRole = expectedUsers.get(user.username);
    assert(expectedRole, `unexpected synthetic user: ${user.username}`);
    assert(user.enabled === true, `synthetic user is disabled: ${user.username}`);
    const mappings = await adminJson(adminToken, `/users/${user.id}/role-mappings/realm`);
    const mappedRoles = mappings.map((mapping) => mapping.name);
    assert(mappedRoles.includes(expectedRole), `synthetic user lacks ${expectedRole}`);
    assert(
      mappedRoles.filter((name) => name === 'operator' || name === 'admin').length === 1,
      `synthetic user has an unexpected role set: ${user.username}`,
    );
  }

  const clients = await adminJson(adminToken, '/clients?clientId=cathlab-gateway');
  assert(clients.length === 1, 'gateway client is missing or duplicated');
  const client = clients[0];
  assert(client.publicClient === false && Boolean(client.secret), 'gateway client is not confidential');
  assert(client.standardFlowEnabled === true, 'authorization-code flow is disabled');
  assert(client.implicitFlowEnabled === false, 'implicit flow is enabled');
  assert(client.directAccessGrantsEnabled === false, 'direct password grant is enabled');
  assert(client.serviceAccountsEnabled === false, 'service-account flow is enabled');
  assert(
    JSON.stringify(client.redirectUris) === JSON.stringify([REDIRECT_URI]),
    'gateway redirect URI is not exact',
  );
  assert(
    client.attributes['pkce.code.challenge.method'] === 'S256',
    'gateway client does not require PKCE S256',
  );
  assert(
    client.attributes['post.logout.redirect.uris'] === POST_LOGOUT_URI,
    'gateway post-logout URI is not exact',
  );
  assert(
    (client.protocolMappers ?? []).some(
      (mapper) =>
        mapper.name === 'cathlab-gateway-audience' &&
        mapper.config['included.custom.audience'] === CLIENT_ID &&
        mapper.config['introspection.token.claim'] === 'true',
    ),
    'gateway audience mapper is missing',
  );

  const flowExecutions = await adminJson(
    adminToken,
    '/authentication/flows/browser/executions',
  );
  const conditional2fa = flowExecutions.find(
    (execution) =>
      execution.displayName === 'Browser - Conditional 2FA' &&
      execution.requirement === 'CONDITIONAL',
  );
  const otpForm = flowExecutions.find((execution) => execution.providerId === 'auth-otp-form');
  const userConfiguredCondition = flowExecutions.find(
    (execution) => execution.providerId === 'conditional-user-configured',
  );
  assert(conditional2fa, 'conditional 2FA flow is not configured');
  assert(otpForm && otpForm.requirement === 'ALTERNATIVE', 'OTP form is not available');
  assert(userConfiguredCondition, 'conditional-user-configured execution is missing');
  console.log(
    'PASS realm, users, roles, client, PKCE and conditional-TOTP configuration',
  );
}

async function assertAuthorizationError(params, expectedErrors, label) {
  const url = new URL(discovery.authorization_endpoint);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetch(url, { redirect: 'manual' });
  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get('location');
    assert(location, `${label}: redirect response has no location`);
    const redirect = new URL(location);
    const fragment = new URLSearchParams(redirect.hash.replace(/^#/, ''));
    const error = redirect.searchParams.get('error') ?? fragment.get('error');
    assert(
      expectedErrors.includes(error),
      `${label}: unexpected error ${error ?? 'none'}`,
    );
    assert(
      !redirect.searchParams.has('code') &&
        !fragment.has('code') &&
        !fragment.has('access_token'),
      `${label}: unexpectedly returned a code or token`,
    );
  } else {
    const text = await response.text();
    assert(response.status === 400, `${label}: expected HTTP 400, got ${response.status}`);
    assert(
      expectedErrors.some((error) => text.includes(error)) ||
        /Invalid parameter|Missing parameter/i.test(text),
      `${label}: unexpected error page`,
    );
  }
  console.log(`PASS ${label}`);
}

async function assertWrongClientSecretRejected(token) {
  const body = new URLSearchParams({
    token,
    client_id: CLIENT_ID,
    client_secret: 'wrong-local-probe-secret',
  });
  const { response, body: payload } = await fetchJson(discovery.introspection_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  assert(response.status === 401 || response.status === 403, 'invalid client secret was accepted');
  assert(payload.active !== true, 'invalid client secret returned an active token');
  console.log('PASS introspection rejects an invalid client secret');
}

async function assertPasswordGrantDisabled() {
  const body = new URLSearchParams({
    grant_type: 'password',
    client_id: CLIENT_ID,
    client_secret: env.CATHLAB_GATEWAY_CLIENT_SECRET,
    username: USERNAME,
    password: env.CATHLAB_OPERATOR1_PASSWORD,
    scope: 'openid',
  });
  const { response, body: payload } = await fetchJson(discovery.token_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  assert(response.status === 400 || response.status === 401, 'password grant was not rejected');
  assert(payload.error && !payload.access_token, 'password grant returned a token');
  console.log(`PASS direct password grant is rejected (${payload.error})`);
}

async function waitForInactive(token) {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const result = await introspect(token);
    if (result.active === false) return result;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  fail('token remained active after logout');
}

async function failedLogin(page, username, password) {
  const { verifier, challenge } = pkcePair();
  const state = randomValue();
  const nonce = randomValue();
  await navigateToAuthorization(page, {
    state,
    nonce,
    verifier,
    challenge,
  });
  await page.locator('#username').waitFor({ state: 'visible', timeout: 15000 });
  await page.fill('#username', username);
  await page.fill('#password', password);
  await page.click('#kc-login');
  await page.waitForFunction(
    () => {
      const text = document.body?.innerText ?? '';
      return (
        /Invalid username or password|temporarily disabled|Account is disabled/i.test(text) ||
        location.href.startsWith('http://127.0.0.1:8443/')
      );
    },
    null,
    { timeout: 15000 },
  );
  assert(
    page.url().startsWith('http://127.0.0.1:8080/'),
    'unexpected redirect after failed sign-in',
  );
  const text = await page.locator('body').innerText();
  assert(
    /Invalid username or password|temporarily disabled|Account is disabled/i.test(text),
    'expected a failed-sign-in message',
  );
}

const env = loadEnv(envPath);
for (const required of [
  'CATHLAB_OPERATOR1_PASSWORD',
  'CATHLAB_OPERATOR2_PASSWORD',
  'CATHLAB_GATEWAY_CLIENT_SECRET',
  'KC_BOOTSTRAP_ADMIN_PASSWORD',
]) {
  assert(env[required], `missing required local secret: ${required}`);
}

const { response: discoveryResponse, body: discovery } = await fetchJson(
  `${ISSUER}/.well-known/openid-configuration`,
);
assert(discoveryResponse.ok, 'OIDC discovery failed');
assert(discovery.issuer === ISSUER, 'discovery issuer mismatch');
for (const endpoint of [
  'authorization_endpoint',
  'token_endpoint',
  'jwks_uri',
  'introspection_endpoint',
  'end_session_endpoint',
]) {
  assert(discovery[endpoint], `discovery is missing ${endpoint}`);
}
assert(
  discovery.code_challenge_methods_supported?.includes('S256'),
  'discovery does not advertise PKCE S256',
);
console.log('PASS OIDC discovery issuer and endpoints');

const jwks = await (await fetch(discovery.jwks_uri)).json();
assert(Array.isArray(jwks.keys) && jwks.keys.length > 0, 'realm JWKS is empty');
console.log('PASS realm JWKS available');

const callbackRequests = [];
const callbackServer = http.createServer((request, response) => {
  callbackRequests.push(new URL(request.url, 'http://127.0.0.1:8443'));
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  response.end('<!doctype html><title>local callback capture</title>captured');
});
await new Promise((resolve, reject) => {
  callbackServer.once('error', reject);
  callbackServer.listen(8443, '127.0.0.1', resolve);
});

const browser = await chromium.launch({ headless: true });
let adminToken = null;
let completed = false;

try {
  adminToken = await getAdminToken();
  await clearBruteForce(adminToken);
  await verifyRealmConfiguration(adminToken);
  await assertPasswordGrantDisabled();
  await assertAuthorizationError(
    {
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      response_type: 'token',
      scope: 'openid',
      state: randomValue(),
      nonce: randomValue(),
    },
    ['unsupported_response_type', 'unauthorized_client'],
    'implicit flow is rejected',
  );
  await assertAuthorizationError(
    {
      client_id: CLIENT_ID,
      redirect_uri: 'http://127.0.0.1:8443/auth/callback-other',
      response_type: 'code',
      scope: 'openid',
      state: randomValue(),
      nonce: randomValue(),
      code_challenge: pkcePair().challenge,
      code_challenge_method: 'S256',
    },
    ['invalid_request'],
    'unregistered redirect URI is rejected',
  );
  await assertAuthorizationError(
    {
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      response_type: 'code',
      scope: 'openid',
      state: randomValue(),
      nonce: randomValue(),
    },
    ['invalid_request', 'unauthorized_client'],
    'authorization request without PKCE is rejected',
  );

  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(15000);

  const state = randomValue();
  const nonce = randomValue();
  const firstPkce = pkcePair();
  const firstCallbackStart = callbackRequests.length;

  await navigateToAuthorization(page, {
    state,
    nonce,
    verifier: firstPkce.verifier,
    challenge: firstPkce.challenge,
  });
  await page.locator('#username').waitFor({ state: 'visible' });
  assert(
    (await page.locator('a[href*="registration"], #kc-registration').count()) === 0,
    'registration control is present despite registration being disabled',
  );
  console.log('PASS registration is disabled on the sign-in page');

  await page.fill('#username', USERNAME);
  await page.fill('#password', env.CATHLAB_OPERATOR1_PASSWORD);
  await page.click('#kc-login');

  const callback = await waitForCallbackRequest(firstCallbackStart);
  assert(callback.searchParams.get('state') === state, 'authorization state mismatch');
  const code = callback.searchParams.get('code');
  assert(code, `authorization failed: ${callback.searchParams.get('error') ?? 'missing code'}`);
  console.log('PASS authorization code returned with matching state');

  const tokens = await exchangeCode(code, firstPkce.verifier);
  const idPayload = await verifyJwt(tokens.id_token, jwks, { nonce });
  const accessPayload = await verifyJwt(tokens.access_token, jwks, { requireAudience: false });

  assert(idPayload.preferred_username === USERNAME, 'ID token username mismatch');
  assert(idPayload.email === 'operator.one@example.invalid', 'ID token email mismatch');
  assert(realmRoles(accessPayload).includes('operator'), 'access token lacks operator role');
  assert(
    realmRoles(idPayload).length === 0 || realmRoles(idPayload).includes('operator'),
    'ID token contains an unexpected role set',
  );
  console.log('PASS token signatures, issuer, audience, nonce and operator role');

  const active = await introspect(tokens.access_token);
  assert(active.active === true, 'access token is not active after sign-in');
  assert(
    (Array.isArray(active.aud) ? active.aud : [active.aud]).includes(CLIENT_ID),
    'introspection response lacks the gateway audience',
  );
  assert(active.username === USERNAME, 'introspection username mismatch');
  assert(
    (active.realm_access?.roles ?? []).includes('operator'),
    'introspection response lacks operator role',
  );
  console.log('PASS access token introspection and role claims');
  await assertWrongClientSecretRejected(tokens.access_token);

  const secondContextPage = await context.newPage();
  const secondState = randomValue();
  const secondNonce = randomValue();
  const secondPkce = pkcePair();
  const secondCallbackStart = callbackRequests.length;
  await navigateToAuthorization(secondContextPage, {
    prompt: 'none',
    state: secondState,
    nonce: secondNonce,
    verifier: secondPkce.verifier,
    challenge: secondPkce.challenge,
  });
  const secondCallback = await waitForCallbackRequest(secondCallbackStart);
  assert(secondCallback.searchParams.get('state') === secondState, 'second state mismatch');
  const secondCode = secondCallback.searchParams.get('code');
  assert(
    secondCode,
    `prompt=none did not reuse the SSO session: ${secondCallback.searchParams.get('error') ?? 'missing code'}`,
  );
  const secondTokens = await exchangeCode(secondCode, secondPkce.verifier);
  const secondIdPayload = await verifyJwt(secondTokens.id_token, jwks, { nonce: secondNonce });
  assert(secondIdPayload.preferred_username === USERNAME, 'second ID token username mismatch');
  console.log('PASS SSO session persists across an independent authorization request');

  const logoutPage = await context.newPage();
  const logoutCallbackStart = callbackRequests.length;
  const logoutUrl = new URL(discovery.end_session_endpoint);
  logoutUrl.searchParams.set('id_token_hint', secondTokens.id_token);
  logoutUrl.searchParams.set('post_logout_redirect_uri', POST_LOGOUT_URI);
  await logoutPage.goto(logoutUrl.toString(), { waitUntil: 'domcontentloaded' });
  let logoutCallback;
  try {
    logoutCallback = await waitForCallbackRequest(logoutCallbackStart);
  } catch {
    const confirm = logoutPage.locator('#kc-logout, input[name="logout"]');
    if ((await confirm.count()) > 0) {
      await confirm.first().click();
      logoutCallback = await waitForCallbackRequest(logoutCallbackStart);
    } else {
      throw new Error('logout did not return to the registered post-logout URI');
    }
  }
  assert(
    logoutCallback.origin + logoutCallback.pathname === POST_LOGOUT_URI,
    'logout returned to an unexpected URI',
  );
  console.log('PASS logout returned to the registered post-logout URI');

  await waitForInactive(secondTokens.access_token);
  console.log('PASS logout invalidated the server-side session');

  const afterLogoutPage = await context.newPage();
  const afterLogoutState = randomValue();
  const afterLogoutNonce = randomValue();
  const afterLogoutPkce = pkcePair();
  const afterLogoutCallbackStart = callbackRequests.length;
  await navigateToAuthorization(afterLogoutPage, {
    prompt: 'none',
    state: afterLogoutState,
    nonce: afterLogoutNonce,
    verifier: afterLogoutPkce.verifier,
    challenge: afterLogoutPkce.challenge,
  });
  const afterLogoutCallback = await waitForCallbackRequest(afterLogoutCallbackStart);
  assert(
    afterLogoutCallback.searchParams.get('state') === afterLogoutState,
    'post-logout state mismatch',
  );
  assert(
    !afterLogoutCallback.searchParams.get('code'),
    'post-logout prompt=none unexpectedly returned a code',
  );
  const afterLogoutError = afterLogoutCallback.searchParams.get('error');
  assert(
    ['login_required', 'interaction_required'].includes(afterLogoutError),
    `unexpected post-logout error: ${afterLogoutError ?? 'none'}`,
  );
  console.log('PASS post-logout prompt=none requires a new sign-in');

  await context.close();

  const bruteForceContext = await browser.newContext();
  const bruteForcePage = await bruteForceContext.newPage();
  bruteForcePage.setDefaultTimeout(15000);
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    await failedLogin(bruteForcePage, 'operator.two', `wrong-password-probe-${attempt}`);
  }
  await failedLogin(bruteForcePage, 'operator.two', env.CATHLAB_OPERATOR2_PASSWORD);
  console.log('PASS brute-force protection locked operator.two after repeated failures');
  await bruteForceContext.close();

  await clearBruteForce(adminToken);
  const recoveryContext = await browser.newContext();
  const recoveryPage = await recoveryContext.newPage();
  recoveryPage.setDefaultTimeout(15000);
  const recoveryState = randomValue();
  const recoveryNonce = randomValue();
  const recoveryPkce = pkcePair();
  const recoveryCallbackStart = callbackRequests.length;
  await navigateToAuthorization(recoveryPage, {
    state: recoveryState,
    nonce: recoveryNonce,
    verifier: recoveryPkce.verifier,
    challenge: recoveryPkce.challenge,
  });
  await recoveryPage.locator('#username').waitFor({ state: 'visible' });
  await recoveryPage.fill('#username', 'operator.two');
  await recoveryPage.fill('#password', env.CATHLAB_OPERATOR2_PASSWORD);
  await recoveryPage.click('#kc-login');
  const recoveryCallback = await waitForCallbackRequest(recoveryCallbackStart);
  assert(
    recoveryCallback.searchParams.get('state') === recoveryState &&
      recoveryCallback.searchParams.get('code'),
    'operator.two did not recover after the brute-force reset',
  );
  console.log('PASS brute-force reset restored synthetic operator sign-in');
  await recoveryContext.close();

  completed = true;
  console.log('OIDC verification passed.');
} finally {
  if (adminToken) {
    try {
      await clearBruteForce(adminToken);
    } catch {
      // Best-effort cleanup; do not hide the original failure.
    }
  }
  await browser.close();
  await new Promise((resolve) => callbackServer.close(resolve));
  if (!completed) {
    console.error('OIDC verification failed.');
  }
}
