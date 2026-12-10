import { analyzeProfile, pathSamples, simulatePlan, spanCoverage, stentIssue } from "./profile.js";

const get = id => document.getElementById(id);
const viewer = get("viewer");
const ink = viewer.getContext("2d");
const chart = get("chart");
const pixels = document.createElement("canvas");
const scanner = pixels.getContext("2d", { willReadFrequently: true });
const x = Array.from({ length: 101 }, (_, i) => i);
const maxFiles = 8;
const maxSize = 32 * 1024 * 1024;
const maxGuideGap = 3;
const colors = { trace: "#69e3cb", span: "#8fbfff", cursor: "#fff5df", tracked: "#dfb7ff" };
const stentColors = [colors.span, "#ffab91", "#c8abff", "#b5dc8d", "#8fdce1"];
const chartColors = { baseline: "#a65424", simulated: "#08736b", tracked: "#7750a2" };
const chartStentColors = ["#315d99", "#ae5438", "#764f9c", "#567d35", "#2c7e86"];
const initialSpan = { start: 34, end: 73, preset: 0, target: "95" };

let cases = [];
let active = null;
let current = null;
let image = null;
let pointing = null;
let pin = null;
let drag = null;
let placement = null;
let requestId = 0;
let pending = false;
let chartPending = false;
let chartDirty = false;
let listenersInstalled = false;
let showEdgeDetails = false;

function newReview(record, example = false) {
  return {
    record, points: (record.trace ?? []).map(point => [...point]), polarity: "dark",
    artery: example ? "LAD" : "Unspecified", editing: !example, profile: null,
    scenario: null, stents: [{ id: 1, ...initialSpan, ...record.span }], stentIndex: 0, nextStentId: 2,
    history: [], showTrace: true,
  };
}

function message(text = "", error = false) {
  get("message").hidden = !text;
  get("message").classList.toggle("error", error);
  get("message").textContent = text;
}

function busy(value) {
  pending = value;
  get("upload").disabled = value;
  get("edit").disabled = value;
  get("undo").disabled = value;
  get("clear").disabled = value;
  get("confirm").disabled = value;
  get("artery").disabled = value;
  get("polarity").disabled = value;
  get("frame").disabled = value;
  get("previous-frame").disabled = value || current?.record.frame === 0;
  get("next-frame").disabled = value || current?.record.frame + 1 === current?.record.frameCount;
  for (const button of get("case-list").querySelectorAll("button")) button.disabled = value;
  get("plan").disabled = value || !current?.profile;
  viewer.setAttribute("aria-busy", String(value));
}

async function readJson(url, options) {
  let response;
  try {
    response = await fetch(url, options);
  } catch {
    throw new Error("The local viewer could not be reached. Check that the demo server is running.");
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "The image could not be opened.");
  return result;
}

function readDicom(file, frame = null) {
  if (!file.size || file.size > maxSize) throw new Error("Choose a non-empty DICOM file up to 32 MiB.");
  const suffix = frame === null ? "" : `?frame=${frame}`;
  return readJson(`/api/dicom${suffix}`, {
    method: "POST", headers: { "Content-Type": "application/dicom" }, body: file,
  });
}

async function showReview(study, review, token) {
  const decoded = new Image();
  decoded.src = review.record.image;
  await decoded.decode();
  if (token !== requestId) return false;
  active = study;
  current = review;
  image = decoded;
  pointing = null;
  pin = null;
  drag = null;
  placement = null;
  pixels.width = viewer.width = review.record.width;
  pixels.height = viewer.height = review.record.height;
  scanner.drawImage(decoded, 0, 0);
  if (study.example && !review.profile) {
    try {
      calculateProfile();
    } catch (error) {
      review.editing = true;
      message(error.message, true);
    }
  }
  busy(false);
  render();
  return true;
}

