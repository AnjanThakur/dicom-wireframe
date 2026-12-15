import { sampledValues, validAxis } from './extraction-display.mjs';
import { createAuthentication } from './auth-session.mjs';
import { createSession, StaleOperation } from './session.mjs';
import { createApiClient, json } from './api-client.mjs';
import { createJobPoller, terminal } from './job-poller.mjs';
import { auditFields, simulationRecords, validCurve, validDiameter, validInterval, validReport } from './result-integrity.mjs';
import { createPlayback, validFps } from './cine-playback.mjs';
import { createFrameCache, decodeFrame } from './frame-cache.mjs';
import { attachViewer } from './viewer-interaction.mjs';
import { paintFrame, paintOverlay, paintPracticeTrace } from './viewer-overlay.mjs';
import { acceptedSelection, createAnnotationEditor, pointKey } from './annotation-editing.mjs';
import { attachAnnotationPointer } from './annotation-pointer.mjs';
import { atArc, createLinkedSelection, fractionArc, fromImage, vesselSamples } from './linked-selection.mjs';
import { attachIntervalHandles } from './interval-interaction.mjs';
import { paintInterval, paintPracticeInterval, paintPracticeWidening } from './interval-overlay.mjs';
import { displayMeasurement, workflowStages } from './workstation.mjs';
import { createAcquisitionGallery } from './acquisition-gallery.mjs';
import { createCompanionChart } from './companion-chart.mjs';
import { attachViewportLayout } from './viewport-layout.mjs';
const $ = id => document.getElementById(id);
const titles = { precheck: "Image check", stage_a: "Preparing the vessel", stage_b: "Analysis", stage_v: "Simulation" };
const inaccessibleCases = new Set();
let serviceNotice = "";
const backgroundNotices = new Map();
let visibleBackground = "";
const conflicts = new Set();
let analysisOrderingConflict = false;
const viewer = $("viewer");
const ink = viewer.getContext("2d");
const chart = $("cine-chart");
const tabs = [...document.querySelectorAll("[data-view]")];
const practiceCase = {
  case_id: "trace-practice", label: "Practice angiogram", archived: false,
  derived_status: "Synthetic practice", analysis_version: 1,
  series: [{ series_id: "Practice frame", n_frames: 1, quality_metrics_display: "High-contrast synthetic frame" }],
};
const state = {
  case: null, series: null, frame: 0,
  shownFrame: null, jobs: [], extraction: null, results: null, interval: null,
  evaluation: null, simulations: [], simulatedId: "", view: "results", sample: 0,
  epoch: 0, busy: false, compute: true, registry: {}, config: {}, hoveredArc: null,
  planOpen: false, followAnalysisJob: null, practiceProfile: null, practicePlan: null,
};
let landingTimer;
let evaluationSequence = 0;
let initialInterval = null;
let evaluatedInterval = null;
let pendingEvaluation = null;
let intervalStatus = "";
let boundaryHandles = null;
let invalidLandingPreview = false;
let chartRendering = false;
let chartDirty = false;
let redirectingToSignIn = false;
let healthTimer;
let surfaceSuspended = false;
const reportURLs = new Set();
const session = createSession(state);
let refreshSequence = 0;
let jobRevision = 0;
const submittedParams = new Map();
let listSequence = 0;
let actionToken = null;
let pollingInterrupted = false;
let pollingNotice = "";
let disposed = false;
let healthSequence = 0;
let frameSequence = 0;
let shownImage = null;
const frameCache = createFrameCache();
const viewerEvents = new AbortController();
const annotations = createAnnotationEditor();
const linked = createLinkedSelection();
let editReturnFrame = null;
let editReturnTool = null;
let pendingSelection = null;
let cancelAnnotationGesture = () => {};
const playback = createPlayback({ advance: index => setFrame(index, true), onChange: renderFrameControls });
const viewport = attachViewer({
  canvas: viewer, surface: $("viewer-surface"), pane: $("viewer-pane"), dialog: $("viewer-dialog"),
  controls: {
    tools: document.querySelectorAll("[data-viewer-tool]"), zoomIn: $("viewer-zoom-in"),
    zoomOut: $("viewer-zoom-out"), zoomValue: $("viewer-zoom-value"), brightness: $("viewer-brightness"),
    contrast: $("viewer-contrast"), reset: $("viewer-reset"), expand: $("viewer-expand"),
  },
  onDisplay: () => {
    $("brightness-value").textContent = `${viewport.display.brightness}%`;
    $("contrast-value").textContent = `${viewport.display.contrast}%`;
    drawFrame(shownImage);
  },
  onFrameKey: key => {
    if (key === " ") togglePlayback();
    else setFrame(state.frame + (key === "ArrowRight" ? 1 : -1));
  },
  onInteractionChange: () => cancelAnnotationGesture(),
});
const poller = createJobPoller({ request: (...args) => request(...args),
  owns: context => session.owns(context) && !state.case?.archived,
  onConnection: (interrupted, error) => {
    pollingInterrupted = interrupted;
    if (!interrupted) pollingNotice = "";
    else if (error?.payload) {
      const notice = errorNotice(error);
      pollingNotice = [notice.user_message, notice.remediation].filter(Boolean).join(" ");
    }
    if (!disposed) render();
  },
  onError: error => { void recover(error); },
  onJob: (fresh, context) => {
    const previous = state.jobs.find(job => job.job_id === fresh.job_id);
    jobRevision += 1;
    state.jobs = [fresh, ...state.jobs.filter(item => item.job_id !== fresh.job_id)]
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    renderJobs();
    if (!terminal.has(fresh.status) && previous?.status !== fresh.status) void refreshCaseBadge(context);
  },
  onTerminal: async (fresh, context) => {
    const known = new Set(state.simulations.map(item => item.virtual_stent_id));
    const reconciled = await refresh(state.epoch);
    if (!session.owns(context)) return;
    if (!reconciled) throw new Error("Job state reconciliation interrupted.");
    if (state.followAnalysisJob?.jobId === fresh.job_id) {
      const follow = state.followAnalysisJob;
      // Consume once BEFORE any POST. A timeout must never replay Stage B.
      state.followAnalysisJob = null;
      if (session.owns(follow.context) && session.associated(fresh)
        && fresh.status === 'Complete' && fresh.outcome?.status === 'success'
        && state.extraction?.series_id === context.seriesId && !state.case.archived) {
        try { await startJob(`/cases/${encodeURIComponent(context.caseId)}/jobs`,
          { type: 'stage_b', series_id: context.seriesId }); }
        catch (error) { if (session.owns(context)) await recover(error, $("analysis-action-notices"), "run-analysis"); }
      }
    }
    if (!session.owns(context)) return;
    if (fresh.type === 'stage_v' && fresh.status === 'Complete' && session.associated(fresh)) {
      state.simulatedId = state.simulations.find(item => !known.has(item.virtual_stent_id))?.virtual_stent_id || state.simulatedId;
    }
    render();
    await caseList();
  },
});
function invalidateOperations() {
  gallery.clear();
  companion.clear();
  $("header-identity").textContent = '';
  presentationStage = null;
  boundaryHandles?.cancel();
  pendingEvaluation = null;
  linked.clear();
  cancelAnnotationGesture();
  annotations.cancel();
  pendingSelection = null;
  editReturnFrame = null;
  editReturnTool = null;
  poller.stop();
  session.invalidate();
  for (const scope of backgroundNotices.keys()) if (scope !== "health") backgroundNotices.delete(scope);
  renderBackground();
  playback.pause();
  frameSequence += 1;
  frameCache.clear();
  refreshSequence += 1;
  clearTimeout(landingTimer);
  evaluationSequence += 1;
  state.followAnalysisJob = null;
  conflicts.clear();
  analysisOrderingConflict = false;
  actionToken = null;
  state.busy = false;
}
function jobBound(job) {
  return job.case_id === state.case?.case_id && job.analysis_version === state.case?.analysis_version
    && session.associated(job);
}
const chainKnown = () => state.extraction?.series_id === state.series?.series_id;
const unknownActive = () => state.jobs.some(job => job.case_id === state.case?.case_id
  && job.analysis_version === state.case?.analysis_version && !terminal.has(job.status) && !jobBound(job));

const casePath = () => `/cases/${encodeURIComponent(state.case.case_id)}`;
const seriesPath = () => `${casePath()}/series/${encodeURIComponent(state.series.series_id)}`;
const eligible = () => {
  const curve = state.results?.curve;
  return state.results?.outcome_status !== "indeterminate" && Boolean(sampledValues(curve?.arc_length_mm, curve?.delta_p));
};
const landingAvailable = () => eligible() && validInterval(state.interval, state.results.curve.arc_length_mm);
const landingEditable = () => !state.config.read_only && landingAvailable() && !disposed && !state.case?.archived && !tracing() && !hashgateFailed();
const auditAvailable = () => Boolean(state.results) && state.results.outcome_status !== "indeterminate"
  && chainKnown() && !tracing() && !hashgateFailed();
const hashgateFailed = () => state.jobs.some(job => job.analysis_version === state.case?.analysis_version
  && job.status === 'Failed' && job.reasons?.some(reason => reason.code === 'PERSIST.STARTUP_HASH_MISMATCH'));
const currentJobs = () => state.jobs.filter(jobBound);
const latest = type => currentJobs().find(job => job.type === type);
const active = type => currentJobs().some(job => job.type === type && !terminal.has(job.status));
const practice = () => state.case?.case_id === practiceCase.case_id;
const practiceMeasured = () => practice() && Boolean(state.practiceProfile) && !tracing();
const practicePlanning = () => practiceMeasured() && state.planOpen;
const checked = () => practice() || ["passed", "passed_with_warnings", "failed"].includes(state.series?.precheck_status);
const writable = () => !state.config.read_only && !disposed && Boolean(state.case) && !state.case.archived && !state.busy;
const hasTrace = () => Boolean(annotations.accepted || state.extraction || latest("stage_a")
);
const tracing = () => checked() && (!hasTrace() || Boolean(annotations.draft));
const isHardStop = job => job?.status === "Failed" && job.reasons.some(reason => reason.severity === "hard_stop"
  || reason.code === "PERSIST.STARTUP_HASH_MISMATCH");
const authentication = createAuthentication({
  onEnd: clearAuthenticatedWorkspace,
  onIdentity: user => { $('operator-identity').textContent = user?.display_name || ''; $('sign-out').hidden = !user; },
  onNotice: text => message(text),
  onGate: (status, text) => {
    document.documentElement.dataset.session = status === 'ready' && authentication.enabled
      && (surfaceSuspended || document.hidden) ? 'pending' : status;
    $('auth-gate').hidden = status === 'ready';
    $('auth-status').textContent = text || 'Verifying session…';
    $('sign-in').hidden = status !== 'closed';
    $('auth-reload').hidden = status !== 'closed';
  },
});
const request = createApiClient(session, authenticationRequired, fetch, authentication);
authentication.setRequest(request);
$('sign-in').addEventListener('click', () => authentication.signIn());
$('auth-reload').addEventListener('click', () => location.reload());
$('sign-out').addEventListener('click', async () => {
  $('sign-out').disabled = true;
  try { await authentication.logout(); } finally { $('sign-out').disabled = false; }
});
for (const type of ['pointerdown', 'keydown', 'input', 'wheel']) {
  document.addEventListener(type, event => { void authentication.activity(event); }, { passive: true, signal: viewerEvents.signal });
}
let presentationStage = null;
const measure = (value, kind = 'mm') => displayMeasurement(value, kind, $("display-precision").value === 'full');
const gallery = createAcquisitionGallery({ element: $("acquisition-gallery"), previous: $("gallery-previous"),
  next: $("gallery-next"), caption: $("gallery-caption"), owns: context => session.owns(context),
  onError: (error, context) => {
    if (session.owns(context) && [401, 403].includes(error.status)) {
      void recover(error).catch(caught => { if (session.owns(context)) backgroundFailure('preview', caught); });
    }
  },
  load: (series, context) => request(`/cases/${encodeURIComponent(context.caseId)}/series/${encodeURIComponent(series.series_id)}/frames/${series.preview_frame}`, {}, '/api/v1', 'image'),
  select: id => {
    if (id === state.series?.series_id) return;
    $("series").value = id;
    $("series").dispatchEvent(new Event('change'));
  },
});
const companion = createCompanionChart($("diameter-chart"), {
  owns: context => session.owns(context),
  onArc: (arc, persistent) => {
    if (tracing() || boundaryHandles?.dragging || !state.extraction) return;
    if (arc === null) { linked.preview(null); updateLinked(); }
    else chooseLinked(arc, persistent);
  },
});
const viewportLayout = attachViewportLayout({ workspace: $("case-workspace"), grid: document.querySelector('.cine-grid'),
  imageStage: $("image-stage"), chartStage: $("chart-stage"), profile: document.querySelector('.profile-workspace'),
  companionPanel: $("companion-panel"), isInteracting: () => Boolean(boundaryHandles?.dragging || linked.current && linked.current !== linked.persistent), onChange: sizes => { companion.resize(sizes.companion); schedulePlot(); } });
