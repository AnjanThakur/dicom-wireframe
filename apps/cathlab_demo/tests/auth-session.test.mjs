import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthentication } from '../web/auth-session.mjs';
import { createApiClient, json } from '../web/api-client.mjs';
import { createSession, StaleOperation } from '../web/session.mjs';
import { decodeFrame } from '../web/frame-cache.mjs';
const config = { auth_mode: 'oidc' }, csrf = 'a'.repeat(43);
const user = { user_id: 'operator-A', display_name: 'Synthetic operator', roles: ['operator'] };
const ok = value => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
function harness(overrides = {}) {
  const calls = [], ended = [], notices = [], messages = [];
  const channel = { postMessage: message => messages.push(message), close() {} };
  const auth = createAuthentication({ channel, onEnd: () => ended.push(true), onNotice: value => notices.push(value),
    fetcher: async path => { calls.push(path); return ok(path.endsWith('/me') ? user : { auth_mode: 'oidc', sign_in_url: '/auth/login', csrf_token: csrf }); }, ...overrides });
  const state = { epoch: 0, case: null, series: null }, session = createSession(state);
  return { auth, state, session, calls, ended, notices, messages, channel };
}
test('bootstrap validates identity first and keeps token out of public identity', async () => {
  let identity; const h = harness({ onIdentity: value => identity = value });
  assert(await h.auth.start(config)); assert.deepEqual(h.calls, ['/api/v1/me', '/bootstrap']);
  assert.deepEqual(identity, user); assert(!JSON.stringify(identity).includes(csrf));
});
test('protected requests cannot start during bootstrap', async () => {
  const h = harness(); const startup = h.auth.start(config);
  assert.throws(() => h.auth.prepare('/api/v1/cases', 'GET', new Headers()), StaleOperation);
  await startup;
});
for (const kind of ['JSON', 'empty', 'multipart']) test(`central CSRF covers ${kind} without replay`, async () => {
  const h = harness(); await h.auth.start(config); let count = 0;
  const client = createApiClient(h.session, () => {}, async (_, options) => {
    count++; assert.equal(options.headers.get('X-CSRF-Token'), csrf);
    assert.equal(options.credentials, 'same-origin'); assert.equal(options.redirect, 'error');
    if (kind === 'multipart') assert.equal(options.headers.get('Content-Type'), null);
    return ok({ accepted: true });
  }, h.auth);
  const form = new FormData(); form.append('file', new Blob(['synthetic']), 'synthetic.dcm');
  await client('/cases', kind === 'JSON' ? json({ label: 'Synthetic' }) : { method: 'POST', ...(kind === 'multipart' ? { body: form, headers: { 'Content-Type': 'application/json' } } : {}) });
  assert.equal(count, 1);
});
test('CSRF cannot be sent to external or unsupported endpoints', async () => {
  const h = harness(); await h.auth.start(config); let count = 0;
  const client = createApiClient(h.session, () => {}, () => { count++; }, h.auth);
  await assert.rejects(client('https://outside.invalid', json({}), ''));
  await assert.rejects(client('//outside.invalid', json({}), ''));
  await assert.rejects(client('/unknown', json({}), ''));
  assert.equal(count, 0);
});

