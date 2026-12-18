import assert from 'node:assert/strict';
import { setImmediate as settle } from 'node:timers/promises';
import test from 'node:test';
import { viewportTransform, constrainPan, zoomAround } from '../web/viewport-transform.mjs';
import { createPlayback, validFps } from '../web/cine-playback.mjs';
import { createFrameCache } from '../web/frame-cache.mjs';

test('source and viewport round-trip in CSS and device pixels across fits', () => {
  for (const [width, height] of [[900, 360], [360, 740], [640, 480]]) {
    for (const dpr of [1, 2]) {
      const size = { width, height, imageWidth: 512, imageHeight: 384 };
      for (const view of [{ zoom: 1, panX: 0, panY: 0 }, { zoom: 2.5, panX: 26, panY: -34 }]) {
        const fit = viewportTransform(size, view);
        const point = fit.toViewport(101.375, 204.625);
        const devicePoint = [point.x * dpr, point.y * dpr];
        const source = fit.toSource(devicePoint[0] / dpr, devicePoint[1] / dpr);
        assert.ok(Math.abs(source.x_px - 101.375) < 1e-10);
        assert.ok(Math.abs(source.y_px - 204.625) < 1e-10);
        assert.equal(fit.toSource(fit.x - 1, fit.y), null);
      }
    }
  }
  assert.equal(viewportTransform({ width: 0, height: 10, imageWidth: 512, imageHeight: 512 }, { zoom: 1 }), null);
});

test('cursor zoom anchors the source point and limits pan at the image edge', () => {
  const size = { width: 512, height: 512, imageWidth: 512, imageHeight: 512 };
  const view = { zoom: 1, panX: 0, panY: 0 };
  const next = constrainPan(size, zoomAround(size, view, 2, 350, 200));
  assert.deepEqual(viewportTransform(size, next).toSource(350, 200), { x_px: 350, y_px: 200 });
  assert.deepEqual(constrainPan(size, { zoom: 2, panX: 900, panY: -900 }), { zoom: 2, panX: 256, panY: -256 });
  assert.equal(zoomAround(size, view, 100).zoom, 5);
  assert.equal(zoomAround(size, view, 0).zoom, 1);
});

function playbackClock(advance) {
  let time = 0, id = 0;
  const pending = new Map();
  const changes = [];
  const playback = createPlayback({
    advance, onChange: () => changes.push(playback.playing), now: () => time,
    schedule: callback => { pending.set(++id, callback); return id; },
    cancel: token => pending.delete(token),
  });
  async function step(at) {
    time = at;
    for (const [token, callback] of [...pending]) { pending.delete(token); callback(time); }
    await settle();
  }
  return { playback, step, pending, changes };
}

test('metadata timing, pause/resume, speed and end use a monotonic clock', async () => {
  const frames = [];
  const { playback, step, pending, changes } = playbackClock(frame => frames.push(frame));
  playback.start({ frame: 0, frameCount: 20, frameRate: 20, multiplier: 1 });
  await step(49);
  assert.deepEqual(frames, []);
  await step(101);
  assert.deepEqual(frames, [2]);
  playback.pause();
  assert.equal(pending.size, 0);
  await step(2000);
  playback.start({ frame: 2, frameCount: 20, frameRate: 20, multiplier: 0.5 });
  await step(2200);
  assert.deepEqual(frames, [2, 4]);
  playback.setSpeed(2);
  await step(2300);
  assert.deepEqual(frames, [2, 4, 8]);
  await step(5000);
  assert.deepEqual(frames, [2, 4, 8, 19]);
  assert.deepEqual(changes, [true, false, true, false]);
  assert.equal(pending.size, 0);
  for (const fps of [0, -1, null, undefined, '20', Infinity]) {
    assert.equal(validFps(fps), false);
    playback.start({ frame: 0, frameCount: 20, frameRate: fps, multiplier: 1 });
    assert.equal(playback.playing, false);
  }
});

test('slow decode permits one playback advance, skips elapsed frames and respects cancellation', async () => {
  const frames = [];
  let finish;
  const { playback, step, pending } = playbackClock(frame => {
    frames.push(frame);
    return new Promise(resolve => { finish = resolve; });
  });
  playback.start({ frame: 0, frameCount: 87, frameRate: 10, multiplier: 1 });
  await step(110);
  await step(800);
  assert.deepEqual(frames, [1]);
  finish();
  await settle();
  await step(810);
  assert.deepEqual(frames, [1, 8]);
  playback.pause();
  finish();
  await settle();
  assert.equal(pending.size, 0);
});

test('frame cache coalesces requests and evicts least recently used decoded frames', async () => {
  const cache = createFrameCache({ capacity: 3, concurrency: 2 });
  let calls = 0;
  const load = index => async () => { calls++; return { index }; };
  const [a, b] = await Promise.all([cache.request(1, load(1)), cache.request(1, load(1))]);
  assert.equal(a, b);
  assert.equal(calls, 1);
  await cache.request(2, load(2));
  await cache.request(3, load(3));
  assert.equal(cache.peek(1), a);
  await cache.request(4, load(4));
  assert.equal(cache.peek(2), undefined);
  assert.equal(cache.peek(1), a);
});

test('cache bounds concurrent loads, prioritizes manual requests and drops stale prefetch', async () => {
  const cache = createFrameCache({ concurrency: 2 });
  const started = [], finish = {};
  const load = index => () => new Promise(resolve => { started.push(index); finish[index] = () => resolve({ index }); });
  const a = cache.request(0, load(0)), b = cache.request(1, load(1));
  const stale = assert.rejects(cache.request(2, load(2), false), { name: 'AbortError' });
  const latest = cache.request(6, load(6));
  await settle();
  assert.deepEqual(started, [0, 1]);
  cache.retainPrefetch([5, 7]);
  finish[0]();
  await a;
  await settle();
  assert.deepEqual(started, [0, 1, 6]);
  const stopLatest = assert.rejects(latest, { name: 'AbortError' });
  const stopB = assert.rejects(b, { name: 'AbortError' });
  cache.clear();
  finish[1]();
  finish[6]();
  await Promise.all([stale, stopLatest, stopB]);
  assert.equal(cache.peek(6), undefined);
});