async function example(kind = "real") {
  get("examples").open = false;
  const token = ++requestId;
  busy(true);
  message();
  try {
    const real = kind === "real";
    const record = await readJson(real ? "/api/angiogram" : "/api/demo");
    if (token !== requestId) return;
    const review = newReview(record, true);
    const study = { name: real ? "Coronary angiogram · LAD" : "Synthetic coronary case",
      example: kind, frame: 0, reviews: new Map([[0, review]]) };
    cases = [study];
    await showReview(study, review, token);
  } catch (error) {
    if (token !== requestId) return;
    busy(false);
    message(error.message, true);
  }
}

async function upload(files) {
  if (files.length > maxFiles) {
    message(`Choose up to ${maxFiles} DICOM files at a time.`, true);
    return;
  }
  const token = ++requestId;
  busy(true);
  const candidates = [];
  const rejected = [];
  for (const [i, file] of files.entries()) {
    if (token !== requestId) return;
    message(`Checking DICOM ${i + 1} of ${files.length}…`);
    try {
      const record = await readDicom(file);
      const review = newReview(record);
      candidates.push({ file, name: file.name, rank: record.rank, frame: record.frame,
        reviews: new Map([[record.frame, review]]) });
    } catch (error) {
      rejected.push(`${file.name} — ${error.message}`);
    }
  }
  if (token !== requestId) return;
  if (!candidates.length) {
    busy(false);
    if (current) render();
    message(rejected.join("  "), true);
    return;
  }
  candidates.sort((a, b) => b.rank - a.rank);
  const shortlist = candidates.slice(0, 2);
  const study = shortlist[0];
  try {
    const shown = await showReview(study, study.reviews.get(study.frame), token);
    if (!shown) return;
    cases = shortlist;
    renderCases();
    if (files.length > 1) {
      const summary = `Kept ${shortlist.length} of ${files.length} files by image contrast and detail.`;
      message([summary, ...rejected].join("  "), rejected.length > 0);
    } else {
      message();
    }
  } catch (error) {
    if (token !== requestId) return;
    busy(false);
    message(error.message, true);
  }
}

async function showFrame(study, index) {
  const token = ++requestId;
  busy(true);
  message();
  try {
    let review = study.reviews.get(index);
    if (!review?.record.image) {
      message(`Decoding frame ${index + 1}…`);
      const record = await readDicom(study.file, index);
      if (token !== requestId) return;
      if (review) review.record = record;
      else review = newReview(record);
    }
    const shown = await showReview(study, review, token);
    if (!shown) return;
    study.reviews.delete(index);
    study.reviews.set(index, review);
    study.frame = index;
    // Keep trace state but release older previews, which are decoded again on demand.
    const cached = [...study.reviews.values()].filter(value => value.record.image);
    for (const old of cached.slice(0, Math.max(0, cached.length - 5))) delete old.record.image;
    message();
  } catch (error) {
    if (token !== requestId) return;
    busy(false);
    message(error.message, true);
    render();
  }
}

function renderCases() {
  const list = get("case-list");
  list.hidden = cases.length < 2;
  list.replaceChildren();
  for (const [i, study] of cases.entries()) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "secondary";
    button.textContent = `${i + 1} · ${study.name}`;
    button.setAttribute("aria-current", String(study === active));
    button.addEventListener("click", () => showFrame(study, study.frame));
    list.append(button);
  }
}

