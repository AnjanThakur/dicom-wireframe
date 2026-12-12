const $ = id => document.getElementById(id);
const terminal = new Set(["Complete", "Failed", "Cancelled"]);
const titles = { precheck: "Image check", stage_a: "Preparing the vessel", stage_b: "Analysis", stage_v: "Simulation" };
const pollDelay = { precheck: 1000, stage_a: 2000, stage_b: 3000, stage_v: 1000 };
const api = "/api/v1";
const viewer = $("viewer");
const ink = viewer.getContext("2d");
const chart = $("cine-chart");
const tabs = [...document.querySelectorAll("[data-view]")];
const state = {
  case: null, series: null, frame: 0, images: new Map(), marks: [], seedFrame: null,
  accepted: false, shownFrame: null, jobs: [], extraction: null, results: null, interval: null,
  evaluation: null, simulations: [], simulatedId: "", view: "results", sample: 0,
  epoch: 0, busy: false, compute: true, registry: {}, config: {}, hoveredArc: null,
  editBackup: null, planOpen: false, followAnalysisJob: null,
};
let landingTimer;
let markHistory = [];
let draggedMark = null;
let evaluationSequence = 0;
let chartRendering = false;
let chartDirty = false;
let redirectingToSignIn = false;
const polling = new Map();

const casePath = () => `/cases/${encodeURIComponent(state.case.case_id)}`;
const seriesPath = () => `${casePath()}/series/${encodeURIComponent(state.series.series_id)}`;
const eligible = () => Boolean(state.results?.curve && state.results.outcome_status !== "indeterminate");
const currentJobs = () => state.jobs.filter(j => j.analysis_version === state.case?.analysis_version || j.type === "precheck");
const latest = type => currentJobs().find(job => job.type === type);
const active = type => currentJobs().some(job => job.type === type && !terminal.has(job.status));
const checked = () => ["passed", "passed_with_warnings", "failed"].includes(state.series?.precheck_status);
const writable = () => !state.case?.archived && !state.busy;
const hasTrace = () => Boolean(state.accepted || state.extraction || latest("stage_a")
  || state.case?.derived_status === "ready_for_analysis");
const tracing = () => checked() && (!hasTrace() || Boolean(state.editBackup));
const traceFrame = () => state.seedFrame ?? state.editBackup?.seedFrame;
const canMark = () => state.series && tracing() && writable()
  && (traceFrame() == null || traceFrame() === state.frame);
const isHardStop = job => job?.status === "Failed" && job.reasons.some(reason => reason.severity === "hard_stop"
  || reason.code === "PERSIST.STARTUP_HASH_MISMATCH");
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

class RequestError extends Error {
  constructor(response, body) {
    super(body.error?.message || `Request failed (${response.status}).`);
    this.status = response.status;
    this.payload = body.error;
  }
}

async function request(path, options, prefix = api) {
  const response = await fetch(prefix + path, { ...options, credentials: "same-origin", redirect: "error" });
  const body = response.status === 204 ? null : await response.json().catch(() => ({}));
  if (response.status === 401 && state.config.sign_in_url && !redirectingToSignIn) {
    const login = new URL(state.config.sign_in_url, location.origin);
    if (["https:", "http:"].includes(login.protocol)) {
      login.searchParams.set("return_to", location.pathname + location.search);
      redirectingToSignIn = true;
      location.assign(login);
    }
  }
  if (!response.ok) throw new RequestError(response, body ?? {});
  if (response.status !== 204 && !response.headers.get("content-type")?.includes("application/json")) {
    throw new Error("The Cine Physiology gateway returned an unexpected response.");
  }
  return body;
}

