import { pixelPoint, validAxis } from "./extraction-display.mjs";
import { validInterval } from "./result-integrity.mjs";

// Clip adjacent supplied display segments. Interpolation places visual endpoints only.
export function intervalSegments(geometry, interval, width, height) {
  const arc = geometry?.arc_length_mm, points = geometry?.centerline_px;
  if (!validAxis(arc) || !validInterval(interval, arc)) return [];
  return clipSegments(arc, points, interval.proximal_arc_mm, interval.distal_arc_mm, width, height);
}

function clipSegments(arc, points, from, to, width, height) {
  if (!Array.isArray(points) || points.length !== arc.length) return [];
  const segments = [];
  for (let i = 1; i < points.length; i++) {
    if (!pixelPoint(points[i - 1], width, height) || !pixelPoint(points[i], width, height) || arc[i] <= arc[i - 1]) continue;
    const start = Math.max(arc[i - 1], from);
    const end = Math.min(arc[i], to);
    if (end <= start) continue;
    const interpolate = value => {
      const fraction = (value - arc[i - 1]) / (arc[i] - arc[i - 1]);
      return { x_px: points[i - 1].x_px + fraction * (points[i].x_px - points[i - 1].x_px),
        y_px: points[i - 1].y_px + fraction * (points[i].y_px - points[i - 1].y_px) };
    };
    segments.push({ start: interpolate(start), end: interpolate(end),
      proximal: start === from, distal: end === to });
  }
  return segments;
}

export function paintInterval(ink, geometry, interval, simulated = false) {
  paintSegments(ink, intervalSegments(geometry, interval, ink.canvas.width, ink.canvas.height), simulated);
}

export function paintPracticeInterval(ink, profile, interval, endpointsOnly = false) {
  paintSegments(ink, clipSegments(profile.distance, profile.pixelCenterline, interval.start, interval.end,
    ink.canvas.width, ink.canvas.height), false, endpointsOnly);
}

export function practiceWideningRuns(profile, simulation) {
  const ranges = [];
  const intervals = simulation.spans.map(({ interval }) => interval).sort((a, b) => a.start - b.start);
  for (const interval of intervals) {
    const last = ranges.at(-1);
    if (last && interval.start <= last.end) last.end = Math.max(last.end, interval.end);
    else ranges.push({ ...interval });
  }

  const sections = profile.boundaries.map((edges, i) => {
    const before = profile.widths[i], after = simulation.widths[i];
    if (!edges || !Number.isFinite(before) || !Number.isFinite(after)) return null;
    return { edges, added: Math.max(0, after - before) };
  });
  const runs = [];
  for (const { start, end } of ranges) {
    let run = null;
    for (let i = 1; i < sections.length; i++) {
      const left = profile.distance[i - 1], right = profile.distance[i];
      const from = Math.max(left, start), to = Math.min(right, end);
      if (to <= from) continue;
      const previous = sections[i - 1], next = sections[i];
      if (!previous || !next) { run = null; continue; }

      const sectionAt = distance => {
        const t = (distance - left) / (right - left);
        const edges = previous.edges.map((point, side) =>
          point.map((value, axis) => value + t * (next.edges[side][axis] - value)));
        // Apply the chart's width change to the original wall locations.
        const added = distance === start || distance === end ? 0 : previous.added + t * (next.added - previous.added);
        const normal = edges[1].map((value, axis) => value - edges[0][axis]);
        const length = Math.hypot(...normal);
        if (!length) return null;
        const widened = edges.map((point, side) =>
          point.map((value, axis) => value + (side - 0.5) * added * normal[axis] / length));
        return { distance, edges, widened, added };
      };
      const first = sectionAt(from), last = sectionAt(to);
      if (!first || !last) { run = null; continue; }
      if (!run) {
        run = [first];
        runs.push(run);
      }
      run.push(last);
    }
  }
  return runs.filter(run => run.some(section => section.added > 0));
}

export function paintPracticeWidening(ink, profile, simulation) {
  const runs = practiceWideningRuns(profile, simulation);
  ink.save();
  ink.fillStyle = "rgba(115, 58, 163, 0.24)";
  ink.strokeStyle = "#733aa3";
  ink.lineWidth = 2;
  ink.lineJoin = "round";
  for (const run of runs) {
    for (const side of [0, 1]) {
      const outline = run.map(section => section.widened[side]);
      const measured = run.map(section => section.edges[side]).reverse();
      ink.beginPath();
      ink.moveTo(...outline[0]);
      for (const point of outline.slice(1)) ink.lineTo(...point);
      for (const point of measured) ink.lineTo(...point);
      ink.closePath();
      ink.fill();
      ink.setLineDash([4, 2]);
      ink.beginPath();
      ink.moveTo(...outline[0]);
      for (const point of outline.slice(1)) ink.lineTo(...point);
      ink.stroke();
    }
  }
  ink.restore();
}

function paintSegments(ink, segments, simulated, endpointsOnly = false) {
  ink.save();
  ink.strokeStyle = simulated ? "#8a4eab" : "#ec7400";
  ink.lineWidth = simulated ? 5 : 7;
  ink.setLineDash(simulated ? [5, 4] : []);
  ink.globalAlpha = 0.7;
  ink.beginPath();
  for (const { start, end } of segments) {
    ink.moveTo(start.x_px, start.y_px);
    ink.lineTo(end.x_px, end.y_px);
  }
  if (!endpointsOnly) ink.stroke();
  ink.globalAlpha = 1;
  ink.setLineDash([]);
  ink.lineWidth = 2;
  for (const segment of segments) {
    for (const [key, point] of [["proximal", segment.start], ["distal", segment.end]]) {
      if (!segment[key]) continue;
      ink.fillStyle = simulated ? "#f5e7ff" : "#fff0da";
      ink.beginPath();
      ink.rect(point.x_px - 5, point.y_px - 5, 10, 10);
      ink.fill();
      ink.stroke();
      ink.fillStyle = ink.strokeStyle;
      ink.font = "bold 11px Segoe UI, sans-serif";
      ink.fillText(key === "proximal" ? "P" : "D", point.x_px + 7, point.y_px + 10);
    }
  }
  ink.restore();
}