function render() {
  const { record, points, profile, editing } = current;
  get("study-title").textContent = active.name;
  const real = active.example === "real";
  const source = real ? "Public X-ray angiogram" : active.example ? "Synthetic reference image" : "Grayscale DICOM";
  get("study-subtitle").textContent = real
    ? "Public teaching case · Manual LAD trace"
    : active.example ? "Synthetic teaching case"
      : "Local DICOM review · Each frame has its own trace";
  get("image-description").textContent = `${record.width} × ${record.height} px · ${source}`;
  get("image-badge").hidden = false;
  get("image-badge").textContent = !real && active.example ? "SYNTHETIC" : "UNCALIBRATED";
  get("image-credit").hidden = !real;
  get("frame-chip").textContent = `Frame ${record.frame + 1} / ${record.frameCount}`;
  get("frame-controls").hidden = record.frameCount === 1;
  get("frame").max = record.frameCount;
  get("frame").value = record.frame + 1;
  get("frame-value").textContent = `${record.frame + 1} / ${record.frameCount}`;
  get("previous-frame").disabled = record.frame === 0;
  get("next-frame").disabled = record.frame === record.frameCount - 1;
  get("artery").value = current.artery;
  get("polarity").value = current.polarity;
  get("edit").hidden = editing;
  for (const id of ["undo", "clear", "confirm"]) get(id).hidden = !editing;
  get("undo").disabled = pending || !current.history.length;
  get("clear").disabled = pending || points.length === 0;
  get("confirm").disabled = pending || points.length < 3;
  get("trace-hint").hidden = !editing;
  get("trace-hint").textContent = "Click along the vessel center. Drag a point to adjust it, then confirm the trace.";
  get("trace-status").classList.toggle("confirmed", Boolean(profile));
  get("trace-status").textContent = profile ? "Confirmed" : `${points.length} points marked`;
  viewer.classList.toggle("editing", editing);
  get("coverage").textContent = profile ? `${Math.round(profile.coverage * 100)}% edge coverage` : "Awaiting trace";
  get("faint-key").hidden = !profile?.assisted.some(Boolean);
  get("tracked-key").hidden = !profile?.tracked.some(Boolean);
  get("gap-key").hidden = !profile?.widths.includes(null);
  get("step-frame").className = "done";
  get("step-trace").className = profile ? "done" : "active";
  get("step-compare").className = profile ? "active" : "";
  get("step-trace").setAttribute("aria-current", profile ? "false" : "step");
  get("step-compare").setAttribute("aria-current", profile ? "step" : "false");
  get("plan").disabled = !profile || pending;
  get("plan").hidden = !profile;
  get("plan-empty").hidden = Boolean(profile);
  renderOverlayControls();
  renderCases();
  renderSpan();
  renderCursor();
  scheduleChart();
}

function renderSpan() {
  const { profile, stents, stentIndex } = current;
  const stent = stents[stentIndex];
  const { id, start, end, preset, target } = stent;
  get("plan").style.setProperty("--stent-accent", chartStentColor(stent));
  const selector = get("stent-select");
  selector.replaceChildren(...stents.map(({ id, start, end }, i) =>
    new Option(`Stent ${id} · ${start}–${end}%`, i)));
  selector.value = stentIndex;
  get("remove-stent").disabled = stents.length === 1;
  get("remove-stent").hidden = stents.length === 1;
  get("preset").value = preset;
  get("target").value = target;
  get("span-start").max = preset ? 100 - preset : end - 5;
  get("span-start").value = start;
  get("span-end").min = start + 5;
  get("span-end").value = end;
  get("span-end").disabled = preset > 0;
  get("start-label").textContent = preset ? "Move" : "Start";
  get("start-value").max = get("span-start").max;
  get("start-value").value = start;
  get("end-value").min = get("span-end").min;
  get("end-value").value = end;
  get("end-value").disabled = preset > 0;
  get("place-start").textContent = preset ? "Place span on graph" : "Pick start on graph";
  get("place-end").disabled = preset > 0;
  get("place-start").setAttribute("aria-pressed", String(placement === "start"));
  get("place-end").setAttribute("aria-pressed", String(placement === "end"));
  const fraction = profile ? spanCoverage(profile, start, end) : 0;
  get("span-chip").hidden = !profile;
  get("span-chip").textContent = profile ? `${end - start}% of trace · ${Math.round(profile.length * (end - start) / 100)} px` : "";
  get("sim-key").hidden = !current.scenario;
  const issues = profile ? stents.map(stent => stentIssue(profile, stent.start, stent.end, Number(stent.target))) : [];
  const invalid = issues.findIndex(Boolean);
  get("run").disabled = !profile || invalid >= 0;
  get("run").textContent = stents.length === 1 ? "Run simulation" : `Simulate ${stents.length} stents`;
  let note = "Confirm a trace to set a span.";
  let outcome = "";
  const prefix = stents.length > 1 ? `Stent ${id}: ` : "";
  if (profile) note = `${prefix}${Math.round(fraction * 100)}% of span samples have visible edges.`;
  if (invalid >= 0) note = `Stent ${stents[invalid].id}: ${issues[invalid]}`;
  if (current.scenario) {
    const baseline = profile.baseline.slice(start, end + 1).filter(value => value !== null);
    const result = current.scenario.slice(start, end + 1).filter(value => value !== null);
    note = prefix ? `${prefix}mean narrowing` : "Mean narrowing in span";
    outcome = `${Math.round(baseline.reduce((a, b) => a + b, 0) / baseline.length)}% → ${Math.round(result.reduce((a, b) => a + b, 0) / result.length)}%`;
  }
  get("overlap-note").hidden = !stents.some((stent, i) => stents.slice(i + 1).some(other =>
    stent.start < other.end && other.start < stent.end));
  get("span-note").textContent = note;
  get("span-result").hidden = !outcome;
  get("span-result").textContent = outcome;
  drawImage();
}

