import { pixelPoint } from "./extraction-display.mjs";

export const branchRoles = Object.freeze([
  "parent_immediately_downstream_of_branch", "daughter_ostium", "proximal_daughter_direction",
]);
export const pointKey = point => point.role ? `branch:${point.branch_seed_id}` : `vessel:${point.seed_id}`;
const emptyDraft = () => ({ frame: null, points: [] });
const suppliedId = value => typeof value === "string" && Boolean(value.trim());
const sameOwner = (a, b) => a.caseId === b.caseId && a.seriesId === b.seriesId && a.version === b.version && !b.archived;

export const practiceMain = "main";
export const practiceBranchRole = "practice_side_branch";
export const practiceBranchLimit = 16;
export const practicePointPath = point => point?.role === practiceBranchRole ? point.branch_group_id : practiceMain;
const practicePathLimit = 512;

export function practicePaths(record) {
  const marks = record?.points ?? [];
  const main = marks.filter(point => !point.role);
  const paths = [{ id: practiceMain, points: main, path: main, name: "Main vessel", short: "Main vessel" }];
  const labels = new Map(main.map((point, index) => [pointKey(point), String(index + 1)]));
  const forks = new Map();
  for (const { id, anchorKey } of record?.branches ?? []) {
    const anchor = marks.find(point => pointKey(point) === anchorKey);
    const anchorLabel = labels.get(anchorKey);
    if (!anchor || !anchorLabel) continue;
    const count = (forks.get(anchorKey) ?? 0) + 1;
    forks.set(anchorKey, count);
    const prefix = anchorLabel + (count === 1 ? "" : (count + 9).toString(36));
    const points = marks.filter(point => practicePointPath(point) === id);
    points.forEach((point, index) => labels.set(pointKey(point), prefix + "." + (index + 1)));
    const short = "Branch " + paths.length;
    paths.push({ id, anchor, anchorKey, anchorLabel, points, path: [anchor, ...points],
      parent: practicePointPath(anchor), short, name: short + " · from " + anchorLabel });
  }
  return { paths, labels };
}

export function acceptedSelection(response, owner, frame, width, height) {
  if (response?.accepted !== true || response.validation?.valid !== true || response.frame_index !== frame
    || !Number.isInteger(response.analysis_version) || response.analysis_version <= owner.version) return null;
  return selectionRecord(response, owner, frame, width, height);
}

// This format is supplied by the standalone synthetic server on case reopen.
export function restoredMockSelection(selection, owner, frameCount) {
  const frame = selection?.frame_index;
  if (!owner.seriesId || owner.archived || selection?.series_id !== owner.seriesId
    || selection.analysis_version !== owner.version || !Number.isInteger(frameCount)
    || !Number.isInteger(frame) || frame < 0 || frame >= frameCount) return null;
  const dimensions = selection.frame_size_px;
  if (!Array.isArray(dimensions) || dimensions.length !== 2
    || !dimensions.every(value => Number.isInteger(value) && value > 0)) return null;
  return selectionRecord(selection, owner, frame, ...dimensions);
}

function selectionRecord(response, owner, frame, width, height) {
  if (!suppliedId(response.selection_hash) || !Array.isArray(response.vessel_seeds)
    || response.vessel_seeds.length < 6 || !Array.isArray(response.branch_seeds)) return null;
  const { vessel_seeds: vessel, branch_seeds: branches } = response;
  if (!vessel.every(point => pixelPoint(point, width, height) && suppliedId(point.seed_id))
    || !branches.every(point => pixelPoint(point, width, height) && suppliedId(point.branch_seed_id)
      && suppliedId(point.branch_group_id) && branchRoles.includes(point.role))) return null;
  const points = [
    ...vessel.map(({ seed_id, x_px, y_px }) => ({ seed_id, x_px, y_px })),
    ...branches.map(({ branch_seed_id, branch_group_id, role, x_px, y_px }) => ({ branch_seed_id, branch_group_id, role, x_px, y_px })),
  ];
  if (new Set(points.map(pointKey)).size !== points.length) return null;
  return { owner: { caseId: owner.caseId, seriesId: owner.seriesId, version: response.analysis_version },
    frame, points, hash: response.selection_hash };
}

