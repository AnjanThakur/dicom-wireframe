import test from "node:test";
import assert from "node:assert/strict";
import { intervalSegments } from "../web/interval-overlay.mjs";
import { movedBoundary } from "../web/interval-interaction.mjs";
const interval = { proximal_arc_mm: 1.123456789, distal_arc_mm: 9.987654321 };
test("moving boundaries preserves the untouched endpoint and rejects invalid proposals", () => {
  assert.equal(movedBoundary(interval, "proximal_arc_mm", 3, [0, 10]).distal_arc_mm, interval.distal_arc_mm);
  for (const value of [-1, 10, NaN]) assert.equal(movedBoundary(interval, "proximal_arc_mm", value, [0, 10]), null);
  assert.equal(movedBoundary(interval, "distal_arc_mm", 11, [0, 10]), null);
});
test("nonuniform supplied segments yield visual endpoints without bridging invalid points", () => {
  const geometry = { arc_length_mm: [0, 2, 10], centerline_px: [{ x_px: 10, y_px: 10 }, { x_px: 20, y_px: 10 }, { x_px: 60, y_px: 10 }] };
  const parts = intervalSegments(geometry, { proximal_arc_mm: 1, distal_arc_mm: 6 }, 512, 512);
  assert.deepEqual(parts.map(part => [part.start.x_px, part.end.x_px]), [[15, 20], [20, 40]]);
  assert.equal(parts[0].proximal, true);
  assert.equal(parts[1].distal, true);
  assert.deepEqual(intervalSegments({ ...geometry, centerline_px: [geometry.centerline_px[0], null, geometry.centerline_px[2]] }, interval, 512, 512), []);
  assert.deepEqual(intervalSegments({ ...geometry, arc_length_mm: [0, NaN, 10] }, interval, 512, 512), []);
});