function stentColor(stent) {
  return stentColors[(stent.id - 1) % stentColors.length];
}

function chartStentColor(stent) {
  return chartStentColors[(stent.id - 1) % chartStentColors.length];
}

function pathLine(positions, color, width) {
  if (positions.length < 2) return;
  ink.beginPath();
  positions.forEach(([x, y], i) => i ? ink.lineTo(x, y) : ink.moveTo(x, y));
  ink.strokeStyle = color;
  ink.lineWidth = width;
  ink.lineJoin = "round";
  ink.lineCap = "round";
  ink.stroke();
}

function ring([x, y], radius, color, width, fill = null) {
  ink.beginPath();
  ink.arc(x, y, radius, 0, 2 * Math.PI);
  if (fill) {
    ink.fillStyle = fill;
    ink.fill();
  }
  ink.strokeStyle = color;
  ink.lineWidth = width;
  ink.stroke();
}

function renderOverlayControls() {
  const hasTrace = current.points.length > 0;
  get("toggle-trace").disabled = !hasTrace || current.editing;
  get("toggle-trace").textContent = current.showTrace ? "Hide trace" : "Show trace";
  get("image-legend").hidden = !hasTrace || !current.showTrace;
  get("span-key").hidden = !current.profile;
  get("span-key-label").hidden = !current.profile;
}

function imageBox() {
  const bounds = viewer.getBoundingClientRect();
  const scale = Math.min(bounds.width / viewer.width, bounds.height / viewer.height);
  return { scale, left: bounds.left + (bounds.width - viewer.width * scale) / 2,
    top: bounds.top + (bounds.height - viewer.height * scale) / 2 };
}