const json = body => ({
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

function message(text = "", error = false) {
  $("notice").textContent = text;
  $("notice").classList.toggle("error", error);
  $("notice").hidden = !text;
}

function notices(container, entries = []) {
  container.replaceChildren(...entries.map(reason => {
    const box = document.createElement("div");
    const infrastructure = reason.origin === "system" || reason.code === "PERSIST.STARTUP_HASH_MISMATCH";
    box.className = `notice ${infrastructure ? "info" : reason.severity || "info"}`;
    for (const text of [reason.user_message, reason.remediation].filter(Boolean)) {
      const paragraph = document.createElement("p");
      paragraph.textContent = text;
      box.append(paragraph);
    }
    return box;
  }));
}

function failure(error, container) {
  state.compute = error.status === 503 ? false : state.compute;
  if (container) {
    const code = error.payload?.code;
    notices(container, [{ ...state.registry[code], severity: state.registry[code]?.severity || "error",
      user_message: error.payload?.message || error.message }]);
  } else {
    message(error.message, error.status !== 503);
  }
}

async function act(operation, target) {
  if (state.busy) return;
  const epoch = state.epoch;
  state.busy = true;
  message();
  if (target) target.replaceChildren();
  render();
  try {
    await operation();
  } catch (error) {
    if (epoch === state.epoch) {
      failure(error, target);
      if (error.status === 409) await refresh(epoch).catch(() => {});
    }
  } finally {
    state.busy = false;
    render();
  }
}

async function caseList() {
  const list = await request(`/cases?limit=50&include_archived=${$("include-archived").checked}`);
  $("cases").replaceChildren(...list.cases.map(item => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "secondary";
    button.setAttribute("aria-current", String(item.case_id === state.case?.case_id));
    button.append(document.createTextNode(item.label));
    if (item.archived) {
      const caption = document.createElement("small");
      caption.textContent = "Archived";
      button.append(caption);
    }
    button.addEventListener("click", () => act(() => openCase(item.case_id)));
    return button;
  }));
  return list.cases;
}

const formatStatus = status => (status || "").replaceAll("_", " ");

function clearOutputs() {
  clearTimeout(landingTimer);
  evaluationSequence += 1;
  Object.assign(state, { extraction: null, results: null, evaluation: null, interval: null,
    simulations: [], simulatedId: "", sample: 0, hoveredArc: null, planOpen: false,
    followAnalysisJob: null, view: "results" });
  $("ledger").hidden = true;
  $("ledger").replaceChildren();
  $("landing-notices").replaceChildren();
  $("simulation-notices").replaceChildren();
}

function resetSeries(series) {
  state.series = series || null;
  markHistory = [];
  draggedMark = null;
  Object.assign(state, { frame: 0, images: new Map(), marks: [], seedFrame: null, shownFrame: null,
    accepted: false, editBackup: null });
  $("branch-options").open = false;
  $("image-details").open = false;
  $("result-details").open = false;
  $("seed-kind").value = "vessel";
  $("branch-group-field").hidden = true;
  drawFrame();
  $("selection-notices").replaceChildren();
  clearOutputs();
}

async function openCase(id) {
  const selected = await request(`/cases/${encodeURIComponent(id)}`);
  const epoch = ++state.epoch;
  state.case = selected;
  state.jobs = [];
  state.view = "results";
  resetSeries(selected.series[0]);
  $("case-menu").open = false;
  const url = new URL(location.href);
  url.searchParams.set("case", id);
  history.replaceState({}, "", url);
  await refresh(epoch, true);
  await caseList();
}

async function refresh(epoch, showReference = false) {
  if (!state.case) return;
  const path = casePath();
  const [record, jobs] = await Promise.all([request(path), request(`${path}/jobs`)]);
  if (epoch !== state.epoch) return;
  if (state.case.analysis_version !== record.analysis_version) clearOutputs();
  state.case = record;
  state.series = record.series.find(series => series.series_id === state.series?.series_id) || null;
  state.jobs = jobs.jobs;
  const selection = record.vessel_selection;
  if (showReference && selection && selection.series_id === state.series?.series_id) {
    state.marks = [...selection.vessel_seeds, ...selection.branch_seeds];
    state.seedFrame = selection.frame_index;
    state.accepted = true;
    setFrame(state.seedFrame);
  }
  const version = record.analysis_version;
  const a = latest("stage_a");
  const b = latest("stage_b");
  if (a?.status === "Complete" && a.outcome?.status === "success" && state.series && !state.extraction) {
    const data = await request(`${path}/extraction?version=${version}`);
    if (epoch !== state.epoch || state.case.analysis_version !== version) return;
    if (data.analysis_version === version && data.series_id === state.series?.series_id) {
      state.extraction = data;
      if (showReference) setFrame(data.reference_frame_index);
    }
  }
  if (b?.status === "Complete" && b.outcome?.has_curve && state.extraction && !state.results) {
    const data = await request(`${path}/results?version=${version}`);
    if (epoch !== state.epoch || state.case.analysis_version !== version) return;
    if (data.analysis_version === version) {
      state.results = data;
      state.interval = { ...data.landing_interval };
      state.view = "results";
    }
  }
  if (eligible() && (state.simulations.length || currentJobs().some(job => job.type === "stage_v" && job.status === "Complete"))) {
    const collection = await request(`${path}/virtual-stents`);
    if (epoch !== state.epoch || state.case.analysis_version !== version) return;
    const records = collection.virtual_stents.filter(item => item.analysis_version === version);
    const baselineAxis = state.results.curve.arc_length_mm;
    state.simulations = records.filter(item => item.labeled_simulated === true
      && item.simulated_curve?.arc_length_mm?.length === baselineAxis.length
      && item.simulated_curve.arc_length_mm.every((value, index) => value === baselineAxis[index])
      && item.simulated_curve.delta_p?.length === baselineAxis.length);
    if (records.length !== state.simulations.length) {
      message("A simulation response could not be displayed. Check its label and distance axis.", true);
    }
  }
  for (const job of currentJobs()) if (!terminal.has(job.status)) watch(job);
  render();
  loadFrame();
}

function watch(job) {
  const epoch = state.epoch;
  const key = `${epoch}/${job.job_id}`;
  if (polling.has(key)) return;
  polling.set(key, true);
  (async () => {
    try {
      while (epoch === state.epoch && !state.case?.archived) {
        await pause(pollDelay[job.type]);
        if (epoch !== state.epoch || state.case?.archived) return;
        const fresh = await request(`/jobs/${encodeURIComponent(job.job_id)}`);
        if (epoch !== state.epoch) return;
        state.jobs = [fresh, ...state.jobs.filter(item => item.job_id !== fresh.job_id)]
          .sort((a, b) => b.created_at.localeCompare(a.created_at));
        renderJobs();
        if (terminal.has(fresh.status)) {
          const known = new Set(state.simulations.map(item => item.virtual_stent_id));
          await refresh(epoch);
          if (epoch !== state.epoch) return;
          if (state.followAnalysisJob === fresh.job_id) {
            state.followAnalysisJob = null;
            if (fresh.status === "Complete" && fresh.outcome?.status === "success" && state.extraction && !state.case.archived) {
              await startJob(`${casePath()}/jobs`, { type: "stage_b", series_id: state.series.series_id });
            }
            render();
          }
          if (fresh.type === "stage_v" && fresh.status === "Complete") {
            state.simulatedId = state.simulations.find(item => !known.has(item.virtual_stent_id))?.virtual_stent_id
              || state.simulatedId;
            render();
          }
          await caseList();
          return;
        }
      }
    } catch (error) {
      if (epoch === state.epoch) failure(error);
    } finally {
      polling.delete(key);
    }
  })();
}

async function startJob(path, body) {
  const job = await request(path, json(body));
  state.jobs = [job, ...state.jobs.filter(item => item.job_id !== job.job_id)];
  watch(job);
  return job;
}

function frameImage(index) {
  if (!state.images.has(index)) {
    const image = new Image();
    image.src = `${api}${seriesPath()}/frames/${index}`;
    const promise = image.decode().then(() => image);
    promise.catch(() => {});
    state.images.set(index, promise);
  }
  return state.images.get(index);
}

async function loadFrame() {
  if (!state.series) return drawFrame();
  const { frame, epoch, images, series } = state;
  try {
    const image = await frameImage(frame);
    if (epoch !== state.epoch || frame !== state.frame || images !== state.images) return;
    viewer.width = image.naturalWidth;
    viewer.height = image.naturalHeight;
    $("frame-message").hidden = true;
    drawFrame(image);
    state.shownFrame = frame;
    for (const index of [frame - 1, frame + 1, frame + 2]) {
      if (index >= 0 && index < series.n_frames) frameImage(index);
    }
    for (const index of images.keys()) if (Math.abs(index - frame) > 4) images.delete(index);
  } catch {
    if (epoch !== state.epoch || frame !== state.frame || images !== state.images) return;
    drawFrame();
    state.shownFrame = null;
    $("frame-message").textContent = "Frame unavailable. Select another frame.";
    $("frame-message").hidden = false;
  }
}

function setFrame(index) {
  if (!state.series) return;
  state.frame = Math.min(state.series.n_frames - 1, Math.max(0, index));
  state.hoveredArc = null;
  renderFrameControls();
  loadFrame();
}

function drawFrame(image) {
  ink.clearRect(0, 0, viewer.width, viewer.height);
  if (!image) return;
  ink.drawImage(image, 0, 0);
  const geometry = !tracing() && state.extraction?.reference_frame_index === state.frame
    ? state.extraction.vessel_geometry_display : null;
  if (geometry) {
    ink.beginPath();
    for (const [index, point] of geometry.centerline_px.entries()) {
      if (index === 0) ink.moveTo(point.x_px, point.y_px);
      else ink.lineTo(point.x_px, point.y_px);
    }
    ink.strokeStyle = "#66ead5";
    ink.lineWidth = 2;
    ink.stroke();
    if (state.hoveredArc !== null) {
      const index = geometry.arc_length_mm.findIndex(arc => arc >= state.hoveredArc);
      const point = geometry.centerline_px[index];
      if (point) dot(point.x_px, point.y_px, "#fff2a7", 5);
    }
  }
  if (state.seedFrame === state.frame) {
    let vesselNumber = 0;
    for (const marker of state.marks) {
      dot(marker.x_px, marker.y_px, marker.role ? "#ffbd83" : state.accepted ? "#6aebd5" : "#fff2a7", 4);
      ink.font = "bold 12px Segoe UI, sans-serif";
      ink.fillStyle = "#101c25";
      ink.strokeStyle = "#f9ffff";
      const label = marker.role ? `B${marker.branch_group_id.split("-").at(-1)}` : String(++vesselNumber);
      ink.strokeText(label, marker.x_px + 6, marker.y_px - 4);
      ink.fillText(label, marker.x_px + 6, marker.y_px - 4);
    }
  }
}

function dot(x, y, color, radius) {
  ink.beginPath();
  ink.arc(x, y, radius, 0, 2 * Math.PI);
  ink.fillStyle = color;
  ink.fill();
  ink.strokeStyle = "#172f3d";
  ink.lineWidth = 1;
  ink.stroke();
}

function renderFrameControls() {
  const count = state.series?.n_frames || 0;
  $("image-stage").hidden = !count;
  $("image-empty").hidden = Boolean(count);
  $("frame-controls").hidden = !count;
  $("frame-readout").textContent = count ? `${state.frame + 1} of ${count}` : "";
  $("frame").max = Math.max(0, count - 1);
  $("frame").value = state.frame;
  $("frame").disabled = !count;
  $("previous-frame").disabled = !count || state.frame === 0;
  $("next-frame").disabled = !count || state.frame >= count - 1;
  const reference = tracing() ? traceFrame() : state.extraction?.reference_frame_index ?? state.seedFrame;
  $("reference-frame").hidden = reference == null || reference === state.frame;
  viewer.classList.toggle("editing", Boolean(canMark()));
  $("trace-guide").textContent = reference != null && tracing() && reference !== state.frame
    ? "Select Show trace to return to the frame with your points."
    : state.editBackup?.marks.length
      ? "Drag a point to adjust it. Click to add a point, then confirm the trace."
      : "Click at least six points from the start of the vessel to the end.";
}

function renderJobs() {
  const visible = currentJobs().filter(job => !terminal.has(job.status)
    || (job.status === "Failed" || job.status === "Cancelled") && job === latest(job.type) && job.type !== "precheck");
  $("jobs").replaceChildren(...visible.map(jobRow));
  const precheck = latest("precheck");
  notices($("precheck-notices"), [...(precheck?.reasons || []), ...(state.case?.active_notices || [])]);
}

function jobStatus(job) {
  if (job.status === "Queued") return job.queue_position ? `Queued · position ${job.queue_position}` : "Queued";
  if (job.status === "Running") return `Running · ${Math.floor(job.elapsed_seconds || 0)} s`;
  return job.status;
}

function jobRow(job) {
  const row = document.createElement("div");
  row.className = "job";
  const caption = document.createElement("span");
  caption.textContent = `${titles[job.type]} · ${jobStatus(job)}`;
  row.append(caption);
  if (!terminal.has(job.status)) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "secondary small";
    button.textContent = "Cancel";
    button.setAttribute("aria-label", `Cancel ${titles[job.type].toLowerCase()}`);
    button.disabled = state.case.archived;
    button.addEventListener("click", () => act(async () => {
      try {
        await request(`/jobs/${encodeURIComponent(job.job_id)}/cancel`, json({}));
      } finally {
        watch(job);
      }
    }));
    row.append(button);
  }
  const reasons = document.createElement("div");
  reasons.className = "notices";
  notices(reasons, job.reasons);
  row.append(reasons);
  return row;
}

