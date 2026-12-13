export function pixelPoint(point, width, height) {
  return Number.isFinite(point?.x_px) && Number.isFinite(point?.y_px)
    && point.x_px >= 0 && point.x_px < width && point.y_px >= 0 && point.y_px < height;
}

export function validAxis(values) {
  return Array.isArray(values) && values.length > 0
    && values.every((value, i) => Number.isFinite(value) && (!i || value >= values[i - 1]));
}

// Keep sample positions intact. Plotly renders null samples as gaps.
export function sampledValues(axis, values) {
  if (!validAxis(axis) || !Array.isArray(values) || axis.length !== values.length) return null;
  const samples = Array.from(values, value => Number.isFinite(value) ? value : null);
  return samples.some(value => value !== null) ? samples : null;
}

export function landmarksAtPixels(geometry, width, height) {
  if (!Array.isArray(geometry?.centerline_px) || !Array.isArray(geometry.landmarks)) return [];
  const { centerline_px: points, arc_length_mm: arc } = geometry;
  return geometry.landmarks.flatMap(landmark => {
    if (typeof landmark?.landmark_id !== "string" || typeof landmark.kind !== "string") return [];
    let index = landmark.centerline_index;
    if (index == null && validAxis(arc) && arc.length === points.length
      && Number.isFinite(landmark.arc_fraction) && landmark.arc_fraction >= 0 && landmark.arc_fraction <= 1) {
      const target = arc[0] + landmark.arc_fraction * (arc.at(-1) - arc[0]);
      index = arc.reduce((nearest, value, i) =>
        Math.abs(value - target) < Math.abs(arc[nearest] - target) ? i : nearest, 0);
    }
    const point = Number.isInteger(index) ? points[index] : null;
    return pixelPoint(point, width, height) ? [{ kind: landmark.kind, id: landmark.landmark_id, point }] : [];
  });
}