const wideProfiles = matchMedia('(min-width: 1600px)');
$("dual-profile").checked = wideProfiles.matches;
let profilePreference = false;
wideProfiles.addEventListener('change', () => {
  if (!profilePreference) $("dual-profile").checked = wideProfiles.matches;
  updateLinked();
}, { signal: viewerEvents.signal });
$("dual-profile").addEventListener('change', () => { profilePreference = true; updateLinked(); });
$("display-precision").addEventListener('change', () => { renderLanding(); updateLinked(); renderWorkstation(); schedulePlot(); });
for (const button of document.querySelectorAll('#viewer-toolbar button')) {
  if (!button.title) button.title = button.getAttribute('aria-label') || button.textContent.trim();
}
document.addEventListener('pointerdown', event => {
  if ($("case-menu").open && !$("case-menu").contains(event.target)) $("case-menu").open = false;
}, { signal: viewerEvents.signal });
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && $("case-menu").open) {
    $("case-menu").open = false;
    $("case-menu").querySelector('summary').focus();
    event.preventDefault();
  }
}, { signal: viewerEvents.signal });

function clearAuthenticatedWorkspace() {
  if (disposed) return;
  listSequence++;
  clearCase();
  disposed = true;
  request.dispose();
  session.dispose();
  viewerEvents.abort();
  gallery.dispose(); companion.dispose(); viewportLayout.dispose(); viewport.dispose();
  submittedParams.clear(); inaccessibleCases.clear(); backgroundNotices.clear();
  for (const url of reportURLs) URL.revokeObjectURL(url);
  reportURLs.clear();
  clearInterval(healthTimer);
  shownImage = null; frameCache.clear();
  ink.clearRect(0, 0, viewer.width, viewer.height);
  Plotly.purge(chart); chart.replaceChildren();
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
  document.querySelector('main').replaceChildren();
  $('cases').replaceChildren(); $('case-menu').open = false;
  $('header-identity').textContent = '';
  state.registry = {}; state.config = {}; state.compute = false;
}

function authenticationRequired(error) {
  if (disposed) return;
  if (authentication.enabled) { authentication.unauthorized(error); return; }
  const signIn = state.config.sign_in_url;
  const returnTo = location.pathname + location.search;
  clearCase();
  $("cases").replaceChildren();
  $("create-case").hidden = true;
  $("include-archived").disabled = true;
  $("case-menu").open = false;
  session.dispose();
  submittedParams.clear();
  disposed = true;
  clearInterval(healthTimer);
  if (signIn && !redirectingToSignIn) {
    try {
      const login = new URL(signIn, location.origin);
      if (['https:', 'http:'].includes(login.protocol)) {
        login.searchParams.set('return_to', returnTo);
        redirectingToSignIn = true;
        location.assign(login);
        return;
      }
    } catch { /* Show the recovery message when the sign-in URL is unusable. */ }
  }
  message([error.payload?.message, "Sign-in is unavailable. Reload to try again."].filter(Boolean).join(" "));
}

function message(text = "", error = false) {
  $("notice").textContent = text;
  $("notice").classList.toggle("error", error);
  $("notice").hidden = !text;
}

function notices(container, entries = [], neutral = false) {
  container.replaceChildren(...entries.map(reason => {
    const box = document.createElement("div");
    const infrastructure = reason.origin === "system" || reason.code === "PERSIST.STARTUP_HASH_MISMATCH";
    box.className = `notice ${infrastructure || neutral ? "info" : reason.severity || "info"}`;
    for (const text of [reason.user_message, reason.remediation].filter(Boolean)) {
      const paragraph = document.createElement("p");
      paragraph.textContent = text;
      box.append(paragraph);
    }
    return box;
  }));
}

function errorNotice(error) {
  const payload = error.payload;
  return {
    ...state.registry[payload?.code],
    severity: error.infrastructure || !payload ? "info" : "error",
    user_message: payload?.message || "The service could not complete the request.",
    remediation: [payload?.remediation, payload?.details?.remediation,
      state.registry[payload?.code]?.remediation].find(value => typeof value === "string" && value.trim()),
  };
}

function backgroundFailure(scope, error) {
  if (error?.status === 401) { authenticationRequired(error); return; }
  if (error instanceof StaleOperation || disposed) return;
  if (error) backgroundNotices.set(scope, errorNotice(error));
  else backgroundNotices.delete(scope);
  renderBackground();
}

function renderBackground() {
  const key = value => JSON.stringify([value.user_message, value.remediation]);
  const unique = new Map([...backgroundNotices.values()].map(value => [key(value), value]));
  const signature = JSON.stringify([...unique.keys()]);
  if (signature === visibleBackground) return;
  visibleBackground = signature;
  notices($("background-notices"), [...unique.values()], true);
}

function failure(error, container) {
  const notice = errorNotice(error);
  if (error.status === 503) {
    state.compute = false;
    serviceNotice = [notice.user_message, notice.remediation].filter(Boolean).join(" ");
    render();
    return;
  }
  if (container) notices(container, [notice]);
  else message([notice.user_message, notice.remediation].filter(Boolean).join(" "), notice.severity === "error");
}

function clearCase() {
  invalidateOperations();
  ++state.epoch;
  state.case = null;
  state.jobs = [];
  resetSeries(null);
  render();
}

async function recover(error, target, action) {
  if (disposed || error instanceof StaleOperation) return;
  if (error.status === 401) { authenticationRequired(error); return; }
  const caseMatch = /^\/cases\/([^/?]+)(?:[/?]|$)/.exec(error.path || "");
  const affectedCase = caseMatch ? decodeURIComponent(caseMatch[1]) : null;
  const caseMissing = error.status === 404 && affectedCase && /^\/cases\/[^/?]+$/.test(error.path);
  if ((error.status === 403 && error.payload?.code === "AUTHZ.NOT_OWNER" && (affectedCase || state.case)) || caseMissing) {
    const id = affectedCase || state.case.case_id;
    inaccessibleCases.add(id);
    $("cases").querySelectorAll("button").forEach(button => {
      if (button.dataset.caseId === id) button.remove();
    });
    clearCase();
    const url = new URL(location.href);
    url.searchParams.delete("case");
    history.replaceState({}, "", url);
    $("case-menu").open = true;
    failure(error);
    const context = session.capture();
    try { await caseList(); backgroundFailure("case-list"); }
    catch (listError) { if (session.owns(context)) backgroundFailure("case-list", listError); }
    return;
  }
  failure(error, target);
  if (!state.case || ![404, 409].includes(error.status)) return;
  if (error.status === 409 && action) {
    conflicts.add(action);
    if (action === "run-analysis") analysisOrderingConflict = error.payload?.code === "STATE.ORDERING_VIOLATION";
  }
  const context = session.capture();
  try {
    await refresh(state.epoch);
    if (session.owns(context)) {
      backgroundFailure("reconciliation");
      render();
      await caseList();
    }
  } catch (refreshError) {
    if (!session.owns(context) || refreshError instanceof StaleOperation) return;
    if (refreshError.path === casePath() && [403, 404].includes(refreshError.status)) {
      await recover(refreshError);
    } else backgroundFailure("reconciliation", refreshError);
  }
}

async function act(operation, target, action) {
  if (state.busy || disposed) return;
  const context = session.capture();
  const token = {};
  actionToken = token;
  state.busy = true;
  message();
  if (target) target.replaceChildren();
  render();
  try { await operation(); }
  catch (error) {
    if (session.owns(context) && !(error instanceof StaleOperation)) {
      await recover(error, target, action);
    }
  } finally {
    if (actionToken === token) { actionToken = null; state.busy = false; render(); }
  }
}

async function caseList() {
  const authContext = authentication.capture();
  const sequence = ++listSequence;
  const list = await request(`/cases?limit=50&include_archived=${$("include-archived").checked}`);
  if (disposed || !authentication.owns(authContext) || sequence !== listSequence) throw new StaleOperation();
  const visible = list.cases.filter(item => !inaccessibleCases.has(item.case_id));
  if (state.config.synthetic_mock) visible.push(practiceCase);
  $("cases").replaceChildren(...visible.map(item => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "secondary";
    button.dataset.caseId = item.case_id;
    button.setAttribute("aria-label", item.label);
    button.setAttribute("aria-description", [item.archived && "Archived", item.derived_status].filter(Boolean).join(", "));
    button.setAttribute("aria-current", String(item.case_id === state.case?.case_id));
    button.append(document.createTextNode(item.label));
    if (item.archived) {
      const caption = document.createElement("small");
      caption.textContent = "Archived";
      button.append(caption);
    }
    const badge = document.createElement("small");
    if (item.case_id === practiceCase.case_id) badge.textContent = item.derived_status;
    else renderCaseStatus(badge, item);
    button.append(badge);
    button.addEventListener("click", () => openCase(item.case_id).catch(error => recover(error)));
    return button;
  }));
  return visible;
}

function renderCaseStatus(node, record) {
  node.textContent = record.derived_status || "";
  node.className = "case-state";
  node.dataset.state = record.derived_status || "";
  node.dataset.archived = String(record.archived);
}

async function refreshCaseBadge(context) {
  const revision = jobRevision;
  const refreshAtStart = refreshSequence;
  const path = `/cases/${encodeURIComponent(context.caseId)}`;
  try {
    const record = await request(path);
    if (!session.owns(context) || revision !== jobRevision || refreshAtStart !== refreshSequence
      || record.case_id !== context.caseId || record.analysis_version !== context.version
      || record.archived !== context.archived || typeof record.derived_status !== "string") return;
    backgroundFailure("case-status");
    state.case = { ...state.case, derived_status: record.derived_status };
    renderCaseStatus($("derived-status"), record);
    const entry = [...$("cases").querySelectorAll("button")].find(button => button.dataset.caseId === context.caseId);
    if (entry) {
      renderCaseStatus(entry.querySelector(".case-state"), record);
      entry.setAttribute("aria-description", [record.archived && "Archived", record.derived_status].filter(Boolean).join(", "));
    }
  } catch (error) {
    if (!session.owns(context) || revision !== jobRevision || refreshAtStart !== refreshSequence) return;
    if ([401, 403, 404].includes(error.status)) await recover(error);
    else backgroundFailure("case-status", error);
  }
}

const formatStatus = status => typeof status === "string" ? status.replaceAll("_", " ") : "";

function clearOutputs() {
  companion.clear();
  boundaryHandles?.cancel();
  initialInterval = evaluatedInterval = pendingEvaluation = null;
  intervalStatus = "";
  linked.bind(null);
  $("linked-panel").hidden = true;
  chart.hidden = true;
  $("landmark-key").hidden = true;
  $("transit-meta").hidden = true;
  $("plot-note").hidden = true;
  clearTimeout(landingTimer);
  evaluationSequence += 1;
  Object.assign(state, { extraction: null, results: null, evaluation: null, interval: null,
    practiceProfile: null, practicePlan: null,
    simulations: [], simulatedId: "", sample: 0, hoveredArc: null, planOpen: false,
    followAnalysisJob: null, view: "results" });
  $("ledger").hidden = true;
  $("ledger").replaceChildren();
  $("audit-panel").hidden = true;
  $("provenance").setAttribute("aria-expanded", "false");
  $("export-notices").replaceChildren();
  $("landing-clearance").hidden = true;
  invalidLandingPreview = false;
  $("landing-notices").replaceChildren();
  $("simulation-notices").replaceChildren();
  $("simulation-integrity").replaceChildren();
}

function resetSeries(series) {
  state.series = series || null;
  Object.assign(state, { frame: 0, shownFrame: null });
  annotations.reset();
  shownImage = null;
  $("cine-speed").value = "1";
  viewport.reset();
  $("branch-options").open = false;
  $("image-details").open = false;
  $("result-details").open = false;
  $("seed-kind").value = "vessel";
  $("branch-group-field").hidden = true;
  drawFrame();
  $("frame-message").hidden = true;
  for (const id of ["selection-notices", "upload-notices", "create-notices", "acquisition-notices", "analysis-action-notices"]) $(id).replaceChildren();
  clearOutputs();
}

async function openCase(id) {
  if (disposed) return;
  message();
  clearCase();
  const context = session.capture();
  const selected = id === practiceCase.case_id && state.config.synthetic_mock
    ? practiceCase : await request("/cases/" + encodeURIComponent(id));
  session.assert(context);
  if (selected.case_id !== id) throw new Error("Case response ownership mismatch.");
  const epoch = state.epoch;
  state.case = selected;
  state.jobs = [];
  state.view = "results";
  resetSeries(selected.series[0]);
  $("case-menu").open = false;
  const url = new URL(location.href);
  if (practice()) {
    url.pathname = "/practice";
    url.searchParams.delete("case");
  } else {
    if (url.pathname === "/practice") url.pathname = "/";
    url.searchParams.set("case", id);
  }
  history.replaceState({}, "", url);
  await refresh(epoch, true);
  await caseList();
}

