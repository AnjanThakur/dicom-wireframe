import { pixelPoint, validAxis } from "./extraction-display.mjs";

export function vesselSamples(geometry, width, height) {
  const arc = geometry?.arc_length_mm, points = geometry?.centerline_px;
  if (!validAxis(arc) || !Array.isArray(points) || points.length !== arc.length) return [];
  return points.flatMap((point, index) => pixelPoint(point, width, height)
    ? [{ ...point, index, arc: arc[index] }] : []);
}

export function atArc(samples, arc) {
  if (!samples.length || !Number.isFinite(arc) || arc < samples[0].arc || arc > samples.at(-1).arc) return null;
  const ranked = samples.map(sample => ({ sample, distance: Math.abs(sample.arc - arc) }))
    .sort((a, b) => a.distance - b.distance);
  if (ranked[1]?.distance === ranked[0].distance && ranked[1].sample.arc === ranked[0].sample.arc) return null;
  return ranked[0].sample;
}

export function fromImage(samples, x, y, project, radius = 12) {
  const ranked = samples.map(sample => {
    const position = project(sample);
    return { sample, distance: Math.hypot(position.x - x, position.y - y) };
  }).filter(item => item.distance <= radius).sort((a, b) => a.distance - b.distance);
  const best = ranked[0];
  if (!best) return null;
  if (ranked.some(item => Math.abs(item.sample.index - best.sample.index) > 2 && item.distance <= best.distance + 1)) return null;
  return best.sample;
}

export function fractionArc(axis, fraction) {
  return validAxis(axis) && Number.isFinite(fraction) && fraction >= 0 && fraction <= 1
    ? axis[0] + fraction * (axis.at(-1) - axis[0]) : null;
}

export function createLinkedSelection() {
  let identity, persistent = null, hover = null;
  return {
    bind(next) { if (next !== identity) { identity = next; persistent = hover = null; } },
    select(value) { persistent = value; hover = null; },
    preview(value) { hover = value; },
    clear() { persistent = hover = null; },
    get current() { return hover || persistent; },
    get persistent() { return persistent; },
  };
}
