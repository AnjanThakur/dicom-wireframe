import test from "node:test";
import assert from "node:assert/strict";
import { vesselSamples, atArc, fromImage, fractionArc, createLinkedSelection } from "../web/linked-selection.mjs";

const geometry = { centerline_px: [{ x_px: 10, y_px: 10 }, { x_px: 20, y_px: 20 }, { x_px: 40, y_px: 30 }],
  arc_length_mm: [0, 2, 17] };
const samples = vesselSamples(geometry, 512, 512);
test("supplied nonuniform samples map independently of chart sampling", () => {
  assert.equal(atArc(samples, 4).index, 1);
  assert.equal(atArc(samples, 17).index, 2);
  assert.equal(atArc(samples, -1), null);
  assert.equal(fractionArc([0, 2, 17], 0.5), 8.5);
  assert.equal(fractionArc([0, 2], null), null);
});
test("missing and nonfinite geometry is withheld and overlapping locations rejected", () => {
  assert.deepEqual(vesselSamples({ ...geometry, arc_length_mm: [0, NaN, 9] }, 512, 512), []);
  assert.equal(vesselSamples({ ...geometry, centerline_px: [null, geometry.centerline_px[1], geometry.centerline_px[2]] }, 512, 512).length, 2);
  const project = sample => ({ x: sample.x_px, y: sample.y_px });
  assert.equal(fromImage(samples, 20, 20, project).index, 1);
  assert.equal(fromImage(samples, 400, 400, project), null);
  assert.equal(fromImage([...samples, { ...samples[0], index: 40, arc: 90 }], 10, 10, project), null);
});
test("hover restores persistent position and geometry replacement clears both", () => {
  const linked = createLinkedSelection(), identity = {};
  linked.bind(identity);
  linked.select(samples[0]);
  linked.preview(samples[2]);
  assert.equal(linked.current, samples[2]);
  linked.preview(null);
  assert.equal(linked.current, samples[0]);
  linked.bind({});
  assert.equal(linked.current, null);
});