async function refresh(epoch, showReference = false) {
  if (!state.case || disposed || epoch !== state.epoch) return;
  if (practice()) {
    render();
    await loadFrame();
    return true;
  }
  let context = session.capture();
  const sequence = ++refreshSequence;
  const revision = jobRevision;
  const current = () => session.owns(context) && sequence === refreshSequence && revision === jobRevision;
  const path = casePath();
  const [record, jobs] = await Promise.all([request(path), request(`${path}/jobs`)]);
  if (!current() || revision !== jobRevision) return false;
  if (record.case_id !== context.caseId || record.analysis_version < context.version) return;
  if (record.analysis_version !== context.version || record.archived !== context.archived) {
    invalidateOperations();
    clearOutputs();
  }
  state.case = record;
  const selectedSeries = record.series.find(series => series.series_id === context.seriesId);
  if (context.seriesId && !selectedSeries) {
    invalidateOperations();
    resetSeries(null);
  } else {
    state.series = selectedSeries || null;
  }
  if (!session.owns(context)) annotations.reconcile(session.capture());
  state.jobs = jobs.jobs.filter(job => job.case_id === record.case_id);
  // Version/archive transition deliberately starts a new operation generation.
  if (!session.owns(context)) return refresh(state.epoch, showReference);
  const version = context.version;
  const a = state.jobs.find(job => job.analysis_version === version && job.type === 'stage_a');
  const newestB = state.jobs.find(job => job.analysis_version === version && job.type === 'stage_b');
  const b = newestB && jobBound(newestB) ? newestB : null;
  if (state.results && !(b?.status === 'Complete' && b.outcome?.status !== 'indeterminate')) {
    invalidateOperations();
    clearOutputs();
    return refresh(state.epoch, showReference);
  }
  if (a?.status === 'Complete' && a.outcome?.status === 'success' && state.series && !state.extraction) {
    const data = await request(`${path}/extraction?version=${version}`);
    if (!current()) return false;
    if (data.analysis_version === version && data.series_id === context.seriesId) {
      state.extraction = data;
      linked.bind(data);
      if (showReference && Number.isInteger(data.reference_frame_index)) setFrame(data.reference_frame_index);
    }
  }
  // Public jobs have no acquisition ID. Only a locally submitted Stage B is bound.
  if (b?.status === 'Complete' && b.outcome?.status !== 'indeterminate'
    && (b.outcome?.has_curve || b.outcome?.has_residual || b.outcome?.has_envelope) && chainKnown() && !state.results) {
    const data = await request(`${path}/results?version=${version}`);
    if (!current()) return false;
    if (data?.analysis_version === version && ["success", "partial"].includes(data.outcome_status)
      && (data.curve === null ? !b.outcome.has_curve : validCurve(data.curve))) {
      state.results = data;
      state.interval = data.landing_interval ? { ...data.landing_interval } : null;
      initialInterval = state.interval ? { ...state.interval } : null;
      evaluatedInterval = null;
      intervalStatus = "Initial interval · supplied baseline";
      state.view = 'results';
    } else {
      notices($("analysis-action-notices"), [{ severity: "info", user_message: "The service returned results that could not be verified for this analysis." }]);
    }
  }
  if (eligible() && record.series.length === 1
    && (state.simulations.length || currentJobs().some(job => job.type === 'stage_v' && job.status === 'Complete'))) {
    let collection;
    try { collection = await request(`${path}/virtual-stents`); }
    catch (error) {
      if (error.status !== 200) throw error;
    }
    if (!current()) return false;
    const { records, invalid } = simulationRecords(collection, version, state.results.curve.arc_length_mm);
    state.simulations = records;
    if (!records.some(item => item.virtual_stent_id === state.simulatedId)) state.simulatedId = "";
    notices($("simulation-integrity"), invalid ? [{
      severity: "error", user_message: "The service returned invalid simulation data. Affected curves were withheld.",
    }] : []);
  } else {
    state.simulations = [];
    state.simulatedId = "";
    $("simulation-integrity").replaceChildren();
  }
  for (const job of state.jobs) {
    if (job.analysis_version === version && !terminal.has(job.status) && !record.archived) watch(job);
  }
  render();
  loadFrame();
  return true;
}

function watch(job) { poller.watch(job, session.capture()); }

async function startJob(path, body) {
  const context = session.capture();
  if (!context.caseId || !context.seriesId || context.archived || unknownActive() || hashgateFailed() || isHardStop(latest("stage_a"))) return null;
  const type = body.type || (path.endsWith('/precheck') ? 'precheck' : 'stage_v');
  if (type !== 'stage_v' && active(type)) return latest(type);
  const duplicate = currentJobs().find(job => job.type === 'stage_v' && !terminal.has(job.status)
    && JSON.stringify(submittedParams.get(job.job_id)) === JSON.stringify(body));
  if (type === 'stage_v' && duplicate) return duplicate;
  if (type === 'stage_b' && !chainKnown()) return null;
  if (type === 'stage_v' && (!landingAvailable() || state.case.series.length !== 1
    || !validInterval(body, state.results.curve.arc_length_mm) || !validDiameter(body.stent_diameter_mm))) return null;
  const job = await request(path, json(body));
  session.assert(context);
  if (job.case_id !== context.caseId || job.analysis_version !== context.version || job.type !== type) {
    throw new Error('Job submission ownership mismatch. Refresh the case before continuing.');
  }
  session.bind(job, context);
  submittedParams.set(job.job_id, structuredClone(body));
  jobRevision += 1;
  state.jobs = [job, ...state.jobs.filter(item => item.job_id !== job.job_id)];
  watch(job);
  if (!terminal.has(job.status)) void refreshCaseBadge(context);
  return job;
}

function frameImage(index, foreground = true) {
  const context = session.capture();
  const path = seriesPath();
  return frameCache.request(index, async () => {
    session.assert(context);
    const blob = context.caseId === practiceCase.case_id
      ? await request("/practice/frame.png", {}, "", "image")
      : await request(path + "/frames/" + index, {}, "/api/v1", "image");
    session.assert(context);
    const controller = session.controller();
    try {
      const image = await decodeFrame(blob, controller.signal);
      session.assert(context);
      return image;
    } finally { session.release(controller); }
  }, foreground);
}

async function loadFrame() {
  if (disposed || !state.series) return;
  if (state.shownFrame === state.frame && shownImage) {
    drawFrame(shownImage);
    return;
  }
  const context = session.capture();
  const frame = state.frame;
  const sequence = ++frameSequence;
  const current = () => session.owns(context) && sequence === frameSequence && frame === state.frame;
  try {
    const image = frameCache.peek(frame) || await frameImage(frame);
    if (!current()) return;
    if (viewer.width !== image.naturalWidth) viewer.width = image.naturalWidth;
    if (viewer.height !== image.naturalHeight) viewer.height = image.naturalHeight;
    $("case-workspace").style.setProperty("--frame-aspect", String(viewer.width / viewer.height));
    $("frame-message").hidden = true;
    shownImage = image;
    state.shownFrame = frame;
    drawFrame(image);
    const neighbors = [frame + 1, frame + 2, frame - 1].filter(index => index >= 0 && index < state.series.n_frames);
    frameCache.retainPrefetch(neighbors);
    for (const index of neighbors) frameImage(index, false).catch(() => {});
  } catch (error) {
    if (!current()) return;
    shownImage = null;
    state.shownFrame = null;
    drawFrame();
    if ([401, 403, 503].includes(error.status)) {
      await recover(error);
      if (!current()) return;
    }
    const notice = errorNotice(error);
    $("frame-message").textContent = [error.payload && notice.user_message, notice.remediation,
      "Frame unavailable. Select another frame."].filter(Boolean).join(" ");
    $("frame-message").hidden = false;
  }
}

function draftLocked() {
  return Boolean(annotations.draft?.points.length);
}

function canPlay() {
  return !disposed && state.series?.n_frames > 1 && validFps(state.series.fps) && !tracing();
}

function togglePlayback() {
  if (playback.playing) { playback.pause(); return; }
  if (!canPlay()) return;
  const { series } = state;
  if (state.frame === series.n_frames - 1) void setFrame(0);
  playback.start({ frame: state.frame, frameCount: series.n_frames,
    frameRate: series.fps, multiplier: Number($("cine-speed").value) });
}

function setFrame(index, fromPlayback = false) {
  if (disposed || !state.series || !Number.isInteger(index)) return;
  if (!fromPlayback) playback.pause();
  const target = Math.min(state.series.n_frames - 1, Math.max(0, index));
  if (draftLocked() && target !== annotations.draft.frame) {
    renderFrameControls();
    return;
  }
  state.frame = target;
  state.hoveredArc = null;
  if (state.shownFrame !== state.frame) {
    state.shownFrame = null;
    shownImage = null;
    drawFrame();
    if (!frameCache.peek(target)) {
      const status = $("frame-message");
      if (status.textContent !== "Loading frame…") status.textContent = "Loading frame…";
      status.hidden = false;
    }
  }
  renderFrameControls();
  linked.preview(null);
  updateLinked();
  return loadFrame();
}

function drawFrame(image) {
  paintFrame(ink, image, viewport.display);
  const legend = $("landmark-key");
  legend.hidden = true;
  if (!image) return;
  const { width, height } = viewer;
  const extraction = state.extraction;
  const geometry = !tracing() && extraction?.reference_frame_index === state.frame
    && extraction.frame_size_px?.[0] === width && extraction.frame_size_px?.[1] === height
    ? extraction.vessel_geometry_display : null;
  const selection = annotations.draft || annotations.accepted;
  const practiceSimulation = practiceMeasured() ? state.practicePlan.selected : null;
  const showWidening = practiceSimulation && $("practice-show-widening").checked;
  if (practiceMeasured()) {
    const profile = state.practiceProfile;
    const plan = state.practicePlan;
    if (showWidening) paintPracticeWidening(ink, profile, practiceSimulation);
    paintPracticeTrace(ink, profile);
    if (practicePlanning()) {
      for (const { interval } of plan.stents) paintPracticeInterval(ink, profile, interval, Boolean(practiceSimulation));
    }
  }
  if (geometry && intervalGeometryCompatible() && state.planOpen && landingAvailable()) paintInterval(ink, geometry, state.interval);
  const simulation = state.simulations.find(item => item.virtual_stent_id === state.simulatedId);
  if (geometry && intervalGeometryCompatible() && simulation) paintInterval(ink, geometry, simulation.params, true);
  if (practiceMeasured() && linked.current) {
    const { x_px, y_px } = linked.current;
    ink.beginPath();
    ink.arc(x_px, y_px, 6, 0, 2 * Math.PI);
    ink.fillStyle = "#fff2a7";
    ink.fill();
    ink.strokeStyle = "#125891";
    ink.lineWidth = 2;
    ink.stroke();
  }
  const landmarks = paintOverlay(ink, { width, height, geometry,
    marks: !practiceSimulation && selection?.frame === state.frame ? annotations.visiblePoints() : [],
    accepted: Boolean(annotations.accepted && !annotations.draft), hoveredArc: linked.current?.arc ?? state.hoveredArc,
    selected: annotations.selected && pointKey(annotations.selected) });
  if (!landmarks.length) return;
  const content = JSON.stringify(landmarks);
  if (legend.dataset.content !== content) {
    legend.dataset.content = content;
    legend.querySelector("ol").replaceChildren(...landmarks.map(({ kind, id }) => {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.className = "secondary small";
      button.textContent = `${formatStatus(kind)} · ${id}`;
      button.addEventListener("click", () => {
        const landmark = geometry.landmarks.find(point => point.landmark_id === id);
        const arc = Number.isInteger(landmark.centerline_index) ? geometry.arc_length_mm[landmark.centerline_index]
          : fractionArc(geometry.arc_length_mm, landmark.arc_fraction);
        chooseLinked(arc, true, { landmark });
      });
      item.append(button);
      return item;
    }));
  }
  legend.querySelector("summary").textContent = `Landmarks · reference frame ${state.frame}`;
  legend.hidden = false;
}

function referenceFrame() {
  return annotations.draft?.frame ?? annotations.accepted?.frame ?? state.extraction?.reference_frame_index;
}

function renderFrameControls() {
  const count = state.series?.n_frames || 0;
  const locked = draftLocked();
  if (!canPlay() && playback.playing) playback.pause();
  $("image-stage").hidden = !count;
  $("image-empty").hidden = Boolean(count);
  for (const id of ["frame-controls", "viewer-frame-meta"]) $(id).hidden = !count || practice();
  $("viewer-toolbar").hidden = !count;
  document.querySelector('[data-viewer-tool="inspect"]').hidden = practice() && !state.practiceProfile;
  $("frame-readout").textContent = count ? `${state.frame} / ${count - 1}` : "";
  $("frame").max = Math.max(0, count - 1);
  $("frame").value = state.frame;
  $("frame").disabled = !count || locked;
  $("previous-frame").disabled = !count || locked || state.frame === 0;
  $("next-frame").disabled = !count || locked || state.frame >= count - 1;
  $("play-cine").textContent = playback.playing ? "Pause" : "Play";
  $("play-cine").setAttribute("aria-pressed", String(playback.playing));
  $("play-cine").disabled = !canPlay();
  $("play-cine").title = tracing() ? "Playback is paused while tracing." : !validFps(state.series?.fps) ? "Acquisition frame rate unavailable." : "";
  $("cine-speed").disabled = !canPlay();
  $("cine-fps").textContent = count ? `${count} frames · ${validFps(state.series.fps) ? Number(state.series.fps.toFixed(2)) + " fps" : "Frame rate unavailable"}` : "";
  const reference = referenceFrame();
  $("viewer-reference").textContent = reference == null ? "" : locked ? `Draft locked to frame ${reference}` : `Reference frame ${reference}`;
  $("reference-frame").hidden = reference == null || reference === state.frame || locked;
  viewer.classList.toggle("editing", Boolean(count && tracing() && writable()));
}

