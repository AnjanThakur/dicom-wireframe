import { analyzeProfile, median, spanCoverage, suggestCenterline } from "./profile.js";

function practicePixels(image) {
  if (!image) throw new Error("The practice frame is still loading. Try again once it is visible.");
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ink = canvas.getContext("2d");
  ink.drawImage(image, 0, 0);
  return ink.getImageData(0, 0, canvas.width, canvas.height);
}

// Relative resistance per unit length for synthetic, circular, laminar-flow samples.
export function practiceResistanceCurves(profile, simulatedWidths) {
  const reliable = profile.widths.map((width, index) =>
    Number.isFinite(width) && width > 0 && !profile.tracked[index] ? width : null);
  if (!reliable.some((width, index) => width !== null && index > 0 && reliable[index - 1] !== null)) return null;

  // Use the same baseline normalization for both curves so widening lowers resistance on the chart.
  const reference = Math.min(...reliable.filter(width => width !== null));
  const relative = width => (reference / width) ** 4;
  const baseline = reliable.map(width => width === null ? null : relative(width));
  const simulated = simulatedWidths?.map((width, index) =>
    reliable[index] !== null && Number.isFinite(width) && width > 0 ? relative(width) : null);
  return { baseline, simulated };
}

export function measurePracticeTrace(image, marks, polarity = "dark") {
  const pixels = practicePixels(image);
  const points = marks.map(({ x_px, y_px }) => [x_px, y_px]);
  const { length, widths, boundaries, coverage, reference, positions, tracked, assisted } = analyzeProfile(points, pixels, polarity);
  // Repeat the edge search on one-pixel translations. No substitute values enter the baseline.
  const repeats = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => {
    try {
      return analyzeProfile(points.map(([x, y]) => [x + dx, y + dy]), pixels, polarity).widths;
    } catch {
      return [];
    }
  });
  const sensitivity = widths.map((width, index) => {
    if (width === null || repeats.some(run => !Number.isFinite(run[index]))) return null;
    return Math.max(...repeats.map(run => Math.abs(run[index] - width)));
  });
  const distance = widths.map((_, index) => length * index / (widths.length - 1));
  return withPracticeGeometry({ length, widths, boundaries, coverage, reference, positions, distance,
    tracked, assisted, sensitivity, size: [pixels.width, pixels.height], maximumTarget: Math.min(pixels.width, pixels.height) });
}

export function suggestPracticeTrace(image, marks, polarity) {
  const pairs = marks.map(({ x_px, y_px }) => [x_px, y_px]);
  const path = suggestCenterline(pairs, practicePixels(image), polarity);
  const points = path.map(([x_px, y_px]) => ({ x_px, y_px }));
  // Require the existing measurement checks before offering an editable proposal.
  const profile = measurePracticeTrace(image, points, polarity);
  return { points, profile };
}

function withPracticeGeometry(profile) {
  const centerline = profile.boundaries.map(pair => pair
    ? pair[0].map((value, axis) => (value + pair[1][axis]) / 2) : null);
  const pixelCenterline = centerline.map(point => point && { x_px: point[0], y_px: point[1] });
  const samples = pixelCenterline.flatMap((point, index) => point
    ? [{ ...point, index, arc: profile.distance[index] }] : []);
  return { ...profile, centerline, pixelCenterline, samples };
}

function wallGeometry(pair) {
  const delta = pair[1].map((value, axis) => value - pair[0][axis]);
  const width = Math.hypot(...delta);
  return { width, normal: delta.map(value => value / width) };
}

export function movePracticeWall(profile, edits, index, side, point) {
  const pair = profile.boundaries[index];
  if (!pair || !point) return null;
  const { width, normal } = wallGeometry(pair);
  const previous = edits.find(edit => edit[0] === index) ?? [index, 0, 0];
  const shift = normal[0] * (point.x_px - pair[side][0]) + normal[1] * (point.y_px - pair[side][1]);
  const candidate = [...previous];
  candidate[side + 1] = Math.max(-36, Math.min(36, shift));
  if (width + candidate[2] - candidate[1] < 1.5) return null;
  const [x, y] = pair[side].map((value, axis) => value + candidate[side + 1] * normal[axis]);
  if (x < 0 || y < 0 || x >= profile.size[0] || y >= profile.size[1]) return null;
  return [...edits.filter(edit => edit[0] !== index), candidate].sort((a, b) => a[0] - b[0]);
}