export function createAnnotationEditor(historyLimit = 50) {
  let accepted = null, draft = null, selected = null, preview = null;
  let vesselSequence = 0, branchSequence = 0, pathSequence = 0;
  const past = [], future = [], used = new Set();
  const find = () => draft?.points.find(point => pointKey(point) === selected);

  function cancel() {
    draft = selected = preview = null;
    past.length = future.length = 0;
    used.clear();
    vesselSequence = branchSequence = pathSequence = 0;
  }

  function start(owner, copyAccepted = false) {
    cancel();
    const base = accepted && sameOwner(accepted.owner, owner) && copyAccepted;
    draft = base ? { frame: accepted.frame, points: accepted.points, branches: accepted.branches } : emptyDraft();
    draft.points.forEach(point => used.add(pointKey(point)));
  }

  function apply(next) {
    draft = next;
    preview = null;
    if (!find()) selected = null;
  }

  function change(next) {
    past.push(draft);
    if (past.length > historyLimit) past.shift();
    future.length = 0;
    apply(next);
  }

  function updatePoint(properties) {
    const current = find();
    if (!current || Object.entries(properties).every(([key, value]) => current[key] === value)) return;
    change({ ...draft, points: draft.points.map(point => point === current ? { ...point, ...properties } : point) });
  }

  function removePracticeTree(ids, removedKey = "") {
    const removed = new Set(ids);
    const paths = practicePaths(draft).paths;
    for (const path of paths.slice(1)) {
      if (path.anchorKey === removedKey || removed.has(path.parent)) removed.add(path.id);
    }
    const points = draft.points.filter(point => pointKey(point) !== removedKey && !removed.has(practicePointPath(point)));
    const branches = (draft.branches ?? []).filter(branch => !removed.has(branch.id));
    change({ ...draft, frame: points.length ? draft.frame : null, points, branches });
  }

  function newPoint(position, branch) {
    let point;
    do {
      point = branch ? { branch_seed_id: "branch-seed-" + ++branchSequence, ...branch, ...position }
        : { seed_id: "seed-" + ++vesselSequence, ...position };
    } while (used.has(pointKey(point)));
    used.add(pointKey(point));
    return point;
  }

  return {
    start, cancel,
    get draft() { return draft; },
    get accepted() { return accepted; },
    get selected() { return find(); },
    get canUndo() { return past.length > 0; },
    get canRedo() { return future.length > 0; },
    visiblePoints() {
      if (!draft) return accepted?.points || [];
      const current = preview && find();
      return current ? draft.points.map(point => point === current ? { ...point, ...preview } : point) : draft.points;
    },
    reconcile(owner) {
      if (accepted && !sameOwner(accepted.owner, owner)) accepted = null;
      cancel();
    },
    reset() { accepted = null; cancel(); },
    commit(record) { accepted = record; cancel(); },
    restoreDraft(frame, points, branches) {
      cancel();
      draft = { frame, points, branches };
      points.forEach(point => used.add(pointKey(point)));
    },
    select(key) {
      preview = null;
      selected = draft?.points.some(point => pointKey(point) === key) ? key : null;
    },
    add(frame, position, branch) {
      if (!draft || (draft.frame !== null && frame !== draft.frame)) return;
      const point = newPoint(position, branch);
      change({ ...draft, frame, points: [...draft.points, point] });
      selected = pointKey(point);
    },
    startPracticeBranch() {
      const point = find();
      const branches = draft?.branches ?? [];
      if (!point || branches.length >= practiceBranchLimit) return null;
      let id;
      do { id = "side-" + ++pathSequence; } while (branches.some(branch => branch.id === id));
      change({ ...draft, branches: [...branches, { id, anchorKey: pointKey(point) }] });
      return id;
    },
    removePracticeBranch(id) {
      if (draft?.branches?.some(branch => branch.id === id)) removePracticeTree([id]);
    },
    replacePracticePoints(frame, pathId, positions) {
      if (!draft || draft.frame !== frame || positions.length > practicePathLimit) return false;
      const existing = draft.points.filter(point => practicePointPath(point) === pathId);
      const branch = pathId === practiceMain ? null : { role: practiceBranchRole, branch_group_id: pathId };
      let match = 0;
      const next = positions.map(position => {
        const anchor = existing[match];
        if (anchor && anchor.x_px === position.x_px && anchor.y_px === position.y_px) {
          match += 1;
          return anchor;
        }
        return newPoint(position, branch);
      });
      if (match !== existing.length) return false;
      const other = draft.points.filter(point => practicePointPath(point) !== pathId);
      change({ ...draft, points: [...other, ...next] });
      selected = null;
      return true;
    },
    showMove(position) { preview = position; },
    move(position) { preview = null; if (position) updatePoint(position); },
    editBranch(role, group) {
      if (find()?.role && branchRoles.includes(role) && suppliedId(group)) updatePoint({ role, branch_group_id: group.trim() });
    },
    remove() {
      if (!find()) return;
      if (draft.branches?.length) { removePracticeTree([], selected); return; }
      const points = draft.points.filter(point => pointKey(point) !== selected);
      change({ ...draft, frame: points.length ? draft.frame : null, points });
    },
    clear() { if (draft?.points.length) change(emptyDraft()); },
    undo() { if (past.length) { future.push(draft); apply(past.pop()); } },
    redo() { if (future.length) { past.push(draft); apply(future.pop()); } },
    payload() {
      const { frame, points } = draft;
      return { frame_index: frame, vessel_seeds: points.filter(point => !point.role), branch_seeds: points.filter(point => point.role) };
    },
  };
}