function renderJobs() {
  const scopedJobs = state.jobs.filter(job => job.case_id === state.case?.case_id
    && job.analysis_version === state.case?.analysis_version);
  const visible = scopedJobs.filter(job => !terminal.has(job.status)
    || job === scopedJobs.find(item => item.type === job.type && jobBound(item) === jobBound(job)));
  const precheck = state.jobs.find(job => job.type === "precheck" && job.case_id === state.case?.case_id
    && terminal.has(job.status) && session.associated(job));
  if (precheck && !visible.includes(precheck) && !visible.some(job => job.type === "precheck" && jobBound(job))) {
    visible.push(precheck);
  }
  $("jobs").replaceChildren(...visible.map(jobRow));
  const advisory = $("precheck-advisory");
  advisory.hidden = !state.series || practice();
  const status = checked() ? formatStatus(state.series.precheck_status) : "";
  advisory.textContent = `${status ? `Pre-check: ${status}. ` : ""}Pre-check is advisory. Passing does not guarantee successful analysis.`;
  notices($("precheck-notices"), state.case?.active_notices || []);
}

function jobStatus(job) {
  if (job.status === "Queued" && Number.isFinite(job.queue_position)) {
    return `Queued · position ${job.queue_position}`;
  }
  if (job.status === "Running") {
    const elapsed = Number.isFinite(job.elapsed_seconds) ? `${job.elapsed_seconds} s` : null;
    return ["Running", job.stage, elapsed].filter(Boolean).join(" · ");
  }
  return job.status;
}

function jobRow(job) {
  const row = document.createElement("div");
  row.className = "job";
  row.dataset.status = job.status;
  const caption = document.createElement("span");
  caption.textContent = `${(jobBound(job) || job.type === "precheck" && session.associated(job)) ? titles[job.type] : "Case job (acquisition unverified)"} · ${jobStatus(job)}`;
  row.append(caption);
  const indeterminate = job.status === "Complete" && job.outcome?.status === "indeterminate";
  if (indeterminate) row.dataset.outcome = "indeterminate";
  if (indeterminate) caption.textContent += " · Indeterminate";
  if (!terminal.has(job.status)) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "secondary small";
    button.textContent = "Cancel";
    button.setAttribute("aria-label", `Cancel ${titles[job.type].toLowerCase()}`);
    button.disabled = state.case.archived;
    button.addEventListener("click", () => act(async () => {
      const context = session.capture();
      try {
        await request(`/jobs/${encodeURIComponent(job.job_id)}/cancel`, json({}));
      } finally {
        if (session.owns(context) && !state.case.archived) watch(job);
      }
    }));
    row.append(button);
  }
  const reasons = document.createElement("div");
  reasons.className = "notices";
  const supplied = job.reasons || [];
  const knownCodes = new Set(supplied.map(reason => reason.code));
  const registered = (job.outcome?.reason_codes || []).filter(code => !knownCodes.has(code))
    .map(code => state.registry[code]).filter(Boolean);
  notices(reasons, [...supplied, ...registered], indeterminate);
  row.append(reasons);
  return row;
}

function render() {
  if (disposed) return;
  $("system-message").hidden = practice() || (!pollingInterrupted && (state.compute || (!serviceNotice && backgroundNotices.has("health"))));
  $("system-message").textContent = pollingInterrupted ? [pollingNotice, "Connection interrupted. Checking job status again automatically."].filter(Boolean).join(" ") : serviceNotice || "Analysis service temporarily unavailable.";
  $("case-workspace").hidden = !state.case;
  if (!state.case) {
    $("header-identity").textContent = '';
    gallery.clear();
    companion.clear();
    return;
  }
  const { case: record, series, extraction, results, practiceProfile } = state;
  const practicing = practice();
  $("case-workspace").classList.toggle("practice-case", practicing);
  $("case-title").textContent = record.label;
  $("case-status").textContent = record.archived ? "Archived" : "";
  $("case-status").hidden = !record.archived;
  renderCaseStatus($("derived-status"), record);
  $("analysis-version").textContent = `Analysis version ${record.analysis_version}`;
  $("archive").hidden = record.archived || practicing;
  $("archive").disabled = !writable() || practicing;
  $("series").replaceChildren(...record.series.map(s => new Option(s.series_id, s.series_id)));
  $("series").value = series?.series_id || "";
  $("series").disabled = !record.series.length;
  $("acquisition-panel").hidden = practicing;
  $("series-picker").hidden = !record.series.length;
  $("upload-label").hidden = practicing;
  $("upload").disabled = conflicts.has("upload") || !writable() || practicing;
  $("delete-series").hidden = !series || Boolean(state.jobs.length) || record.archived || practicing;
  $("delete-series").disabled = conflicts.has("delete-series") || !writable();
  $("image-details").hidden = !series;
  $("series-meta").textContent = series?.quality_metrics_display || (state.config.synthetic_mock
    ? "Upload a test file to load the synthetic cine." : "Upload a DICOM series to review the cine.");
  $("precheck").disabled = conflicts.has("precheck") || unknownActive() || !series || !writable() || active("precheck") || !state.compute;
  $("trace-panel").hidden = !series || !tracing() || record.archived;
  $("edit-selection").hidden = !series || !checked() || !hasTrace() || Boolean(annotations.draft) || record.archived;
  $("edit-selection").disabled = !writable();
  renderAnnotations();
  const a = latest("stage_a");
  const b = latest("stage_b");
  const running = unknownActive() || active("precheck") || active("stage_a") || active("stage_b") || Boolean(state.followAnalysisJob);
  const selectionReady = Boolean(annotations.accepted);
  $("precheck").hidden = !series || checked() || running || record.archived;
  $("run-extraction").hidden = practicing || !series || !selectionReady || tracing() || Boolean(extraction)
    || running || isHardStop(a) || record.archived;
  $("run-analysis").hidden = !extraction || Boolean(results) || tracing() || running
    || b?.status === "Complete" || record.archived;
  $("run-extraction").disabled = conflicts.has("run-extraction") || unknownActive() || !writable() || !state.compute || !series || !selectionReady
    || Boolean(extraction) || active("stage_a") || active("stage_b") || isHardStop(a) || hashgateFailed();
  $("run-analysis").disabled = conflicts.has("run-analysis") || unknownActive() || !chainKnown() || !writable() || !state.compute || !extraction || active("stage_b")
    || b?.status === "Complete" || isHardStop(a) || hashgateFailed();
  $("recheck-analysis").hidden = !analysisOrderingConflict || tracing() || record.archived;
  $("recheck-analysis").disabled = !writable() || !state.compute;
  const indeterminate = b?.status === "Complete" && b.outcome?.status === "indeterminate";
  $("new-analysis").hidden = !indeterminate || tracing() || record.archived || running;
  $("new-analysis").disabled = !writable() || hashgateFailed();
  $("result-title").textContent = practicing ? "Vessel width" : "Results";
  $("result-label").hidden = (!practiceProfile && results?.outcome_status !== "partial" && !indeterminate) || tracing();
  $("result-label").textContent = practiceProfile ? Math.round(practiceProfile.coverage * 100) + "% edge coverage"
    : indeterminate ? "Indeterminate" : "Partial result";
  $("result-action").hidden = (Boolean(results || practiceProfile) && !tracing()) || running;
  $("plot-empty").textContent = state.config.read_only ? "Review the supplied diameter or contrast profile. Analysis submission is unavailable in this demo."
    : practicing ? "Width will be measured only between your first and last points."
    : unknownActive() ? "An existing job has no verified acquisition association. Waiting for its final status."
    : !series ? "Upload an angiogram to see results."
    : !checked() ? "Check the image before tracing."
    : tracing() ? "Mark and confirm the vessel on the angiogram."
    : isHardStop(a) ? "Edit the trace or choose another image."
    : b?.outcome?.status === "indeterminate" ? "No usable result is available."
    : "Review the trace, then select Analyze.";
  $("result-tools").hidden = !auditAvailable() && !practiceMeasured();
  $("plan-stent").hidden = !landingAvailable() && !practiceMeasured();
  $("plan-stent").disabled = record.archived || (!landingAvailable() && !practiceMeasured()) || hashgateFailed();
  const exportAvailable = auditAvailable() || practiceMeasured();
  $("provenance").disabled = $("report").disabled = !exportAvailable || state.busy;
  $("clinical-audit-note").hidden = $("analysis-version").hidden = practicing;
  if (!exportAvailable) {
    $("audit-panel").hidden = true;
    $("provenance").setAttribute("aria-expanded", "false");
  }
  renderFrameControls();
  renderJobs();
  renderResults();
  renderLanding();
  updateLinked();
  renderWorkstation();
}

function renderWorkstation() {
  if (!state.case) return;
  $("analysis-panel").classList.toggle("empty-practice-results", practice() && !practiceMeasured());
  $("header-identity").textContent = `${state.case.label} · ${state.series?.series_id || 'No acquisition'}`;
  $("acquisition-identity").textContent = practice() ? "Image measurements in pixels" : state.series ? `Acquisition ${state.series.series_id} · analysis v${state.case.analysis_version}` : 'No acquisition';
  const spacing = state.series?.pixel_spacing_mm;
  $("acquisition-metadata").textContent = [Array.isArray(spacing) && spacing.length === 2
    && spacing.every(Number.isFinite) ? `Pixel spacing · ${spacing.map(value => measure(value)).join(' × ')} mm/px` : '',
    state.series?.uploaded_at ? `Uploaded · ${state.series.uploaded_at}` : ''].filter(Boolean).join(' / ');
  const canUse = id => !$(id).hidden && !$(id).disabled;
  const stages = workflowStages({ series: state.series, checked: checked(), trace: hasTrace(), drafting: tracing(),
    extraction: state.extraction && !tracing(), physiology: state.results && !tracing(), planning: landingAvailable() && !tracing(), review: auditAvailable(), archived: state.case.archived });
  stages[1].available = tracing() || canUse('edit-selection');
  stages[2].available = !tracing() && (Boolean(state.extraction) || canUse('run-extraction') || Boolean(active('stage_a')));
  if (practice()) {
    stages[2].available = stages[2].complete = practiceMeasured();
    stages[4].available = stages[5].available = practiceMeasured();
  }
  const fallback = tracing() ? 'trace' : state.planOpen ? 'planning'
    : eligible() || active('stage_b') ? 'physiology' : state.extraction || state.practiceProfile ? 'extraction' : 'case';
  const currentStage = stages.find(stage => stage.id === presentationStage)?.available ? presentationStage : fallback;
  const stageLabels = { case: 'Case / acquisition', trace: 'Trace', extraction: practice() ? 'Measured width' : 'Extraction', physiology: 'Physiology', planning: 'Planning', review: 'Review / export' };
  let visibleStep = 0;
  for (const stage of stages) {
    const button = $("stage-" + stage.id);
    button.hidden = practice() && stage.id === "physiology";
    if (!button.hidden) visibleStep++;
    button.querySelector('b').textContent = stage.complete ? '✓' : String(visibleStep);
    button.querySelector('.stage-label').textContent = stageLabels[stage.id];
    button.disabled = !stage.available;
    button.title = stage.available ? `Open ${stageLabels[stage.id]}` : stage.reason;
    button.dataset.complete = String(stage.complete);
    button.setAttribute('aria-current', stage.id === currentStage ? 'step' : 'false');
    button.querySelector('small').textContent = !stage.available ? 'Unavailable' : stage.complete ? 'Available · complete' : stage.id === currentStage ? 'Current' : 'Available';
  }
  const help = tracing() ? $("trace-guide").textContent
    : practicePlanning() ? 'Drag P and D on the width chart or move the sliders to place the practice stent.'
    : state.planOpen ? 'Edit proposed P/D boundaries. Release to evaluate; simulations retain their submitted interval.'
    : practice() ? 'Review the measured width, edit your trace or open Plan stent.'
    : !$("plot-empty").hidden && !$("result-action").hidden ? $("plot-empty").textContent : 'Inspect the reference image or a vessel profile. Review and export are available for the current analysis.';
  if ($("workflow-help").textContent !== help) $("workflow-help").textContent = help;
  if (practice()) gallery.clear();
  else gallery.render(state.case, state.series?.series_id, session.capture(),
    state.extraction ? { series_id: state.extraction.series_id, frame: state.extraction.reference_frame_index } : null);
}

for (const button of document.querySelectorAll('[data-stage]')) button.addEventListener('click', () => {
  const stage = button.dataset.stage;
  if (stage === 'case' && practice()) {
    $("case-menu").open = true;
    $("case-menu").querySelector("summary").focus();
    return;
  }
  if (stage === 'trace' && !tracing() && !$("edit-selection").hidden) $("edit-selection").click();
  if (stage === 'extraction' && state.extraction) { state.view = 'diameter'; renderResults(); }
  if (stage === 'physiology') { state.view = 'results'; renderResults(); }
  if (stage === 'planning' && !state.planOpen) $("plan-stent").click();
  presentationStage = stage;
  renderWorkstation();
  const target = stage === 'case' ? $("series") : stage === 'trace' ? $("confirm-seeds")
    : stage === 'planning' ? $("proximal") : stage === 'review' ? $("provenance")
    : stage === 'extraction' && state.practiceProfile ? chart
    : stage === 'extraction' && !state.extraction ? $("run-extraction") : state.results ? chart : $("run-analysis");
  if (!target.hidden && !target.disabled) { target.setAttribute('tabindex', target.tabIndex < 0 ? '-1' : String(target.tabIndex)); target.focus({ preventScroll: true }); target.scrollIntoView({ block: 'nearest' }); }
});