function drawImage() {
  if (!current) return;
  ink.drawImage(image, 0, 0);
  if (!current.showTrace) return;
  const scale = imageBox().scale;
  if (scale <= 0) return;
  const { points, editing, profile, stents, stentIndex } = current;
  const positions = profile?.positions ?? (points.length > 1 ? pathSamples(points).positions : []);
  pathLine(positions, "#0b1d21bd", 4.8 / scale);
  pathLine(positions, colors.trace, 2.25 / scale);
  if (profile) {
    const selected = stents[stentIndex];
    for (const stent of [...stents.filter(stent => stent !== selected), selected]) {
      const segment = positions.slice(stent.start, stent.end + 1);
      const color = stentColor(stent);
      const active = stent === selected;
      pathLine(segment, `${color}70`, (active ? 9 : 6) / scale);
      pathLine(segment, color, (active ? 3 : 2.5) / scale);
      for (const end of [stent.start, stent.end]) ring(positions[end], 4 / scale, color, 1.5 / scale, "#142438");
      if (stents.length > 1) {
        const [x, y] = positions[Math.round((stent.start + stent.end) / 2)];
        const label = `S${stent.id}`;
        ink.font = `600 ${11 / scale}px Segoe UI, sans-serif`;
        const textWidth = ink.measureText(label).width;
        const labelY = y > 24 / scale ? y - 12 / scale : y + 20 / scale;
        const labelX = Math.min(viewer.width - textWidth - 6 / scale, Math.max(4 / scale, x - textWidth / 2));
        ink.fillStyle = "#112031";
        ink.fillRect(labelX - 3 / scale, labelY - 10 / scale, textWidth + 6 / scale, 14 / scale);
        ink.fillStyle = color;
        ink.fillText(label, labelX, labelY);
      }
    }
    for (const end of [positions[0], positions.at(-1)]) ring(end, 3.5 / scale, colors.trace, 1.8 / scale, "#142438");
  }
  if (editing) {
    for (const point of points) ring(point, 3.8 / scale, colors.trace, 1.5 / scale, "#11222e");
  }
  const index = pointing ?? pin;
  if (profile && index !== null) {
    const point = positions[index];
    const edges = profile.boundaries[index];
    if (edges) {
      const edgeColor = profile.tracked[index] ? colors.tracked : colors.cursor;
      pathLine(edges, "#101317", 3 / scale);
      pathLine(edges, edgeColor, 1.6 / scale);
      for (const edge of edges) ring(edge, 3 / scale, edgeColor, 1.5 / scale, "#101317");
    } else {
      ring(point, 8 / scale, "#101317", 4 / scale);
      ring(point, 8 / scale, colors.cursor, 2 / scale);
    }
    ring(point, 2 / scale, colors.cursor, 1 / scale, colors.cursor);
  }
}

function renderCursor() {
  const index = pointing ?? pin;
  const profile = current?.profile;
  if (placement && pointing === null) {
    get("cursor").textContent = current.stents[current.stentIndex].preset
      ? "Click the graph curve to center the fixed span." : `Click the graph curve to set the ${placement}.`;
  } else if (!profile || index === null) {
    get("cursor").textContent = pin === null
      ? "Hover to locate a point on the angiogram." : "";
  } else {
    const values = [`${index}% along trace`];
    const baseline = profile.baseline[index];
    values.push(baseline === null ? "Edges unavailable" : `Baseline ${baseline.toFixed(1)}%`);
    if (profile.assisted[index]) values.push("Faint-edge estimate");
    if (profile.tracked[index]) values.push("Tracked-edge estimate");
    const atPoint = current.stents.filter(stent => stent.start <= index && index <= stent.end);
    const result = current.scenario?.[index];
    if (atPoint.length && result != null) values.push(`Simulated ${result.toFixed(1)}%`);
    if (current.stents.length > 1 && atPoint.length) values.push(atPoint.map(stent => `S${stent.id}`).join(", "));
    get("cursor").textContent = values.join(" · ");
  }
  drawImage();
}

function scheduleChart() {
  chartDirty = true;
  if (!chartPending) {
    chartPending = true;
    requestAnimationFrame(renderChart);
  }
}