export function applyPracticeWalls(profile, edits) {
  if (!edits.length) return profile;
  const widths = [...profile.widths];
  const boundaries = profile.boundaries.map((pair, index) => {
    if (!pair) return null;
    const nearest = edits.reduce((best, edit) =>
      Math.abs(edit[0] - index) < Math.abs((best?.[0] ?? Infinity) - index) ? edit : best, null);
    const blend = Math.max(0, 1 - Math.abs(nearest[0] - index) / 3);
    if (!blend) return pair;
    const { width, normal } = wallGeometry(pair);
    const shifts = nearest.slice(1).map(value => blend * value);
    const change = shifts[1] - shifts[0];
    if (width + change < 1.5) return pair;
    const moved = pair.map((point, side) => point.map((value, axis) => value + shifts[side] * normal[axis]));
    if (moved.some(([x, y]) => x < 0 || y < 0 || x >= profile.size[0] || y >= profile.size[1])) return pair;
    widths[index] = Math.max(1.5, widths[index] + change);
    return moved;
  });
  return withPracticeGeometry({ ...profile, widths, boundaries });
}

export function nearestPracticeArc(profile, { x_px, y_px }, current) {
  let closest = null;
  for (let index = 1; index < profile.pixelCenterline.length; index += 1) {
    const a = profile.pixelCenterline[index - 1], b = profile.pixelCenterline[index];
    if (!a || !b) continue;
    const dx = b.x_px - a.x_px, dy = b.y_px - a.y_px;
    const lengthSquared = dx * dx + dy * dy;
    if (!lengthSquared) continue;
    const t = Math.max(0, Math.min(1, ((x_px - a.x_px) * dx + (y_px - a.y_px) * dy) / lengthSquared));
    const distance = Math.hypot(x_px - a.x_px - t * dx, y_px - a.y_px - t * dy);
    const arc = profile.distance[index - 1] + t * (profile.distance[index] - profile.distance[index - 1]);
    if (!closest || distance < closest.distance - 0.5
      || Math.abs(distance - closest.distance) <= 0.5 && Math.abs(arc - current) < Math.abs(closest.arc - current)) {
      closest = { arc, distance };
    }
  }
  return closest;
}

export function practiceWidthDips(profile) {
  const dips = [];
  const { widths, distance } = profile;
  const flank = 9;
  for (let i = flank; i < widths.length - flank; i += 1) {
    const window = widths.slice(i - flank, i + flank + 1);
    if (profile.tracked?.slice(i - flank, i + flank + 1).some(Boolean) || !window.every(Number.isFinite) || widths[i] !== Math.min(...window)) continue;
    const reference = Math.min(median(window.slice(0, 4)), median(window.slice(-4)));
    const depth = (reference - widths[i]) / reference;
    if (reference - widths[i] < Math.max(1, 0.15 * reference)) continue;
    const threshold = widths[i] + 0.7 * (reference - widths[i]);
    let start = i, end = i;
    while (start > i - flank && widths[start] < threshold) start--;
    while (end < i + flank && widths[end] < threshold) end++;
    if (end - start < 5) continue;
    dips.push({ start: distance[start], end: distance[end], width: widths[i], depth });
    i = end;
  }
  return dips.sort((a, b) => b.depth - a.depth).slice(0, 5).sort((a, b) => a.start - b.start);
}

export function practiceProjection(profile, calibration) {
  const { method, row_mm: row, column_mm: column } = calibration ?? {};
  if (!["GEOMETRY", "FIDUCIAL"].includes(method)
    || ![row, column].every(value => Number.isFinite(value) && value > 0)) return null;
  const scaled = (a, b) => Math.hypot((b[0] - a[0]) * column, (b[1] - a[1]) * row);
  const distance = [0];
  for (let i = 1; i < profile.positions.length; i += 1) {
    distance.push(distance.at(-1) + scaled(profile.positions[i - 1], profile.positions[i]));
  }
  const widths = profile.boundaries.map((pair, i) => pair
    ? profile.widths[i] * scaled(...pair) / Math.hypot(pair[1][0] - pair[0][0], pair[1][1] - pair[0][1]) : null);
  return { calibration, distance_mm: distance, width_mm: widths };
}