function render() {
  $("system-message").hidden = state.compute;
  $("system-message").textContent = "Analysis service temporarily unavailable.";
  $("case-workspace").hidden = !state.case;
  if (!state.case) return;
  const { case: record, series, marks, accepted, extraction, results } = state;
  $("case-title").textContent = record.label;
  $("case-status").textContent = record.archived ? "Archived" : "";
  $("case-status").hidden = !record.archived;
  $("analysis-version").textContent = `Analysis version ${record.analysis_version}`;
  $("archive").hidden = record.archived;
  $("archive").disabled = !writable();
  $("series").replaceChildren(...record.series.map(s => new Option(s.series_id, s.series_id)));
  $("series").value = series?.series_id || "";
  $("series").disabled = !record.series.length || state.busy;
  $("series-picker").hidden = record.series.length < 2;
  $("upload").disabled = !writable();
  $("delete-series").hidden = !series || Boolean(state.jobs.length) || record.archived;
  $("delete-series").disabled = !writable();
  $("image-details").hidden = !series;
  $("series-meta").textContent = series?.quality_metrics_display || (state.config.synthetic_mock
    ? "Upload a test file to load the synthetic cine." : "Upload a DICOM series to review the cine.");
  $("precheck").disabled = !series || !writable() || active("precheck") || !state.compute;
  const marking = tracing() && writable();
  const vesselPoints = marks.filter(mark => !mark.role).length;
  $("trace-panel").hidden = !series || !tracing() || record.archived;
  $("edit-selection").hidden = !series || !checked() || !hasTrace() || Boolean(state.editBackup) || record.archived;
  $("edit-selection").disabled = !writable();
  $("edit-selection").textContent = marks.length ? "Edit trace" : "Redraw trace";
  $("cancel-selection").hidden = !state.editBackup;
  $("cancel-selection").disabled = !writable();
  $("seed-kind").disabled = !marking;
  $("branch-group").disabled = !marking;
  $("point-count").textContent = `${vesselPoints} ${vesselPoints === 1 ? "point" : "points"}`;
  $("undo").disabled = !marking || !markHistory.length;
  $("reset-points").disabled = !marking || !marks.length;
  $("confirm-seeds").disabled = !marking || accepted || vesselPoints < 6
    || !markHistory.length || state.seedFrame !== state.frame;
  const a = latest("stage_a");
  const b = latest("stage_b");
  const running = active("precheck") || active("stage_a") || active("stage_b") || Boolean(state.followAnalysisJob);
  const selectionReady = accepted || record.derived_status === "ready_for_analysis";
  $("precheck").hidden = !series || checked() || running || record.archived;
  $("run-extraction").hidden = !series || !selectionReady || tracing() || Boolean(extraction)
    || running || isHardStop(a) || record.archived;
  $("run-analysis").hidden = !extraction || Boolean(results) || tracing() || running
    || b?.status === "Complete" || record.archived;
  $("run-extraction").disabled = !writable() || !state.compute || !series || !selectionReady
    || Boolean(extraction) || active("stage_a") || active("stage_b") || isHardStop(a);
  $("run-analysis").disabled = !writable() || !state.compute || !extraction || active("stage_b")
    || b?.status === "Complete" || isHardStop(a);
  $("result-label").hidden = results?.outcome_status !== "partial";
  $("result-label").textContent = "Partial result";
  $("result-action").hidden = (eligible() && !tracing()) || running;
  $("plot-empty").textContent = !series ? "Upload an angiogram to see results."
    : !checked() ? "Check the image before tracing."
    : tracing() ? "Mark and confirm the vessel on the angiogram."
    : isHardStop(a) ? "Edit the trace or choose another image."
    : b?.outcome?.status === "indeterminate" ? "No usable result is available."
    : "Review the trace, then select Analyze.";
  $("result-tools").hidden = !eligible() || tracing();
  $("plan-stent").disabled = record.archived;
  $("provenance").disabled = !eligible() || state.busy;
  $("report").disabled = !eligible() || state.busy;
  renderFrameControls();
  renderJobs();
  renderResults();
  renderLanding();
}