function linkedSamples() {
  if (practiceMeasured()) return state.practiceProfile.samples;
  if (!chainKnown() || tracing() || !state.extraction) return [];
  const [width, height] = state.extraction.frame_size_px || [];
  return vesselSamples(state.extraction.vessel_geometry_display, width, height);
}

function chooseLinked(arc, persistent, metadata = {}) {
  const sample = atArc(linkedSamples(), arc);
  if (!sample) return;
  const value = { ...sample, ...metadata };
  if (persistent) {
    linked.select(value);
    const samples = state.extraction?.transit_display?.samples || [];
    const associated = samples.findIndex(item => {
      const position = fractionArc(state.extraction.vessel_geometry_display.arc_length_mm, item.arc_fraction);
      return position !== null && atArc(linkedSamples(), position)?.index === sample.index;
    });
    if (associated >= 0) {
      state.sample = associated;
      $("transit-sample").value = String(associated);
      if (state.view === "transit") schedulePlot();
    }
  } else linked.preview(value);
  updateLinked();
}

function renderLinkedFields(fields) {
  $("linked-fields").replaceChildren(...fields.map(text => {
    const item = document.createElement("p");
    item.textContent = text;
    return item;
  }));
}

function updateLinked() {
  boundaryHandles?.sync();
  const value = linkedSamples().length ? linked.current : null;
  const panel = $("linked-panel");
  panel.hidden = !value || !linked.persistent;
  viewportLayout.refresh();
  $("plot-position").hidden = !value || state.view === "transit";
  if (value && practiceMeasured()) {
    $("plot-position").textContent = measure(value.arc, "px") + " px along trace";
    const baseline = state.practiceProfile.widths[value.index];
    const simulated = state.practicePlan.selected?.widths[value.index];
    const fields = [
      "Distance along trace · " + measure(value.arc, "px") + " px",
      "Image position · " + measure(value.x_px, "px") + ", " + measure(value.y_px, "px") + " px",
      "Measured width · " + measure(baseline, "px") + " px",
    ];
    if (Number.isFinite(simulated)) {
      fields.push("Simulated width · " + measure(simulated, "px") + " px",
        "Width added · " + measure(simulated - baseline, "px") + " px");
    }
    renderLinkedFields(fields);
  } else if (value) {
    $("plot-position").textContent = `${measure(value.arc)} mm along vessel`;
    const geometry = state.extraction.vessel_geometry_display;
    const diameter = geometry.diameter_mm?.length === geometry.arc_length_mm.length ? geometry.diameter_mm[value.index] : null;
    const fields = [`Centerline sample ${value.index} · ${measure(value.arc)} mm`,
      `Image position · ${measure(value.x_px, 'px')}, ${measure(value.y_px, 'px')} px`,
      Number.isFinite(diameter) ? `Supplied diameter · ${measure(diameter)} mm` : "Diameter unavailable"];
    if (value.landmark) fields.push(`${value.landmark.kind} · ${value.landmark.landmark_id}`);
    const tic = value.tic || state.extraction.transit_display?.samples?.find(item =>
      atArc(linkedSamples(), fractionArc(geometry.arc_length_mm, item.arc_fraction))?.index === value.index);
    if (tic) {
      fields.push(`${tic.kind} · ${tic.sample_id} · ${tic.quality}`, `Sample arc fraction · ${tic.arc_fraction}`);
      for (const [name, key] of [["Arrival", "arrival_s"], ["Time to peak", "time_to_peak_s"], ["Mean transit time", "mean_transit_time_s"]])
        if (Number.isFinite(tic[key])) fields.push(`${name} · ${tic[key]} s`);
    } else fields.push("Associated transit sample unavailable");
    renderLinkedFields(fields);
  }
  if (shownImage) drawFrame(shownImage);
  const companionVisible = $("dual-profile").checked && state.view === 'results' && eligible() && !tracing();
  $("companion-panel").hidden = !companionVisible;
  companion.sync({ visible: companionVisible, geometry: state.extraction?.vessel_geometry_display, context: session.capture(),
    interval: intervalGeometryCompatible() && (state.planOpen || !state.simulatedId) ? state.interval : null,
    simulated: intervalGeometryCompatible() ? state.simulations.find(item => item.virtual_stent_id === state.simulatedId)?.params : null,
    position: value, persistent: linked.persistent === value, full: $("display-precision").value === 'full' });
  if (chartRendering || chart.hidden || !chart.layout || !window.Plotly) return;
  const shapes = (chart.layout.shapes || []).filter(shape => shape.name !== "linked-position");
  const intervalShape = shapes.find(shape => practice() ? shape.name === "practice-proposed"
    : shape.type === "rect" && shape.name !== "simulated-interval");
  if (intervalShape?.name === "practice-proposed" && practicePlanning()) {
    intervalShape.x0 = state.practicePlan.interval.start;
    intervalShape.x1 = state.practicePlan.interval.end;
  } else if (intervalShape && landingAvailable()) {
    const simulated = state.simulations.find(item => item.virtual_stent_id === state.simulatedId);
    const span = simulated && !state.planOpen ? simulated.params : state.interval;
    intervalShape.x0 = span.proximal_arc_mm;
    intervalShape.x1 = span.distal_arc_mm;
  }
  if (value && state.view !== "transit") {
    const name = practice() ? "Measured width" : state.view === "diameter" ? "Diameter" : "Baseline";
    const axis = chart.data?.find(trace => trace.name === name)?.x;
    if (Array.isArray(axis) && value.arc >= axis[0] && value.arc <= axis.at(-1)) shapes.push({
      name: "linked-position", type: "line", xref: "x", yref: "paper", x0: value.arc, x1: value.arc,
      y0: 0, y1: 1, line: { color: "#125891", width: 2, dash: linked.persistent === value ? "solid" : "dot" },
    });
  }
  const signature = JSON.stringify(shapes);
  if (chart.dataset.linkedShapes !== signature) {
    chart.dataset.linkedShapes = signature;
    void Plotly.relayout(chart, { shapes });
  }
}

$("clear-linked").addEventListener("click", () => { linked.clear(); updateLinked(); });
$("viewer-surface").addEventListener("click", event => {
  const frame = practice() ? referenceFrame() : state.extraction?.reference_frame_index;
  if (viewport.mode !== "inspect" || playback.playing || state.shownFrame !== frame) return;
  if (!viewport.sourcePoint(event.clientX, event.clientY)) return;
  const sample = fromImage(linkedSamples(), event.clientX, event.clientY, point => viewport.screenPoint(point));
  if (sample) chooseLinked(sample.arc, true);
}, { signal: viewerEvents.signal });

function renderResults(replot = true) {
  const { extraction, results } = state;
  // Use an available output rather than leaving the selected physiology view blank before analysis.
  if (!practice() && !tracing() && extraction && !results && state.view === 'results') state.view = 'diameter';
  $("case-workspace").dataset.chartView = state.view;
  const evaluationCurrent = evaluatedInterval && state.interval
    && evaluatedInterval.proximal_arc_mm === state.interval.proximal_arc_mm
    && evaluatedInterval.distal_arc_mm === state.interval.distal_arc_mm;
  const result = evaluationCurrent ? state.evaluation : (intervalStatus && intervalStatus !== "Initial interval · supplied baseline" ? null : results);
  const category = result?.residual?.category;
  const residual = ["in_stent_focal", "edge", "diffuse"].includes(category) ? formatStatus(category) : "";
  const envelope = result?.envelope;
  const modifiable = typeof envelope?.modifiable_edge === "boolean" ? String(envelope.modifiable_edge) : "";
  const lever = ["proximal", "distal", "both"].includes(envelope?.lever) ? envelope.lever : "";
  $("no-call").hidden = !result || tracing() || category !== "no_call";
  $("result-details").hidden = !(extraction || result) || tracing();
  $("residual").textContent = residual;
  $("residual").parentElement.hidden = !residual;
  $("envelope").textContent = [modifiable && `Modifiable edge · ${modifiable}`, lever && `Lever · ${lever}`].filter(Boolean).join(" / ");
  $("envelope").parentElement.hidden = !modifiable && !lever;
  $("result-meta").hidden = tracing() || !(residual || modifiable || lever);
  for (const tab of tabs) {
    tab.hidden = practice();
    tab.disabled = practice() || tracing() || (tab.dataset.view === "results" ? !results : !extraction);
    tab.setAttribute("aria-pressed", String(tab.dataset.view === state.view));
  }
  const samples = Array.isArray(extraction?.transit_display?.samples) ? extraction.transit_display.samples : [];
  $("transit-field").hidden = state.view !== "transit" || !samples.length;
  $("transit-navigation").hidden = $("transit-field").hidden;
  $("sample-previous").disabled = state.sample <= 0;
  $("sample-next").disabled = state.sample >= samples.length - 1;
  if (!$("transit-field").hidden) {
    $("transit-sample").replaceChildren(...samples.map((sample, i) =>
      new Option([`Sample ${i + 1}`, formatStatus(sample?.kind)].filter(Boolean).join(" · "), i)));
    $("transit-sample").value = state.sample;
  }
  if (replot) schedulePlot();
}

function renderPracticeLanding() {
  const plan = state.practicePlan;
  const open = practicePlanning();
  const selected = plan?.selected;
  $("stent-card").hidden = !open;
  $("plan-stent").setAttribute("aria-expanded", String(open));
  $("plan-stent").textContent = open ? "Hide stent plan" : "Plan stent";
  $("interval-overlay-label").hidden = !practiceMeasured() || !(open || selected);
  $("interval-overlay-label").textContent = [
    open && "Proposed span · orange P/D endpoints",
    selected && "Simulated span · purple dashed outline",
  ].filter(Boolean).join(" / ");
  $("practice-overlay-key").hidden = !practiceMeasured() || !selected;
  $("simulation-lineage").hidden = true;
  $("landing-clearance").hidden = true;
  if (!open) return;
  const { start, end } = plan.interval;
  const pixels = value => value.toFixed(1) + " px";
  $("proximal").min = 0;
  $("proximal").max = end;
  $("distal").min = start;
  $("distal").max = state.practiceProfile.length;
  $("proximal").value = start;
  $("distal").value = end;
  for (const id of ["proximal", "distal", "reset-interval", "practice-target-width"]) $(id).disabled = !writable();
  $("proximal-value").textContent = pixels(start);
  $("distal-value").textContent = pixels(end);
  $("interval-caption").textContent = pixels(end - start) + " span";
  $("evaluation-status").textContent = Math.round(plan.coverage() * 100) + "% edge coverage in span";
  const suggestion = plan.suggestTarget();
  $("practice-width-suggestion").textContent = suggestion
    ? `Suggested ${pixels(suggestion.target)} · near P ${pixels(suggestion.proximal)} · near D ${pixels(suggestion.distal)}`
    : "Need measurable vessel just outside both ends. Move the boundaries inward or extend your trace.";
  $("practice-use-width").hidden = !suggestion;
  $("practice-use-width").disabled = !writable();
  $("simulation-interval").hidden = !selected;
  const describe = record => record.spans.length === 1
    ? pixels(record.spans[0].interval.start) + " to " + pixels(record.spans[0].interval.end) + " · target " + pixels(record.spans[0].target)
    : record.spans.length + " stents";
  $("simulation-interval").textContent = selected ? "Simulated · " + describe(selected) : "";
  const picker = $("practice-stent-select");
  picker.replaceChildren(...plan.stents.map(stent => new Option("Stent " + stent.id, String(stent.id))));
  picker.value = String(plan.active.id);
  $("practice-remove-stent").disabled = plan.stents.length < 2 || !writable();
  const issue = plan.issue();
  $("simulate").disabled = !writable() || Boolean(issue);
  $("simulate").title = issue;
  $("simulation-field").hidden = !plan.simulations.length;
  $("simulations").replaceChildren(new Option("Measured width only", ""), ...plan.simulations.map(item =>
    new Option("Simulation " + item.id + " · " + describe(item), item.id)));
  $("simulations").value = selected?.id ?? "";
  notices($("landing-notices"), issue ? [{ severity: "info", user_message: issue }] : []);
}

