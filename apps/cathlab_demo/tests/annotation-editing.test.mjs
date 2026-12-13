import test from "node:test";
import assert from "node:assert/strict";
import { acceptedSelection, branchRoles, createAnnotationEditor, pointKey } from "../web/annotation-editing.mjs";

const owner = { caseId: "a", seriesId: "s", version: 1, archived: false };
const position = (x, y = 25) => ({ x_px: x, y_px: y });
const branch = { role: branchRoles[1], branch_group_id: "branch-2" };
const echo = {
  accepted: true, analysis_version: 2, frame_index: 16, selection_hash: "supplied",
  validation: { valid: true },
  vessel_seeds: Array.from({ length: 6 }, (_, i) => ({ seed_id: `server-${i}`, ...position(25 + i * 15) })),
  branch_seeds: [{ branch_seed_id: "b1", ...branch, ...position(60, 90) }],
};
const accepted = acceptedSelection(echo, owner, 16, 512, 512);

test("draft inherits verified echo, preserves identities and does not mutate server state", () => {
  const editor = createAnnotationEditor();
  editor.commit(accepted);
  editor.start({ ...owner, version: 2 }, true);
  editor.select("vessel:server-2");
  editor.showMove(position(105));
  assert.deepEqual(editor.visiblePoints()[2], { seed_id: "server-2", ...position(105) });
  assert.equal(editor.draft.points[2].x_px, 55);
  editor.move(position(105));
  assert.equal(editor.payload().vessel_seeds[2].seed_id, "server-2");
  assert.equal(editor.accepted.points[2].x_px, 55);
  editor.cancel();
  assert.equal(editor.draft, null);
  assert.equal(editor.accepted.hash, "supplied");
  editor.start({ ...owner, seriesId: "other", version: 2 }, true);
  assert.equal(editor.draft.points.length, 0);
});

test("completed drag is one operation; undo and redo add, move, delete and clear", () => {
  const editor = createAnnotationEditor();
  editor.start(owner);
  editor.add(16, position(10));
  editor.undo();
  assert.equal(editor.draft.frame, null);
  editor.redo();
  editor.select(pointKey(editor.draft.points[0]));
  editor.showMove(position(24));
  editor.showMove(position(35));
  editor.move(position(35));
  editor.undo();
  assert.equal(editor.draft.points[0].x_px, 10);
  editor.redo();
  assert.equal(editor.draft.points[0].x_px, 35);
  editor.remove();
  assert.equal(editor.draft.frame, null);
  editor.undo();
  assert.equal(editor.draft.frame, 16);
  editor.redo();
  assert.equal(editor.draft.points.length, 0);
  editor.undo();
  editor.clear();
  editor.undo();
  assert.equal(editor.draft.points[0].x_px, 35);
});

test("branch edits undo and redo, new edits invalidate redo and use unique identities", () => {
  const editor = createAnnotationEditor();
  editor.start(owner);
  editor.add(16, position(10), branch);
  editor.editBranch(branchRoles[0], "group-4");
  editor.undo();
  assert.equal(editor.payload().branch_seeds[0].branch_group_id, "branch-2");
  editor.redo();
  assert.equal(editor.payload().branch_seeds[0].role, branchRoles[0]);
  editor.undo();
  editor.add(16, position(70), branch);
  assert.equal(editor.canRedo, false);
  assert.deepEqual(editor.payload().branch_seeds.map(pointKey), ["branch:branch-seed-1", "branch:branch-seed-2"]);
  editor.add(17, position(99));
  assert.equal(editor.payload().vessel_seeds.length, 0);
});

test("history is bounded, reconciliation and successful accept dispose edits", () => {
  const editor = createAnnotationEditor(2);
  editor.start(owner);
  for (let i = 1; i <= 5; i++) editor.add(16, position(i));
  for (let i = 0; i < 3; i++) editor.undo();
  assert.equal(editor.draft.points.length, 3);
  assert.equal(editor.canUndo, false);
  editor.commit(accepted);
  assert.equal(editor.canRedo, false);
  editor.start({ ...owner, version: 2 }, true);
  editor.remove();
  editor.reconcile({ ...owner, version: 3 });
  assert.equal(editor.draft, null);
  assert.equal(editor.accepted, null);
  assert.equal(editor.canUndo, false);
});

test("echo validator rejects contradictory flags, wrong frame, invalid points and duplicate IDs", () => {
  const check = response => acceptedSelection(response, owner, 16, 512, 512);
  assert.ok(check(echo));
  assert.equal(check({ ...echo, validation: { valid: false } }), null);
  assert.equal(check({ ...echo, frame_index: 17 }), null);
  assert.equal(check({ ...echo, analysis_version: 1 }), null);
  assert.equal(check({ ...echo, vessel_seeds: echo.vessel_seeds.map(point => ({ ...point, x_px: 512 })) }), null);
  assert.equal(check({ ...echo, vessel_seeds: echo.vessel_seeds.map(point => ({ ...point, seed_id: "same" })) }), null);
});
