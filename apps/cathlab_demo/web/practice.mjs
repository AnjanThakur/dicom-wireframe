import { analyzeProfile, median, spanCoverage } from "./profile.js";

export function measurePracticeTrace(image, marks, polarity = "dark") {
  if (!image) throw new Error("The practice frame is still loading. Try again once it is visible.");
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ink = canvas.getContext("2d");
  ink.drawImage(image, 0, 0);
  const pixels = ink.getImageData(0, 0, canvas.width, canvas.height);
  const points = marks.map(({ x_px, y_px }) => [x_px, y_px]);
  let profile;
  try {
    profile = analyzeProfile(points, pixels, polarity);
  } catch (error) {
    throw new Error(error.message.replace("Correct the trace, switch polarity, or choose another frame.",
      "Move the points onto the dark vessel and try again."));
  }
  const { length, widths, boundaries, coverage, reference } = profile;
  const distance = widths.map((_, index) => length * index / (widths.length - 1));
  const centerline = boundaries.map(pair => pair
    ? pair[0].map((value, axis) => (value + pair[1][axis]) / 2) : null);
  const pixelCenterline = centerline.map(point => point && { x_px: point[0], y_px: point[1] });
  const samples = pixelCenterline.flatMap((point, index) => point
    ? [{ ...point, index, arc: distance[index] }] : []);
  return { length, widths, boundaries, coverage, reference, distance, centerline, pixelCenterline, samples,
    maximumTarget: Math.min(image.naturalWidth, image.naturalHeight) };
}

export function movePracticeBoundary(interval, key, value, axis) {
  const next = { ...interval, [key]: value };
  return Number.isFinite(next.start) && Number.isFinite(next.end)
    && next.start >= axis[0] && next.end <= axis.at(-1) && next.end > next.start ? next : null;
}

function suggestPracticeTarget(profile, { start, end }) {
  const window = profile.length * 0.08;
  const nearbyWidth = (from, to) => {
    const samples = profile.widths.filter((_, index) =>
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

  function makeSimulation(inputs, id) {
    const spans = inputs.map(({ interval, target }) => ({
      interval: { ...interval }, target, reference: suggestPracticeTarget(profile, interval),
    }));
    const widths = profile.widths.map((width, index) => width === null ? null : spans.reduce((widest, span) =>
      Math.max(widest, simulatePracticeWidth(width, profile.distance[index], span, profile.maximumTarget)), width));
    return { id: String(id), spans, widths };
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

  function issue() {
    for (const { id, interval, target } of stents) {
      let problem = "";
      if (interval.end - interval.start < length * 0.05) problem = "Choose a span of at least 5% of the traced length.";
      else if (coverage(interval) < 0.75) problem = "Choose a span with measurable vessel edges at 75% or more of its samples.";
      else if (!Number.isFinite(target) || target <= 0 || target > profile.maximumTarget) {
        problem = target === null ? "Use the suggested width or enter your own target width."
          : "Enter a positive target width within the image dimensions.";
      }
      if (problem) return stents.length > 1 ? "Stent " + id + " · " + problem : problem;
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
        stents: stents.map(stent => ({ id: stent.id, ...copy(stent) })),
        active: active.id, selected: selected?.id ?? null,
        simulations: simulations.map(item => item.spans.map(copy)),
      };
    },
    coverage, issue, move: movePracticeBoundary,
    suggestTarget() { return suggestPracticeTarget(profile, active.interval); },
    setInterval(next) { active.interval = next; },
    setTarget(target) { active.target = target; },
    reset() { active.interval = initial; },
    addStent() {
      const { end } = active.interval;
      const start = Math.min(end + length * 0.02, length * 0.8);
      active = { id: ++nextId, interval: { start, end: Math.min(length, start + length * 0.2) }, target: null };
      stents.push(active);
    },
    selectStent(id) { active = stents.find(stent => stent.id === id) ?? active; },
    removeStent() {
      if (stents.length < 2) return;
      const index = stents.indexOf(active);
      stents.splice(index, 1);
      active = stents[Math.min(index, stents.length - 1)];
    },
    select(id) { selected = simulations.find(record => record.id === id) || null; },
    simulate() {
      const problem = issue();
      if (problem) return problem;
      selected = makeSimulation(stents, simulations.length + 1);
      simulations.push(selected);
      return "";
    },
  };
}