function renderResults() {
  const { extraction, results } = state;
  $("result-meta").hidden = !eligible();
  const result = state.evaluation || results;
  $("no-call").hidden = !eligible() || tracing() || result?.residual?.category !== "no_call";
  $("result-details").hidden = !extraction || tracing();
  $("residual").textContent = result?.residual?.category === "no_call" ? "No confident classification"
    : formatStatus(result?.residual?.category) || "Unavailable";
  $("envelope").textContent = !result?.envelope ? "Unavailable"
    : [result.envelope.modifiable_edge === true ? "Modifiable edge" : "Modifiable edge absent",
      result.envelope.lever].filter(Boolean).join(" · ");
  notices($("result-notices"), (latest("stage_b")?.reasons || []).filter(reason => reason.severity === "warning"));
  for (const tab of tabs) {
    tab.disabled = tab.dataset.view !== "results" && !extraction;
    tab.setAttribute("aria-pressed", String(tab.dataset.view === state.view));
  }
  const transit = state.view === "transit" && extraction;
  $("transit-field").hidden = !transit;
  if (transit) {
    $("transit-sample").replaceChildren(...extraction.transit_display.samples.map((sample, i) =>
      new Option(`Point ${i + 1} · ${formatStatus(sample.kind)}`, i)));
    $("transit-sample").value = state.sample;
  }
  schedulePlot();
}

