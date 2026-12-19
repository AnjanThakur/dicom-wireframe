import assert from "node:assert/strict";
import { test } from "node:test";
import { createPracticePlan, practiceProjection, practiceResistanceCurves } from "../web/practice.mjs";
import { practiceWideningRuns } from "../web/interval-overlay.mjs";

const distance = Array.from({ length: 101 }, (_, index) => index);

test("synthetic resistance uses a shared scale and leaves uncertain widths open", () => {
  const profile = { widths: [4, 2, 4, null, 3, 4], tracked: [false, false, false, false, true, false] };
  const curves = practiceResistanceCurves(profile, [4, 4, 4, 4, 4, 4]);
  assert.deepEqual(curves.baseline, [1 / 16, 1, 1 / 16, null, null, 1 / 16]);
  assert.deepEqual(curves.simulated, [1 / 16, 1 / 16, 1 / 16, null, null, 1 / 16]);
  assert.equal(practiceResistanceCurves(profile).simulated, undefined);
  assert.equal(practiceResistanceCurves({ widths: [4, null, 2], tracked: [false, false, false] }), null);
});

test("practice widening follows the nearby taper and blends into the selected endpoints", () => {
  const widths = distance.map(arc => arc < 30 ? 16 : arc > 70 ? 10 : 6);
  widths[25] = null;
  widths[54] = 18;
  const plan = createPracticePlan({ length: 100, distance, widths, maximumTarget: 512 });
  plan.setTarget(plan.suggestTarget().target);
  assert.equal(plan.simulate(), "");
  const simulated = plan.selected.widths;
  assert.equal(simulated[50], 13);
  assert.ok(simulated[40] > simulated[60]);
  assert.equal(simulated[30], widths[30]);
  assert.equal(simulated[70], widths[70]);
  assert.ok(simulated[31] > widths[31] && simulated[31] < simulated[32]);
  assert.ok(simulated[69] > widths[69] && simulated[69] < simulated[68]);
  assert.equal(simulated[25], null);
  assert.equal(simulated[54], widths[54]);
  assert.deepEqual(simulated.slice(0, 30), widths.slice(0, 30));
  assert.deepEqual(simulated.slice(71), widths.slice(71));
});

test("a short or unsized flank can still use a manual target without shrinking the vessel", () => {
  const widths = distance.map(arc => arc <= 6 ? 6 : 10);
  const plan = createPracticePlan({ length: 100, distance, widths, maximumTarget: 512 });
  plan.setInterval({ start: 0.5, end: 5.5 });
  plan.setTarget(12);
  assert.equal(plan.suggestTarget(), null);
  assert.equal(plan.simulate(), "");
  assert.equal(plan.selected.widths[3], 12);
  assert.equal(plan.selected.widths[0], 6);
  assert.equal(plan.selected.widths[6], 6);
  plan.setTarget(4);
  assert.equal(plan.simulate(), "");
  assert.deepEqual(plan.selected.widths, widths);
});

test("the widening overlay keeps the measured wall positions and breaks at missing cross-sections", () => {
  const arc = distance.slice(0, 10);
  const profile = {
    distance: arc,
    boundaries: arc.map(i => i === 5 ? null : [[i, 0], [i + 6, 8]]),
    widths: arc.map(i => i === 5 ? null : 8),
  };
  const simulation = {
    spans: [{ interval: { start: 4, end: 8.25 } }, { interval: { start: 0.5, end: 5.5 } }],
    widths: [8, 12, 12, 12, 12, null, 12, 12, 12, 8],
  };
  const runs = practiceWideningRuns(profile, simulation);
  assert.deepEqual(runs.map(run => run.map(section => section.distance)), [[0.5, 1, 2, 3, 4], [6, 7, 8, 8.25]]);
  const sample = runs[0][1];
  assert.deepEqual(sample.edges, profile.boundaries[1]);
  assert.deepEqual(sample.widened, [[1 - 1.2, -1.6], [7 + 1.2, 8 + 1.6]]);
  assert.equal(sample.added, 4);
  for (const section of [runs[0][0], runs[1].at(-1)]) {
    assert.deepEqual(section.widened, section.edges);
  }
  assert.deepEqual(practiceWideningRuns(profile, { ...simulation, widths: profile.widths }), []);
});

test("projected measurements require explicit calibration and respect row and column spacing", () => {
  const profile = {
    positions: [[0, 0], [2, 0], [2, 3]],
    boundaries: [[[0, 0], [0, 3]], [[0, 0], [4, 0]], null],
    widths: [3, 4, null],
  };
  const calibration = { method: "GEOMETRY", row_mm: 2, column_mm: 0.5 };
  assert.equal(practiceProjection(profile, { ...calibration, method: "DETECTOR" }), null);
  assert.equal(practiceProjection(profile, { ...calibration, column_mm: 0 }), null);
  assert.deepEqual(practiceProjection(profile, calibration), {
    calibration, distance_mm: [0, 1, 7], width_mm: [6, 2, null],
  });
});

test("history restores the entire plan and edits detach the selected calculation", () => {
  const widths = distance.map(() => 12);
  const profile = { length: 100, distance, widths, maximumTarget: 512 };
  const plan = createPracticePlan(profile);
  plan.setTarget(16);
  assert.equal(plan.simulate(), "");
  plan.setTarget(20);
  assert.equal(plan.selected, null);
  plan.setInterval({ start: 25, end: 55 });
  plan.addStent();
  plan.setTarget(18);
  assert.equal(plan.simulate(), "");
  const restored = createPracticePlan(profile, plan.snapshot());
  restored.select("1");
  assert.equal(restored.active.target, 16);
  assert.equal(restored.stents.length, 1);
  assert.deepEqual(restored.interval, { start: 30, end: 70 });
  restored.select("2");
  assert.equal(restored.stents[1].target, 18);
  restored.removeStent();
  assert.equal(restored.selected, null);
  for (const target of [-1, 0, 0.001, 500, Infinity, NaN]) {
    restored.setTarget(target);
    assert.ok(restored.simulate());
  }
  restored.setTarget(16);
  for (const [start, end] of [[-1, 30], [50, 40], [95, 104], [NaN, 5]]) {
    restored.setInterval({ start, end });
    assert.ok(restored.simulate());
  }
  restored.setInterval({ start: 20, end: 60 });
  const history = restored.snapshot();
  widths[49] = null;
  const rechecked = createPracticePlan(profile, history);
  rechecked.select("1");
  assert.equal(rechecked.selected, null);
  assert.equal(rechecked.simulations[0].widths, null);
  assert.match(rechecked.simulations[0].unavailable, /Missing edges/);
  assert.match(restored.simulate(), /Missing edges/);
  assert.equal(restored.selected, null);
});