export function movePracticeBoundary(interval, key, value, axis) {
  const next = { ...interval, [key]: value };
  return Number.isFinite(next.start) && Number.isFinite(next.end)
    && next.start >= axis[0] && next.end <= axis.at(-1) && next.end > next.start ? next : null;
}

function suggestPracticeTarget(profile, { start, end }) {
  const window = profile.length * 0.08;
  const nearbyWidth = (from, to) => {
    const samples = profile.widths.map((width, i) => profile.tracked?.[i] ? null : width).filter((_, index) =>
      profile.distance[index] >= from && profile.distance[index] <= to
      && (profile.distance[index] < start || profile.distance[index] > end));
    const measured = samples.filter(width => Number.isFinite(width) && width > 0);
    return measured.length >= Math.max(3, 0.75 * samples.length) ? median(measured) : null;
  };
  const proximal = nearbyWidth(start - window, start);
  const distal = nearbyWidth(end, end + window);
  if (proximal === null || distal === null) return null;
  return { proximal, distal, target: Number(((proximal + distal) / 2).toFixed(1)) };
}

function simulatePracticeWidth(width, distance, { interval, target, reference }, maximum) {
  const position = (distance - interval.start) / (interval.end - interval.start);
  if (position <= 0 || position >= 1) return width;

  // Keep the input target at the midpoint and follow the nearby vessel taper when measurable.
  const localTarget = reference
    ? target * 2 * ((1 - position) * reference.proximal + position * reference.distal)
      / (reference.proximal + reference.distal)
    : target;
  const edge = Math.min(1, Math.min(position, 1 - position) / 0.2);
  const blend = edge * edge * (3 - 2 * edge);
  return width + blend * Math.max(0, Math.min(maximum, localTarget) - width);
}

