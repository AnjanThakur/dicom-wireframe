import test from 'node:test';
import assert from 'node:assert/strict';
import { landmarksAtPixels, sampledValues } from '../web/extraction-display.mjs';

test('landmarks use supplied index or nearest supplied projected sample at the fractional arc', () => {
  const points = [{ x_px: 1, y_px: 1 }, { x_px: 4, y_px: 4 }, { x_px: 8, y_px: 8 }];
  const geometry = { centerline_px: points, arc_length_mm: [0, 7, 10], landmarks: [
    { landmark_id: 'explicit', kind: 'vessel_seed', centerline_index: 0, arc_fraction: 1 },
    { landmark_id: 'fraction', kind: 'user_landmark', centerline_index: null, arc_fraction: .7 },
    { landmark_id: 'bad-index', kind: 'user_landmark', centerline_index: 99, arc_fraction: .7 },
    { landmark_id: 'bad-fraction', kind: 'user_landmark', arc_fraction: -1 },
    { landmark_id: 'off-frame', kind: 'user_landmark', centerline_index: 2 },
  ] };
  assert.deepEqual(landmarksAtPixels(geometry, 8, 8), [
    { id: 'explicit', kind: 'vessel_seed', point: points[0] },
    { id: 'fraction', kind: 'user_landmark', point: points[1] },
  ]);
  assert.deepEqual(landmarksAtPixels(null, 8, 8), []);
});

test('chart samples preserve finite values and gaps, and reject ambiguous axes', () => {
  assert.deepEqual(sampledValues([0, 1, 2, 3], [0, null, Infinity, 2.7]), [0, null, null, 2.7]);
  assert.equal(sampledValues([0, 2, 1], [5, 6, 7]), null);
  assert.equal(sampledValues([0, 1], [5]), null);
  assert.equal(sampledValues([0, 1], [null, null]), null);
});