function renderLanding() {
  const practicing = practice();
  $("clinical-stent-size").hidden = practicing;
  $("practice-stent-size").hidden = $("practice-simulation-note").hidden = $("practice-spans").hidden = !practicing;
  $("practice-width-reference").hidden = !practicing;
  $("landing-title").textContent = practicing ? "Practice stent plan" : "Landing / simulation";
  $("simulate").textContent = practicing ? "Simulate width" : "Simulate";
  if (practicing) return renderPracticeLanding();
  $("practice-overlay-key").hidden = true;
  const allowed = landingAvailable() && state.planOpen && !tracing();
  $("stent-card").hidden = !allowed;
  $("plan-stent").setAttribute("aria-expanded", String(allowed));
  $("plan-stent").textContent = allowed ? "Hide stent plan" : "Plan stent";
  $("interval-overlay-label").hidden = tracing() || !landingAvailable() && !state.simulatedId;
  $("interval-overlay-label").textContent = [allowed ? "Proposed landing interval · orange P/D endpoints"
    : !state.simulatedId && landingAvailable() ? intervalStatus === "Initial interval · supplied baseline"
      ? "Initial landing interval · supplied baseline" : "Proposed landing interval · orange region" : '',
    state.simulatedId && "Simulated interval · purple dashed segment"].filter(Boolean).join(" / ");
  $("evaluation-status").textContent = intervalStatus;
  $("reset-interval").disabled = !landingEditable() || !initialInterval;
  const simulation = state.simulations.find(item => item.virtual_stent_id === state.simulatedId);
  $("simulation-interval").hidden = !simulation;
  $("simulation-interval").textContent = simulation ? `Simulated interval · ${measure(simulation.params.proximal_arc_mm)}–${measure(simulation.params.distal_arc_mm)} mm · Ø ${measure(simulation.params.stent_diameter_mm)} mm` : "";
  if (!allowed) return;
  const { proximal_arc_mm: prox, distal_arc_mm: dist } = state.interval;
  const axis = state.results.curve.arc_length_mm;
  $("proximal").min = Math.max(0, axis[0]);
  $("proximal").max = dist;
  $("distal").min = prox;
  $("distal").max = axis.at(-1);
  $("proximal").value = prox;
  $("distal").value = dist;
  $("proximal").disabled = !landingEditable();
  $("distal").disabled = !landingEditable();
  $("stent-diameter").disabled = !writable();
  $("proximal-value").textContent = `${measure(prox)} mm`;
  $("distal-value").textContent = `${measure(dist)} mm`;
  $("interval-caption").textContent = `${(dist - prox).toFixed(2)} mm span`;
  $("simulate").title = state.case.series.length !== 1 ? "Simulation records have no verified acquisition association for a case with multiple acquisitions." : "";
  $("simulation-lineage").hidden = state.case.series.length === 1;
  $("simulate").disabled = conflicts.has("simulate") || state.case.series.length !== 1 || !writable() || !state.compute
    || !validDiameter($("stent-diameter").valueAsNumber);
  $("simulation-field").hidden = !state.simulations.length;
  $("simulations").replaceChildren(new Option("Baseline only", ""), ...state.simulations.map(item =>
    new Option(`Simulated · ${measure(item.params.proximal_arc_mm)}–${measure(item.params.distal_arc_mm)} mm · Ø ${measure(item.params.stent_diameter_mm)} mm`, item.virtual_stent_id)));
  $("simulations").value = state.simulatedId;
}

function schedulePlot() {
  if (disposed) return;
  chartDirty = true;
  if (chartRendering) return;
  chartRendering = true;
  requestAnimationFrame(renderPlot);
}

function intervalGeometryCompatible() {
  const geometryAxis = state.extraction?.vessel_geometry_display?.arc_length_mm;
  const resultAxis = state.results?.curve?.arc_length_mm;
  return validAxis(geometryAxis) && validAxis(resultAxis)
    && geometryAxis[0] === resultAxis[0] && geometryAxis.at(-1) === resultAxis.at(-1);
}

function intervalGraphEligible() {
  return state.view === "results" ? eligible() : state.view === "diameter" && intervalGeometryCompatible();
}

let plotEvents = false;
async function renderPlot() {
  if (disposed) { Plotly.purge(chart); return; }
  chartDirty = false;
  const context = session.capture();
  try {
    const { view, extraction, results, interval } = state;
    const selectedRecord = state.simulations.find(item => item.virtual_stent_id === state.simulatedId);
    const intervalIsSimulated = Boolean(selectedRecord && !state.planOpen);
    const displayedInterval = intervalIsSimulated ? selectedRecord.params : interval;
    const intervalStyle = { fillcolor: intervalIsSimulated ? '#8a4eab0a' : '#ec740014',
      line: { color: intervalIsSimulated ? '#8a4eab' : '#c46000', width: 1, dash: intervalIsSimulated ? 'dash' : 'solid' } };
    const isResults = view === "results" && !practice();
    const practiceSimulation = state.practicePlan?.selected;
    const showLegend = isResults || Boolean(practiceSimulation);
    const geometry = extraction?.vessel_geometry_display;
    const data = [];
    const shapes = [];
    let note = "";
    let axisX = "Distance along vessel (mm)";
    let axisY = "Relative loss distribution";
    $("plot-position").hidden = true;
    $("transit-meta").hidden = true;
    const line = (name, x, y, color, hovertemplate, dash = "solid") => ({
      name, x, y, hovertemplate, type: "scatter", mode: "lines",
      line: { color, width: 2.5, dash }, connectgaps: false,
    });
    if (tracing()) {
      chart.hidden = true;
      $("plot-note").hidden = true;
      return;
    }
    if (state.practiceProfile) {
      const { distance, widths } = state.practiceProfile;
      axisX = "Distance along trace (px)";
      axisY = "Vessel width (px)";
      data.push(line("Measured width", distance, widths, "#08736b",
        "%{x:.1f} px along trace · %{y:.1f} px wide<extra></extra>"));
      const plan = state.practicePlan;
      if (practicePlanning()) {
        for (const stent of plan.stents) shapes.push({
          name: stent === plan.active ? "practice-proposed" : "practice-other-span",
          type: "rect", xref: "x", yref: "paper", x0: stent.interval.start, x1: stent.interval.end,
          y0: 0, y1: 1, fillcolor: "#ec740014", line: { color: "#c46000", width: 1 }, layer: "below",
        });
      }
      if (practiceSimulation) {
        const simulatedSpanWidths = practiceSimulation.widths.map((width, index) =>
          practiceSimulation.spans.some(({ interval }) =>
            distance[index] >= interval.start && distance[index] <= interval.end) ? width : null);
        data.push(line("Simulated width", distance, simulatedSpanWidths, "#8a4eab",
          "%{x:.1f} px along trace · %{y:.1f} px simulated width<extra></extra>", "dash"));
        for (const { interval } of practiceSimulation.spans) shapes.push({
          name: "simulated-interval", type: "rect", xref: "x", yref: "paper",
          x0: interval.start, x1: interval.end, y0: 0, y1: 1,
          fillcolor: "#8a4eab0a", line: { color: "#8a4eab", width: 1, dash: "dash" }, layer: "below",
        });
      }
      const noWidening = practiceSimulation && practiceSimulation.widths.every((width, index) => width === widths[index]);
      note = noWidening ? "No widening at the selected target." : "Gaps mark positions where both vessel edges could not be measured.";
    } else if (isResults && eligible()) {
      const curve = results.curve;
      const hover = $("display-precision").value === 'full' ? "%{x} mm<extra></extra>" : "%{x:.2f} mm<extra></extra>";
      const lower = sampledValues(curve.arc_length_mm, curve.ci_low);
      const upper = sampledValues(curve.arc_length_mm, curve.ci_high);
      if (lower && upper) {
        data.push({ x: curve.arc_length_mm, y: lower, type: "scatter", mode: "lines",
          line: { width: 0 }, hoverinfo: "skip", showlegend: false });
        data.push({ x: curve.arc_length_mm, y: upper, type: "scatter", mode: "lines",
          line: { width: 0 }, fill: "tonexty", fillcolor: "#315d9926", hoverinfo: "skip", showlegend: false });
      }
      data.push(line("Baseline", curve.arc_length_mm, sampledValues(curve.arc_length_mm, curve.delta_p), "#315d99", hover));
      const record = state.simulations.find(item => item.virtual_stent_id === state.simulatedId);
      if (record) {
        data.push(line("Simulated", record.simulated_curve.arc_length_mm,
          record.simulated_curve.delta_p, "#08736b", hover, "dash"));
      }
      const span = record && !state.planOpen ? record.params : interval;
      if (validInterval(span, curve.arc_length_mm)) {
        shapes.push({ type: "rect", xref: "x", yref: "paper", x0: span.proximal_arc_mm,
          x1: span.distal_arc_mm, y0: 0, y1: 1, ...intervalStyle, layer: "below" });
      }
      if (record && state.planOpen) shapes.push({ name: "simulated-interval", type: "rect", xref: "x", yref: "paper",
        x0: record.params.proximal_arc_mm, x1: record.params.distal_arc_mm, y0: 0, y1: 1,
        fillcolor: "#8a4eab0a", line: { color: "#8a4eab", width: 1, dash: "dash" }, layer: "below" });
    } else if (view === "diameter" && extraction) {
      axisY = "Vessel diameter (mm)";
      const diameter = sampledValues(geometry?.arc_length_mm, geometry?.diameter_mm);
      if (diameter) {
        data.push(line("Diameter", geometry.arc_length_mm, diameter, "#315d99",
          $("display-precision").value === 'full' ? "%{x} mm · %{y} mm<extra></extra>" : "%{x:.2f} mm · %{y:.2f} mm<extra></extra>"));
        note = `Anatomy overlay uses reference frame ${extraction.reference_frame_index}.`;
      } else note = "Diameter samples unavailable.";
    } else if (view === "transit" && extraction) {
      const transit = extraction.transit_display;
      const sample = transit?.samples?.[state.sample];
      axisX = "Time (s)";
      axisY = "Normalized contrast intensity";
      const times = Array.isArray(transit?.frame_indices) && Number.isFinite(transit.fps) && transit.fps > 0
        ? transit.frame_indices.map(index => Number.isInteger(index) && index >= 0 ? index / transit.fps : NaN) : [];
      const tic = sample?.quality === "missing" ? null : sampledValues(times, sample?.tic);
      if (tic) data.push(line("Contrast intensity", times, tic, "#315d99", "%{x:.2f} s · %{y:.2f}<extra></extra>"));
      else note = "No intensity samples available.";
      renderTransitMeta(sample);
    }
    if (view === "diameter" && intervalGraphEligible() && landingAvailable()) shapes.push({ type: "rect", xref: "x", yref: "paper",
      x0: displayedInterval.proximal_arc_mm, x1: displayedInterval.distal_arc_mm, y0: 0, y1: 1,
      ...intervalStyle, layer: "below" });
    chart.hidden = !data.length;
    $("plot-note").textContent = note;
    $("plot-note").hidden = !note;
    if (!data.length) return;
    const height = matchMedia("(min-width: 1000px) and (min-height: 650px)").matches ? viewportLayout.sizes.main : state.planOpen ? 238 : 286;
    chart.style.height = height + 'px';
    const axisTitle = axisY === 'Normalized contrast intensity' && height < 200 ? 'Normalized <br>contrast <br>intensity' : axisY;
    await window.Plotly.react(chart, data, {
      margin: { t: showLegend ? 35 : 10, l: 61, r: 18, b: 42 }, height, width: chart.clientWidth,
      paper_bgcolor: "#fff", plot_bgcolor: "#f5fafa", font: { color: "#365460", size: 11 },
      showlegend: showLegend, legend: { orientation: "h", x: 0, y: 1.2 },
      xaxis: { title: { text: axisX }, fixedrange: true, gridcolor: "#dbe6e9",
        range: data[0]?.x?.length ? [data[0].x[0], data[0].x.at(-1)] : undefined },
      yaxis: { title: { text: axisTitle, font: axisTitle.includes('<br>') ? { size: 11 } : undefined }, fixedrange: true, showticklabels: !isResults, gridcolor: "#dbe6e9" },
      shapes, hovermode: "closest",
    }, { displayModeBar: false, responsive: true, displaylogo: false });
    if (!session.owns(context)) { chart.hidden = true; if (disposed) Plotly.purge(chart); else schedulePlot(); return; }
    if (!plotEvents) {
      chart.on("plotly_hover", event => {
        if (state.view === "transit" || tracing() || boundaryHandles?.dragging) return;
        const arc = event.points[0]?.x;
        if (!Number.isFinite(arc)) return;
        chooseLinked(arc, false);
      });
      chart.on("plotly_unhover", () => {
        state.hoveredArc = null;
        linked.preview(null);
        updateLinked();
      });
      chart.on("plotly_click", event => {
        if (state.view !== "transit" && !tracing() && !boundaryHandles?.dragging) chooseLinked(event.points[0]?.x, true);
      });
      plotEvents = true;
    }
  } catch {
    if (session.owns(context)) message("The profile chart could not be displayed.", true);
  } finally {
    chartRendering = false;
    if (chartDirty) schedulePlot();
    else if (!disposed) { chart.dataset.linkedShapes = ""; updateLinked(); }
  }
}

function renderTransitMeta(sample) {
  const panel = $("transit-meta");
  const quality = ["good", "degraded", "missing"].includes(sample?.quality) ? sample.quality : "";
  panel.dataset.quality = quality;
  const fields = [
    ["Sample kind", formatStatus(sample?.kind)],
    ["Arc fraction", Number.isFinite(sample?.arc_fraction) ? String(sample.arc_fraction) : ""],
    ["Quality", quality ? quality[0].toUpperCase() + quality.slice(1) : ""],
    ...[["Arrival time", sample?.arrival_s], ["Time to peak", sample?.time_to_peak_s], ["Mean transit time", sample?.mean_transit_time_s]]
      .filter(([, value]) => Number.isFinite(value)).map(([label, value]) => [label, `${value} s`]),
  ].filter(([, value]) => value !== "");
  panel.replaceChildren(...fields.map(([label, value]) => {
    const item = document.createElement("p");
    item.textContent = `${label} · ${value}`;
    return item;
  }));
  panel.hidden = !fields.length;
}