async function renderChart() {
  chartDirty = false;
  const profile = current?.profile;
  const hasEdgeDetails = profile && (profile.widths.includes(null)
    || profile.assisted.some(Boolean) || profile.tracked.some(Boolean));
  const showDetails = hasEdgeDetails && showEdgeDetails;
  get("chart-toolbar").hidden = !profile;
  get("edge-details").hidden = !hasEdgeDetails;
  get("edge-details").setAttribute("aria-pressed", String(Boolean(showDetails)));
  get("edge-legend").hidden = !showDetails;

  const traces = [];
  const stented = current?.scenario
    ? x.map(i => current.stents.some(stent => stent.start <= i && i <= stent.end)) : [];
  const simulated = current?.scenario?.map((value, i) => stented[i] ? value : null);
  const line = (name, values, color) => ({ name, x, y: values, type: "scatter", mode: "lines",
    line: { color, width: 2.7 }, connectgaps: false, hovertemplate: "%{y:.1f}% narrowing<extra>%{fullData.name}</extra>" });
  if (profile) traces.push(line("Baseline", profile.baseline, chartColors.baseline));
  if (simulated) traces.push(line("Simulated", simulated, chartColors.simulated));
  const estimateMarkers = [
    { mask: profile?.assisted, name: "Faint edges", symbol: "circle-open", color: chartColors.baseline },
    { mask: profile?.tracked, name: "Tracked edges", symbol: "square", color: chartColors.tracked },
  ];
  for (const { mask, name, symbol, color } of estimateMarkers) {
    if (!showDetails || !mask?.some(Boolean)) continue;
    traces.push({ name, x, y: profile.baseline.map((value, i) => mask[i] ? value : null),
      type: "scatter", mode: "markers", marker: { symbol, size: 7, color }, hoverinfo: "skip" });
  }
  const shapes = [];
  if (profile) {
    const selected = current.stents[current.stentIndex];
    for (const stent of [...current.stents.filter(stent => stent !== selected), selected]) {
      const active = stent === selected;
      const y = active ? 1.045 : 1.075;
      shapes.push({ type: "line", xref: "x", yref: "paper", x0: stent.start,
        x1: stent.end, y0: y, y1: y, line: { color: chartStentColor(stent), width: active ? 4 : 2 } });
    }
  }
  let hasGuide = false;
  for (let i = 0; i < (profile?.widths.length ?? 0); i += 1) {
    if (profile.widths[i] !== null) continue;
    const start = i;
    while (profile.widths[i + 1] === null) i += 1;
    if (showDetails) shapes.push({ type: "rect", xref: "x", yref: "paper", x0: Math.max(0, start - 0.5),
      x1: Math.min(100, i + 0.5), y0: 0, y1: 1, fillcolor: "#8395af38", line: { width: 0 }, layer: "below" });
    const left = start - 1;
    const right = i + 1;
    if (i - start + 1 > maxGuideGap || left < 0 || right >= profile.widths.length) continue;
    hasGuide = true;
    // Plot the connector separately. The profile still has nulls at every missing sample.
    const guide = (values, color) => ({ type: "line", xref: "x", yref: "y", x0: left,
      x1: right, y0: values[left], y1: values[right], line: { color, width: 2, dash: "2px,3px" } });
    shapes.push(guide(profile.baseline, chartColors.baseline));
    if (simulated && stented.slice(left, right + 1).every(Boolean)
      && (simulated[left] !== profile.baseline[left] || simulated[right] !== profile.baseline[right])) {
      shapes.push(guide(simulated, chartColors.simulated));
    }
  }
  get("guide-note").hidden = !hasGuide;
  if (profile && pin !== null) shapes.push({ type: "line", xref: "x", yref: "paper", x0: pin,
    x1: pin, y0: 0, y1: 1, line: { color: "#455c69", width: 1, dash: "dot" } });
  const axis = { fixedrange: true, gridcolor: "#dbe6e9", zeroline: false,
    tickfont: { size: 12, color: "#4d6570" }, ticksuffix: "%" };
  const annotations = profile ? [] : [{ text: "Confirm the artery trace to see the profile.",
    xref: "paper", yref: "paper", x: 0.5, y: 0.5, showarrow: false, font: { color: "#4d6570", size: 12 } }];
  try {
    await window.Plotly.react(chart, traces, {
      autosize: true, margin: { t: 22, b: 43, l: 59, r: 20 }, showlegend: false,
      paper_bgcolor: "transparent", plot_bgcolor: "#f7fbfc", annotations, shapes,
      hovermode: "x", hoverdistance: 15, hoverlabel: { bgcolor: "#123743", font: { color: "#fff" } },
      xaxis: { ...axis, range: [0, 100], dtick: 25, title: { text: "Position along trace", font: { size: 12, color: "#365460" } },
        showspikes: true, spikemode: "across", spikesnap: "data", spikedash: "dot", spikecolor: "#455c69", spikethickness: 1 },
      yaxis: { ...axis, range: [0, 100], dtick: 25, title: { text: "Narrowing", font: { size: 12, color: "#365460" } } },
    }, { responsive: true, displayModeBar: false, displaylogo: false, scrollZoom: false });
    if (!listenersInstalled) {
      chart.on("plotly_hover", event => {
        pointing = event.points[0]?.x ?? null;
        renderCursor();
      });
      chart.on("plotly_unhover", () => {
        pointing = null;
        renderCursor();
      });
      chart.on("plotly_click", event => {
        const index = event.points[0]?.x;
        if (pending || !current?.profile || index == null) return;
        pin = index;
        if (placement !== null) {
          setEndpoint(placement, index, true);
          placement = null;
          renderSpan();
        }
        renderCursor();
        scheduleChart();
      });
      listenersInstalled = true;
    }
  } catch {
    message("The chart could not load. Reload the local demo to try again.", true);
  } finally {
    chartPending = false;
    if (chartDirty) scheduleChart();
  }
}