function renderLanding() {
  const allowed = eligible() && state.planOpen && !tracing();
  $("stent-card").hidden = !allowed;
  $("plan-stent").setAttribute("aria-expanded", String(allowed));
  $("plan-stent").textContent = allowed ? "Hide stent plan" : "Plan stent";
  if (!allowed) return;
  const { proximal_arc_mm: prox, distal_arc_mm: dist } = state.interval;
  const length = state.results.curve.arc_length_mm.at(-1);
  $("proximal").max = (dist - 0.001).toFixed(3);
  $("distal").min = (prox + 0.001).toFixed(3);
  $("distal").max = length.toFixed(3);
  $("proximal").value = prox;
  $("distal").value = dist;
  $("proximal").disabled = !writable();
  $("distal").disabled = !writable();
  $("stent-diameter").disabled = !writable();
  $("proximal-value").textContent = `${prox.toFixed(2)} mm`;
  $("distal-value").textContent = `${dist.toFixed(2)} mm`;
  $("interval-caption").textContent = `${(dist - prox).toFixed(2)} mm span`;
  $("simulate").disabled = !writable() || !state.compute || !$("stent-diameter").validity.valid
    || !(Number($("stent-diameter").value) > .5);
  $("simulation-field").hidden = !state.simulations.length;
  $("simulations").replaceChildren(new Option("Baseline only", ""), ...state.simulations.map(item =>
    new Option(`Simulated · ${item.params.proximal_arc_mm.toFixed(1)}–${item.params.distal_arc_mm.toFixed(1)} mm · Ø ${item.params.stent_diameter_mm} mm`, item.virtual_stent_id)));
  $("simulations").value = state.simulatedId;
}

function schedulePlot() {
  chartDirty = true;
  if (chartRendering) return;
  chartRendering = true;
  requestAnimationFrame(renderPlot);
}