function updateInterval() {
  if (!landingEditable()) return;
  evaluationSequence += 1;
  conflicts.delete("simulate");
  clearTimeout(landingTimer);
  state.evaluation = null;
  evaluatedInterval = pendingEvaluation = null;
  intervalStatus = "Draft · not evaluated";
  $("landing-notices").replaceChildren();
  const preview = {
    proximal_arc_mm: $("proximal").valueAsNumber, distal_arc_mm: $("distal").valueAsNumber,
  };
  invalidLandingPreview = !validInterval(preview, state.results.curve.arc_length_mm);
  if (!invalidLandingPreview) state.interval = preview;
  $("landing-clearance").hidden = true;
  renderLanding();
  renderResults(false);
  updateLinked();
}

function evaluateLanding() {
  if (!landingEditable() || invalidLandingPreview) { invalidLandingPreview = false; return; }
  clearTimeout(landingTimer);
  const context = session.capture();
  const epoch = state.epoch;
  const sequence = ++evaluationSequence;
  const path = `${casePath()}/landing-zone`;
  const { proximal_arc_mm, distal_arc_mm } = state.interval;
  const interval = { proximal_arc_mm, distal_arc_mm };
  pendingEvaluation = { context, interval, sequence };
  intervalStatus = "Waiting to evaluate";
  renderLanding();
  landingTimer = setTimeout(async () => {
    if (!session.owns(context) || sequence !== evaluationSequence) return;
    intervalStatus = "Evaluating interval";
    renderLanding();
    try {
      const evaluated = await request(path, json(interval));
      if (!session.owns(context) || epoch !== state.epoch || sequence !== evaluationSequence
        || pendingEvaluation?.sequence !== sequence || state.interval.proximal_arc_mm !== interval.proximal_arc_mm
        || state.interval.distal_arc_mm !== interval.distal_arc_mm) return;
      if (!evaluated || typeof evaluated !== "object" || Array.isArray(evaluated)
        || (evaluated.interval && (evaluated.interval.proximal_arc_mm !== interval.proximal_arc_mm
          || evaluated.interval.distal_arc_mm !== interval.distal_arc_mm))) {
        pendingEvaluation = null;
        intervalStatus = "Evaluation unavailable";
        renderLanding();
        notices($("landing-notices"), [{ severity: "info", user_message: "The service returned an invalid interval evaluation." }]);
        return;
      }
      state.evaluation = evaluated;
      evaluatedInterval = { ...interval };
      pendingEvaluation = null;
      intervalStatus = "Evaluated interval";
      const clearance = evaluated.interval?.clears_focal;
      $("landing-clearance").hidden = typeof clearance !== "boolean";
      $("landing-clearance").textContent = `Clears focal region · ${clearance === true ? "Yes" : "No"}`;
      notices($("landing-notices"), Array.isArray(evaluated.notices) ? evaluated.notices : []);
      renderLanding();
      renderResults();
    } catch (error) {
      if (session.owns(context) && epoch === state.epoch && sequence === evaluationSequence) {
        pendingEvaluation = null;
        intervalStatus = "Evaluation unavailable";
        renderLanding();
        await recover(error, $("landing-notices"));
      }
    }
  }, 300);
}

boundaryHandles = attachIntervalHandles({
  chart, buttons: document.querySelectorAll("[data-boundary]"), signal: viewerEvents.signal,
  configuration: () => {
    if (practicePlanning() && !chart.hidden) {
      const plan = state.practicePlan;
      return { owner: plan, interval: plan.interval, axis: state.practiceProfile.distance,
        keys: { proximal_arc_mm: "start", distal_arc_mm: "end" }, move: plan.move, unit: "px",
        left: 61, right: 18, top: plan.selected ? 35 : 10, bottom: 42 };
    }
    return landingEditable() && state.planOpen && !chart.hidden && intervalGraphEligible()
      ? { owner: state.results, interval: state.interval, axis: state.results.curve.arc_length_mm,
        left: 61, right: 18, top: state.view === "results" ? 35 : 10, bottom: 42 } : null;
  },
  preview: interval => {
    if (practice()) { updatePracticeInterval(interval); return; }
    $("proximal").value = interval.proximal_arc_mm;
    $("distal").value = interval.distal_arc_mm;
    updateInterval();
  },
  release: evaluateLanding,
  cancel: interval => {
    if (practice()) { updatePracticeInterval(interval); return; }
    if (!landingEditable()) return;
    $("proximal").value = interval.proximal_arc_mm;
    $("distal").value = interval.distal_arc_mm;
    updateInterval();
  },
});
function updatePracticeInterval(interval) {
  if (!practicePlanning() || !writable()) return;
  if (interval) state.practicePlan.setInterval(interval);
  renderLanding();
  updateLinked();
}

$("reset-interval").addEventListener("click", () => {
  if (practicePlanning()) {
    state.practicePlan.reset();
    updatePracticeInterval();
    return;
  }
  if (!initialInterval || !landingEditable()) return;
  // Set both range limits before assigning the exact original coordinates.
  $("proximal").max = initialInterval.distal_arc_mm;
  $("distal").min = initialInterval.proximal_arc_mm;
  $("proximal").value = initialInterval.proximal_arc_mm;
  $("distal").value = initialInterval.distal_arc_mm;
  updateInterval();
  evaluateLanding();
});

function annotationAllowed() {
  return viewport.mode === "select" && state.series && tracing() && writable() && !playback.playing && state.shownFrame === state.frame;
}

function syncAnnotations() {
  const frame = annotations.draft?.frame;
  if (frame != null && frame !== state.frame) setFrame(frame);
  render();
  loadFrame();
}

function changeAnnotations(update) {
  if (!tracing() || !writable()) return;
  cancelAnnotationGesture();
  update();
  $("selection-notices").replaceChildren();
  syncAnnotations();
}

function renderAnnotations() {
  const draft = annotations.draft;
  const points = draft?.points || [];
  const marking = tracing() && writable();
  const count = points.filter(point => !point.role).length;
  const selected = annotations.selected;
  const key = selected ? pointKey(selected) : "";
  $("point-count").textContent = `${count} ${count === 1 ? "point" : "points"}`;
  $("cancel-selection").hidden = !draft;
  $("cancel-selection").disabled = !marking;
  $("branch-options").hidden = practice();
  for (const id of ["seed-kind", "branch-group"]) $(id).disabled = !marking || practice();
  $("undo").disabled = !marking || !annotations.canUndo;
  $("redo").disabled = !marking || !annotations.canRedo;
  $("reset-points").disabled = !marking || !points.length;
  $("delete-seed").disabled = !marking || !selected;
  $("selected-seed").disabled = !marking || !points.length;
  $("confirm-seeds").disabled = conflicts.has("confirm-seeds") || !marking || count < 6 || draft.frame !== state.frame;
  $("confirm-seeds").textContent = practice() ? "Analyze" : "Confirm trace";
  $("trace-guide").textContent = practice()
    ? "Click at least six points in order along the dark vessel, then select Analyze. Drag any point to adjust the trace."
    : pendingSelection ? "Submitting draft for validation…" : "Unconfirmed draft. Add at least six vessel points in order. Select or drag a point to correct it.";
  let vessel = 0, branch = 0;
  $("selected-seed").replaceChildren(new Option("None", ""), ...points.map(point =>
    new Option(point.role ? `Branch point ${++branch}` : `Vessel point ${++vessel}`, pointKey(point))));
  $("selected-seed").value = key;
  const group = $("selected-group");
  $("selected-role-field").hidden = $("selected-group-field").hidden = !selected?.role;
  group.disabled = $("selected-role").disabled = !marking || !selected?.role;
  if (selected?.role) {
    $("selected-role").value = selected.role;
    if (document.activeElement !== group || group.dataset.point !== key) group.value = selected.branch_group_id;
    group.dataset.point = key;
  }
}

cancelAnnotationGesture = attachAnnotationPointer({
  surface: $("viewer-surface"), viewport, enabled: annotationAllowed, signal: viewerEvents.signal,
  points: () => annotations.draft?.frame === state.frame ? annotations.draft.points : [],
  select: point => { annotations.select(pointKey(point)); renderAnnotations(); },
  preview: position => annotations.showMove(position),
  redraw: () => { if (shownImage) drawFrame(shownImage); },
  move: position => {
    annotations.move(position);
    if (position) $("selection-notices").replaceChildren();
    syncAnnotations();
  },
  add: position => changeAnnotations(() => {
    if (!annotations.draft) annotations.start(session.capture());
    const role = $("seed-kind").value;
    annotations.add(state.frame, position, role === "vessel" ? null : {
      role, branch_group_id: `branch-${$("branch-group").value || "1"}`,
    });
  }),
});

$("create-case").addEventListener("submit", event => {
  event.preventDefault();
  const label = $("case-label").value.trim();
  if (!label) return;
  act(async () => {
    const record = await request("/cases", json({ label }));
    $("case-label").value = "";
    await openCase(record.case_id);
  }, $("create-notices"));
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
    invalidateOperations();
    state.epoch += 1;
    resetSeries(series);
    await refresh(state.epoch);
    await caseList();
  }, $("upload-notices"), "upload");
});
$("series").addEventListener("change", event => {
  const series = state.case.series.find(item => item.series_id === event.target.value);
  invalidateOperations();
  const epoch = ++state.epoch;
  resetSeries(series);
  act(() => refresh(epoch, true));
});
$("delete-series").addEventListener("click", () => act(async () => {
  await request(seriesPath(), { method: "DELETE" });
  const current = state.case.series.find(s => s !== state.series);
  invalidateOperations();
  resetSeries(current);
  await refresh(++state.epoch);
  await caseList();
}, $("acquisition-notices"), "delete-series"));
$("previous-frame").addEventListener("click", () => setFrame(state.frame - 1));
$("next-frame").addEventListener("click", () => setFrame(state.frame + 1));
$("frame").addEventListener("input", event => setFrame(Number(event.target.value)));
$("reference-frame").addEventListener("click", () => setFrame(referenceFrame()));
$("play-cine").addEventListener("click", togglePlayback, { signal: viewerEvents.signal });
$("cine-speed").addEventListener("change", event => playback.setSpeed(Number(event.target.value)), { signal: viewerEvents.signal });
$("precheck").addEventListener("click", () => act(() => startJob(`${seriesPath()}/precheck`, {}), $("acquisition-notices"), "precheck"));
$("seed-kind").addEventListener("change", event => { $("branch-group-field").hidden = event.target.value === "vessel"; });
$("branch-options").addEventListener("toggle", event => {
  if (event.currentTarget.open) return;
  $("seed-kind").value = "vessel";
  $("branch-group-field").hidden = true;
});
function editSelection() {
  if (!writable() || annotations.draft) return;
  const frame = state.frame;
  const tool = viewport.mode;
  invalidateOperations();
  editReturnFrame = frame;
  editReturnTool = tool;
  viewport.setMode('select');
  annotations.start(session.capture(), true);
  syncAnnotations();
}
$("edit-selection").addEventListener("click", editSelection);
$("new-analysis").addEventListener("click", editSelection);
$("cancel-selection").addEventListener("click", () => {
  if (!writable() || !annotations.draft) return;
  const frame = editReturnFrame;
  const tool = editReturnTool;
  changeAnnotations(() => annotations.cancel());
  editReturnFrame = null;
  editReturnTool = null;
  if (tool) viewport.setMode(tool);
  if (frame != null) setFrame(frame);
  refresh(state.epoch).catch(error => { if (!(error instanceof StaleOperation)) failure(error); });
});
const annotationCommands = {
  undo: () => annotations.undo(),
  redo: () => annotations.redo(),
  "reset-points": () => annotations.clear(),
  "delete-seed": () => annotations.remove(),
};
for (const [id, update] of Object.entries(annotationCommands)) {
  $(id).addEventListener("click", () => changeAnnotations(update));
}
$("selected-seed").addEventListener("change", event => {
  if (!writable() || !annotations.draft) return;
  cancelAnnotationGesture();
  annotations.select(event.target.value);
  syncAnnotations();
});
for (const id of ["selected-role", "selected-group"]) $(id).addEventListener("change", () => {
  changeAnnotations(() => annotations.editBranch($("selected-role").value, $("selected-group").value));
  if (annotations.selected?.role) $("selected-group").value = annotations.selected.branch_group_id;
});
for (const container of [$("viewer-surface"), $("trace-panel")]) {
  container.addEventListener("keydown", event => {
    if (!tracing() || !writable() || !annotations.draft || event.altKey
      || event.target.closest("input, select, textarea, [contenteditable]")) return;
    const key = event.key.toLowerCase();
    const modifier = event.ctrlKey || event.metaKey;
    const command = modifier && key === "z" ? event.shiftKey ? "redo" : "undo"
      : modifier && key === "y" ? "redo" : !modifier && key === "delete" ? "delete-seed" : null;
    if (!command || $(command).disabled) return;
    event.preventDefault();
    changeAnnotations(annotationCommands[command]);
  }, { signal: viewerEvents.signal });
}
$("confirm-seeds").addEventListener("click", () => {
  if ($("confirm-seeds").disabled) return;
  cancelAnnotationGesture();
  return act(async () => {
    const context = session.capture();
    const body = annotations.payload();
    if (practice()) {
      const { createPracticePlan, measurePracticeTrace } = await import("./practice.mjs");
      session.assert(context);
      let profile;
      try {
        profile = measurePracticeTrace(shownImage, body.vessel_seeds);
      } catch (error) {
        notices($("selection-notices"), [{ severity: "error", user_message: error.message }]);
        return;
      }
      annotations.commit({ owner: context, frame: body.frame_index, points: body.vessel_seeds });
      state.practiceProfile = profile;
      state.practicePlan = createPracticePlan(profile);
      $("practice-show-widening").checked = true;
      state.planOpen = false;
      linked.bind(profile);
      $("practice-target-width").value = "";
      $("practice-target-width").max = profile.maximumTarget;
      $("landing-notices").replaceChildren();
      $("simulation-notices").replaceChildren();
      state.hoveredArc = null;
      render();
      loadFrame();
      return;
    }
    pendingSelection = context;
    renderAnnotations();
    let response;
    try {
      response = await request(`${seriesPath()}/vessel-selection`, json(body));
      session.assert(context);
    } finally {
      if (pendingSelection === context) pendingSelection = null;
    }
    const accepted = acceptedSelection(response, context, body.frame_index, viewer.width, viewer.height);
    if (!accepted) {
      const supplied = response?.validation?.reasons;
      const reasons = Array.isArray(supplied) ? supplied.filter(reason => typeof reason?.user_message === "string") : [];
      notices($("selection-notices"), reasons.length ? reasons : [{
        severity: "info", user_message: "The service did not confirm this vessel selection.",
      }]);
      return;
    }
    invalidateOperations();
    // The accepted POST is authoritative even if a subsequent case read still returns the older version.
    state.case = { ...state.case, analysis_version: accepted.owner.version };
    annotations.commit(accepted);
    clearOutputs();
    render();
    loadFrame();
    const epoch = ++state.epoch;
    const adopted = session.capture();
    try {
      await refresh(epoch);
      await caseList();
    } catch (error) {
      if (session.owns(adopted)) await recover(error);
    }
  }, $("selection-notices"), "confirm-seeds");
});
$("run-extraction").addEventListener("click", () => act(async () => {
  const context = session.capture();
  const job = await startJob(`${casePath()}/jobs`, { type: "stage_a", series_id: state.series.series_id });
  if (job && session.owns(context)) state.followAnalysisJob = { jobId: job.job_id, context };
}, $("analysis-action-notices"), "run-extraction"));
$("run-analysis").addEventListener("click", () => act(() =>
  startJob(`${casePath()}/jobs`, { type: "stage_b", series_id: state.series.series_id }), $("analysis-action-notices"), "run-analysis"));
