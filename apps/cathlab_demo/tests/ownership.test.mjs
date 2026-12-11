import test from 'node:test';
import assert from 'node:assert/strict';
import { createSession, StaleOperation } from '../web/session.mjs';
import { createApiClient, json } from '../web/api-client.mjs';
import { createJobPoller } from '../web/job-poller.mjs';
const make = () => ({ epoch: 0, case: { case_id: 'A', analysis_version: 1 }, series: { series_id: 's1' } });
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const response = body => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });

test('immutable ownership includes case, acquisition, version, selection generation and archive', () => {
  for (const change of [s => s.case.case_id = 'B', s => s.series.series_id = 's2',
    s => s.case.analysis_version++, s => s.case.archived = true, s => s.epoch++]) {
    const state = make(), session = createSession(state), context = session.capture();
    assert.ok(Object.isFrozen(context)); change(state); assert.equal(session.owns(context), false);
  }
  const session = createSession(make()), context = session.capture();
  session.invalidate(); assert.equal(session.owns(context), false);
});

test('job associations come from submitted operation context, never private payload fields/version alone', () => {
  const state = make(), session = createSession(state), job = { case_id: 'A', analysis_version: 1, job_id: 'j', _series_id: 's1' };
  assert.equal(session.associated(job), false); session.bind(job, session.capture());
  assert.equal(session.associated(job), true); state.series.series_id = 's2';
  assert.equal(session.associated(job), false); session.dispose(); state.series.series_id = 's1';
  assert.equal(session.associated(job), false);
});

test('late mutation is rejected after navigation and never resent by the client', async () => {
  const state = make(), session = createSession(state), gate = deferred(); let calls = 0;
  const request = createApiClient(session, () => {}, async () => { calls++; return gate.promise; });
  const pending = request('/cases/A/jobs', json({ type: 'stage_b' }));
  state.case.case_id = 'B'; session.invalidate(); gate.resolve(response({ job_id: 'j' }));
  await assert.rejects(pending, StaleOperation); assert.equal(calls, 1);
});

test('concurrent identical mutation observers share one request', async () => {
  const session = createSession(make()), gate = deferred(); let calls = 0;
  const request = createApiClient(session, () => {}, () => { calls++; return gate.promise; });
  const a = request('/jobs', json({ type: 'stage_a' })), b = request('/jobs', json({ type: 'stage_a' }));
  gate.resolve(response({ job_id: 'j' })); assert.deepEqual(await a, await b); assert.equal(calls, 1);
});

test('GET controllers abort on generation change; disposed sessions cannot own a response', async () => {
  const session = createSession(make()), gate = deferred(); let signal;
  const request = createApiClient(session, () => {}, (_, options) => { signal = options.signal; return gate.promise; });
  const pending = request('/cases/A/results'); session.dispose(); assert.equal(signal.aborted, true);
  gate.resolve(response({ curve: [] })); await assert.rejects(pending, StaleOperation);
});

test('polling backoff is bounded, deduplicated and terminal reconciliation retries reads only', async () => {
  const queue = [], delays = []; let attempts = 0, reconciles = 0, notices = [];
  const job = { job_id: 'j', case_id: 'A', analysis_version: 1, type: 'stage_v' };
  const poller = createJobPoller({ owns: () => true,
    setTimer: (fn, delay) => { queue.push(fn); delays.push(delay); return fn; }, clearTimer: () => {},
    request: async () => { if (attempts++ < 5) throw new TypeError('offline'); return { ...job, status: 'Complete' }; },
    onJob: () => {}, onTerminal: () => { if (reconciles++ === 0) throw new TypeError('offline extraction'); },
    onConnection: value => notices.push(value), onError: error => { throw error; } });
  poller.watch(job, { caseId: 'A' }); poller.watch(job, { caseId: 'A' });
  assert.equal(queue.length, 1);
  for (let i = 0; i < 7; i++) await queue.shift()();
  assert.deepEqual(delays, [1000, 1000, 2000, 4000, 8000, 15000, 15000]);
  assert.equal(attempts, 6); assert.equal(reconciles, 2); assert.equal(notices.at(-1), false);
  poller.stop();
});
