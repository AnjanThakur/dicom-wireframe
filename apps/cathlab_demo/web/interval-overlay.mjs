import { pixelPoint, validAxis } from "./extraction-display.mjs";
import { validInterval } from "./result-integrity.mjs";

// Clip adjacent supplied display segments. Interpolation places visual endpoints only.
export function intervalSegments(geometry, interval, width, height) {
  const arc = geometry?.arc_length_mm, points = geometry?.centerline_px;
  if (!validAxis(arc) || !Array.isArray(points) || points.length !== arc.length || !validInterval(interval, arc)) return [];
  const segments = [];
  for (let i = 1; i < points.length; i++) {
    if (!pixelPoint(points[i - 1], width, height) || !pixelPoint(points[i], width, height) || arc[i] <= arc[i - 1]) continue;
    const start = Math.max(arc[i - 1], interval.proximal_arc_mm);
    const end = Math.min(arc[i], interval.distal_arc_mm);
    if (end <= start) continue;
    const interpolate = value => {
      const fraction = (value - arc[i - 1]) / (arc[i] - arc[i - 1]);
      return { x_px: points[i - 1].x_px + fraction * (points[i].x_px - points[i - 1].x_px),
        y_px: points[i - 1].y_px + fraction * (points[i].y_px - points[i - 1].y_px) };
    };
    segments.push({ start: interpolate(start), end: interpolate(end),
      proximal: start === interval.proximal_arc_mm, distal: end === interval.distal_arc_mm });
  }
  return segments;
}

export function paintInterval(ink, geometry, interval, simulated = false) {
  const segments = intervalSegments(geometry, interval, ink.canvas.width, ink.canvas.height);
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
  ink.stroke();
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