export function createPracticePlan(profile, saved = null) {
  const length = profile.length;
  const initial = { start: length * 0.3, end: length * 0.7 };
  const stents = saved ? structuredClone(saved.stents) : [{ id: 1, interval: initial, target: null }];
  let nextId = Math.max(...stents.map(stent => stent.id));
  let active = stents.find(stent => stent.id === saved?.active) ?? stents[0];
  const simulations = (saved?.simulations ?? []).map((spans, index) => makeSimulation(spans, index + 1));
  let selected = simulations.find(record => record.id === saved?.selected) ?? null;
  if (selected && (selected.unavailable || !matches(selected) || issue())) selected = null;

  function matches(record) {
    return record.spans.length === stents.length && record.spans.every(({ interval, target }, index) => {
      const current = stents[index];
      return current.target === target && current.interval.start === interval.start && current.interval.end === interval.end;
    });
  }

  function invalidate() {
    if (selected && !matches(selected)) selected = null;
  }

  function makeSimulation(inputs, id) {
    const spans = inputs.map(({ id, interval, target }, index) => Object.freeze({
      id: id ?? index + 1, interval: Object.freeze({ ...interval }), target,
      reference: Object.freeze(suggestPracticeTarget(profile, interval)),
    }));
    const unavailable = issue(spans);
    if (unavailable) return Object.freeze({ id: String(id), spans: Object.freeze(spans), widths: null, unavailable });
    const widths = profile.widths.map((width, index) => width === null ? null : spans.reduce((widest, span) =>
      Math.max(widest, simulatePracticeWidth(width, profile.distance[index], span, profile.maximumTarget)), width));
    return Object.freeze({ id: String(id), spans: Object.freeze(spans), widths: Object.freeze(widths) });
  }

  function sampleWindow({ start, end }) {
    return [
      profile.distance.findIndex(distance => distance >= start),
      profile.distance.findLastIndex(distance => distance <= end),
    ];
  }

  function coverage(interval = active.interval) {
    const [start, end] = sampleWindow(interval);
    return end >= start ? spanCoverage(profile, start, end) : 0;
  }

  // Research display bounds, not a clinical sizing rule.
  function limit(interval = active.interval) {
    const flank = length * 0.08;
    const nearby = profile.widths.filter((width, i) => Number.isFinite(width) && !profile.tracked?.[i]
      && profile.distance[i] >= interval.start - flank && profile.distance[i] <= interval.end + flank);
    return Math.min(profile.maximumTarget, 2 * Math.max(0, ...nearby));
  }

  function issue(inputs = stents) {
    for (const { id, interval, target } of inputs) {
      let problem = "";
      const [start, end] = sampleWindow(interval);
      if (!Number.isFinite(interval.start) || !Number.isFinite(interval.end)
          || interval.start < 0 || interval.end > length || interval.start >= interval.end)
        problem = "Place P before D within the trace.";
      else if (interval.end - interval.start < length * 0.05) problem = "Choose a span of at least 5% of the traced length.";
      else if (coverage(interval) !== 1 || profile.widths.slice(start, end + 1).some(w => !Number.isFinite(w) || w <= 0))
        problem = "Missing edges in span. Move P or D, or retrace.";
      else if (profile.tracked?.slice(start, end + 1).some(Boolean))
        problem = "Uncertain edges in span. Move P or D, or retrace.";
      else if (target === null) problem = "Use the suggested width or enter your own target width.";
      else if (!Number.isFinite(target) || target < 1.5 || target > limit(interval))
        problem = "Research range 1.5–" + limit(interval).toFixed(1) + " px. Check target.";
      if (problem) return inputs.length > 1 ? "Stent " + id + " · " + problem : problem;
    }
    return "";
  }

  return {
    get active() { return active; },
    get interval() { return active.interval; },
    get selected() { return selected; },
    get simulations() { return simulations; },
    get stents() { return stents; },
    snapshot() {
      const copy = ({ interval, target }) => ({
        interval: { ...interval }, target: Number.isFinite(target) && target > 0 && target <= profile.maximumTarget ? target : null,
      });
      return {
        stents: stents.map(stent => ({ id: stent.id, ...copy(stent),
          target: Number.isFinite(stent.target) && stent.target >= 1.5 && stent.target <= limit(stent.interval)
            ? stent.target : null })),
        active: active.id, selected: selected?.id ?? null,
        simulations: simulations.map(item => item.spans.map(span => ({ id: span.id, ...copy(span) }))),
      };
    },
    coverage, issue, limit, move: movePracticeBoundary,
    suggestTarget() { return suggestPracticeTarget(profile, active.interval); },
    setInterval(next) { active.interval = next; invalidate(); },
    setTarget(target) { active.target = target; invalidate(); },
    reset() { active.interval = initial; invalidate(); },
    addStent() {
      const { end } = active.interval;
      const start = Math.min(end + length * 0.02, length * 0.8);
      active = { id: ++nextId, interval: { start, end: Math.min(length, start + length * 0.2) }, target: null };
      stents.push(active); invalidate();
    },
    selectStent(id) { active = stents.find(stent => stent.id === id) ?? active; },
    removeStent() {
      if (stents.length < 2) return;
      const index = stents.indexOf(active);
      stents.splice(index, 1);
      active = stents[Math.min(index, stents.length - 1)]; invalidate();
    },
    select(id) {
      const record = simulations.find(item => item.id === id);
      selected = null;
      if (!record || record.unavailable) return;
      stents.splice(0, stents.length, ...record.spans.map(({ id, interval, target }) =>
        ({ id, interval: { ...interval }, target })));
      active = stents[0];
      nextId = Math.max(nextId, ...stents.map(stent => stent.id));
      if (!issue()) selected = record;
    },
    simulate() {
      const problem = issue();
      if (problem) return problem;
      if (simulations.length >= 512) return "Simulation history is full.";
      selected = makeSimulation(stents, simulations.length + 1);
      simulations.push(selected);
      return "";
    },
  };
}