let plotEvents = false;
async function renderPlot() {
  chartDirty = false;
  try {
    const { view, extraction, results, interval } = state;
    const isResults = view === "results";
    const geometry = extraction?.vessel_geometry_display;
    const data = [];
    const shapes = [];
    let note = "";
    let axisX = "Distance along vessel (mm)";
    let axisY = "Relative pressure loss";
    $("plot-position").hidden = true;
    const line = (name, x, y, color, hovertemplate, dash = "solid") => ({
      name, x, y, hovertemplate, type: "scatter", mode: "lines",
      line: { color, width: 2.5, dash }, connectgaps: false,
    });
    if (tracing()) {
      chart.hidden = true;
      $("plot-note").hidden = true;
      return;
    }
    if (isResults && eligible()) {
      const curve = results.curve;
      const hover = "%{x:.1f} mm<extra></extra>";
      if (curve.ci_low?.length && curve.ci_high?.length) {
        data.push({ x: curve.arc_length_mm, y: curve.ci_low, type: "scatter", mode: "lines",
          line: { width: 0 }, hoverinfo: "skip", showlegend: false });
        data.push({ x: curve.arc_length_mm, y: curve.ci_high, type: "scatter", mode: "lines",
          line: { width: 0 }, fill: "tonexty", fillcolor: "#315d9926", hoverinfo: "skip", showlegend: false });
      }
      data.push(line("Baseline", curve.arc_length_mm, curve.delta_p, "#315d99", hover));
      const record = state.simulations.find(item => item.virtual_stent_id === state.simulatedId);
      if (record) {
        data.push(line("Simulated", record.simulated_curve.arc_length_mm,
          record.simulated_curve.delta_p, "#08736b", hover, "dash"));
      }
      if (state.planOpen || record) {
        const span = record && !state.planOpen ? record.params : interval;
        shapes.push({ type: "rect", xref: "x", yref: "paper", x0: span.proximal_arc_mm,
          x1: span.distal_arc_mm, y0: 0, y1: 1, fillcolor: "#08736b19",
          line: { color: "#08736b80", width: 1 }, layer: "below" });
      }
    } else if (view === "diameter" && geometry) {
      axisY = "Vessel diameter (mm)";
      data.push(line("Diameter", geometry.arc_length_mm, geometry.diameter_mm, "#315d99",
        "%{x:.1f} mm · %{y:.2f} mm<extra></extra>"));
      note = `Anatomy overlay uses reference frame ${extraction.reference_frame_index}.`;
    } else if (view === "transit" && extraction) {
      const transit = extraction.transit_display;
      const sample = transit.samples[state.sample];
      axisX = "Time (s)";
      axisY = "Normalized contrast intensity";
      data.push(line("Contrast intensity", transit.frame_indices.map(index => index / transit.fps),
        sample.tic, "#315d99", "%{x:.2f} s · %{y:.2f}<extra></extra>"));
      const timing = [["Arrival", sample.arrival_s], ["Time to peak", sample.time_to_peak_s],
        ["Mean transit time", sample.mean_transit_time_s]]
        .filter(([, value]) => Number.isFinite(value)).map(([label, value]) => `${label} ${value.toFixed(2)} s`);
      note = [formatStatus(sample.kind), formatStatus(sample.quality), ...timing].filter(Boolean).join(" · ");
    }
    chart.hidden = !data.length;
    $("plot-note").textContent = note;
    $("plot-note").hidden = !note;
    if (!data.length) return;
    await window.Plotly.react(chart, data, {
      margin: { t: isResults ? 35 : 10, l: 61, r: 18, b: 42 }, height: 228,
      paper_bgcolor: "#fff", plot_bgcolor: "#f5fafa", font: { color: "#365460", size: 11 },
      showlegend: isResults, legend: { orientation: "h", x: 0, y: 1.2 },
      xaxis: { title: { text: axisX }, fixedrange: true, gridcolor: "#dbe6e9" },
      yaxis: { title: { text: axisY }, fixedrange: true, showticklabels: !isResults, gridcolor: "#dbe6e9",
        ...(isResults ? { range: [0, 1.03] } : {}) },
      shapes, hovermode: "closest",
    }, { displayModeBar: false, responsive: true, displaylogo: false });
    if (!plotEvents) {
      chart.on("plotly_hover", event => {
        if (state.view === "transit") return;
        const arc = event.points[0]?.x;
        if (!Number.isFinite(arc)) return;
        state.hoveredArc = arc;
        $("plot-position").textContent = `${arc.toFixed(1)} mm along vessel`;
        $("plot-position").hidden = false;
        loadFrame();
      });
      chart.on("plotly_unhover", () => {
        state.hoveredArc = null;
        $("plot-position").hidden = true;
        loadFrame();
      });
      plotEvents = true;
    }
  } catch {
    message("The profile chart could not be displayed.", true);
  } finally {
    chartRendering = false;
    if (chartDirty) schedulePlot();
  }
}

function updateInterval() {
  if (!eligible() || !writable()) return;
  evaluationSequence += 1;
  clearTimeout(landingTimer);
  state.evaluation = null;
  $("landing-notices").replaceChildren();
  state.interval = {
    proximal_arc_mm: Number($("proximal").value), distal_arc_mm: Number($("distal").value),
  };
  renderLanding();
  schedulePlot();
}

function evaluateLanding() {
  if (!eligible() || !writable()) return;
  clearTimeout(landingTimer);
  const epoch = state.epoch;
  const sequence = ++evaluationSequence;
  const path = `${casePath()}/landing-zone`;
  const interval = { ...state.interval };
  landingTimer = setTimeout(async () => {
    try {
      const evaluated = await request(path, json(interval));
      if (epoch !== state.epoch || sequence !== evaluationSequence) return;
      state.evaluation = evaluated;
      notices($("landing-notices"), evaluated.notices);
      renderResults();
    } catch (error) {
      if (epoch === state.epoch && sequence === evaluationSequence) failure(error, $("landing-notices"));
    }
  }, 300);
}

function tracePosition(event) {
  const box = viewer.getBoundingClientRect();
  const scale = Math.min(box.width / viewer.width, box.height / viewer.height);
  return {
    x: (event.clientX - box.left - (box.width - viewer.width * scale) / 2) / scale,
    y: (event.clientY - box.top - (box.height - viewer.height * scale) / 2) / scale,
    scale,
  };
}