$("recheck-analysis").addEventListener("click", () => act(async () => {
  const context = session.capture();
  if (!analysisOrderingConflict || !await refresh(state.epoch)) return;
  session.assert(context);
  const extractionComplete = () => state.jobs.some(job => job.analysis_version === context.version
    && job.type === "stage_a" && job.status === "Complete" && job.outcome?.status === "success");
  const ready = () => ["extraction_complete", "analysis_failed"].includes(state.case.derived_status)
    && extractionComplete() && !unknownActive() && !active("stage_b") && !hashgateFailed();
  if (ready()) {
    const record = await request(`${casePath()}/extraction?version=${context.version}`);
    session.assert(context);
    if (ready() && record?.analysis_version === context.version && record.series_id === context.seriesId) {
      state.extraction = record;
      analysisOrderingConflict = false;
      conflicts.delete("run-analysis");
      return;
    }
  }
  notices($("analysis-action-notices"), [{ severity: "info", user_message: "The service has not confirmed that analysis can start." }]);
}, $("analysis-action-notices")));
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
  const tic = state.extraction?.transit_display?.samples?.[state.sample];
  const arc = fractionArc(state.extraction?.vessel_geometry_display?.arc_length_mm, tic?.arc_fraction);
  if (arc !== null) chooseLinked(arc, true, { tic });
  schedulePlot();
});
for (const [id, delta] of [["sample-previous", -1], ["sample-next", 1]]) $(id).addEventListener('click', () => {
  const samples = state.extraction?.transit_display?.samples || [];
  const index = state.sample + delta;
  if (index < 0 || index >= samples.length) return;
  $("transit-sample").value = index;
  $("transit-sample").dispatchEvent(new Event('change'));
  renderResults();
});
$("plan-stent").addEventListener("click", () => {
  state.planOpen = !state.planOpen;
  presentationStage = state.planOpen ? 'planning' : null;
  state.view = "results";
  renderResults();
  renderLanding();
  renderWorkstation();
  if (state.planOpen) $("stent-card").scrollIntoView({ block: "nearest" });
});
for (const id of ["proximal", "distal"]) {
  $(id).addEventListener("input", () => {
    if (!practice()) { updateInterval(); return; }
    if (!practicePlanning()) return;
    const plan = state.practicePlan;
    updatePracticeInterval(plan.move(plan.interval, id === "proximal" ? "start" : "end",
      $(id).valueAsNumber, state.practiceProfile.distance));
  });
  $(id).addEventListener("change", evaluateLanding);
}
$("stent-diameter").addEventListener("input", () => {
  conflicts.delete("simulate");
  renderLanding();
});
function changePracticeStent(change) {
  if (!practicePlanning() || !writable()) return;
  boundaryHandles?.cancel();
  change(state.practicePlan);
  const target = state.practicePlan.active.target;
  $("practice-target-width").value = Number.isFinite(target) ? target : "";
  renderLanding();
  schedulePlot();
}

$("practice-add-stent").addEventListener("click", () => changePracticeStent(plan => plan.addStent()));
$("practice-remove-stent").addEventListener("click", () => changePracticeStent(plan => plan.removeStent()));
$("practice-stent-select").addEventListener("change", event =>
  changePracticeStent(plan => plan.selectStent(Number(event.target.value))));
$("practice-target-width").addEventListener("input", event => {
  if (!practicePlanning() || !writable()) return;
  state.practicePlan.setTarget(event.target.value === "" ? null : event.target.valueAsNumber);
  renderLanding();
});
$("practice-use-width").addEventListener("click", () => {
  if (!practicePlanning() || !writable()) return;
  const suggestion = state.practicePlan.suggestTarget();
  if (!suggestion) return;
  state.practicePlan.setTarget(suggestion.target);
  $("practice-target-width").value = suggestion.target;
  renderLanding();
});
$("practice-show-widening").addEventListener("change", () => drawFrame(shownImage));
$("simulate").addEventListener("click", () => {
  if (practice()) {
    if (!practicePlanning() || !writable()) return;
    const issue = state.practicePlan.simulate();
    notices($("simulation-notices"), issue ? [{ severity: "error", user_message: issue }] : []);
    renderLanding();
    schedulePlot();
    return;
  }
  return act(() => startJob(casePath() + "/virtual-stent", {
    proximal_arc_mm: state.interval?.proximal_arc_mm, distal_arc_mm: state.interval?.distal_arc_mm,
    stent_diameter_mm: $("stent-diameter").valueAsNumber,
  }), $("simulation-notices"), "simulate");
});
$("simulations").addEventListener("change", event => {
  if (practice()) {
    state.practicePlan?.select(event.target.value);
    renderLanding();
  } else state.simulatedId = event.target.value;
  schedulePlot();
});
$("provenance").addEventListener("click", () => act(async () => {
  if (!auditAvailable() && !practiceMeasured()) return;
  const panel = $("audit-panel");
  const ledger = $("ledger");
  if (!panel.hidden) {
    panel.hidden = true;
    $("provenance").setAttribute("aria-expanded", "false");
    return;
  }
  let fields, incomplete;
  if (practiceMeasured()) {
    fields = [
      ["Image", "Bundled synthetic cine, frame 28 (zero-based)"],
      ["Method", "Image edge measurement along the manually traced segment"],
      ["Units", "Pixels"],
      ["Simulation", "Illustrative local widening"],
    ];
  } else {
    const context = session.capture();
    const record = await request(casePath() + "/provenance");
    session.assert(context);
    const matches = (record?.analysis_version === undefined || record.analysis_version === context.version)
      && (record?.case_id === undefined || record.case_id === context.caseId);
    ({ fields, incomplete } = auditFields(matches ? record : null));
  }
  ledger.replaceChildren(...fields.flatMap(([name, value]) => {
    const term = document.createElement("dt");
    const detail = document.createElement("dd");
    term.textContent = name;
    detail.textContent = value;
    return [term, detail];
  }));
  if (incomplete) {
    notices($("export-notices"), [{ severity: "info", user_message: fields.length
      ? "Some provenance fields were missing or could not be displayed." : "Provenance is unavailable for this analysis." }]);
  }
  ledger.hidden = !fields.length;
  panel.hidden = false;
  $("provenance").setAttribute("aria-expanded", "true");
}, $("export-notices")));
function downloadReport(blob, name) {
  const url = URL.createObjectURL(blob);
  reportURLs.add(url);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => { URL.revokeObjectURL(url); reportURLs.delete(url); }, 1000);
}

$("report").addEventListener("click", () => act(async () => {
  if (practiceMeasured()) {
    const { distance, widths } = state.practiceProfile;
    const report = { source: "Synthetic practice frame 28 (zero-based)", units: "px",
      trace: annotations.accepted.points, distance, measuredWidths: widths, simulations: state.practicePlan.simulations };
    downloadReport(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }), "practice-widths.json");
    return;
  }
  if (!auditAvailable()) return;
  $("export-notices").replaceChildren();
  const context = session.capture();
  const artifact = await request(`${casePath()}/report`, {}, "/api/v1", "artifact");
  session.assert(context);
  if (!validReport(artifact?.record, context)) {
    notices($("export-notices"), [{ severity: "info", user_message: "The service returned an invalid report for this analysis. No file was downloaded." }]);
    return;
  }
  const name = context.caseId.replace(/[^a-z0-9_.-]/gi, "_") + "-analysis-v" + context.version + ".json";
  downloadReport(artifact.blob, name);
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
  if (disposed || !authentication.ready) return;
  const context = session.capture();
  const sequence = ++healthSequence;
  try {
    const health = await request("/health");
    if (!session.owns(context) || sequence !== healthSequence) return;
    backgroundFailure("health");
    state.compute = health.status === "ok" && health.compute_available !== false;
    if (state.compute) serviceNotice = "";
  } catch (error) {
    if (!session.owns(context) || sequence !== healthSequence) return;
    backgroundFailure("health", error);
    state.compute = false;
  }
  render();
}

async function initialize() {
  try {
    state.config = await request("/demo-config", undefined, "");
    if (!await authentication.start(state.config)) return;
    if (disposed || !authentication.ready) return;
    const bootContext = session.capture();
    $('capability-notice').textContent = state.config.capability_notice || '';
    $('capability-notice').hidden = !state.config.capability_notice;
    $("workspace-mode").textContent = "Synthetic demo";
    $("workspace-mode").hidden = !state.config.synthetic_mock;
    const registry = authentication.enabled ? await request("/reason-codes")
      : (await Promise.all([request("/me"), request("/reason-codes")]))[1];
    session.assert(bootContext);
    state.registry = registry.codes;
    const testView = state.config.synthetic_mock && new URLSearchParams(location.search).get("test") === "1";
    $("test-tools").hidden = !testView;
    $("developer").hidden = !testView;
    $("include-archived").disabled = false;
    $("create-case").hidden = Boolean(state.config.read_only);
    await checkHealth();
    const cases = await caseList();
    const requested = new URL(location.href).searchParams.get("case");
    const startInPractice = state.config.synthetic_mock && !requested
      && (!testView || location.pathname === "/practice");
    const initial = startInPractice ? practiceCase.case_id : requested || cases[0]?.case_id;
    if (initial) await openCase(initial);
    else $("case-menu").open = true;
  } catch (error) {
    if (!(error instanceof StaleOperation) && !disposed) {
      document.documentElement.dataset.session = 'ready';
      $('auth-gate').hidden = true;
      await recover(error);
    }
  }
}
initialize();
healthTimer = setInterval(checkHealth, 12000);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) playback.pause();
  if (!authentication.enabled || !authentication.ready || disposed) return;
  surfaceSuspended = document.hidden;
  document.documentElement.dataset.session = 'pending';
  if (!document.hidden) void authentication.verify();
}, { signal: viewerEvents.signal });
window.addEventListener('pagehide', () => {
  if (authentication.enabled) { authentication.suspend(); authentication.close(); return; }
  disposed = true;
  invalidateOperations();
  viewerEvents.abort();
  gallery.dispose();
  companion.dispose();
  viewportLayout.dispose();
  viewport.dispose();
  session.dispose();
  submittedParams.clear();
  clearInterval(healthTimer);
}, { once: true });

window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });

// Background polling/playback never renews idle time. Foreground restoration is
// concealed until a fresh server check; BFCache restoration reloads the shell.
window.addEventListener('focus', async () => {
  if (!authentication.enabled || !authentication.ready || disposed) return;
  surfaceSuspended = false;
  document.documentElement.dataset.session = 'pending';
  await authentication.verify();
});
window.addEventListener('blur', () => {
  if (authentication.enabled && authentication.ready && !disposed) {
    surfaceSuspended = true;
    document.documentElement.dataset.session = 'pending';
  }
});
