import { landmarksAtPixels, pixelPoint, validAxis } from "./extraction-display.mjs";
import { pointKey, practicePaths, practicePointPath } from "./annotation-editing.mjs";

function dot(ink, x, y, color, radius) {
  ink.beginPath();
  ink.arc(x, y, radius, 0, 2 * Math.PI);
  ink.fillStyle = color;
  ink.fill();
  ink.strokeStyle = '#203544';
  ink.lineWidth = 1;
  ink.stroke();
}

function label(ink, text, x, y, font, fill, stroke) {
  ink.font = font;
  ink.fillStyle = fill;
  ink.strokeStyle = stroke;
  ink.lineWidth = 3;
  ink.strokeText(text, x, y);
  ink.fillText(text, x, y);
}

export function paintOverlay(ink, { width, height, geometry, marks, accepted, hoveredArc, selected, branches, labeledPaths }) {
  if (Array.isArray(geometry?.centerline_px)) {
    ink.beginPath();
    let connected = false;
    for (const point of geometry.centerline_px) {
      if (!pixelPoint(point, width, height)) { connected = false; continue; }
      if (connected) ink.lineTo(point.x_px, point.y_px);
      else ink.moveTo(point.x_px, point.y_px);
      connected = true;
    }
    ink.strokeStyle = "#66ead5";
    ink.lineWidth = 2;
    ink.stroke();
  }
  const landmarks = landmarksAtPixels(geometry, width, height);
  landmarks.forEach(({ point }, index) => {
    dot(ink, point.x_px, point.y_px, "#ffd58a", 4);
    label(ink, String(index + 1), point.x_px + 10, point.y_px + (index % 2 ? 14 : -7), "bold 10px Segoe UI, sans-serif", "#fff4d9", "#172f3d");
  });
  const arc = geometry?.arc_length_mm;
  if (hoveredArc !== null && validAxis(arc) && arc.length === geometry.centerline_px?.length) {
    const point = geometry.centerline_px[arc.findIndex(value => value >= hoveredArc)];
    if (pixelPoint(point, width, height)) {
      dot(ink, point.x_px, point.y_px, "#fff2a7", 5);
      ink.beginPath();
      ink.moveTo(point.x_px, point.y_px - 9); ink.lineTo(point.x_px + 9, point.y_px);
      ink.lineTo(point.x_px, point.y_px + 9); ink.lineTo(point.x_px - 9, point.y_px); ink.closePath();
      ink.strokeStyle = '#ffffff'; ink.lineWidth = 4; ink.stroke();
      ink.strokeStyle = '#125891'; ink.lineWidth = 2; ink.stroke();
    }
  }
  const model = branches?.length ? practicePaths({ points: marks, branches }) : null;
  let vesselNumber = 0;
  if (model && !accepted) {
    for (const { path } of model.paths.slice(1)) {
      ink.beginPath();
      ink.moveTo(path[0].x_px, path[0].y_px);
      for (const marker of path.slice(1)) ink.lineTo(marker.x_px, marker.y_px);
      ink.strokeStyle = "#b14508";
      ink.lineWidth = 2;
      ink.stroke();
    }
  }
  const junctions = model?.paths.filter(path => labeledPaths?.includes(path.id)).map(path => path.anchorKey) ?? [];
  for (const marker of marks) {
    if (model && labeledPaths && !labeledPaths.includes(practicePointPath(marker)) && !junctions.includes(pointKey(marker))) continue;
    if (selected === pointKey(marker)) {
      ink.beginPath();
      ink.arc(marker.x_px, marker.y_px, 8.5, 0, 2 * Math.PI);
      ink.strokeStyle = '#ffffff'; ink.lineWidth = 2; ink.stroke();
      ink.beginPath();
      ink.arc(marker.x_px, marker.y_px, 7, 0, 2 * Math.PI);
      ink.strokeStyle = "#125891";
      ink.lineWidth = 2.5;
      ink.stroke();
    }
    const important = selected === pointKey(marker) || junctions.includes(pointKey(marker))
      || marker === marks[0] || marker === marks.at(-1);
    dot(ink, marker.x_px, marker.y_px, marker.role ? "#ffbd83" : accepted ? "#6aebd5" : "#fff2a7", important ? 4 : accepted ? 3 : 2);
    const text = model?.labels.get(pointKey(marker)) ?? (!marker.role
      ? String(++vesselNumber) : `B${marker.branch_group_id.split("-").at(-1)}`);
    if (important) label(ink, text, marker.x_px + 6, marker.y_px - 4, "bold 12px Segoe UI, sans-serif", "#101c25", "#f9ffff");
  }
  return landmarks;
}

export function paintPracticeTrace(ink, profile, wall = "#159b8e", center = "#08736b") {
  for (const [points, color, width] of [
    [profile.boundaries.map(pair => pair?.[0]), wall, 1],
    [profile.boundaries.map(pair => pair?.[1]), wall, 1],
    [profile.centerline, center, 2],
  ]) {
    ink.beginPath();
    let connected = false;
    for (const point of points) {
      if (point) {
        if (connected) ink.lineTo(...point);
        else ink.moveTo(...point);
      }
      connected = Boolean(point);
    }
    ink.strokeStyle = color;
    ink.lineWidth = width;
    ink.stroke();
  }
}

export function paintFrame(ink, image, { brightness, contrast }) {
  ink.clearRect(0, 0, ink.canvas.width, ink.canvas.height);
  if (!image) return;
  ink.save();
  if (brightness !== 100 || contrast !== 100) ink.filter = `brightness(${brightness}%) contrast(${contrast}%)`;
  ink.drawImage(image, 0, 0);
  ink.restore();
}