function rememberMarks() {
  markHistory.push({ marks: [...state.marks], seedFrame: state.seedFrame });
}

function renderMarks() {
  $("selection-notices").replaceChildren();
  render();
  loadFrame();
}

viewer.addEventListener("pointerdown", event => {
  if (!event.isPrimary || event.button !== 0 || !canMark() || state.shownFrame !== state.frame) return;
  const { x, y, scale } = tracePosition(event);
  if (x < 0 || x >= viewer.width || y < 0 || y >= viewer.height) return;
  let nearest = -1;
  let distance = 10 / scale;
  for (const [index, mark] of state.marks.entries()) {
    const offset = Math.hypot(x - mark.x_px, y - mark.y_px);
    if (offset < distance) {
      nearest = index;
      distance = offset;
    }
  }
  if (nearest !== -1) {
    draggedMark = { index: nearest, pointerId: event.pointerId, x, y, original: state.marks[nearest], moved: false };
    viewer.setPointerCapture(event.pointerId);
    return;
  }

  rememberMarks();
  state.seedFrame = state.frame;
  const role = $("seed-kind").value;
  state.marks.push({ x_px: x, y_px: y, ...(role === "vessel" ? {} : {
    role, branch_group_id: "branch-" + ($("branch-group").value || "1"),
  }) });
  renderMarks();
});

viewer.addEventListener("pointermove", event => {
  if (draggedMark?.pointerId !== event.pointerId || !canMark() || state.shownFrame !== state.frame) return;
  const { x, y } = tracePosition(event);
  const { index, original } = draggedMark;
  const x_px = Math.min(viewer.width - 1, Math.max(0, original.x_px + x - draggedMark.x));
  const y_px = Math.min(viewer.height - 1, Math.max(0, original.y_px + y - draggedMark.y));
  const firstMove = !draggedMark.moved;
  if (firstMove && x_px === original.x_px && y_px === original.y_px) return;
  if (firstMove) {
    rememberMarks();
    draggedMark.moved = true;
  }
  state.marks[index] = { ...original, x_px, y_px };
  if (firstMove) renderMarks();
  else loadFrame();
});

viewer.addEventListener("lostpointercapture", () => { draggedMark = null; });

$("create-case").addEventListener("submit", event => {
  event.preventDefault();
  const label = $("case-label").value.trim();
  if (!label) return;
  act(async () => {
    const record = await request("/cases", json({ label }));
    $("case-label").value = "";
    await openCase(record.case_id);
  });
});
$("include-archived").addEventListener("change", () => act(caseList));
$("archive").addEventListener("click", () => act(async () => {
  await request(`${casePath()}/archive`, json({}));
  await refresh(state.epoch);
  await caseList();
  $("case-menu").open = false;
}));
$("upload").addEventListener("change", event => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  act(async () => {
    const form = new FormData();
    form.append("file", file);
    const series = await request(`${casePath()}/series`, { method: "POST", body: form });
    state.epoch += 1;
    resetSeries(series);
    await refresh(state.epoch);
    await caseList();
  });
});
$("series").addEventListener("change", event => {
  const series = state.case.series.find(item => item.series_id === event.target.value);
  const epoch = ++state.epoch;
  resetSeries(series);
  act(() => refresh(epoch, true));
});
$("delete-series").addEventListener("click", () => act(async () => {
  await request(seriesPath(), { method: "DELETE" });
  const current = state.case.series.find(s => s !== state.series);
  resetSeries(current);
  await refresh(++state.epoch);
  await caseList();
}));
$("previous-frame").addEventListener("click", () => setFrame(state.frame - 1));
$("next-frame").addEventListener("click", () => setFrame(state.frame + 1));
$("frame").addEventListener("input", event => setFrame(Number(event.target.value)));
$("reference-frame").addEventListener("click", () =>
  setFrame(tracing() ? traceFrame() : state.extraction?.reference_frame_index ?? state.seedFrame));
