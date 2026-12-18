import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzeProfile, simulate, simulatePlan } from "../web/profile.js";

const trace = [[36, 80], [92, 80], [150, 80], [210, 80], [264, 80]];

function vesselImage(contrast, { gap = null, bright = false, adjacentVessel = false } = {}) {
  const width = 300;
  const height = 160;
  const data = new Uint8ClampedArray(width * height * 4);
  let seed = 20261207;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      seed = (1664525 * seed + 1013904223) >>> 0;
      const noise = 5 * (seed / 4294967296 - 0.5);
      const radius = 4 - 1.8 * Math.exp(-0.5 * ((x - 150) / 13) ** 2);
      const occupancy = Math.max(0, Math.min(1, (radius + 1 - Math.abs(y - 80)) / 2));
      const strength = gap && x >= gap[0] && x <= gap[1] ? 0 : contrast;
      const overlap = adjacentVessel && Math.abs(x - 184) <= 5
        ? 75 * Math.max(0, Math.min(1, (2.8 - Math.abs(y - 87.4)) / 2)) : 0;
      const brightness = 132 + 0.17 * (y - 80) + 0.02 * x + noise
        + (bright ? 1 : -1) * Math.max(strength * occupancy, overlap);
      const offset = (y * width + x) * 4;
      data.fill(brightness, offset, offset + 3);
      data[offset + 3] = 255;
    }
  }
  return { width, height, data };
}

test("recovers both borders of a faint vessel and retains the narrowing", () => {
  const profile = analyzeProfile(trace, vesselImage(9), "dark");
  assert.ok(profile.coverage > 0.9);
  assert.ok(profile.assisted.filter(Boolean).length > 90);
  assert.ok(Math.abs(profile.reference - 8) < 0.6);
  assert.ok(Math.abs(profile.widths[50] - 4.4) < 0.6);
});

test("keeps clear vessel measurements on the direct path", () => {
  const profile = analyzeProfile(trace, vesselImage(68), "dark");
  assert.equal(profile.coverage, 1);
  assert.ok(!profile.assisted.some(Boolean));
});

test("rejects noise and a sloped background without vessel contrast", () => {
  assert.throws(() => analyzeProfile(trace, vesselImage(0), "dark"), /Visible edges at 0%/);
  assert.throws(() => analyzeProfile(trace, vesselImage(3), "dark"), /Visible edges at 0%/);
});

test("leaves gaps unmeasured and keeps unsupported spans out of simulations", () => {
  const profile = analyzeProfile(trace, vesselImage(12, { gap: [184, 218] }), "dark");
  assert.equal(profile.baseline[73], null);
  assert.throws(() => simulate(profile, 65, 80, 95), /visible vessel edges/);
  const scenario = simulate(profile, 35, 65, 95);
  assert.ok(scenario[50] < profile.baseline[50]);
  assert.equal(scenario[73], null);
  assert.deepEqual(scenario.slice(0, 35), profile.baseline.slice(0, 35));
  assert.deepEqual(scenario.slice(66), profile.baseline.slice(66));
});

test("uses the selected polarity for a bright faint vessel", () => {
  const image = vesselImage(12, { bright: true });
  assert.ok(analyzeProfile(trace, image, "bright").coverage > 0.9);
  assert.throws(() => analyzeProfile(trace, image, "dark"), /Visible edges/);
});

test("tracks the selected vessel past a nearby dark branch without taking the branch edge", () => {
  const profile = analyzeProfile(trace, vesselImage(48, { adjacentVessel: true }), "dark");
  const tracked = profile.tracked.flatMap((used, i) => used ? [i] : []);
  assert.ok(tracked.length > 0);
  for (const index of tracked) {
    const [[x, upper], [, lower]] = profile.boundaries[index];
    const radius = 4 - 1.8 * Math.exp(-0.5 * ((x - 150) / 13) ** 2);
    assert.ok(Math.abs(upper - (80 - radius)) <= 0.75);
    assert.ok(Math.abs(lower - (80 + radius)) <= 0.75);
  }
});

test("requires image evidence across a short, bounded loss of vessel contrast", () => {
  const profile = analyzeProfile(trace, vesselImage(55, { gap: [180, 188] }), "dark");
  assert.equal(profile.widths[64], null);
  assert.equal(profile.boundaries[64], null);
  assert.equal(profile.tracked[64], false);
});

test("combines two separate spans and leaves the rest of the profile unchanged", () => {
  const profile = analyzeProfile(trace, vesselImage(68), "dark");
  const first = { start: 35, end: 48, target: 95 };
  const second = { start: 52, end: 65, target: 88 };
  const result = simulatePlan(profile, [first, second]);
  const firstOnly = simulate(profile, first.start, first.end, first.target);
  const secondOnly = simulate(profile, second.start, second.end, second.target);
  assert.deepEqual(simulatePlan(profile, [first]), firstOnly);
  assert.ok(result[44] < profile.baseline[44]);
  assert.ok(result[56] < profile.baseline[56]);
  for (let i = 0; i <= 100; i += 1) {
    assert.equal(result[i], i <= first.end ? firstOnly[i] : secondOnly[i]);
  }
});

test("uses the larger widening in an overlap regardless of stent order", () => {
  const profile = analyzeProfile(trace, vesselImage(68), "dark");
  const first = { start: 35, end: 55, target: 95 };
  const second = { start: 45, end: 65, target: 82 };
  const result = simulatePlan(profile, [first, second]);
  const firstOnly = simulate(profile, first.start, first.end, first.target);
  const secondOnly = simulate(profile, second.start, second.end, second.target);
  assert.deepEqual(result, simulatePlan(profile, [second, first]));
  assert.equal(result[50], Math.min(firstOnly[50], secondOnly[50]));
});

test("retains missing values and checks the coverage of each stent separately", () => {
  const profile = analyzeProfile(trace, vesselImage(12, { gap: [184, 218] }), "dark");
  const supported = { start: 35, end: 60, target: 95 };
  const valid = { start: 84, end: 96, target: 90 };
  const unsupported = { start: 65, end: 80, target: 95 };
  const result = simulatePlan(profile, [supported, valid]);
  assert.equal(result[73], null);
  assert.throws(() => simulatePlan(profile, [supported, unsupported]), /visible vessel edges/);
});

test("seeded reference preserves exact repeated measurements and quantifies translation sensitivity", t => {
  for (const contrast of [9, 68]) {
    const image = vesselImage(contrast);
    const baseline = analyzeProfile(trace, image, "dark");
    const repeats = Array.from({ length: 3 }, () => analyzeProfile(trace, image, "dark"));
    for (const repeat of repeats) assert.deepEqual(repeat, baseline);
    const shifts = [[0,1], [0,-1], [1,0], [-1,0]].map(([dx,dy]) =>
      analyzeProfile(trace.map(([x,y]) => [x+dx,y+dy]), image, "dark").widths);
    const deltas = baseline.widths.flatMap((width,i) => Number.isFinite(width)
      && shifts.every(run => Number.isFinite(run[i]))
      ? [Math.max(...shifts.map(run => Math.abs(run[i] - width)))] : []);
    assert.ok(deltas.length > 90);
    assert.ok(Math.abs(baseline.widths[50] - 4.4) < 0.6);
    t.diagnostic(JSON.stringify({ contrast, reference: baseline.reference, throat: baseline.widths[50],
      supported: deltas.length, maxShift: Math.max(...deltas) }));
  }
});
