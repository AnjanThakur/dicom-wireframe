import { pixelPoint } from "./extraction-display.mjs";

export const branchRoles = Object.freeze([
  "parent_immediately_downstream_of_branch", "daughter_ostium", "proximal_daughter_direction",
]);
export const pointKey = point => point.role ? `branch:${point.branch_seed_id}` : `vessel:${point.seed_id}`;
const emptyDraft = () => ({ frame: null, points: [] });
const suppliedId = value => typeof value === "string" && Boolean(value.trim());
const sameOwner = (a, b) => a.caseId === b.caseId && a.seriesId === b.seriesId && a.version === b.version && !b.archived;

export function acceptedSelection(response, owner, frame, width, height) {
  if (response?.accepted !== true || response.validation?.valid !== true || response.frame_index !== frame
    || !Number.isInteger(response.analysis_version) || response.analysis_version <= owner.version
    || !suppliedId(response.selection_hash) || !Array.isArray(response.vessel_seeds)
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
  let vesselSequence = 0, branchSequence = 0;
  const past = [], future = [], used = new Set();
  const find = () => draft?.points.find(point => pointKey(point) === selected);

  function cancel() {
    draft = selected = preview = null;
    past.length = future.length = 0;
    used.clear();
    vesselSequence = branchSequence = 0;
  }

  function start(owner, copyAccepted = false) {
    cancel();
    const base = accepted && sameOwner(accepted.owner, owner) && copyAccepted;
    draft = base ? { frame: accepted.frame, points: accepted.points } : emptyDraft();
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
    restoreDraft(frame, points) {
      cancel();
      draft = { frame, points };
      points.forEach(point => used.add(pointKey(point)));
    },
    select(key) {
      preview = null;
      selected = draft?.points.some(point => pointKey(point) === key) ? key : null;
    },
    add(frame, position, branch) {
      if (!draft || (draft.frame !== null && frame !== draft.frame)) return;
      let point;
      do {
        point = branch ? { branch_seed_id: `branch-seed-${++branchSequence}`, ...branch, ...position }
          : { seed_id: `seed-${++vesselSequence}`, ...position };
      } while (used.has(pointKey(point)));
      used.add(pointKey(point));
      change({ frame, points: [...draft.points, point] });
      selected = pointKey(point);
    },
    showMove(position) { preview = position; },
    move(position) { preview = null; if (position) updatePoint(position); },
    editBranch(role, group) {
      if (find()?.role && branchRoles.includes(role) && suppliedId(group)) updatePoint({ role, branch_group_id: group.trim() });
    },
    remove() {
      if (!find()) return;
      const points = draft.points.filter(point => pointKey(point) !== selected);
      change({ frame: points.length ? draft.frame : null, points });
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