$("precheck").addEventListener("click", () => act(() => startJob(`${seriesPath()}/precheck`, {})));
$("seed-kind").addEventListener("change", event => { $("branch-group-field").hidden = event.target.value === "vessel"; });
$("branch-options").addEventListener("toggle", event => {
  if (event.currentTarget.open) return;
  $("seed-kind").value = "vessel";
  $("branch-group-field").hidden = true;
});
$("edit-selection").addEventListener("click", () => {
  state.editBackup = {
    marks: state.marks, seedFrame: state.seedFrame, accepted: state.accepted, frame: state.frame,
  };
  state.marks = [...state.marks];
  state.accepted = false;
  markHistory = [];
  if (state.seedFrame !== null) setFrame(state.seedFrame);
  renderMarks();
});
$("cancel-selection").addEventListener("click", () => {
  const { frame, ...trace } = state.editBackup;
  Object.assign(state, trace, { editBackup: null });
  markHistory = [];
  draggedMark = null;
  setFrame(frame);
  renderMarks();
});
$("undo").addEventListener("click", () => {
  Object.assign(state, markHistory.pop());
  renderMarks();
});
$("reset-points").addEventListener("click", () => {
  rememberMarks();
  state.marks = [];
  state.seedFrame = null;
  renderMarks();
});
$("confirm-seeds").addEventListener("click", () => act(async () => {
  const selection = await request(`${seriesPath()}/vessel-selection`, json({
    frame_index: state.seedFrame,
    vessel_seeds: state.marks.filter(mark => !mark.role).map((mark, i) => ({ seed_id: `seed-${i + 1}`, ...mark })),
    branch_seeds: state.marks.filter(mark => mark.role).map((mark, i) => ({ branch_seed_id: `branch-seed-${i + 1}`, ...mark })),
  }));
  state.marks = [...selection.vessel_seeds, ...selection.branch_seeds];
  state.accepted = selection.accepted === true;
  if (state.accepted) {
    state.editBackup = null;
    markHistory = [];
  }
  await refresh(++state.epoch);
  await caseList();
}, $("selection-notices")));
$("run-extraction").addEventListener("click", () => act(async () => {
  const job = await startJob(`${casePath()}/jobs`, { type: "stage_a", series_id: state.series.series_id });
  state.followAnalysisJob = job.job_id;
}));
$("run-analysis").addEventListener("click", () => act(() =>
  startJob(`${casePath()}/jobs`, { type: "stage_b", series_id: state.series.series_id })));
for (const button of tabs) {
  button.addEventListener("click", () => {
    state.view = button.dataset.view;
    state.hoveredArc = null;
    renderResults();
    loadFrame();
  });
}
$("transit-sample").addEventListener("change", event => {
  state.sample = Number(event.target.value);
  schedulePlot();
});
$("result-details").addEventListener("toggle", event => {
  if (event.currentTarget.open || state.view === "results") return;
  state.view = "results";
  renderResults();
});
$("plan-stent").addEventListener("click", () => {
  state.planOpen = !state.planOpen;
  state.view = "results";
  renderResults();
  renderLanding();
  if (state.planOpen) $("stent-card").scrollIntoView({ block: "nearest" });
});
for (const id of ["proximal", "distal"]) {
  $(id).addEventListener("input", updateInterval);
  $(id).addEventListener("change", evaluateLanding);
}
$("stent-diameter").addEventListener("input", renderLanding);
$("simulate").addEventListener("click", () => act(() => startJob(`${casePath()}/virtual-stent`, {
  ...state.interval, stent_diameter_mm: Number($("stent-diameter").value),
}), $("simulation-notices")));
$("simulations").addEventListener("change", event => {
  state.simulatedId = event.target.value;
  schedulePlot();
});
$("provenance").addEventListener("click", () => act(async () => {
  const ledger = $("ledger");
  if (!ledger.hidden) {
    ledger.hidden = true;
    return;
  }
  const record = await request(`${casePath()}/provenance`);
  const fields = [["Analysis version", state.case.analysis_version], ["Engine", record.engine_version],
    ["Discrepancy model", record.discrepancy_version], ["Configuration hash", record.config_hash],
    ["Recorded", record.timestamp_utc], ...Object.entries(record.input_hashes || {})];
  ledger.replaceChildren();
  for (const [name, value] of fields) {
    if (typeof value !== "string" && typeof value !== "number") continue;
    const dt = document.createElement("dt");
    const dd = document.createElement("dd");
    dt.textContent = name;
    dd.textContent = value;
    ledger.append(dt, dd);
  }
  ledger.hidden = false;
}));
$("report").addEventListener("click", () => act(async () => {
  const record = await request(`${casePath()}/report`);
  if (record.analysis_version !== state.case.analysis_version) throw new Error("The report belongs to another analysis version.");
  const url = URL.createObjectURL(new Blob([JSON.stringify(record, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${state.case.case_id}-analysis-v${record.analysis_version}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}));
$("scenario-form").addEventListener("submit", event => {
  event.preventDefault();
  act(async () => {
    await request(`/mode/${encodeURIComponent($("scenario").value)}`, json({}), "/__mock__");
    await checkHealth();
    await openCase("case-0001");
  });
});

async function checkHealth() {
  try {
    const health = await request("/health");
    state.compute = health.status === "ok" && health.compute_available !== false;
  } catch {
    state.compute = false;
  }
  render();
}

async function initialize() {
  try {
    state.config = await request("/demo-config", undefined, "");
    $("workspace-mode").textContent = "Synthetic demo";
    $("workspace-mode").hidden = !state.config.synthetic_mock;
    const [, registry] = await Promise.all([request("/me"), request("/reason-codes")]);
    state.registry = registry.codes;
    const testView = state.config.synthetic_mock && new URLSearchParams(location.search).get("test") === "1";
    $("test-tools").hidden = !testView;
    $("developer").hidden = !testView;
    $("include-archived").disabled = false;
    $("create-case").hidden = false;
    await checkHealth();
    const cases = await caseList();
    const requested = new URL(location.href).searchParams.get("case");
    const initial = cases.find(item => item.case_id === requested) || cases[0];
    if (initial) await openCase(initial.case_id);
    else $("case-menu").open = true;
  } catch (error) {
    failure(error);
  }
}
initialize();
setInterval(checkHealth, 12000);