function snapshot() {
  current.history.push(current.points.map(point => [...point]));
  if (current.history.length > 50) current.history.shift();
}

function tracePoint(event) {
  const { scale, left, top } = imageBox();
  return [(event.clientX - left) / scale, (event.clientY - top) / scale];
}

function inside([x, y]) {
  return x >= 0 && x < viewer.width && y >= 0 && y < viewer.height;
}

viewer.addEventListener("pointerdown", event => {
  if (!current?.editing || pending || event.button !== 0) return;
  const point = tracePoint(event);
  if (!inside(point)) return;
  message();
  const threshold = 9 / imageBox().scale;
  const selected = current.points.findIndex(([x, y]) => Math.hypot(point[0] - x, point[1] - y) <= threshold);
  if (selected < 0 && current.points.length >= 120) {
    message("The trace is limited to 120 points. Drag existing points to refine the path.", true);
    return;
  }
  snapshot();
  if (selected === -1) {
    current.points.push(point);
    drag = current.points.length - 1;
  } else {
    drag = selected;
  }
  viewer.setPointerCapture(event.pointerId);
  render();
});

viewer.addEventListener("pointermove", event => {
  if (drag === null) return;
  const point = tracePoint(event);
  if (!inside(point)) return;
  current.points[drag] = point;
  drawImage();
});
viewer.addEventListener("lostpointercapture", () => { drag = null; });
new ResizeObserver(drawImage).observe(viewer);

function invalidateProfile() {
  current.editing = true;
  current.showTrace = true;
  current.profile = null;
  current.scenario = null;
  pin = null;
  pointing = null;
  placement = null;
  render();
}

function calculateProfile() {
  current.profile = analyzeProfile(current.points,
    scanner.getImageData(0, 0, pixels.width, pixels.height), current.polarity);
  current.editing = false;
}

function setEndpoint(endpoint, value, useCenter = false) {
  const span = current.stents[current.stentIndex];
  if (span.preset > 0) {
    span.start = Math.max(0, Math.min(100 - span.preset, value - (useCenter ? Math.round(span.preset / 2) : 0)));
    span.end = span.start + span.preset;
  } else if (endpoint === "start") {
    span.start = Math.max(0, Math.min(span.end - 5, value));
  } else {
    span.end = Math.max(span.start + 5, Math.min(100, value));
  }
  updateScenario();
}

function updateScenario() {
  current.scenario = null;
  renderSpan();
  renderCursor();
  scheduleChart();
}

function addStent() {
  const { profile, stents } = current;
  const length = 15;
  let bestStart = 0;
  let bestScore = -1;
  // Start in a supported, uncovered part of the trace when available.
  for (let start = 0; start + length <= 100; start += 1) {
    const end = start + length;
    const coverage = spanCoverage(profile, start, end);
    const free = x.slice(start, end + 1).filter(position =>
      stents.every(stent => position < stent.start || position > stent.end)).length;
    const score = (coverage >= 0.75 ? 100 : 0) + free + coverage;
    if (score > bestScore) {
      bestScore = score;
      bestStart = start;
    }
  }
  stents.push({ ...initialSpan, id: current.nextStentId, start: bestStart, end: bestStart + length });
  current.nextStentId += 1;
  current.stentIndex = stents.length - 1;
  placement = null;
  updateScenario();
}

