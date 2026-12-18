import assert from "node:assert/strict";
import { test } from "node:test";
import { createNavigationTrail } from "../web/navigation-trail.mjs";

test("history revisits app views, remembers the latest frame, and drops abandoned forward views", () => {
  const trail = createNavigationTrail();
  const list = { screen: "cases", caseId: "case-a" };
  const review = { screen: "workspace", caseId: "case-a", seriesId: "series-a", frame: 0 };
  const other = { ...review, seriesId: "series-b" };

  trail.visit(list);
  trail.visit(review);
  trail.remember({ ...review, frame: 9 });
  assert.deepEqual(trail.move(-1), list);
  assert.equal(trail.peek(1).frame, 9);
  assert.equal(trail.move(1).frame, 9);
  trail.move(-1);
  trail.visit(other);
  assert.equal(trail.peek(1), undefined);
  assert.deepEqual(trail.peek(-1), list);
});

test("closing a dialog returns to its underlying page and leaves it available through Forward", () => {
  const trail = createNavigationTrail();
  const page = { screen: "workspace", caseId: "case-a" };
  trail.visit(page);
  trail.visit({ ...page, overlay: "image-comparison" });
  trail.visit(page, true);
  assert.equal(trail.peek(-1), undefined);
  assert.equal(trail.peek(1).overlay, "image-comparison");
  trail.discard(1);
  assert.equal(trail.peek(1), undefined);
  trail.reset();
  assert.equal(trail.move(-1), undefined);
});


test("simulation changes and graph options use the same page entry", () => {
  const trail = createNavigationTrail();
  const training = { screen: "workspace", caseId: "A", seriesId: "cine", frame: 28 };
  const comparison = { ...training, overlay: "compare" };
  trail.visit(training);
  trail.visit(comparison);
  trail.visit({ ...comparison, comparisonSimulation: "2", stage: "planning", view: "diameter" });
  assert.deepEqual(trail.peek(-1), training);
  assert.equal(trail.peek(1), undefined);
});