test('patient extension mutations receive CSRF only on the exact same-origin allowlist', async () => {
  const h = harness(); await h.auth.start(config);
  for (const path of ['/practice/archive/patients', '/practice/archive/patients/patient-' + 'a'.repeat(32), '/practice/archive/patients/patient-' + 'a'.repeat(32) + '/studies']) {
    const headers = new Headers(); h.auth.prepare(path, 'POST', headers);
    assert.equal(headers.get('X-CSRF-Token'), csrf);
  }
  for (const path of ['/practice/archive/patients/other', '/practice/archive/patients/../cases', 'https://outside.invalid/practice/archive/patients'])
    assert.throws(() => h.auth.prepare(path, 'POST', new Headers()));
});
test('image 401 invalidates current authentication even after case navigation', async () => {
  const h = harness(); await h.auth.start(config); let finish;
  const client = createApiClient(h.session, () => h.auth.unauthorized(), () => new Promise(resolve => finish = resolve), h.auth);
  const pending = client('/cases/A/series/s/frames/0', {}, '/api/v1', 'image');
  h.state.epoch++; h.session.invalidate(); finish(new Response('{}', { status: 401 }));
  await assert.rejects(pending, StaleOperation); assert.equal(h.auth.ready, false); assert.equal(h.ended.length, 1);
});
test('a read denied during sign-out clears the workspace with the sign-out message', async () => {
  let status, finish;
  const h = harness({ onGate: (_state, message) => { status = message; } });
  await h.auth.start(config);
  h.auth.setRequest(() => new Promise((_, reject) => { finish = reject; }));
  const signingOut = h.auth.logout();
  h.auth.unauthorized({ payload: { message: 'Your session has expired.' } });
  finish(new StaleOperation());
  await signingOut;
  assert.equal(h.auth.ready, false);
  assert.equal(h.ended.length, 1);
  assert.match(status, /Signed out of this workstation/);
});
test('prior authentication delayed response is rejected', async () => {
  const h = harness(); await h.auth.start(config); let finish;
  const client = createApiClient(h.session, () => {}, () => new Promise(resolve => finish = resolve), h.auth);
  const pending = client('/cases'); h.auth.unauthorized(); finish(ok({ cases: ['obsolete'] }));
  await assert.rejects(pending, StaleOperation);
});
test('only deliberate activity renews, throttled without background timer', async () => {
  let time = 0; const h = harness({ now: () => time }); await h.auth.start(config); let count = 0;
  h.auth.setRequest(async path => { assert.equal(path, '/auth/activity'); count++; });
  await h.auth.activity({ type: 'pointermove', isTrusted: true });
  await h.auth.activity({ type: 'pointerdown', isTrusted: false });
  await h.auth.activity({ type: 'pointerdown', isTrusted: true });
  await h.auth.activity({ type: 'keydown', isTrusted: true }); assert.equal(count, 1);
  time = 60000; await h.auth.activity({ type: 'wheel', isTrusted: true }); assert.equal(count, 2);
});
test('unconfirmed logout preserves local session, confirmed revocation clears and broadcasts only event', async () => {
  const h = harness(); await h.auth.start(config);
  h.auth.setRequest(async () => { throw new Error('Service unavailable'); }); await h.auth.logout();
  assert(h.auth.ready); assert.equal(h.ended.length, 0); assert.equal(h.notices.length, 1);
  h.auth.setRequest(async () => ({ status: 'signed_out' })); await h.auth.logout();
  assert(!h.auth.ready); assert.equal(h.ended.length, 1); assert.deepEqual(h.messages, [{ type: 'signed-out' }]);
});
test('cross-tab revocation invalidates pending bootstrap', async () => {
  let finish; const h = harness({ fetcher: () => new Promise(resolve => finish = resolve) });
  const pending = h.auth.start(config); h.channel.onmessage({ data: { type: 'signed-out' } });
  finish(ok(user)); assert.equal(await pending, false); assert(!h.auth.ready);
});
test('bootstrap outage fails closed without login redirect', async () => {
  const h = harness({ fetcher: async () => new Response('{}', { status: 503 }) });
  assert.equal(await h.auth.start(config), false); assert.equal(h.ended.length, 1); assert(!h.auth.ready);
});
test('background restoration detects different session rather than restoring prior operator state', async () => {
  let token = csrf; const h = harness({ fetcher: async path => ok(path.endsWith('/me') ? user : { auth_mode: 'oidc', sign_in_url: '/auth/login', csrf_token: token }) });
  await h.auth.start(config); token = 'b'.repeat(43);
  assert.equal(await h.auth.verify(), false); assert.equal(h.ended.length, 1);
});
test('revocation cancels pending decoded image and revokes its object URL immediately', async () => {
  const original = { Image: globalThis.Image, create: URL.createObjectURL, revoke: URL.revokeObjectURL };
  let rejectDecode, revoked = [], source;
  globalThis.Image = class {
    set src(value) { source = value; if (!value) rejectDecode?.(new DOMException('Cancelled','AbortError')); }
    decode() { return new Promise((resolve,reject) => { rejectDecode = reject; }); }
  };
  URL.createObjectURL = () => 'blob:synthetic'; URL.revokeObjectURL = value => revoked.push(value);
  try {
    const controller = new AbortController(); const pending = decodeFrame(new Blob(['synthetic']), controller.signal);
    controller.abort(); assert.equal(source, ''); assert(revoked.includes('blob:synthetic'));
    await assert.rejects(pending, { name: 'AbortError' });
  } finally { globalThis.Image = original.Image; URL.createObjectURL = original.create; URL.revokeObjectURL = original.revoke; }
});