get("upload").addEventListener("change", event => {
  const files = Array.from(event.target.files);
  event.target.value = "";
  if (files.length) upload(files);
});
get("example").addEventListener("click", () => example("real"));
get("synthetic").addEventListener("click", () => example("synthetic"));
for (const id of ["step-frame", "step-trace", "step-compare"]) {
  get(id).addEventListener("click", event => {
    const heading = get(event.currentTarget.getAttribute("aria-controls"));
    heading.scrollIntoView({ block: "start" });
    heading.focus({ preventScroll: true });
  });
}
get("toggle-trace").addEventListener("click", () => {
  current.showTrace = !current.showTrace;
  renderOverlayControls();
  drawImage();
});
get("frame").addEventListener("input", event => {
  get("frame-value").textContent = `${event.target.value} / ${current.record.frameCount}`;
});
get("frame").addEventListener("change", event => showFrame(active, Number(event.target.value) - 1));
get("previous-frame").addEventListener("click", () => {
  if (current.record.frame > 0) showFrame(active, current.record.frame - 1);
});
get("next-frame").addEventListener("click", () => {
  if (current.record.frame + 1 < current.record.frameCount) showFrame(active, current.record.frame + 1);
});
get("artery").addEventListener("change", event => { current.artery = event.target.value; });
get("polarity").addEventListener("change", event => {
  current.polarity = event.target.value;
  message();
  invalidateProfile();
});
get("edit").addEventListener("click", () => {
  message();
  invalidateProfile();
});
get("undo").addEventListener("click", () => {
  current.points = current.history.pop();
  message();
  render();
});
get("clear").addEventListener("click", () => {
  snapshot();
  current.points = [];
  message();
  render();
});
get("confirm").addEventListener("click", () => {
  try {
    calculateProfile();
    message();
    render();
  } catch (error) {
    message(error.message, true);
  }
});
get("edge-details").addEventListener("click", () => {
  showEdgeDetails = !showEdgeDetails;
  scheduleChart();
});
get("stent-select").addEventListener("change", event => {
  current.stentIndex = Number(event.target.value);
  placement = null;
  renderSpan();
  renderCursor();
  scheduleChart();
});
get("add-stent").addEventListener("click", addStent);
get("remove-stent").addEventListener("click", () => {
  current.stents.splice(current.stentIndex, 1);
  current.stentIndex = Math.min(current.stentIndex, current.stents.length - 1);
  placement = null;
  updateScenario();
});
get("preset").addEventListener("change", event => {
  const stent = current.stents[current.stentIndex];
  stent.preset = Number(event.target.value);
  placement = null;
  if (stent.preset) setEndpoint("start", Math.round((stent.start + stent.end) / 2), true);
  else updateScenario();
});
get("span-start").addEventListener("input", event => setEndpoint("start", Number(event.target.value)));
get("span-end").addEventListener("input", event => setEndpoint("end", Number(event.target.value)));
for (const endpoint of ["start", "end"]) {
  const field = get(`${endpoint}-value`);
  field.addEventListener("input", () => {
    if (field.validity.valid && Number.isInteger(field.valueAsNumber)) {
      setEndpoint(endpoint, field.valueAsNumber);
    }
  });
  field.addEventListener("blur", () => {
    const value = field.valueAsNumber;
    const stent = current?.stents[current.stentIndex];
    if (!stent || value === stent[endpoint]) return;
    if (Number.isFinite(value)) setEndpoint(endpoint, Math.round(value));
    else renderSpan();
  });
}
get("target").addEventListener("input", event => {
  current.stents[current.stentIndex].target = event.target.value;
  updateScenario();
});
for (const endpoint of ["start", "end"]) {
  get(`place-${endpoint}`).addEventListener("click", () => {
    placement = placement === endpoint ? null : endpoint;
    renderSpan();
    renderCursor();
  });
}
get("run").addEventListener("click", () => {
  try {
    current.scenario = simulatePlan(current.profile, current.stents);
    placement = null;
    message();
    render();
  } catch (error) {
    message(error.message, true);
  }
});

example();
