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
import { acceptedSelection, restoredMockSelection, createAnnotationEditor, pointKey, practiceBranchLimit, practiceBranchRole,
  practiceMain, practicePaths, practicePointPath } from './annotation-editing.mjs';
import { attachAnnotationPointer } from './annotation-pointer.mjs';
import { atArc, createLinkedSelection, fractionArc, fromImage, vesselSamples } from './linked-selection.mjs';
import { attachImageHandles, attachIntervalHandles } from './interval-interaction.mjs';
import { paintInterval, paintPracticeInterval, paintPracticeWidening } from './interval-overlay.mjs';
import { acquisitionPassed, displayMeasurement, workflowStages } from './workstation.mjs';
import { createPatientWorkspace } from './patient-workspace.mjs';
import { createAcquisitionGallery } from './acquisition-gallery.mjs';
import { createCompanionChart } from './companion-chart.mjs';
import { attachViewportLayout } from './viewport-layout.mjs';
import { createNavigationTrail } from "./navigation-trail.mjs";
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
const practiceResistancePanel = $("practice-resistance-panel");
const practiceResistanceChart = $("practice-resistance-chart");
const mainTracePlotStart = 0.60;
const tabs = [...document.querySelectorAll("[data-view]")];
const practiceCase = {
  case_id: "trace-practice", label: "Practice study", archived: false,
  derived_status: "Synthetic practice", analysis_version: 1,
  series: [{ series_id: "Practice frame", n_frames: 1, quality_metrics_display: "High-contrast synthetic frame" }],
};
const importedCaseId = "practice-dicom";
const savedPracticeSeries = series => Boolean(state.config.practice_archive
  && series?.series_id?.startsWith("practice-dicom-"));
const maxDicomBytes = 32 * 1024 * 1024;
const state = {
  case: null, series: null, frame: 0,
  shownFrame: null, jobs: [], extraction: null, results: null, interval: null,
  evaluation: null, simulations: [], simulatedId: "", view: "results", sample: 0,
  epoch: 0, busy: false, compute: true, registry: {}, config: {}, hoveredArc: null,
  planOpen: false, followAnalysisJob: null, trainingCine: false, reviewOnly: false,
  get practiceProfile() { return activePracticePath()?.profile ?? null; },
  get practicePlan() { return activePracticePath()?.plan ?? null; },
  get practiceBaseProfile() { return activePracticePath()?.base ?? null; },
  get practiceDips() { return activePracticePath()?.dips ?? []; },
  get practiceWallEdits() { return activePracticePath()?.wallEdits ?? []; },
};
let landingTimer;
let evaluationSequence = 0;
let initialInterval = null;
let evaluatedInterval = null;
let pendingEvaluation = null;
let intervalStatus = "";
let boundaryHandles = null;
let imageHandles = null;
let practiceTools;
let editingWalls = null;
let traceProposal = null;
let invalidLandingPreview = false;
let chartRendering = false;
let chartDirty = false;
let redirectingToSignIn = false;
let healthTimer;
let surfaceSuspended = false;
let practiceArchive = null;
let practiceWorkspace = null;
let measuredPracticePaths = new Map();
let practiceActiveId = practiceMain, practiceCompareId = "", practiceDrawingId = practiceMain;
const activePracticePath = () => measuredPracticePaths.get(practiceActiveId);
const comparedPracticePath = () => measuredPracticePaths.get(practiceCompareId);
let practicePolarity = "dark";
let practiceCalibration = null;
let acquisitionReview = null;
const measurementVersion = "CathLab edge profile 2.0";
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
let heldFrame = null;
let visibleCases = [];
let openingCase = false;
let entryCaseId = null;
let entrySeriesId = null;
let entryPreview = null;
let readyPreview = null;
let practiceImport = null;
let importingDicom = null;
let comparisonSequence = 0;
let recentReview = null;
let directoryPage = 0;
let seriesPage = 0;
let caseOffset = 0;
let caseTotal = 0;
let directoryReady = false;
let directoryError = false;
const casePageSize = 50;
const caseRows = 5;
const seriesRows = 2;
let plotlyReady;
let libraryPage = 0;
let librarySeriesKey = "";
const libraryPageSize = 6;
const frameCache = createFrameCache();
const viewerEvents = new AbortController();
const annotations = createAnnotationEditor();
const linked = createLinkedSelection();
const branchLinked = createLinkedSelection();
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
  onInteractionChange: () => { cancelAnnotationGesture(); imageHandles?.cancel(); },
  onTransform: () => imageHandles?.sync(),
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
  branchLinked.clear();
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
const dicomPractice = () => state.case?.case_id === importedCaseId || savedPracticeSeries(state.series);
const practice = () => state.trainingCine || state.case?.case_id === practiceCase.case_id || dicomPractice();
const trainingAcquisition = series => Boolean(state.config.practice_archive && series?.synthetic_training);
const caseLabel = study => study?.series?.some(trainingAcquisition) ? "Synthetic training study" : study?.label;
const opensTrace = (study, series) => trainingAcquisition(series) || savedPracticeSeries(series)
  || [practiceCase.case_id, importedCaseId].includes(study?.case_id);
const practiceImage = sampleLabel => dicomPractice()
  ? `DICOM · Frame ${state.frame + 1}` : state.trainingCine ? "Synthetic cine · Frame " + (state.frame + 1) : sampleLabel;
const fixedPractice = () => practice() && authentication.enabled;
const practiceAllowed = () => state.config.synthetic_mock || state.config.practice_enabled;
const artifactReview = () => state.config.read_only && !practice();
const practiceMeasured = () => practice() && Boolean(state.practiceProfile) && !tracing();
const practicePlanning = () => practiceMeasured() && (state.planOpen || fixedPractice());
const syntheticPhysiology = () => practiceMeasured() && !dicomPractice()
  && (state.trainingCine || state.case?.case_id === practiceCase.case_id);
const checked = () => practice() || ["passed", "passed_with_warnings", "failed"].includes(state.series?.precheck_status);
const analysisCleared = () => !authentication.enabled || acquisitionPassed(state.series);
const writable = () => (!state.config.read_only || practice() && practiceAllowed())
  && !disposed && Boolean(state.case) && !state.case.archived && !state.busy && !state.practiceLoading;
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
    const surfaceStatus = status === 'ready' && authentication.enabled
      && (surfaceSuspended || document.hidden) ? 'pending' : status;
    document.documentElement.dataset.session = surfaceStatus;
    $('auth-gate').hidden = surfaceStatus === 'ready';
    $('auth-status').textContent = text ?? (surfaceStatus === 'pending' ? 'Verifying session…' : '');
    $('sign-in').hidden = status !== 'closed';
    $('auth-reload').hidden = status !== 'closed' || !text;
  },
});
const request = createApiClient(session, authenticationRequired, fetch, authentication);
const patients = createPatientWorkspace({ request, authentication, studies: () => visibleCases,
  changed: () => {
    if (disposed) return;
    directoryPage = 0;
    renderDashboard();
    if (!$("operator-cases").hidden) renderDirectory();
    // A patient can be saved while the initial, unfiltered list is still loading.
    // That response is discarded when the patient changes, so refresh the visible worklist.
    const screen = document.body.dataset.entry;
    if (directoryReady || screen === "dashboard" || screen === "cases") {
      void caseList(0).catch(error => { if (!(error instanceof StaleOperation) && !disposed) void recover(error); });
    }
  },
});
$("display-options-body").append($("practice-overlay-key"));
$("analysis-info-body").append($("research-metrics"), $("practice-physiology"), document.querySelector(".scenario-note"));
$("display-options-body").append($("simulation-field"));
$("boundary-details").append($("stent-interval-actions"), $("practice-width-reference"));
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
  label: (item, index) => artifactReview() ? `Angiogram ${index + 1}` : item.series_id,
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
  companionPanel: $("companion-panel"),
  isInteracting: () => Boolean(boundaryHandles?.dragging || !syntheticPhysiology() && linked.current && linked.current !== linked.persistent),
  onChange: sizes => { companion.resize(sizes.companion); schedulePlot(); } });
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

const navigation = createNavigationTrail();
const retainedPractice = new Map();
const retainedDrafts = new Map();
let navigationBusy = false, lastOverlay = "", importSequence = 0;
const pageDialogs = {
  "study-library": "open-studies",
  "review-details": "open-review-details",
  "viewer-shortcuts": "dashboard-shortcuts",
  "viewer-dialog": "viewer-expand",
  "image-comparison": "open-image-comparison",
};

function navPage() {
  const screen = document.body.dataset.entry || "workspace";
  const dialog = Object.keys(pageDialogs).filter(id => $(id).open).at(-1);
  const compare = !$("practice-inline-comparison").hidden;
  const { caseId, seriesId, frame } = screen === "workspace"
    ? { caseId: state.case?.case_id, seriesId: state.series?.series_id, frame: state.frame }
    : { caseId: entryCaseId, seriesId: entrySeriesId,
      frame: readyPreview?.seriesId === entrySeriesId ? readyPreview?.frame : undefined };
  return { screen, caseId, seriesId, frame,
    overlay: dialog ?? (compare ? "compare" : ""),
    caseForm: screen === "cases" ? caseForm : "",
    reviewOnly: screen === "workspace" ? state.reviewOnly : undefined,
    inlineDetails: screen === "workspace" && !$("practice-inline-help").hidden,
    view: screen === "workspace" ? state.view : undefined,
    planning: screen === "workspace" && state.planOpen,
    stage: screen === "workspace" ? presentationStage : null,
    offset: caseOffset, directoryPage,
    importId: caseId === importedCaseId ? practiceImport?.navigationId : undefined };
}

function renderNavigation() {
  const nav = $("page-navigation");
  if (disposed || !authentication.ready) {
    nav.hidden = true;
    return;
  }
  const dialog = Object.keys(pageDialogs).filter(id => $(id).open).at(-1);
  const parent = dialog === "viewer-dialog" ? $("viewer-toolbar")
    : dialog ? $(dialog).querySelector("header") : $("navigation-home");
  if (parent && nav.parentElement !== parent) parent.append(nav);
  nav.hidden = false;
  for (const [direction, id] of [[-1, "page-back"], [1, "page-forward"]]) {
    $(id).disabled = navigationBusy || !navigation.peek(direction);
  }
}

function visitNavigation(closing = false) {
  if (!disposed && authentication.ready && !navigationBusy) navigation.visit(navPage(), closing);
  renderNavigation();
}

function rememberNavigation() {
  if (!disposed && authentication.ready && !navigationBusy) navigation.remember(navPage());
}

function retainNavigationData() {
  if (disposed || !state.case || !state.series) return;
  const page = navPage();
  if (practice() && !savedPracticeSeries(state.series) && (annotations.accepted || annotations.draft)) {
    const key = practiceNavKey(page);
    retainedPractice.delete(key);
    retainedPractice.set(key, practiceWorkspaceSnapshot());
    if (retainedPractice.size > 24) retainedPractice.delete(retainedPractice.keys().next().value);
  } else if (!practice()) {
    const key = clinicalDraftKey();
    if (annotations.draft) {
      retainedDrafts.delete(key);
      retainedDrafts.set(key, { frame: annotations.draft.frame, points: annotations.draft.points });
      if (retainedDrafts.size > 24) retainedDrafts.delete(retainedDrafts.keys().next().value);
    } else retainedDrafts.delete(key);
  }
}

function practiceNavKey({ caseId, seriesId, frame, importId }) {
  return JSON.stringify([caseId, seriesId, frame, importId]);
}

function clinicalDraftKey() {
  return JSON.stringify([state.case.case_id, state.series.series_id, state.case.analysis_version]);
}

function resetNavigation() {
  navigation.reset();
  retainedPractice.clear();
  retainedDrafts.clear();
  const home = $("navigation-home");
  home.append($("page-navigation"));
  $("page-navigation").hidden = true;
}

async function reopenNavigationEntry(page) {
  showEntry(page.screen);
  if (page.caseId && !entryStudy(page.caseId) && page.caseId !== importedCaseId)
    await caseList(page.offset);
  if (disposed || !authentication.ready) return;
  if (!entryStudy(page.caseId)) {
    if (page.caseId) throw unavailableNavigation("This case is no longer in your worklist.");
    if (page.screen === "cases") showCaseForm(page.caseForm || "", false);
    return;
  }
  if (page.screen === "cases") {
    directoryPage = page.directoryPage;
    renderDirectory();
  }
  selectEntryCase(page.caseId);
  if (page.screen === "cases") showCaseForm(page.caseForm || "", false);
  const study = entryStudy(page.caseId);
  const series = study.series.find(item => item.series_id === page.seriesId && item.n_frames > 0);
  if (page.seriesId && !series) throw unavailableNavigation("This angiogram is no longer available.");
  if (series) {
    seriesPage = Math.floor(study.series.indexOf(series) / seriesRows);
    renderAngiograms();
    await previewAngiogram(study, series, page.frame);
  }
}

async function reopenNavigationWorkspace(page) {
  const sameAcquisition = state.case?.case_id === page.caseId && state.series?.series_id === page.seriesId && state.reviewOnly === page.reviewOnly;
  if (!page.caseId) {
    if (state.case) clearCase();
  } else if (!sameAcquisition || document.body.dataset.entry
    || practice() && state.frame !== page.frame) {
    await openCase(page.caseId, page.seriesId, page.frame, null, true, page.reviewOnly);
    if (disposed || !authentication.ready) return;
    if (state.case?.case_id !== page.caseId || page.seriesId && state.series?.series_id !== page.seriesId)
      throw unavailableNavigation("This angiogram is no longer available.");
    const draft = !practice() && state.series ? retainedDrafts.get(clinicalDraftKey()) : null;
    if (draft && !state.case.archived) {
      annotations.restoreDraft(draft.frame, draft.points);
      viewport.setMode("select");
      if (draft.frame != null && draft.frame !== state.frame) await setFrame(draft.frame);
    }
  } else if (Number.isInteger(page.frame) && page.frame !== state.frame && !draftLocked()) {
    await setFrame(page.frame);
  }
  if (disposed || !state.case) return;
  if (page.view) state.view = page.view;
  state.planOpen = page.planning && (practiceMeasured() || landingAvailable());
  presentationStage = page.stage;
  $("practice-inline-help").hidden = !page.inlineDetails;
  render();
}

function unavailableNavigation(message) {
  return Object.assign(new Error(message), { unavailablePage: true });
}

async function restoreNavigation(page) {
  const from = navPage();
  for (const id of Object.keys(pageDialogs)) {
    if ($(id).open && (page.overlay !== id || page.screen !== from.screen || page.caseId !== from.caseId)) $(id).close();
  }
  if (page.overlay !== "compare") closeInlineComparison();
  if (page.importId !== undefined && page.importId !== practiceImport?.navigationId)
    throw unavailableNavigation("That temporary angiogram has been replaced or removed.");
  if (page.screen === "workspace") await reopenNavigationWorkspace(page);
  else await reopenNavigationEntry(page);
  if (disposed || !authentication.ready) return;
  if (["compare", "image-comparison"].includes(page.overlay)) {
    if (!practiceMeasured() || !state.practicePlan?.selected || editingWalls) {
      closeInlineComparison();
      throw unavailableNavigation("Compare is unavailable. Run a simulation with the current trace and plan.");
    }
    $("open-image-comparison").click();
  }
  else if (pageDialogs[page.overlay] && !$(page.overlay).open) $(pageDialogs[page.overlay]).click();
}

async function travelNavigation(direction) {
  const destination = navigation.peek(direction);
  if (navigationBusy || !authentication.ready || disposed || !destination) return;
  rememberNavigation();
  retainNavigationData();
  navigationBusy = true;
  renderNavigation();
  let arrived = false;
  try {
    await restoreNavigation(destination);
    if (!disposed && authentication.ready) {
      navigation.move(direction);
      arrived = true;
    }
  } catch (error) {
    if (error.unavailablePage || [403, 404].includes(error.status)) navigation.discard(direction);
    if (!disposed) await recover(error);
  } finally {
    navigationBusy = false;
    if (!disposed && authentication.ready) {
      const page = navPage();
      lastOverlay = page.overlay;
      if (arrived && page.overlay !== destination.overlay) navigation.visit(page, !page.overlay);
      renderNavigation();
    }
  }
}

for (const [id, direction] of [["page-back", -1], ["page-forward", 1]]) {
  $(id).addEventListener("click", () => { void travelNavigation(direction); });
}
const overlayNavigation = new MutationObserver(() => {
  if (disposed || !authentication.ready || navigationBusy) return;
  const overlay = navPage().overlay;
  if (overlay !== lastOverlay) {
    const closing = Boolean(lastOverlay) && !overlay;
    lastOverlay = overlay;
    visitNavigation(closing);
  }
});
for (const id of Object.keys(pageDialogs)) overlayNavigation.observe($(id), { attributes: true, attributeFilter: ["open"] });
overlayNavigation.observe($("practice-inline-comparison"), { attributes: true, attributeFilter: ["hidden"] });
viewerEvents.signal.addEventListener("abort", () => overlayNavigation.disconnect(), { once: true });

function clearAuthenticatedWorkspace() {
  if (disposed) return;
  resetNavigation();
  listSequence++;
  clearCase();
  visibleCases = [];
  entryCaseId = null;
  recentReview = null;
  cancelDicomImport();
  practiceImport = null;
  clearEntryPreview();
  $("account-nav").hidden = true;
  $("demo-steps").hidden = true;
  $("open-review-details").hidden = true;
  $("open-studies").hidden = true;
  $("library-cases").replaceChildren();
  renderLibraryPreview(null);
  disposed = true;
  practiceArchive?.dispose();
  patients.dispose();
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
  window.Plotly?.purge(chart); chart.replaceChildren();
  window.Plotly?.purge(practiceResistanceChart);
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
  $('cases').replaceChildren(); $('case-menu').open = false;
  document.querySelector('main').replaceChildren();
  $('header-identity').textContent = '';
  state.registry = {}; state.config = {}; state.compute = false;
}

function authenticationRequired(error) {
  if (disposed) return;
  if (authentication.enabled) { authentication.unauthorized(error); return; }
  const signIn = state.config.sign_in_url;
  const returnTo = location.pathname + location.search;
  resetNavigation();
  clearCase();
  visibleCases = [];
  $("open-studies").hidden = true;
  $("library-cases").replaceChildren();
  if ($("study-library").open) $("study-library").close();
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
  openingCase = false;
  invalidateOperations();
  ++state.epoch;
  state.case = null;
  state.trainingCine = state.reviewOnly = false;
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
    if (recentReview?.caseId === id) recentReview = null;
    visibleCases = visibleCases.filter(item => item.case_id !== id);
    if (!$("operator-cases").hidden) renderDirectory();
    if ($("study-library").open) renderLibraryList();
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

async function caseList(offset = 0) {
  const authContext = authentication.capture();
  const sequence = ++listSequence;
  const patientId = patients.selection;
  const current = () => !disposed && authentication.owns(authContext) && sequence === listSequence && patientId === patients.selection;
  let list;
  try {
    list = patientId
      ? await request(`/practice/archive/patients/${patientId}/studies?limit=${casePageSize}&offset=${offset}&include_archived=${$("include-archived").checked}`, {}, '')
      : await request(`/cases?limit=${casePageSize}&include_archived=${$("include-archived").checked}&offset=${offset}`);
  } catch (error) {
    if (!current()) throw new StaleOperation();
    if (authentication.enabled && !directoryReady && !(error instanceof StaleOperation)) {
      directoryError = true;
      renderDashboard();
      if (!$("operator-cases").hidden) renderDirectory();
    }
    throw error;
  }
  if (!current()) throw new StaleOperation();
  const visible = list.cases.filter(item => !inaccessibleCases.has(item.case_id));
  if (state.config.synthetic_mock) visible.push(practiceCase);
  visibleCases = visible;
  $("open-studies").hidden = Boolean(document.body.dataset.entry);
  $("cases").replaceChildren(...visible.map(item => caseButton(item)));
  if (authentication.enabled) {
    if (caseOffset !== offset) directoryPage = 0;
    caseOffset = offset;
    caseTotal = list.total;
    directoryReady = true;
    directoryError = false;
    renderDashboard();
    if (!$("operator-cases").hidden) renderDirectory();
  }
  if ($("study-library").open) renderLibraryList();
  return visible;
}

function showEntry(screen, focus = true) {
  if (screen && focus) {
    rememberNavigation();
    retainNavigationData();
    if (state.case && state.series) {
      recentReview = {
        caseId: state.case.case_id, seriesId: state.series.series_id, frame: state.frame, reviewOnly: state.reviewOnly,
      };
      entryCaseId = state.case.case_id;
    }
    if ($("review-details").open) $("review-details").close();
    if (state.case || openingCase) clearCase();
    message();
    const url = new URL(location.href);
    for (const key of ["case", "series", "frame", "view"]) url.searchParams.delete(key);
    history.replaceState({}, "", url);
  }
  previewPlayback.pause();
  if (!screen) clearEntryPreview();
  if (screen !== "cases") {
    cancelDicomImport();
    showCaseForm("", false);
  }
  document.body.dataset.entry = screen;
  $("operator-dashboard").hidden = screen !== "dashboard";
  $("operator-cases").hidden = screen !== "cases";
  $("case-menu").hidden = Boolean(screen);
  $("case-menu").open = false;
  $("open-studies").hidden = Boolean(screen) || !directoryReady;
  $("open-review-details").hidden = Boolean(screen) || !state.config.read_only;
  $("account-nav").hidden = !authentication.ready;
  renderDemoSteps();
  for (const page of ["dashboard", "cases"]) {
    if (page === screen) $(`nav-${page}`).setAttribute("aria-current", "page");
    else $(`nav-${page}`).removeAttribute("aria-current");
  }
  if (screen) $(screen === "dashboard" ? "dashboard-preview-slot" : "cases-preview-slot").append($("entry-preview-panel"));
  if (screen === "cases") renderDirectory();
  if (screen === "dashboard") renderDashboard();
  if (screen && focus && !directoryReady) void caseList().catch(error => recover(error));
  if (screen && focus) $(screen === "dashboard" ? "dashboard-title" : "operator-cases-title").focus();
  if (screen) visitNavigation();
}

function renderDemoSteps() {
  $("demo-steps").hidden = !state.config.practice_enabled || !authentication.ready;
  const practiceOpen = practice() && !document.body.dataset.entry;
  const analyzing = !document.body.dataset.entry && Boolean(state.case);
  const comparing = practiceOpen && !$("practice-inline-comparison").hidden;
  for (const [id, active] of [["demo-import", document.body.dataset.entry === "cases"], ["demo-analyze", analyzing && !comparing], ["demo-compare", comparing]]) {
    if (active) $(id).setAttribute("aria-current", "step");
    else $(id).removeAttribute("aria-current");
  }
  $("demo-analyze").disabled = !analyzing && $("entry-open-angiogram").disabled;
  if (practiceOpen) $("open-review-details").hidden = comparing;
  $("demo-import").classList.toggle("is-complete", analyzing);
  $("demo-analyze").classList.toggle("is-complete", comparing);
  $("demo-compare").disabled = Boolean(editingWalls) || !practiceOpen || !practiceMeasured() || !state.practicePlan.selected;
}

function entryStudy(id) {
  if (id === importedCaseId) return practiceImport?.record;
  return id === practiceCase.case_id && state.config.practice_enabled ? practiceCase
    : visibleCases.find(item => item.case_id === id);
}

function entryRow(label, detail, kind, summary) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "secondary entry-row";
  const icon = document.createElement("span");
  icon.className = `entry-icon entry-icon-${kind}`;
  icon.setAttribute("aria-hidden", "true");
  const copy = document.createElement("span");
  copy.className = "entry-row-copy";
  const title = document.createElement("span");
  title.textContent = label;
  const caption = document.createElement("small");
  caption.textContent = detail;
  copy.append(title, caption);
  button.append(icon, copy);
  if (summary) {
    const meta = document.createElement("span");
    meta.className = "entry-row-summary";
    meta.textContent = summary;
    button.append(meta);
  }
  return button;
}

let caseForm = "";
let managing = false;
const entryDate = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" });
function studyRow(item) {
  const created = item.created_at ? new Date(item.created_at) : null;
  const date = created && Number.isFinite(created.getTime()) ? entryDate.format(created) : "";
  const seriesCount = item.series?.length ?? 0;
  const detail = [item.archived && "Archived", date || "Date unavailable"].filter(Boolean).join(" · ");
  const row = entryRow(caseLabel(item) || "Unnamed case", detail, "case", seriesCount === 1 ? "1 study" : `${seriesCount} studies`);
  row.title = item.case_id;
  row.dataset.caseId = item.case_id;
  return row;
}

function directoryStatus() {
  if (directoryError) return "Studies could not be loaded.";
  if (!directoryReady) return "Loading studies…";
  return (document.body.dataset.entry === "cases" ? patients.filter(visibleCases) : visibleCases).length ? ""
    : patients.hasSelection ? "No studies linked to this patient in the loaded group." : "No studies available.";
}

function renderDashboard() {
  $("dashboard-case-count").textContent = directoryReady ? `${caseTotal} available` : "";
  $("dashboard-case-status").textContent = directoryStatus();
  const recent = visibleCases.toSorted(compareCaseDates).slice(0, 4);
  $("dashboard-case-list").replaceChildren(...recent.map(item => {
    const row = studyRow(item);
    row.addEventListener("click", () => navigateEntryCase(item.case_id));
    return row;
  }));
  $("dashboard-resume").hidden = !recentReview;
  if (document.body.dataset.entry === "dashboard") {
    const initial = recent.find(item => item.series.some(trainingAcquisition))?.case_id ?? recent[0]?.case_id ?? null;
    if (!entryStudy(entryCaseId)) selectEntryCase(initial, state.config.synthetic_upstream);
    else renderAngiograms();
  }
}

function compareCaseDates(left, right) {
  return (right.created_at || "").localeCompare(left.created_at || "");
}

function navigateEntryCase(id) {
  rememberNavigation();
  selectEntryCase(id, true);
  visitNavigation();
}

function selectEntryCase(id, showPreview = false) {
  if (entryCaseId !== id) {
    if (caseForm === "manage") showCaseForm("", false);
    if (openingCase) clearCase();
    clearEntryPreview();
    seriesPage = 0;
    entryCaseId = id;
  }
  renderAngiograms();
  if (showPreview && !entrySeriesId) {
    const study = entryStudy(id);
    const recent = recentReview?.caseId === id ? recentReview : null;
    const previous = study?.series?.find(item => recent && item.series_id === recent.seriesId && item.n_frames > 0);
    const series = previous ?? study?.series?.find(item => item.n_frames > 0);
    if (series) {
      seriesPage = Math.floor(study.series.indexOf(series) / seriesRows);
      if (seriesPage) renderAngiograms();
      void previewAngiogram(study, series, previous ? recent.frame : undefined);
    }
  }
}

function matchingCases() {
  return patients.filter(visibleCases).toSorted(compareCaseDates);
}

function renderDirectory() {
  const matches = matchingCases();
  const pageCount = Math.max(1, Math.ceil(matches.length / caseRows));
  directoryPage = Math.min(directoryPage, pageCount - 1);
  const start = directoryPage * caseRows;
  const visible = matches.slice(start, start + caseRows);
  $("case-directory").replaceChildren(...visible.map(item => {
    const button = studyRow(item);
    button.addEventListener("click", () => navigateEntryCase(item.case_id));
    return button;
  }));
  $("case-directory-status").textContent = directoryStatus();
  $("case-list-count").textContent = directoryReady
    ? patients.hasSelection ? `${matches.length} linked in this group` : `${caseTotal} available` : "";
  $("case-directory-retry").hidden = !directoryError;
  const remotePages = caseTotal > casePageSize;
  $("case-page-controls").hidden = !directoryReady || (!remotePages && pageCount === 1);
  $("case-page-position").textContent = matches.length
    ? `${caseOffset + start + 1}–${caseOffset + start + visible.length} of ${caseTotal}` : "";
  $("case-page-previous").disabled = caseOffset === 0 && directoryPage === 0;
  $("case-page-next").disabled = caseOffset + casePageSize >= caseTotal && directoryPage + 1 >= pageCount;
  if (visible.some(item => item.case_id === entryCaseId)) selectEntryCase(entryCaseId, true);
  else if (entryCaseId === importedCaseId && practiceImport) selectEntryCase(importedCaseId, true);
  else selectEntryCase(visible[0]?.case_id ?? null, true);
}

let previewRate = null;
const previewPlayback = createPlayback({
  advance: index => {
    const choice = entryAcquisition();
    if (!choice) return previewPlayback.pause();
    return previewAngiogram(choice.study, choice.series, index, null, true);
  },
  onChange: () => {
    $("preview-play").textContent = previewPlayback.playing ? "Pause" : "Play";
    allowPreviewOpen(!previewPlayback.playing && !entryStudy(entryCaseId)?.archived && readyPreview
      && readyPreview.frame === Number($("entry-preview-frame").value) - 1);
  },
});
$("preview-play").addEventListener("click", () => {
  if (previewPlayback.playing) return previewPlayback.pause();
  const choice = entryAcquisition();
  if (!choice || !readyPreview || !validFps(previewRate)) return;
  const count = choice.series.n_frames;
  previewPlayback.start({ frame: readyPreview.frame === count - 1 ? -1 : readyPreview.frame,
    frameCount: count, frameRate: previewRate, multiplier: Number($("preview-speed").value) });
});
$("preview-speed").addEventListener("change", () => previewPlayback.setSpeed(Number($("preview-speed").value)));

function allowPreviewOpen(ready) {
  const acquisition = entryAcquisition()?.series;
  const passed = !authentication.enabled || acquisitionPassed(acquisition);
  $("entry-open-angiogram").disabled = !ready || !passed;
  if (document.body.dataset.entry) $("demo-analyze").disabled = !ready || !passed;
  $("entry-analysis-gate").textContent = !acquisition ? ""
    : passed ? "Acquisition check passed" : "Analysis requires a backend acquisition check marked Passed. You can continue viewing frames.";
  $("entry-analysis-gate").dataset.passed = String(passed);
}

function clearEntryPreview() {
  previewPlayback.pause();
  previewRate = null;
  $("preview-play").disabled = true;
  entryPreview?.abort();
  entryPreview = null;
  readyPreview = null;
  entrySeriesId = null;
  const canvas = $("entry-preview-image");
  canvas.width = canvas.height = 0;
  canvas.hidden = true;
  $("entry-preview-caption").hidden = true;
  $("entry-preview-caption").textContent = "";
  $("entry-preview-controls").hidden = true;
  $("entry-preview-retry").hidden = true;
  $("entry-acquisition-quality").hidden = true;
  allowPreviewOpen(false);
}

function renderAcquisitionQuality(series, review, sample) {
  const panel = $("entry-acquisition-quality");
  panel.hidden = false;
  const fps = review?.fps ?? (!savedPracticeSeries(series) && series.fps > 0 ? series.fps : null);
  previewRate = fps;
  $("preview-speed").disabled = $("preview-play").disabled = !validFps(fps);
  $("entry-quality-rate").textContent = series.n_frames === 1 ? "Single frame"
    : review?.timing === "per_frame" ? "Per-frame timing tagged"
      : Number.isFinite(fps) && fps > 0 ? `${Number(fps.toFixed(1))} fps · reported` : "Timing unavailable";
  $("entry-quality-pixels").textContent = sample ? "Sample preview"
    : review?.intent === "FOR PRESENTATION" ? "Presentation only"
      : review?.intent === "FOR PROCESSING" ? "Processing intent tagged" : "Raw origin unverified";
  $("entry-quality-angles").textContent = review?.secondView ? "2 angle pairs recorded"
    : review?.angles ? "1 angle pair recorded" : "Angles unverified";
  $("entry-quality-wash-in").textContent = series.n_frames === 1 ? "Single frame" : "Not assessed";
  $("entry-quality-summary").textContent = sample ? "Synthetic images. Choose a frame to trace and measure. Training edits stay in this tab."
    : series.precheck_status && series.precheck_status !== "not_run"
      ? `Supplied pre-check · ${formatStatus(series.precheck_status)}`
      : "Metadata review only. Trace and simulate in practice.";
}

function renderAngiograms() {
  const selected = entryStudy(entryCaseId);
  const saveTo = practiceUploadCase();
  $("practice-upload-context").textContent = saveTo
    ? `Save a de-identified DICOM to ${caseLabel(saveTo)}.`
    : state.config.practice_archive ? "Select a study to save uploads. Otherwise, the file opens temporarily."
      : "Choose a de-identified DICOM.";
  for (const button of document.querySelectorAll("#case-directory button, #dashboard-case-list button")) {
    button.setAttribute("aria-pressed", String(button.dataset.caseId === entryCaseId));
  }
  $("case-angiograms-label").textContent = selected
    ? caseLabel(selected) + (selected.archived ? " · Archived" : "") : "";
  $("case-angiograms-label").hidden = !selected;
  const active = selected?.series.find(item => item.series_id === entrySeriesId);
  $("entry-open-angiogram").textContent = opensTrace(selected, active) ? "Analyze selected study" : "Analyze selected study";
  $("manage-selected-case").disabled = !canManageCase(selected);
  if (selected?.archived) allowPreviewOpen(false);
  else if (readyPreview && !openingCase && !previewPlayback.playing && readyPreview.caseId === selected?.case_id
    && readyPreview.seriesId === entrySeriesId && readyPreview.frame === Number($("entry-preview-frame").value) - 1)
    allowPreviewOpen(true);
  const series = selected?.series || [];
  const pageCount = Math.ceil(series.length / seriesRows);
  seriesPage = Math.min(seriesPage, Math.max(0, pageCount - 1));
  $("series-pages").hidden = pageCount < 2;
  $("series-page-previous").disabled = seriesPage === 0;
  $("series-page-next").disabled = seriesPage + 1 >= pageCount;
  $("series-page-position").textContent = `${seriesPage + 1} / ${pageCount}`;
  if (!series.some(item => item.series_id === entrySeriesId && item.n_frames > 0)) {
    clearEntryPreview();
    $("entry-preview-status").textContent = !selected ? "Select a study to see its angiograms."
      : series.some(item => item.n_frames > 0) ? "Select an angiogram to preview a frame."
        : "No angiogram frames are available.";
  }
  const start = seriesPage * seriesRows;
  $("case-angiograms").replaceChildren(...series.slice(start, start + seriesRows).map((item, index) => {
    const frames = item.n_frames ?? 0;
    const label = selected.case_id === practiceCase.case_id ? "Untraced sample"
      : selected.case_id === importedCaseId ? "Imported series" : `Study ${start + index + 1}`;
    const button = entryRow(label, frames === 1 ? "1 frame" : `${frames} frames`, "series");
    button.value = item.series_id;
    button.setAttribute("aria-pressed", String(item.series_id === entrySeriesId));
    button.disabled = frames === 0;
    button.addEventListener("click", () => {
      if (item.series_id !== entrySeriesId) {
        rememberNavigation();
        void previewAngiogram(selected, item);
        visitNavigation();
      }
    });
    return button;
  }));
}

async function previewAngiogram(study, series, frame, decoded, playing = false) {
  if (openingCase) clearCase();
  const same = readyPreview?.caseId === study.case_id && readyPreview?.seriesId === series.series_id;
  if (!playing) previewPlayback.pause();
  if (!same) clearEntryPreview();
  else entryPreview?.abort();
  entrySeriesId = series.series_id;
  const controller = new AbortController();
  entryPreview = controller;
  const authContext = authentication.capture();
  const current = () => !disposed && authentication.owns(authContext) && entryPreview === controller;
  const status = $("entry-preview-status");
  const imported = study.case_id === importedCaseId;
  const saved = savedPracticeSeries(series);
  $("entry-open-angiogram").textContent = opensTrace(study, series) ? "Analyze selected study" : "Analyze selected study";
  allowPreviewOpen(false);
  for (const button of $("case-angiograms").querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String(button.value === entrySeriesId));
  }
  status.textContent = same ? "" : "Loading preview…";
  if (saved && frame === undefined && practiceArchive) {
    try {
      const previous = await practiceArchive.latest(study.case_id, series.series_id, controller.signal);
      frame = previous.frame ?? undefined;
    } catch (error) {
      if (!current() || error instanceof StaleOperation) return;
    }
  }
  if (!current()) return;
  frame ??= Math.floor(series.n_frames / 2);
  const scrubber = $("entry-preview-frame");
  scrubber.max = series.n_frames;
  scrubber.value = frame + 1;
  $("entry-preview-position").textContent = `${frame + 1} of ${series.n_frames}`;
  $("entry-preview-controls").hidden = series.n_frames < 2;
  const sample = study.case_id === practiceCase.case_id;
  const path = sample ? "/practice/frame.png"
    : `/cases/${encodeURIComponent(study.case_id)}/series/${encodeURIComponent(series.series_id)}/frames/${frame}`;
  try {
    const image = decoded || (imported
      ? (await readDicomFrame(practiceImport, frame, controller.signal)).image
      : await decodeFrame(await request(path, { signal: controller.signal }, sample ? "" : "/api/v1", "image"), controller.signal));
    if (!current()) return;
    readyPreview = { caseId: study.case_id, seriesId: series.series_id, frame, image };
    const canvas = $("entry-preview-image");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    canvas.getContext("2d").drawImage(image, 0, 0);
    canvas.hidden = false;
    const caption = $("entry-preview-caption");
    caption.hidden = false;
    caption.textContent = `Frame ${frame + 1} of ${series.n_frames}`;
    status.textContent = "";
    allowPreviewOpen(!previewPlayback.playing && !study.archived);
    if (!same || !saved) renderAcquisitionQuality(series, imported ? practiceImport?.review : null, sample || trainingAcquisition(series));
    if (saved && (!same || !previewRate) && !playing) void loadArchivedAcquisitionQuality(study, series, controller.signal, current);
    if (validFps(previewRate)) $("entry-preview-position").textContent += " · " + (frame / previewRate).toFixed(2) + " s";
  } catch (error) {
    if (!current() || error instanceof StaleOperation) return;
    if (error.status === 403 && error.payload?.code === "AUTHZ.NOT_OWNER") {
      await recover(error);
      return;
    }
    clearEntryPreview();
    entrySeriesId = series.series_id;
    status.textContent = imported || saved ? error.payload?.message || "Frame unavailable. Retry or choose another frame."
      : "Preview unavailable. Retry to load the frame.";
    $("entry-preview-retry").hidden = false;
  }
}

async function loadArchivedAcquisitionQuality(study, series, signal, current) {
  const base = `/practice/archive/${encodeURIComponent(study.case_id)}/${encodeURIComponent(series.series_id)}`;
  try {
    const review = await request(base + "/quality", { signal }, "");
    if (current() && review?.case_id === study.case_id && review?.series_id === series.series_id)
      renderAcquisitionQuality(series, review, false);
  } catch (error) {
    if (current() && !(error instanceof StaleOperation)) {
      $("entry-quality-summary").textContent = "Extra DICOM metadata unavailable. You can still open the frame.";
    }
  }
}

async function readDicomFrame(imported, frame, signal) {
  const cached = imported.frames.get(frame);
  if (cached) return cached;
  const { blob, frameCount, review } = await request(`/practice/dicom/${frame}`, {
    method: "POST", body: imported.file, signal, headers: { "Content-Type": "application/dicom" },
  }, "", "dicom-image");
  const image = await decodeFrame(blob, signal);
  imported.review = review;
  const result = { image, frameCount };
  if (imported.frames.size >= 3) imported.frames.delete(imported.frames.keys().next().value);
  imported.frames.set(frame, result);
  return result;
}

function setImportStatus(text) {
  $("practice-upload-status").textContent = text;
  $("practice-upload-status").hidden = !text;
}

function cancelDicomImport() {
  if (!importingDicom) return;
  importingDicom.abort();
  importingDicom = null;
  $("browse-practice-files").disabled = false;
  setImportStatus("");
}

function canManageCase(study) {
  return Boolean(state.config.practice_archive && study?.manageable);
}

function showCaseForm(form, recordHistory = true) {
  const selected = entryStudy(entryCaseId);
  if (!state.config.practice_archive || form === "manage" && !canManageCase(selected)) form = "";
  if (recordHistory) rememberNavigation();
  const previous = caseForm;
  caseForm = form;
  $("practice-new-case").hidden = form !== "new";
  $("case-management").hidden = form !== "manage";
  $("show-new-case").setAttribute("aria-expanded", String(form === "new"));
  $("manage-selected-case").setAttribute("aria-expanded", String(form === "manage"));
  if (form === "manage") {
    $("manage-case-label").value = selected.label;
    $("toggle-case-archive").textContent = selected.archived ? "Restore study" : "Archive study";
  }
  if (recordHistory) {
    $("practice-case-status").textContent = "";
    visitNavigation(!form && Boolean(previous));
    if (form) $(form === "new" ? "practice-case-label" : "manage-case-label").focus({ preventScroll: true });
  }
}

$("show-new-case").addEventListener("click", () => showCaseForm(caseForm === "new" ? "" : "new"));
$("cancel-new-case").addEventListener("click", () => showCaseForm(""));
$("manage-selected-case").addEventListener("click", () => showCaseForm(caseForm === "manage" ? "" : "manage"));
$("close-case-management").addEventListener("click", () => showCaseForm(""));
$("show-archived-cases").addEventListener("change", () => {
  $("include-archived").checked = $("show-archived-cases").checked;
  void caseList(0).catch(error => recover(error));
});

async function manageCase(action, label) {
  const selected = entryStudy(entryCaseId);
  if (!canManageCase(selected) || managing) return;
  const authContext = authentication.capture();
  const current = () => !disposed && authentication.owns(authContext);
  managing = true;
  for (const id of ["save-case-name", "toggle-case-archive"]) $(id).disabled = true;
  $("practice-case-status").textContent = "Saving study…";
  try {
    const updated = await request(`/practice/archive/${encodeURIComponent(selected.case_id)}/manage`,
      json({ action, label }), "");
    if (!current()) return;
    if (updated?.case_id !== selected.case_id || !updated.manageable) throw new Error("The case response could not be verified.");
    if (entryCaseId === selected.case_id) {
      showCaseForm("");
      if (updated.archived && !$("show-archived-cases").checked) selectEntryCase(null);
    }
    await caseList(caseOffset);
    if (current()) $("practice-case-status").textContent = {
      rename: "Study name saved.", archive: "Study archived. Show archived studies to restore it.", restore: "Study restored.",
    }[action];
  } catch (error) {
    if (current()) {
      if (error.status === 401) authenticationRequired(error);
      else $("practice-case-status").textContent = error.payload?.message || "Could not confirm the change. Reload the study list before retrying.";
    }
  } finally {
    managing = false;
    if (current()) for (const id of ["save-case-name", "toggle-case-archive"]) $(id).disabled = false;
  }
}

$("case-management").addEventListener("submit", event => {
  event.preventDefault();
  const label = $("manage-case-label").value.trim();
  if (label) void manageCase("rename", label);
});
$("toggle-case-archive").addEventListener("click", () => {
  const selected = entryStudy(entryCaseId);
  if (selected) void manageCase(selected.archived ? "restore" : "archive");
});

function practiceUploadCase() {
  if (!state.config.practice_archive) return null;
  return visibleCases.find(item => item.case_id === entryCaseId && !item.archived) ?? null;
}

let uploadDestination = null;
let savingDicom = false;
$("browse-practice-files").addEventListener("click", () => {
  uploadDestination = practiceUploadCase();
  $("practice-dicom-file").click();
});

async function saveDicom(target, file) {
  if (savingDicom) return;
  const authContext = authentication.capture();
  const current = () => !disposed && authentication.owns(authContext);
  savingDicom = true;
  $("browse-practice-files").disabled = true;
  setImportStatus(`Saving study to ${caseLabel(target)}…`);
  try {
    const form = new FormData();
    form.append("file", file, "angiogram.dcm");
    const saved = await request(`/cases/${encodeURIComponent(target.case_id)}/series`, { method: "POST", body: form });
    if (!current()) return;
    if (saved.case_id !== target.case_id || !savedPracticeSeries(saved) || !saved.n_frames)
      throw new Error("The saved study response could not be verified.");
    const latest = visibleCases.find(item => item.case_id === target.case_id);
    if (latest && !latest.series.some(item => item.series_id === saved.series_id)) latest.series.push(saved);
    renderDashboard();
    renderDirectory();
    if (entryCaseId === target.case_id && latest) {
      rememberNavigation();
      seriesPage = Math.floor(latest.series.findIndex(item => item.series_id === saved.series_id) / seriesRows);
      renderAngiograms();
      void previewAngiogram(latest, saved, 0);
      visitNavigation();
    }
    setImportStatus(`Study saved to ${caseLabel(target)}.`);
  } catch (error) {
    if (current()) setImportStatus(error.payload?.message || "Could not confirm the upload. Reopen Cases to check before retrying.");
  } finally {
    savingDicom = false;
    if (current()) $("browse-practice-files").disabled = false;
  }
}

$("practice-new-case").addEventListener("submit", async event => {
  event.preventDefault();
  const label = $("practice-case-label").value.trim();
  const button = $("practice-create-case");
  if (!state.config.practice_archive || !label || button.disabled) return;
  const authContext = authentication.capture();
  const current = () => !disposed && authentication.owns(authContext);
  button.disabled = true;
  $("practice-case-status").textContent = "Creating study…";
  try {
    const record = await request("/cases", json({ label }));
    if (!current()) return;
    const linkConfirmed = await patients.linkCreated(record.case_id);
    if (!current()) return;
    $("practice-case-label").value = "";
    if (document.body.dataset.entry === "cases") showCaseForm("");
    await caseList(0);
    if (!current()) return;
    directoryPage = 0;
    const inCases = document.body.dataset.entry === "cases";
    const canSelect = inCases && entryStudy(record.case_id);
    if (canSelect) {
      navigateEntryCase(record.case_id);
      renderDirectory();
    }
    $("practice-case-status").textContent = !linkConfirmed
      ? "Study created. Patient link could not be confirmed. Choose All patients to find it, then use Manage patient."
      : canSelect
      ? "Study created. Use Browse Files to add a DICOM."
      : "Study created. Select it in Studies before adding a DICOM.";
  } catch (error) {
    if (current()) $("practice-case-status").textContent = error.payload?.message
      || "Could not confirm study creation. Check the study list before retrying.";
  } finally {
    if (current()) button.disabled = false;
  }
});

$("practice-dicom-file").addEventListener("change", async event => {
  const file = event.target.files[0];
  const target = uploadDestination;
  uploadDestination = null;
  event.target.value = "";
  if (!file || !state.config.practice_enabled || !authentication.ready) return;
  cancelDicomImport();
  if (file.size > maxDicomBytes) { setImportStatus("Choose a DICOM file up to 32 MiB."); return; }
  if (target) return saveDicom(target, file);
  const controller = new AbortController();
  importingDicom = controller;
  $("browse-practice-files").disabled = true;
  setImportStatus("Reading DICOM…");
  const imported = { file, frames: new Map() };
  try {
    const { image, frameCount } = await readDicomFrame(imported, 0, controller.signal);
    if (importingDicom !== controller || disposed || !authentication.ready) return;
    const series = { series_id: "Imported series", n_frames: frameCount };
    imported.record = { case_id: importedCaseId, label: "Imported DICOM", archived: false,
      analysis_version: 1, derived_status: "Practice", series: [series] };
    rememberNavigation();
    imported.navigationId = ++importSequence;
    imported.reportId = crypto.randomUUID();
    practiceImport = imported;
    $("practice-import-current").hidden = false;
    clearEntryPreview();
    selectEntryCase(importedCaseId);
    void previewAngiogram(imported.record, series, 0, image);
    visitNavigation();
    setImportStatus("");
  } catch (error) {
    if (importingDicom === controller && !disposed)
      setImportStatus(error.payload?.message || "The DICOM could not be opened. Try another file.");
  } finally {
    if (importingDicom === controller) {
      importingDicom = null;
      $("browse-practice-files").disabled = false;
    }
  }
});
$("open-imported-practice").addEventListener("click", () => navigateEntryCase(importedCaseId));
$("remove-imported-practice").addEventListener("click", () => {
  cancelDicomImport();
  practiceImport = null;
  $("practice-import-current").hidden = true;
  if (entryCaseId === importedCaseId) selectEntryCase(visibleCases[0]?.case_id ?? null, true);
});

function entryAcquisition() {
  const study = entryStudy(entryCaseId);
  const series = study?.series?.find(item => item.series_id === entrySeriesId && item.n_frames > 0);
  return series ? { study, series } : null;
}

$("entry-preview-retry").addEventListener("click", () => {
  const choice = entryAcquisition();
  if (choice) void previewAngiogram(choice.study, choice.series, Number($("entry-preview-frame").value) - 1);
});
$("entry-preview-frame").addEventListener("input", event => {
  previewPlayback.pause();
  allowPreviewOpen(false);
  $("entry-preview-position").textContent = `${event.target.value} of ${event.target.max}`;
});
$("entry-preview-frame").addEventListener("change", event => {
  const choice = entryAcquisition();
  if (choice) {
    const scrubber = event.target;
    const focused = document.activeElement === scrubber;
    void previewAngiogram(choice.study, choice.series, Number(scrubber.value) - 1);
    if (focused) scrubber.focus({ preventScroll: true });
  }
});
$("entry-open-angiogram").addEventListener("click", async () => {
  const choice = entryAcquisition();
  if (!choice || choice.study.archived || authentication.enabled && !acquisitionPassed(choice.series)) return;
  const frame = Number($("entry-preview-frame").value) - 1;
  if (!readyPreview || readyPreview.frame !== frame || readyPreview.caseId !== choice.study.case_id
      || readyPreview.seriesId !== choice.series.series_id) return;
  allowPreviewOpen(false);
  entryPreview?.abort();
  entryPreview = null;
  try {
    await openCase(choice.study.case_id, choice.series.series_id, frame, readyPreview);
  } catch (error) {
    await recover(error);
  } finally {
    if (!disposed && entrySeriesId === choice.series.series_id && entryCaseId === choice.study.case_id)
      allowPreviewOpen(!choice.study.archived);
  }
});

$("nav-cases").addEventListener("click", () => showEntry("cases"));
$("nav-dashboard").addEventListener("click", () => { patients.clearSelection(); showEntry("dashboard"); });
$("demo-import").addEventListener("click", () => {
  showEntry("cases");
  $("operator-cases-title").focus();
  void patients.load();
});
$("demo-analyze").addEventListener("click", () => {
  if (state.case && !document.body.dataset.entry) {
    if (!$("practice-inline-comparison").hidden) {
      closeInlineComparison();
      visitNavigation(true);
    }
    $("viewer-surface").focus();
    return;
  }
  $("entry-open-angiogram").click();
});
$("demo-compare").addEventListener("click", () => $("open-image-comparison").click());
$("dashboard-shortcuts").addEventListener("click", () => $("viewer-shortcuts").showModal());
$("dashboard-resume").addEventListener("click", () => {
  if (recentReview) void openCase(recentReview.caseId, recentReview.seriesId, recentReview.frame, null, false, recentReview.reviewOnly).catch(error => recover(error));
});
$("series-page-previous").addEventListener("click", () => { seriesPage--; renderAngiograms(); });
$("series-page-next").addEventListener("click", () => { seriesPage++; renderAngiograms(); });
$("open-review-details").addEventListener("click", () => {
  if (fixedPractice()) {
    rememberNavigation();
    $("practice-inline-help").hidden = !$("practice-inline-help").hidden;
    $("open-review-details").setAttribute("aria-expanded", String(!$("practice-inline-help").hidden));
    visitNavigation($("practice-inline-help").hidden);
    return;
  }
  if (!state.case || $("review-details").open) return;
  $("review-details-title").textContent = practice() ? "Practice details" : "Review details";
  $("practice-details").hidden = !practice();
  $("review-details-acquisition").parentElement.hidden = practice();
  $("review-details").showModal();
});
$("case-directory-retry").addEventListener("click", () => act(caseList));
$("case-page-previous").addEventListener("click", async () => {
  if (directoryPage > 0) { directoryPage--; renderDirectory(); return; }
  await act(async () => {
    await caseList(Math.max(0, caseOffset - casePageSize));
    directoryPage = Math.max(0, Math.ceil(matchingCases().length / caseRows) - 1);
    renderDirectory();
  });
});
$("case-page-next").addEventListener("click", () => {
  if ((directoryPage + 1) * caseRows < matchingCases().length) { directoryPage++; renderDirectory(); }
  else void act(() => caseList(caseOffset + casePageSize));
});

function caseButton(item, inLibrary = false) {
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
  if (inLibrary || item.case_id === practiceCase.case_id) badge.textContent = formatStatus(item.derived_status);
  else renderCaseStatus(badge, item);
  button.append(badge);
  button.addEventListener("click", () => openCase(item.case_id).catch(error => recover(error)));
  return button;
}

function renderLibraryList() {
  const count = Math.ceil(visibleCases.length / libraryPageSize);
  libraryPage = Math.min(libraryPage, Math.max(0, count - 1));
  const start = libraryPage * libraryPageSize;
  const list = $("library-cases");
  const focused = list.contains(document.activeElement) ? document.activeElement.dataset.caseId : null;
  const buttons = visibleCases.slice(start, start + libraryPageSize).map(item => caseButton(item, true));
  list.replaceChildren(...buttons);
  if (focused) buttons.find(button => button.dataset.caseId === focused)?.focus({ preventScroll: true });
  $("library-page").textContent = count ? `Page ${libraryPage + 1} of ${count}` : "No studies";
  $("library-previous").disabled = libraryPage === 0;
  $("library-next").disabled = libraryPage + 1 >= count;
}

function drawReference(canvas, image) {
  if (image && (canvas.width !== image.naturalWidth || canvas.height !== image.naturalHeight)) {
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
  }
  const context = canvas.getContext("2d");
  paintFrame(context, image, viewport.display);
  return context;
}

function renderLibraryPreview(image) {
  const study = state.case;
  const acquisition = state.series;
  const options = study?.series ?? [];
  const key = JSON.stringify(options.map(item => [item.series_id, item.n_frames]));
  const chooser = $("library-series");
  if (key !== librarySeriesKey) {
    librarySeriesKey = key;
    chooser.replaceChildren(...options.map(item => new Option(
      `${item.series_id} · ${item.n_frames ?? 0} frames`, item.series_id)));
  }
  $("library-preview-title").textContent = study?.label ?? "Select a study";
  chooser.value = acquisition?.series_id ?? "";
  chooser.disabled = options.length < 2 || state.busy;
  const frame = $("library-frame");
  frame.max = Math.max(0, (acquisition?.n_frames ?? 0) - 1);
  frame.value = state.frame;
  frame.disabled = Number(frame.max) === 0;
  $("library-frame-position").textContent = acquisition ? `${state.frame + 1} of ${acquisition.n_frames ?? 0}` : "";
  $("library-workspace").disabled = !study;
  $("library-import").hidden = $("upload-label").hidden;
  drawReference($("library-image"), image);
}

$("open-studies").addEventListener("click", () => {
  if (disposed || authentication.enabled && !authentication.ready) return;
  const current = visibleCases.findIndex(item => item.case_id === state.case?.case_id);
  libraryPage = Math.floor(Math.max(0, current) / libraryPageSize);
  $("case-menu").open = false;
  renderLibraryList();
  renderLibraryPreview(shownImage);
  if ($("review-details").open) $("review-details").close();
  $("study-library").showModal();
});
$("library-previous").addEventListener("click", () => { libraryPage--; renderLibraryList(); });
$("library-next").addEventListener("click", () => { libraryPage++; renderLibraryList(); });
$("library-series").addEventListener("change", event => chooseAcquisition(event.target.value));
$("library-frame").addEventListener("input", event => setFrame(event.target.valueAsNumber));
$("library-import").addEventListener("click", () => {
  if ($("upload-label").hidden) return;
  $("study-library").close();
  $("upload").click();
});
$("study-library").addEventListener("close", () => {
  if (!disposed) drawReference($("library-image"), null);
});

function renderCaseStatus(node, record) {
  node.textContent = authentication.enabled ? formatStatus(record.derived_status) : record.derived_status || "";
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
  closeWallEditor();
  traceProposal = null;
  closeInlineComparison();
  companion.clear();
  boundaryHandles?.cancel();
  initialInterval = evaluatedInterval = pendingEvaluation = null;
  intervalStatus = "";
  setPracticePaths(new Map());
  practiceDrawingId = practiceMain;
  $("linked-panel").hidden = true;
  chart.hidden = true;
  $("landmark-key").hidden = true;
  $("transit-meta").hidden = true;
  $("plot-note").hidden = true;
  clearTimeout(landingTimer);
  evaluationSequence += 1;
  Object.assign(state, { extraction: null, results: null, evaluation: null, interval: null,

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
  heldFrame = null;
  practiceWorkspace = null;
  practicePolarity = "dark";
  practiceCalibration = null;
  acquisitionReview = null;
  state.practiceLoading = false;
  $("practice-save-controls").hidden = true;
  $("practice-inline-help").hidden = true;
  $("practice-physiology-demo").value = "";
  $("practice-contours").checked = $("practice-markers").checked = true;
  state.series = series || null;
  Object.assign(state, { frame: 0, shownFrame: null });
  annotations.reset();
  shownImage = null;
  $("cine-speed").value = "1";
  $("practice-polarity").value = "dark";
  viewport.reset();
  if (artifactReview()) viewport.setMode("inspect");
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

async function openCase(id, seriesId, frame, preview, replay = false, reviewOnly = false) {
  if (disposed) return;
  if (!replay) {
    rememberNavigation();
    retainNavigationData();
  }
  message();
  clearCase();
  const context = session.capture();
  let selected;
  openingCase = true;
  try {
    selected = id === practiceCase.case_id && practiceAllowed()
      ? practiceCase : id === importedCaseId && practiceImport ? practiceImport.record
        : await request("/cases/" + encodeURIComponent(id));
  } finally {
    if (session.owns(context)) openingCase = false;
  }
  session.assert(context);
  if (selected.case_id !== id) throw new Error("Case response ownership mismatch.");
  const acquisition = seriesId ? selected.series.find(series => series.series_id === seriesId) : selected.series[0];
  if (seriesId && !acquisition?.n_frames) {
    await caseList(caseOffset);
    session.assert(context);
    message("This study is no longer available. Choose another study.", true);
    return;
  }
  const epoch = state.epoch;
  state.case = selected;
  state.reviewOnly = reviewOnly;
  state.trainingCine = trainingAcquisition(acquisition) && !reviewOnly;
  state.jobs = [];
  state.view = "results";
  resetSeries(acquisition);
  const restorePractice = Boolean(practiceArchive && savedPracticeSeries(acquisition));
  const usePreviewFrame = Number.isInteger(frame) && frame >= 0 && frame < (acquisition?.n_frames ?? 0);
  if (usePreviewFrame) state.frame = frame;
  state.practiceLoading = restorePractice;
  if (id === importedCaseId) {
    acquisitionReview = practiceImport?.review ?? null;
    practiceCalibration = acquisitionReview?.calibration ?? null;
  }
  if (restorePractice) void loadPracticeCalibration(id, acquisition.series_id, epoch);
  if (authentication.enabled && acquisition)
    recentReview = { caseId: id, seriesId: acquisition.series_id, frame: state.frame, reviewOnly };
  if (usePreviewFrame && preview?.caseId === id && preview.seriesId === acquisition?.series_id && preview.frame === frame)
    displayFrame(preview.image, frame);
  if (authentication.enabled) showEntry("");
  $("case-menu").open = false;
  const url = new URL(location.href);
  for (const key of ["frame", "series", "view"]) url.searchParams.delete(key);
  if (practice() && !authentication.enabled) {
    url.pathname = "/practice";
    url.searchParams.delete("case");
  } else if (id === importedCaseId) {
    url.searchParams.delete("case");
  } else {
    if (url.pathname === "/practice") url.pathname = "/";
    url.searchParams.set("case", id);
    if (state.trainingCine || savedPracticeSeries(acquisition)) {
      url.searchParams.set("series", acquisition.series_id);
      url.searchParams.set("frame", String(state.frame + 1));
    } else if (reviewOnly) url.searchParams.set("view", "review");
  }
  history.replaceState({}, "", url);
  void loadPlotly().catch(() => {});
  const openingNotice = acquisition ? "Opening study…" : "Opening study…";
  if (authentication.enabled) message(openingNotice);
  try {
    await refresh(epoch, !usePreviewFrame);
    if (restorePractice && epoch === state.epoch && !disposed) await openPracticeWorkspace(usePreviewFrame);
    else if (epoch === state.epoch && !disposed && practice() && shownImage) {
      const snapshot = retainedPractice.get(practiceNavKey(navPage()));
      if (snapshot) {
        await restorePracticeSnapshot(snapshot, session.capture(), state.frame);
        if (epoch !== state.epoch || disposed) return;
        render();
        drawFrame(shownImage);
      }
    }
  } finally {
    if (!disposed && epoch === state.epoch && $("notice").textContent === openingNotice) message();
  }
  if (!disposed && epoch === state.epoch) {
    visitNavigation();
    if (!practice()) await caseList();
  }
}

async function loadPracticeCalibration(caseId, seriesId, epoch) {
  try {
    const review = await request(`/practice/archive/${encodeURIComponent(caseId)}/${encodeURIComponent(seriesId)}/quality`, {}, "");
    if (disposed || state.epoch !== epoch || review?.case_id !== caseId || review?.series_id !== seriesId) return;
    acquisitionReview = review;
    practiceCalibration = review.calibration ?? null;
    renderResearchMetrics();
    updateLinked();
  } catch {
    // Pixel measurements remain available if metadata cannot be loaded.
  }
}

function practiceSaveStatus(text, canRetry = false) {
  $("practice-save-controls").hidden = false;
  $("practice-save-status").textContent = text;
  $("practice-save-status").title = text;
  $("practice-retry-save").hidden = !canRetry;
}

function restorePracticeTrace(pairs, legacy, branches) {
  const main = pairs.map(([x_px, y_px], i) => ({ seed_id: "seed-" + (i + 1), x_px, y_px }));
  const routeMarks = new Map([[practiceMain, main]]);
  const entries = branches ?? (legacy ? [{ ...legacy, id: "side-1", parent: practiceMain }] : []);
  const junctions = [];
  for (const { id, parent, anchor, points } of entries) {
    const start = routeMarks.get(parent)?.[anchor];
    if (!start) continue;
    const marks = points.map(([x_px, y_px], i) => ({
      role: practiceBranchRole, branch_group_id: id, branch_seed_id: id + "-" + (i + 1), x_px, y_px,
    }));
    junctions.push({ id, anchorKey: pointKey(start) });
    routeMarks.set(id, marks);
  }
  return { points: [...routeMarks.values()].flat(), branches: junctions };
}

function savePracticeTrace(record, includePlans = false) {
  if (!record) return { points: null, branches: [] };
  const { paths } = practicePaths(record);
  const pairs = points => points.map(({ x_px, y_px }) => [x_px, y_px]);
  return {
    points: pairs(paths[0].points),
    branches: paths.slice(1).map(path => {
      const parent = paths.find(item => item.id === path.parent);
      const entry = { id: path.id, parent: path.parent, anchor: parent.points.indexOf(path.anchor), points: pairs(path.points) };
      const route = includePlans && measuredPracticePaths.get(path.id);
      if (route) Object.assign(entry, { measurementId: route.measurementId, plan: route.plan.snapshot(), wallEdits: route.wallEdits });
      return entry;
    }),
  };
}

function measurePracticePath(path, polarity, saved = {}, previous) {
  if (previous && polarity === practicePolarity && path.path.length === previous.path.length
    && path.path.every((point, index) => point.x_px === previous.path[index].x_px && point.y_px === previous.path[index].y_px)) {
    return { ...previous, ...path };
  }
  const base = practiceTools.measurePracticeTrace(shownImage, path.path, polarity);
  const wallEdits = saved.wallEdits ?? [];
  const profile = practiceTools.applyPracticeWalls(base, wallEdits);
  const plan = practiceTools.createPracticePlan(profile, saved.plan ?? null);
  if (!saved.plan && fixedPractice()) {
    const suggestion = plan.suggestTarget();
    if (suggestion) plan.setTarget(suggestion.target);
  }
  const measurementId = saved.measurementId ?? crypto.randomUUID();
  return { ...path, base, profile, wallEdits, plan, measurementId, dips: practiceTools.practiceWidthDips(profile) };
}

function setPracticePaths(paths, active = practiceMain, compare) {
  measuredPracticePaths = paths;
  practiceActiveId = paths.has(active) ? active : practiceMain;
  practiceCompareId = compare === "" || compare !== practiceActiveId && paths.has(compare) ? compare
    : [...paths.keys()].find(id => id !== practiceActiveId) ?? "";
  linked.bind(activePracticePath()?.profile ?? null);
  branchLinked.bind(comparedPracticePath()?.profile ?? null);
  const plan = state.practicePlan;
  if (plan) {
    $("practice-target-width").max = state.practiceProfile.maximumTarget;
    $("practice-target-width").value = plan.active.target ?? "";
  }
}

async function restorePracticeSnapshot(saved, context, frame) {
  if (saved.points.length) {
    practiceTools ??= await import("./practice.mjs");
    session.assert(context);
    if (saved.algorithm && saved.algorithm !== measurementVersion) {
      throw new Error("This measurement version needs review.");
    }
    const restored = restorePracticeTrace(saved.points, saved.branch, saved.branches);
    const { paths } = practicePaths(restored);
    const routes = new Map();
    for (const path of paths) {
      const stored = path.id === practiceMain ? saved : saved.branches?.find(branch => branch.id === path.id);
      try {
        routes.set(path.id, measurePracticePath(path, saved.polarity, stored));
      } catch (error) {
        if (path.id === practiceMain) throw error;
        message("A saved branch could not be measured. Edit the trace to review its points.");
      }
    }
    practicePolarity = saved.polarity;
    annotations.commit({ owner: context, frame, ...restored });
    setPracticePaths(routes, saved.activePath, saved.comparePath);
  }
  if (saved.draft) {
    const restored = restorePracticeTrace(saved.draft, saved.draftBranch, saved.draftBranches);
    annotations.restoreDraft(frame, restored.points, restored.branches);
    practiceDrawingId = saved.drawingPath ?? restored.branches.at(-1)?.id ?? practiceMain;
  }
  $("practice-polarity").value = saved.draftPolarity;
  $("practice-show-widening").checked = saved.showWidening !== false;
}

async function openPracticeWorkspace(explicitFrame) {
  const context = session.capture();
  const { caseId, seriesId } = context;
  try {
    if (!explicitFrame) {
      const latest = await practiceArchive.latest(caseId, seriesId);
      session.assert(context);
      if (latest.frame != null && latest.frame !== state.frame) await setFrame(latest.frame);
      session.assert(context);
    }
    const record = await practiceArchive.open(caseId, seriesId, state.frame);
    session.assert(context);
    const saved = record.pending ?? record.saved;
    if (saved) {
      await restorePracticeSnapshot(saved, context, record.frame);
    }
    practiceWorkspace = record;
    if (record.pending) practiceSaveStatus(record.error?.status === 409 ? "Saved work changed elsewhere" : "Changes pending",
      record.error?.status !== 409);
    else practiceSaveStatus(saved ? "Saved work restored" : "Auto-save on");
  } catch (error) {
    if (session.owns(context)) practiceSaveStatus("Saved work unavailable");
  } finally {
    if (session.owns(context)) {
      state.practiceLoading = false;
      render();
      drawFrame(shownImage);
    }
  }
}

function practiceWorkspaceSnapshot() {
  const accepted = savePracticeTrace(annotations.accepted, true);
  const draft = savePracticeTrace(annotations.draft);
  return {
    version: 1,
    algorithm: measurementVersion,
    measurementId: measuredPracticePaths.get(practiceMain)?.measurementId ?? null,
    points: accepted.points ?? [],
    draft: draft.points,
    branches: accepted.branches,
    draftBranches: draft.branches,
    activePath: practiceActiveId,
    comparePath: practiceCompareId,
    drawingPath: practiceDrawingId,
    polarity: practicePolarity,
    draftPolarity: $("practice-polarity").value,
    plan: measuredPracticePaths.get(practiceMain)?.plan.snapshot() ?? null,
    wallEdits: measuredPracticePaths.get(practiceMain)?.wallEdits ?? [],
    showWidening: $("practice-show-widening").checked,
  };
}

function savePracticeWorkspace() {
  if (practiceWorkspace?.frame === state.frame) practiceArchive.save(practiceWorkspace, practiceWorkspaceSnapshot());
}

$("practice-retry-save").addEventListener("click", () => {
  if (practiceWorkspace) practiceArchive.retry(practiceWorkspace);
});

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
  if (state.config.synthetic_mock && !state.config.read_only && !annotations.accepted && !annotations.draft) {
    const saved = restoredMockSelection(record.vessel_selection, context, state.series?.n_frames);
    if (saved) {
      annotations.commit(saved);
      if (showReference) setFrame(saved.frame);
    }
  }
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
  if (['stage_a', 'stage_b'].includes(body.type) && !analysisCleared()) return null;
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
    if (context.caseId === importedCaseId) {
      const controller = session.controller();
      try {
        const { image } = await readDicomFrame(practiceImport, index, controller.signal);
        session.assert(context);
        return image;
      } finally { session.release(controller); }
    }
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

function frameLoadingText() {
  return heldFrame === null ? "Loading frame…" : `Loading frame ${state.frame + 1} · showing frame ${heldFrame + 1}`;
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
  if (state.config.read_only && !frameCache.peek(frame)) {
    $("frame-message").textContent = frameLoadingText();
    $("frame-message").hidden = false;
  }
  try {
    const image = frameCache.peek(frame) || await frameImage(frame);
    if (!current()) return;
    displayFrame(image, frame);
    const neighbors = context.caseId === importedCaseId ? []
      : [frame + 1, frame + 2, frame - 1].filter(index => index >= 0 && index < state.series.n_frames);
    frameCache.retainPrefetch(neighbors);
    for (const index of neighbors) frameImage(index, false).catch(() => {});
  } catch (error) {
    if (!current()) return;
    heldFrame = null;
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

function displayFrame(image, frame) {
  if (viewer.width !== image.naturalWidth) viewer.width = image.naturalWidth;
  if (viewer.height !== image.naturalHeight) viewer.height = image.naturalHeight;
  $("case-workspace").style.setProperty("--frame-aspect", String(viewer.width / viewer.height));
  $("frame-message").hidden = true;
  shownImage = image;
  state.shownFrame = frame;
  heldFrame = null;
  drawFrame(image);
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
  if (target !== state.frame) {
    closeWallEditor();
    traceProposal = null;
  }
  state.frame = target;
  state.hoveredArc = null;
  if (state.shownFrame !== state.frame) {
    // Retain only the previous unannotated raster during a read in the same acquisition.
    if (shownImage) {
      heldFrame = state.shownFrame;
      paintFrame(ink, shownImage, viewport.display);
    }
    state.shownFrame = null;
    shownImage = null;
    if (!frameCache.peek(target)) {
      const status = $("frame-message");
      status.textContent = frameLoadingText();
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
  if ($("study-library").open) renderLibraryPreview(image);
  const legend = $("landmark-key");
  legend.hidden = true;
  imageHandles?.sync();
  if (!image) return;
  const { width, height } = viewer;
  const extraction = state.extraction;
  const geometry = !tracing() && extraction?.reference_frame_index === state.frame
    && extraction.frame_size_px?.[0] === width && extraction.frame_size_px?.[1] === height
    ? extraction.vessel_geometry_display : null;
  const selection = annotations.draft || annotations.accepted;
  const practiceSimulation = practiceMeasured() ? state.practicePlan.selected : null;
  const showWidening = practiceSimulation && $("practice-show-widening").checked;
  if (practice() && tracing() && selection?.points.length && !traceProposal) {
    ink.save();
    ink.beginPath();
    const main = annotations.visiblePoints().filter(point => !point.role);
    for (const mark of main) ink.lineTo(mark.x_px, mark.y_px);
    ink.strokeStyle = "#ffca54";
    ink.lineWidth = 1.5;
    ink.stroke();
    ink.restore();
  }
  if (traceProposal && traceProposal.points === annotations.draft?.points) {
    const { profile, branch } = traceProposal;
    if (branch) paintPracticeTrace(ink, profile, "#d36a28", "#a34210");
    else paintPracticeTrace(ink, profile);
  }
  if (practiceMeasured()) {
    const profile = editingWalls?.profile ?? state.practiceProfile;
    const plan = state.practicePlan;
    if (showWidening && !editingWalls) paintPracticeWidening(ink, profile, practiceSimulation);
    if ($("practice-contours").checked || editingWalls) {
      paintPracticeTrace(ink, profile);
      for (const [index, point] of profile.positions.entries()) {
        if (profile.widths[index] !== null && !profile.tracked[index]) continue;
        ink.fillStyle = "#bd4408";
        ink.fillRect(point[0] - 2, point[1] - 2, 4, 4);
      }
    }
    if (editingWalls) {
      const pair = profile.boundaries[linked.persistent?.index];
      if (pair) {
        ink.save();
        ink.strokeStyle = "#c9ffec";
        ink.lineWidth = 0.8;
        ink.setLineDash([1, 1.5]);
        ink.beginPath();
        ink.moveTo(...pair[0]);
        ink.lineTo(...pair[1]);
        ink.stroke();
        ink.restore();
      }
    }
    if (practicePlanning() && !editingWalls && $("practice-markers").checked) {
      for (const { interval } of plan.stents) paintPracticeInterval(ink, profile, interval, Boolean(practiceSimulation));
    }
    if (!editingWalls) {
      for (const path of measuredPracticePaths.values()) {
        if (path.id === practiceActiveId || !$("practice-contours").checked) continue;
        if (path.id === practiceCompareId) paintPracticeTrace(ink, path.profile, "#d36a28", "#a34210");
        else paintPracticeTrace(ink, path.profile, "#687f8b", "#3e5965");
      }
      if (branchLinked.current) {
        const { x_px, y_px } = branchLinked.current;
        ink.beginPath();
        ink.arc(x_px, y_px, 6, 0, 2 * Math.PI);
        ink.fillStyle = "#ffc190";
        ink.fill();
        ink.strokeStyle = "#7c3008";
        ink.lineWidth = 2;
        ink.stroke();
      }
    }
  }
  if (geometry && intervalGeometryCompatible() && state.planOpen && landingAvailable()) paintInterval(ink, geometry, state.interval);
  const simulation = state.simulations.find(item => item.virtual_stent_id === state.simulatedId);
  if (geometry && intervalGeometryCompatible() && simulation) paintInterval(ink, geometry, simulation.params, true);
  if (practiceMeasured() && linked.current && !editingWalls) {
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
    marks: !editingWalls && (!practiceSimulation || selection?.branches?.length) && selection?.frame === state.frame ? annotations.visiblePoints() : [],
    accepted: Boolean(annotations.accepted && !annotations.draft), hoveredArc: linked.current?.arc ?? state.hoveredArc,
    selected: annotations.selected && pointKey(annotations.selected), branches: selection?.branches,
    labeledPaths: practiceMeasured() ? [practiceActiveId, practiceCompareId] : undefined });
  if (!landmarks.length) return;
  const content = JSON.stringify(landmarks);
  if (legend.dataset.content !== content) {
    legend.dataset.content = content;
    legend.querySelector("ol").replaceChildren(...landmarks.map(({ kind, id }, index) => {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.className = "secondary small";
      button.textContent = (index + 1) + " · " + formatStatus(kind);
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
  legend.querySelector("summary").textContent = `Landmarks · reference frame ${state.frame + 1}`;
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
  $("frame-readout").textContent = count ? `${state.frame + 1} of ${count}` : "";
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
  $("cine-fps").textContent = count ? `${count} frames · ${validFps(state.series.fps) ? Number(state.series.fps.toFixed(2)) + " fps · " + (state.frame / state.series.fps).toFixed(2) + " s" : "Frame rate unavailable"}` : "";
  const reference = referenceFrame();
  $("viewer-reference").textContent = reference == null ? "" : locked ? `Draft locked to frame ${reference + 1}` : `Reference frame ${reference + 1}`;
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
  caption.textContent = `${(jobBound(job) || job.type === "precheck" && session.associated(job)) ? titles[job.type] : "Study job (acquisition unverified)"} · ${jobStatus(job)}`;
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
  document.body.toggleAttribute("data-practice-active", Boolean(practice() && state.case));
  document.body.toggleAttribute("data-practice-fixed", Boolean(state.case && fixedPractice()));
  const details = $("open-review-details");
  if (fixedPractice()) {
    details.removeAttribute("aria-haspopup");
    details.setAttribute("aria-controls", "practice-inline-help");
    details.setAttribute("aria-expanded", String(!$("practice-inline-help").hidden));
  } else {
    details.setAttribute("aria-haspopup", "dialog");
    details.removeAttribute("aria-controls");
    details.removeAttribute("aria-expanded");
  }
  if (state.config.synthetic_upstream) $("workspace-mode").textContent = state.trainingCine ? "Training cine"
    : practice() || state.config.practice_archive && !state.case ? "Research workspace" : "Synthetic review";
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
  $("series").replaceChildren(...record.series.map((s, i) => new Option(artifactReview() ? `Study ${i + 1}` : s.series_id, s.series_id)));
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
  $("run-extraction").disabled = !analysisCleared() || conflicts.has("run-extraction") || unknownActive() || !writable() || !state.compute || !series || !selectionReady
    || Boolean(extraction) || active("stage_a") || active("stage_b") || isHardStop(a) || hashgateFailed();
  $("run-analysis").disabled = !analysisCleared() || conflicts.has("run-analysis") || unknownActive() || !chainKnown() || !writable() || !state.compute || !extraction || active("stage_b")
    || b?.status === "Complete" || isHardStop(a) || hashgateFailed();
  $("recheck-analysis").hidden = !analysisOrderingConflict || tracing() || record.archived;
  $("recheck-analysis").disabled = !writable() || !state.compute;
  const indeterminate = b?.status === "Complete" && b.outcome?.status === "indeterminate";
  $("new-analysis").hidden = !indeterminate || tracing() || record.archived || running;
  $("new-analysis").disabled = !writable() || hashgateFailed();
  $("workspace-analysis-gate").hidden = analysisCleared();
  $("workspace-analysis-gate").textContent = "Analysis is unavailable until this acquisition has an explicit Passed result from the backend.";
  $("result-title").textContent = practicing ? "Vessel width" : state.config.read_only ? "Measurements" : "Results";
  $("practice-chart-empty").hidden = true;
  $("practice-inline-help").textContent = practiceMeasured()
    ? "101 samples · 1 px shifts before edits · " + state.practiceProfile.assisted.filter(Boolean).length
      + " pooled estimates. Check contrast, overlap and motion. Orange marks require review."
    : "Select a point to branch. Drag to adjust. Undo reverses the last edit.";
  document.querySelector('[data-viewer-tool="select"]').textContent = tracing() ? "Trace vessel" : "Select";
  document.body.toggleAttribute("data-trace-draft", fixedPractice() && tracing());
  renderResearchMetrics();
  $("result-label").hidden = (!practiceProfile && results?.outcome_status !== "partial" && !indeterminate) || tracing();
  $("result-label").textContent = practiceProfile ? Math.round(practiceProfile.coverage * 100) + "% edge coverage"
    : indeterminate ? "Indeterminate" : "Partial result";
  renderPracticePhysiology();
  renderPracticeBranchTools();
  $("result-action").hidden = (Boolean(results || practiceProfile) && !tracing()) || running;
  $("plot-empty").textContent = practicing ? "Width will be measured only between your first and last points."
    : artifactReview() ? "Review the supplied diameter or contrast profile. Analysis submission is unavailable in this demo."
    : unknownActive() ? "An existing job has no verified acquisition association. Waiting for its final status."
    : !series ? "Upload a study to see results."
    : !checked() ? "Check the image before tracing."
    : tracing() ? "Mark and confirm the vessel on the study."
    : isHardStop(a) ? "Edit the trace or choose another image."
    : b?.outcome?.status === "indeterminate" ? "No usable result is available."
    : "Review the trace, then select Analyze.";
  $("result-tools").hidden = !auditAvailable() && !practiceMeasured();
  $("plan-stent").hidden = !landingAvailable() && !practiceMeasured();
  $("plan-stent").disabled = record.archived || (!landingAvailable() && !practiceMeasured()) || hashgateFailed();
  const exportAvailable = auditAvailable() || practiceMeasured();
  $("print-research").hidden = !practiceMeasured();
  $("provenance").disabled = $("report").disabled = !exportAvailable || state.busy || Boolean(editingWalls);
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

function renderResearchMetrics() {
  const group = $("research-metrics");
  group.hidden = !fixedPractice() || !practiceMeasured();
  if (group.hidden) return;
  const { widths, sensitivity, tracked } = state.practiceProfile;
  const measured = widths.filter((value, index) => Number.isFinite(value) && !tracked[index]);
  const shifts = sensitivity.filter(Number.isFinite);
  $("minimum-width").textContent = measured.length ? Math.min(...measured).toFixed(1) + " px" : "Unavailable";
  $("trace-shift").textContent = shifts.length ? Math.max(...shifts).toFixed(1) + " px" : "Unavailable";
  $("trace-shift").title = "Largest width change before wall edits across four 1 px shifts at " + shifts.length + " of 101 positions.";
  $("edge-review").textContent = measured.length === widths.length ? "All edges found" : (widths.length - measured.length) + " uncertain or missing";
  $("calibration-note").textContent = practiceCalibration ? "Projected · " + practiceCalibration.method.toLowerCase() : "Pixels only";
}

function renderPracticePhysiology() {
  const panel = $("practice-physiology");
  const demo = $("practice-physiology-demo");
  const status = $("practice-physiology-status");
  const landing = $("review-demo-landing");
  const visible = fixedPractice() && practiceMeasured();
  const sample = visible && (state.trainingCine || state.case?.case_id === practiceCase.case_id);
  const traced = sample && practiceMeasured();
  const scenario = traced ? demo.value : "";
  panel.hidden = !visible;
  demo.hidden = !sample;
  demo.querySelector('option[value="abstain"]').textContent = sample ? "Abstain" : "Inconclusive example";
  demo.disabled = !traced;
  landing.hidden = !sample || !scenario;
  landing.disabled = scenario !== "high";
  status.dataset.outcome = scenario;
  status.textContent = !sample ? "Geometry only"
    : scenario === "abstain" ? "Analysis inconclusive"
      : scenario === "high" ? "Example · agreement" : "Synthetic demo";
  const explanation = $("demo-explanation");
  explanation.hidden = !scenario;
  explanation.textContent = scenario === "abstain"
    ? "Example runs locate different regions. No reliable location. Manual widening is educational only."
    : scenario === "high" ? "Example runs identify the same region. Agreement is illustrative only." : "";
  $("demo-runs").hidden = !scenario;
  $("demo-runs").classList.toggle("disagree", scenario === "abstain");
  $("demo-runs").setAttribute("aria-label", scenario === "abstain"
    ? "Illustrative regions A and B do not overlap" : "Illustrative regions A and B overlap");
  status.title = sample ? "Teaching example only. No physiology is calculated." : "No validated physiology result is available.";
}

$("practice-physiology-demo").addEventListener("change", renderPracticePhysiology);
$("review-demo-landing").addEventListener("click", () => {
  if (!$("review-demo-landing").disabled) document.querySelector('[data-image-handle="start"]')?.focus({ preventScroll: true });
});

function renderWorkstation() {
  if (!state.case) return;
  if ($("study-library").open) renderLibraryPreview(shownImage);
  $("analysis-panel").classList.toggle("empty-practice-results", practice() && !practiceMeasured());
  $("header-identity").textContent = dicomPractice() || state.trainingCine ? `${caseLabel(state.case)} · Frame ${state.frame + 1}`
    : state.config.read_only ? state.case.label
    : `${state.case.label} · ${state.series?.series_id || 'No acquisition'}`;
  $("acquisition-identity").textContent = practice() ? "Image measurements in pixels" : state.series ? `Acquisition ${state.series.series_id} · analysis v${state.case.analysis_version}` : 'No acquisition';
  const spacing = state.series?.pixel_spacing_mm;
  $("acquisition-metadata").textContent = [Array.isArray(spacing) && spacing.length === 2
    && spacing.every(Number.isFinite) ? `Pixel spacing · ${spacing.map(value => measure(value)).join(' × ')} mm/px` : '',
    state.series?.uploaded_at ? `Uploaded · ${new Date(state.series.uploaded_at).toLocaleString()}` : ''].filter(Boolean).join(' / ');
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
  const stageLabels = { case: 'Study / acquisition', trace: 'Trace', extraction: practice() ? 'Measured width' : 'Extraction', physiology: 'Physiology', planning: 'Planning', review: 'Review / export' };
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
    : practice() ? 'Review the measured width, edit your trace or open Choose stent.'
    : !$("plot-empty").hidden && !$("result-action").hidden ? $("plot-empty").textContent : 'Inspect the reference image or a vessel profile. Review and export are available for the current analysis.';
  if ($("workflow-help").textContent !== help) $("workflow-help").textContent = help;
  if (practice()) gallery.clear();
  else gallery.render(state.case, state.series?.series_id, session.capture(),
    state.extraction ? { series_id: state.extraction.series_id, frame: state.extraction.reference_frame_index } : null);
  renderDemoSteps();
}

for (const button of document.querySelectorAll('[data-stage]')) button.addEventListener('click', () => {
  const stage = button.dataset.stage;
  rememberNavigation();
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
  visitNavigation();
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
  if (editingWalls && !persistent) return;
  const sample = atArc(linkedSamples(), arc);
  if (!sample) return;
  const value = { ...sample, ...metadata };
  if (persistent) {
    if (editingWalls && sample.index !== linked.persistent?.index) imageHandles?.cancel();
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

function bindPracticeOptions(picker, options, selected) {
  const signature = JSON.stringify(options);
  if (picker.dataset.options !== signature) {
    picker.replaceChildren(...options.map(([value, label]) => new Option(label, value)));
    picker.dataset.options = signature;
  }
  picker.value = selected;
}

function renderPracticeBranchTools() {
  const available = practiceMeasured();
  chart.tabIndex = available ? 0 : -1;
  const add = $("practice-add-branch");
  add.hidden = !available;
  add.disabled = !writable() || Boolean(editingWalls);
  $("practice-path-pickers").hidden = !available || measuredPracticePaths.size < 2;
  if (!available || measuredPracticePaths.size < 2) return;
  const options = [...measuredPracticePaths.values()].map(path => [path.id, path.name]);
  const active = $("practice-active-path"), compare = $("practice-compare-path");
  bindPracticeOptions(active, options, practiceActiveId);
  bindPracticeOptions(compare, [["", "None"], ...options.filter(([id]) => id !== practiceActiveId)], practiceCompareId);
  active.disabled = compare.disabled = Boolean(editingWalls);
}

for (const id of ["practice-active-path", "practice-compare-path"]) {
  $(id).addEventListener("change", event => {
    if (!practiceMeasured() || editingWalls) return;
    closeInlineComparison();
    if ($("image-comparison").open) $("image-comparison").close();
    boundaryHandles?.cancel();
    imageHandles?.cancel();
    const value = event.target.value;
    const active = id === "practice-active-path" ? value : practiceActiveId;
    const compare = id === "practice-compare-path" ? value : value === practiceCompareId ? practiceActiveId : practiceCompareId;
    setPracticePaths(measuredPracticePaths, active, compare);
    render();
    if (writable()) savePracticeWorkspace();
  });
}

function stepPracticeSample(direction) {
  const samples = state.practiceProfile.samples;
  if (!samples.length) return;
  const current = samples.findIndex(sample => sample.index === linked.persistent?.index);
  const next = current < 0 ? Math.floor(samples.length / 2)
    : Math.min(samples.length - 1, Math.max(0, current + direction));
  chooseLinked(samples[next].arc, true);
}

for (const profileChart of [chart, practiceResistanceChart]) {
  profileChart.addEventListener("keydown", event => {
    if (!practiceMeasured() || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    stepPracticeSample(event.key === "ArrowRight" ? 1 : -1);
  });
}

function chooseBranchSample(arc, persistent) {
  if (!practiceMeasured() || editingWalls) return;
  const sample = atArc(comparedPracticePath()?.profile.samples ?? [], arc);
  if (!sample) return;
  if (persistent) branchLinked.select(sample);
  else branchLinked.preview(sample);
  updateLinked();
}

function updateLinked() {
  updateWallFocus();
  renderPracticeBranchTools();
  boundaryHandles?.sync();
  imageHandles?.sync();
  const value = linkedSamples().length ? linked.current : null;
  const panel = $("linked-panel");
  const previousPosition = editingWalls ? editingWalls.previousSelection : linked.persistent;
  panel.hidden = !value || !previousPosition || authentication.enabled;
  viewportLayout.refresh();
  const branchSample = practiceMeasured() ? branchLinked.current : null;
  $("plot-position").hidden = !(value || branchSample) || state.view === "transit";
  if (value && practiceMeasured()) {
    const projection = practiceTools.practiceProjection(state.practiceProfile, practiceCalibration);
    const widthMm = projection?.width_mm[value.index];
    $("plot-position").textContent = Number.isFinite(widthMm)
      ? `Projected width ${measure(widthMm)} mm · ${measure(projection.distance_mm[value.index])} mm along trace`
      : measure(value.arc, "px") + " px along trace";
    const baseline = state.practiceProfile.widths[value.index];
    if (fixedPractice()) $("plot-position").textContent += " · " + measure(baseline, "px") + " px wide"
      + (state.practiceProfile.tracked[value.index] ? " · uncertain edges" : "");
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
    if (value.landmark) fields.push(formatStatus(value.landmark.kind));
    const tic = value.tic || state.extraction.transit_display?.samples?.find(item =>
      atArc(linkedSamples(), fractionArc(geometry.arc_length_mm, item.arc_fraction))?.index === value.index);
    if (tic) {
      fields.push(`${formatStatus(tic.kind)} · ${tic.quality}`, `Sample arc fraction · ${tic.arc_fraction}`);
      for (const [name, key] of [["Arrival", "arrival_s"], ["Time to peak", "time_to_peak_s"], ["Mean transit time", "mean_transit_time_s"]])
        if (Number.isFinite(tic[key])) fields.push(`${name} · ${tic[key]} s`);
    } else fields.push("Associated transit sample unavailable");
    renderLinkedFields(fields);
  }
  if (branchSample) {
    const branch = comparedPracticePath();
    $("plot-position").textContent = branch.short + " · "
      + measure(branchSample.arc, "px") + " px along trace · "
      + measure(branch.profile.widths[branchSample.index], "px") + " px wide";
  }
  $("plot-position").title = $("plot-position").textContent;
  if (shownImage) drawFrame(shownImage);
  const companionVisible = $("dual-profile").checked && state.view === 'results' && eligible() && !tracing();
  $("companion-panel").hidden = !companionVisible;
  companion.sync({ visible: companionVisible, geometry: state.extraction?.vessel_geometry_display, context: session.capture(),
    interval: intervalGeometryCompatible() && (state.planOpen || !state.simulatedId) ? state.interval : null,
    simulated: intervalGeometryCompatible() ? state.simulations.find(item => item.virtual_stent_id === state.simulatedId)?.params : null,
    position: value, persistent: linked.persistent === value, full: $("display-precision").value === 'full' });
  if (chartRendering || chart.hidden || !chart.layout || !window.Plotly) return;
  if (!practiceResistancePanel.hidden && !practiceResistanceChart.hidden && practiceResistanceChart.layout) {
    const resistanceShapes = (practiceResistanceChart.layout.shapes || []).filter(shape => shape.name !== "linked-position");
    if (value) resistanceShapes.push({
      name: "linked-position", type: "line", xref: "x", yref: "paper", x0: value.arc, x1: value.arc, y0: 0, y1: 1,
      line: { color: "#f3c777", width: 2, dash: linked.persistent === value ? "solid" : "dot" },
    });
    const signature = JSON.stringify(resistanceShapes);
    if (practiceResistanceChart.dataset.linkedShapes !== signature) {
      practiceResistanceChart.dataset.linkedShapes = signature;
      void Plotly.relayout(practiceResistanceChart, { shapes: resistanceShapes }).catch(() => {});
    }
  }
  const shapes = (chart.layout.shapes || []).filter(shape => !["linked-position", "branch-position"].includes(shape.name));
  if (branchSample && chart.layout.xaxis2) shapes.push({
    name: "branch-position", type: "line", xref: "x2", yref: "y2 domain",
    x0: branchSample.arc, x1: branchSample.arc, y0: 0, y1: 1,
    line: { color: "#cf692c", width: 2, dash: branchLinked.persistent === branchSample ? "solid" : "dot" },
  });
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
      name: "linked-position", type: "line", xref: "x", yref: comparedPracticePath() ? "y domain" : "paper", x0: value.arc, x1: value.arc,
      y0: 0, y1: 1, line: { color: authentication.enabled ? "#f3c777" : "#125891", width: 2, dash: linked.persistent === value ? "solid" : "dot" },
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
  const screen = point => viewport.screenPoint(point);
  const selected = fromImage(linkedSamples(), event.clientX, event.clientY, screen);
  const comparison = practiceMeasured() && !editingWalls
    ? fromImage(comparedPracticePath()?.profile.samples ?? [], event.clientX, event.clientY, screen) : null;
  const distance = point => {
    const { x, y } = screen(point);
    return Math.hypot(x - event.clientX, y - event.clientY);
  };
  if (comparison && (!selected || distance(comparison) < distance(selected) - 1)) chooseBranchSample(comparison.arc, true);
  else if (selected) chooseLinked(selected.arc, true);
}, { signal: viewerEvents.signal });

function renderResults(replot = true) {
  if (!syntheticPhysiology()) practiceResistancePanel.hidden = true;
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
    tab.disabled = practice() || tracing() || (tab.dataset.view === "results" ? !results : !extraction);
    tab.hidden = practice() || Boolean(state.config.read_only && tab.disabled);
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
  const fixed = fixedPractice();
  const selected = plan?.selected;
  $("simulations").disabled = Boolean(editingWalls);
  renderPracticeDips();
  $("open-image-comparison").hidden = !practiceMeasured() || !selected;
  $("open-image-comparison").disabled = Boolean(editingWalls);
  $("stent-card").hidden = !open;
  $("practice-plan-empty").hidden = true;
  $("stent-panel").hidden = fixed && !open;
  if (!open) $("interval-caption").textContent = "";
  $("plan-stent").setAttribute("aria-expanded", String(open));
  $("plan-stent").textContent = open ? "Hide stent controls" : "Choose stent";
  $("interval-overlay-label").hidden = fixed || !practiceMeasured() || !(open || selected);
  $("interval-overlay-label").textContent = [
    open && "Drag P/D on the image or graph",
    selected && "Simulated span · purple dashed outline",
  ].filter(Boolean).join(" / ");
  $("practice-overlay-key").hidden = !practiceMeasured() || (!fixed && !selected);
  $("practice-show-widening").parentElement.hidden = !selected;
  $("practice-contours").parentElement.hidden = !fixed;
  $("practice-markers").parentElement.hidden = !fixed;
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
  const guidance = "Need measurable vessel just outside both ends. Move the boundaries inward or extend your trace.";
  $("practice-suggested-target").textContent = suggestion
    ? `Suggested ${pixels(suggestion.target)}`
    : fixed ? "Move endpoints to measurable edges." : guidance;
  const endpoints = suggestion ? ` · near P ${pixels(suggestion.proximal)} · near D ${pixels(suggestion.distal)}` : "";
  $("practice-suggested-endpoints").textContent = endpoints;
  $("practice-width-suggestion").title = suggestion ? endpoints.slice(3) : guidance;
  $("practice-use-width").hidden = !suggestion;
  $("practice-use-width").disabled = !writable();
  $("simulation-interval").hidden = !selected;
  const describe = record => record.spans.length === 1
    ? pixels(record.spans[0].interval.start) + " to " + pixels(record.spans[0].interval.end) + " · target " + pixels(record.spans[0].target)
    : record.spans.length + " stents";
  $("simulation-interval").textContent = selected ? "Simulated · " + describe(selected) : "";
  const picker = $("practice-stent-select");
  picker.replaceChildren(...plan.stents.map(stent => new Option(fixed ? String(stent.id) : "Stent " + stent.id, String(stent.id))));
  picker.value = String(plan.active.id);
  $("practice-remove-stent").disabled = plan.stents.length < 2 || !writable();
  const issue = plan.issue();
  $("simulate").disabled = !writable() || Boolean(issue) || Boolean(editingWalls);
  $("simulate").title = issue;
  if (fixed && open && plan.simulations.length && !selected && !issue) {
    $("evaluation-status").textContent = "Measured only · rerun to compare";
  }
  $("practice-target-width").min = "1.5";
  $("practice-target-width").max = plan.limit();
  const target = plan.active.target;
  $("practice-target-width").setAttribute("aria-invalid", String(target !== null
    && (!Number.isFinite(target) || target < 1.5 || target > plan.limit())));
  $("practice-add-stent").disabled = plan.stents.length >= 128 || !writable();
  if (!selected && !$("practice-inline-comparison").hidden) {
    closeInlineComparison();
    if (!navigationBusy) visitNavigation(true);
  }
  renderDemoSteps();
  $("simulation-field").hidden = !plan.simulations.length;
  const simulations = $("simulations");
  simulations.replaceChildren(new Option("Measured width only", ""), ...plan.simulations.map(item => {
    const name = "Simulation " + item.id;
    if (item.unavailable) return Object.assign(new Option(name + " · unavailable", item.id),
      { disabled: true, title: item.unavailable });
    const gain = Math.max(...item.widths.map((width, i) => width === null ? 0 : width - state.practiceProfile.widths[i]));
    const detail = name + " · " + describe(item) + " · peak gain " + pixels(gain);
    const option = new Option(fixed ? name + " · +" + pixels(gain) : detail, item.id);
    if (fixed) option.title = detail;
    return option;
  }));
  simulations.title = fixed && selected ? describe(selected) : "";
  simulations.value = selected?.id ?? "";
  notices($("landing-notices"), issue ? [{ severity: "info", user_message: issue }] : []);
}

function renderLanding() {
  const practicing = practice();
  $("clinical-stent-size").hidden = practicing;
  $("practice-stent-size").hidden = $("practice-simulation-note").hidden = $("practice-spans").hidden = !practicing;
  $("practice-width-reference").hidden = !practicing;
  $("landing-title").textContent = practicing && measuredPracticePaths.size > 1
    ? "Stent placement · " + activePracticePath().short : "Stent placement";
  $("simulate").textContent = "Place virtually";
  if (practicing) return renderPracticeLanding();
  $("practice-plan-empty").hidden = $("practice-inline-help").hidden = true;
  $("stent-panel").hidden = false;
  $("open-image-comparison").hidden = true;
  $("practice-overlay-key").hidden = true;
  const allowed = landingAvailable() && state.planOpen && !tracing();
  $("stent-card").hidden = !allowed;
  $("plan-stent").setAttribute("aria-expanded", String(allowed));
  $("plan-stent").textContent = allowed ? "Hide stent controls" : "Choose stent";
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

function loadPlotly() {
  if (window.Plotly) return Promise.resolve(window.Plotly);
  if (!plotlyReady) plotlyReady = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "/assets/plotly.js";
    script.onload = () => resolve(window.Plotly);
    script.onerror = () => {
      script.remove();
      plotlyReady = undefined;
      reject(new Error("The profile chart library could not be loaded."));
    };
    document.head.append(script);
  });
  return plotlyReady;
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

function practiceGraphTitle(path) {
  return path.id === practiceMain ? "Main vessel · points 1–" + path.points.length : path.name;
}

function practicePlotTop(legend) {
  const paired = practiceMeasured() && comparedPracticePath();
  return legend ? (fixedPractice() && !paired ? 27 : 35) : paired ? 24 : 10;
}

let resistanceEvents = false;
async function renderPracticeResistance(plotly, profile, simulation, spans, colors) {
  const graph = practiceResistanceChart;
  const curves = practiceTools.practiceResistanceCurves(profile, simulation?.widths);
  const empty = $("practice-resistance-empty");
  const legend = $("practice-resistance-key");
  legend.hidden = graph.hidden = !curves;
  $("practice-resistance-simulated").hidden = !curves?.simulated;
  empty.hidden = Boolean(curves);
  empty.textContent = "Unavailable. The trace needs consecutive, reliable vessel edges.";
  if (!curves) return;

  const trace = (name, y, color, dash) => ({
    name, x: profile.distance, y, type: "scatter", mode: "lines", connectgaps: false,
    line: { color, dash, width: 2.5 }, hovertemplate: "%{x:.1f} px<extra>%{fullData.name}</extra>",
  });
  const data = [trace("Baseline model", curves.baseline, "#76b5f8", "solid")];
  if (curves.simulated) data.push(trace("Simulated post-stent", curves.simulated, "#c1a3f6", "dash"));

  try {
    await plotly.react(graph, data, {
      height: graph.clientHeight, width: graph.clientWidth,
      margin: { t: 5, l: 61, r: 18, b: 17 }, shapes: spans,
      paper_bgcolor: colors("paper", "#fff"), plot_bgcolor: colors("plot", "#f5fafa"),
      font: { color: colors("axis", "#365460"), size: 11 },
      showlegend: false,
      xaxis: { fixedrange: true, range: [0, profile.length], gridcolor: colors("grid", "#dbe6e9") },
      yaxis: { fixedrange: true, showticklabels: false,
        rangemode: "tozero", gridcolor: colors("grid", "#dbe6e9") },
      hovermode: "closest",
    }, { displayModeBar: false, responsive: false, displaylogo: false });
    graph.dataset.linkedShapes = "";
    if (resistanceEvents || disposed) return;
    const choose = (event, persistent) => {
      const arc = event.points[0]?.x;
      if (syntheticPhysiology() && !boundaryHandles?.dragging && Number.isFinite(arc)) chooseLinked(arc, persistent);
    };
    graph.on("plotly_hover", event => choose(event, false));
    graph.on("plotly_click", event => choose(event, true));
    graph.on("plotly_unhover", () => { linked.preview(null); updateLinked(); });
    resistanceEvents = true;
  } catch {
    legend.hidden = graph.hidden = true;
    empty.hidden = false;
    empty.textContent = "The modeled curve could not be displayed.";
  }
}

let plotEvents = false;
async function renderPlot() {
  if (disposed) { window.Plotly?.purge(chart); return; }
  chartDirty = false;
  const context = session.capture();
  const activePath = activePracticePath(), comparisonPath = comparedPracticePath();
  try {
    const { view, extraction, results, interval } = state;
    const colors = getComputedStyle($("case-workspace"));
    const plotColor = (name, fallback) => colors.getPropertyValue("--workstation-" + name).trim() || fallback;
    const gridColor = plotColor("grid", "#dbe6e9");
    const selectedRecord = state.simulations.find(item => item.virtual_stent_id === state.simulatedId);
    const intervalIsSimulated = Boolean(selectedRecord && !state.planOpen);
    const displayedInterval = intervalIsSimulated ? selectedRecord.params : interval;
    const violet = authentication.enabled ? "#c1a3f6" : "#8a4eab";
    const amber = authentication.enabled ? "#f3c777" : "#c46000";
    const intervalStyle = { fillcolor: intervalIsSimulated ? '#8a4eab0a' : '#ec740014',
      line: { color: intervalIsSimulated ? violet : amber, width: 1, dash: intervalIsSimulated ? 'dash' : 'solid' } };
    const isResults = view === "results" && !practice();
    const practiceSimulation = state.practicePlan?.selected;
    const branch = practiceMeasured() ? comparedPracticePath() : null;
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
      line: { color: color === "#315d99" ? plotColor("curve", color) : color, width: 2.5, dash }, connectgaps: false,
    });
    if (tracing()) {
      chart.hidden = true;
      $("plot-note").hidden = true;
      return;
    }
    if (state.practiceProfile) {
      const { distance, widths } = state.practiceProfile;
      axisX = branch ? "" : "Distance along trace (px)";
      axisY = branch ? "Width (px)" : "Vessel width (px)";
      data.push(line("Measured width", distance, widths, fixedPractice() ? "#76b5f8" : "#08736b",
        "%{x:.1f} px along trace · %{y:.1f} px wide<extra></extra>"));
      const plan = state.practicePlan;
      for (let i = 0; i < widths.length; i++) {
        if (widths[i] !== null && !state.practiceProfile.tracked[i]) continue;
        const half = state.practiceProfile.length / 200;
        shapes.push({ name: "uncertain-edge", type: "rect", xref: "x", yref: "y domain",
          x0: distance[i] - half, x1: distance[i] + half, y0: 0, y1: 1,
          fillcolor: "#f8a04244", line: { width: 0 }, layer: "below" });
      }
      if (practicePlanning()) {
        for (const stent of plan.stents) shapes.push({
          name: stent === plan.active ? "practice-proposed" : "practice-other-span",
          type: "rect", xref: "x", yref: "y domain", x0: stent.interval.start, x1: stent.interval.end,
          y0: 0, y1: 1, fillcolor: "#ec740014", line: { color: "#c46000", width: fixedPractice() ? 0 : 1 }, layer: "below",
        });
      }
      if (practiceSimulation) {
        const simulatedSpanWidths = practiceSimulation.widths.map((width, index) =>
          practiceSimulation.spans.some(({ interval }) =>
            distance[index] >= interval.start && distance[index] <= interval.end) ? width : null);
        data.push(line("Simulated width", distance, simulatedSpanWidths, "#8a4eab",
          "%{x:.1f} px along trace · %{y:.1f} px simulated width<extra></extra>", "dash"));
        for (const { interval } of practiceSimulation.spans) shapes.push({
          name: "simulated-interval", type: "rect", xref: "x", yref: "y domain",
          x0: interval.start, x1: interval.end, y0: 0, y1: 1,
          fillcolor: "#8a4eab0a", line: { color: "#8a4eab", width: 1, dash: "dash" }, layer: "below",
        });
      }
      if (branch) {
        const comparisonLine = (name, values, color, dash) => ({
          ...line(name, branch.profile.distance, values, color,
            "%{x:.1f} px along trace · %{y:.1f} px wide<extra>%{fullData.name}</extra>", dash),
          xaxis: "x2", yaxis: "y2", showlegend: false,
        });
        data.push(comparisonLine(branch.short, branch.profile.widths, authentication.enabled ? "#ffa876" : "#a34210"));
        if (branch.plan.selected) {
          const { spans, widths: simulated } = branch.plan.selected;
          data.push(comparisonLine("Simulated width", simulated.map((width, index) =>
            spans.some(({ interval }) => branch.profile.distance[index] >= interval.start
              && branch.profile.distance[index] <= interval.end) ? width : null), "#9c72cd", "dash"));
        }
      }
      const noWidening = practiceSimulation && practiceSimulation.widths.every((width, index) => width === widths[index]);
      const gaps = widths.some(width => width === null);
      const uncertain = state.practiceProfile.tracked.some(Boolean);
      note = [
        noWidening && "No widening at the selected target.",
        (gaps || uncertain) && (!noWidening || fixedPractice()) && (fixedPractice()
          ? "Amber bands show missing or uncertain edges."
          : "Gaps mark positions where both vessel edges could not be measured."),
      ].filter(Boolean).join(" ");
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
        if (!state.config.read_only) note = `Anatomy overlay uses reference frame ${extraction.reference_frame_index + 1}.`;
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
    $("plot-note").textContent = note;
    $("plot-note").title = note;
    $("plot-note").hidden = !note;
    $("review-chart-empty").hidden = !artifactReview() || Boolean(data.length) || Boolean(note);
    $("review-chart-empty").textContent = "No measurements are available for this study.";
    if (!data.length) { chart.hidden = true; return; }
    const plotly = await loadPlotly();
    session.assert(context);
    if (activePath !== activePracticePath() || comparisonPath !== comparedPracticePath()) {
      schedulePlot();
      return;
    }
    chart.hidden = false;
    practiceResistancePanel.hidden = !syntheticPhysiology();
    const desktop = matchMedia("(min-width: 1000px) and (min-height: 650px)").matches;
    const height = desktop ? (practiceResistancePanel.hidden ? viewportLayout.sizes.main : $("chart-stage").clientHeight)
      : state.planOpen ? 238 : 286;
    chart.style.height = height + 'px';
    const axis = { fixedrange: true, gridcolor: gridColor };
    const widthAxis = { ...axis, title: { text: "Width (px)" }, nticks: 4 };
    const subplot = branch ? {
      xaxis2: { ...axis, anchor: "y2", title: { text: branch.id === practiceMain ? "Distance along vessel (px)" : "Distance from fork (px)" },
        range: [0, branch.profile.length] },
      yaxis2: { ...widthAxis, anchor: "x2", domain: [0, 0.39] },
      annotations: [
        { y: 1, text: practiceGraphTitle(activePracticePath()) },
        { y: 0.39, text: practiceGraphTitle(branch) },
      ].map(annotation => ({ ...annotation, xref: "paper", yref: "paper", x: 0, xanchor: "left",
        yanchor: "bottom", showarrow: false, font: { size: 11 } })),
    } : {};
    chart.setAttribute("aria-label", branch ? "Selected vessel width charts" : "Vessel profile chart");
    const axisTitle = axisY === 'Normalized contrast intensity' && height < 200 ? 'Normalized <br>contrast <br>intensity' : axisY;
    await plotly.react(chart, data, {
      margin: { t: practicePlotTop(showLegend), l: 61, r: 18, b: practiceResistancePanel.hidden || branch ? 42 : 22 }, height, width: chart.clientWidth,
      paper_bgcolor: plotColor("paper", "#fff"), plot_bgcolor: plotColor("plot", "#f5fafa"), font: { color: plotColor("axis", "#365460"), size: 12 },
      showlegend: showLegend, legend: { orientation: "h", x: branch ? 1 : 0,
        xanchor: branch ? "right" : undefined, y: branch ? 1.12 : fixedPractice() ? 1 : 1.2,
        yanchor: branch || fixedPractice() ? "bottom" : undefined },
      xaxis: { title: { text: practiceResistancePanel.hidden || branch ? axisX : "" }, fixedrange: true, gridcolor: gridColor,
        range: data[0]?.x?.length ? [data[0].x[0], data[0].x.at(-1)] : undefined },
      yaxis: branch ? { ...widthAxis, domain: [mainTracePlotStart, 1] }
        : { title: { text: axisTitle, font: axisTitle.includes('<br>') ? { size: 11 } : undefined },
          fixedrange: true, showticklabels: !isResults, gridcolor: gridColor },
      ...subplot, shapes, hovermode: "closest",
    }, { displayModeBar: false, responsive: practiceResistancePanel.hidden, displaylogo: false });
    if (!session.owns(context)) { chart.hidden = true; if (disposed) Plotly.purge(chart); else schedulePlot(); return; }
    if (!practiceResistancePanel.hidden && syntheticPhysiology()
      && activePath === activePracticePath() && practiceSimulation === state.practicePlan?.selected
      && practiceResistancePanel.clientWidth > 0) {
      await renderPracticeResistance(plotly, activePath.profile, practiceSimulation,
        shapes.filter(shape => shape.name === "simulated-interval"), plotColor);
      if (disposed) plotly.purge(practiceResistanceChart);
    }
    if (!plotEvents && !disposed) {
      chart.on("plotly_hover", event => {
        if (state.view === "transit" || tracing() || boundaryHandles?.dragging) return;
        const point = event.points[0];
        if (!Number.isFinite(point?.x)) return;
        if (point.data?.xaxis === "x2") chooseBranchSample(point.x, false);
        else chooseLinked(point.x, false);
      });
      chart.on("plotly_unhover", () => {
        state.hoveredArc = null;
        linked.preview(null);
        branchLinked.preview(null);
        updateLinked();
      });
      chart.on("plotly_click", event => {
        if (state.view === "transit" || tracing() || boundaryHandles?.dragging) return;
        const point = event.points[0];
        if (point?.data?.xaxis === "x2") chooseBranchSample(point.x, true);
        else chooseLinked(point?.x, true);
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
  if (practicePlanning()) { savePracticeWorkspace(); return; }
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
    if (practicePlanning() && !chart.hidden && !editingWalls && writable()) {
      const plan = state.practicePlan;
      const top = practicePlotTop(Boolean(plan.selected));
      const bottom = 42 + (comparedPracticePath() ? (chart.clientHeight - top - 42) * mainTracePlotStart : 0);
      return { owner: plan, interval: plan.interval, axis: state.practiceProfile.distance,
        keys: { proximal_arc_mm: "start", distal_arc_mm: "end" }, move: plan.move, unit: "px",
        left: 61, right: 18, top, bottom };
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
function practiceImageHandle(key) {
  if (!practiceMeasured() || !writable() || state.shownFrame !== referenceFrame()
    || !["select", "inspect"].includes(viewport.mode)) return null;
  if (editingWalls) {
    const sample = linked.persistent?.index;
    const side = Number(key);
    const pair = editingWalls.profile.boundaries[sample];
    if (!pair?.[side]) return null;
    const point = pair[side];
    const vector = point.map((value, i) => value - pair[1 - side][i]);
    const offset = vector.map(value => 31 * value / Math.hypot(...vector));
    return { owner: editingWalls, sample, side, previous: editingWalls.edits, offset,
      label: "Vessel wall " + (side + 1), point: { x_px: point[0], y_px: point[1] } };
  }
  if (!practicePlanning() || !$("practice-markers").checked || !["start", "end"].includes(key)) return null;
  const plan = state.practicePlan;
  const arc = plan.interval[key];
  const profile = state.practiceProfile;
  const i = profile.distance.findIndex(distance => distance >= arc);
  const b = profile.pixelCenterline[i], a = profile.pixelCenterline[i - 1];
  if (!b || arc !== profile.distance[i] && !a) return null;
  const t = a ? (arc - profile.distance[i - 1]) / (profile.distance[i] - profile.distance[i - 1]) : 1;
  const point = t === 1 ? b : { x_px: a.x_px + t * (b.x_px - a.x_px), y_px: a.y_px + t * (b.y_px - a.y_px) };
  const label = (key === "start" ? "Proximal" : "Distal") + " boundary on study";
  return { owner: plan.active, key, point, label, previous: { ...plan.interval } };
}

function showWallDraft(edits) {
  editingWalls.edits = edits;
  editingWalls.profile = practiceTools.applyPracticeWalls(state.practiceBaseProfile, edits);
  $("practice-apply-walls").disabled = JSON.stringify(edits) === JSON.stringify(state.practiceWallEdits);
  drawFrame(shownImage);
}

function previewImageHandle(config, point, step) {
  if (editingWalls === config.owner) {
    const { sample, side } = config;
    const base = state.practiceBaseProfile;
    if (step) {
      const pair = base.boundaries[sample];
      const vector = pair[1].map((value, i) => value - pair[0][i]);
      const scale = step / (2 * Math.hypot(...vector));
      point = { x_px: config.point.x_px + scale * vector[0], y_px: config.point.y_px + scale * vector[1] };
    }
    const edits = practiceTools.movePracticeWall(base, config.previous, sample, side, point);
    if (!edits) return false;
    showWallDraft(edits);
    return true;
  }
  const plan = state.practicePlan;
  if (plan?.active !== config.owner) return false;
  const current = plan.interval[config.key];
  const profile = state.practiceProfile;
  const nearby = step ? { arc: current + step } : practiceTools.nearestPracticeArc(profile, point, current);
  if (!nearby || nearby.distance > 28 / viewport.screenPoint(config.point).scale) return false;
  const next = plan.move(plan.interval, config.key, nearby.arc, profile.distance);
  if (!next || next[config.key] === current) return false;
  updatePracticeInterval(next);
  return true;
}

function finishImageHandle(config, commit) {
  if (editingWalls === config.owner) {
    if (!commit) showWallDraft(config.previous);
  } else if (state.practicePlan?.active === config.owner) {
    if (commit) savePracticeWorkspace();
    else updatePracticeInterval(config.previous);
  }
}

function renderWallTools() {
  const active = Boolean(editingWalls);
  const edit = $("practice-edit-walls");
  if (practiceMeasured()) {
    $("print-research").disabled = $("report").disabled = active || state.busy;
    $("demo-compare").disabled = active || !state.practicePlan.selected;
  }
  edit.hidden = !practiceMeasured();
  edit.disabled = !writable();
  edit.setAttribute("aria-expanded", String(active));
  $("viewer-interaction-tools").hidden = active;
  $("viewer-main-actions").hidden = active;
  $("practice-wall-navigation").hidden = !active;
  $("practice-wall-actions").hidden = !active;
  $("practice-wall-help").hidden = !active;
  if (active) $("practice-wall-help").textContent = state.practicePlan.simulations.length
    ? "Drag a handle. Applying clears earlier simulations." : "Drag either handle to the vessel edge.";
}

function updateWallFocus() {
  if (!editingWalls) return;
  const sample = linked.persistent;
  if (!sample || editingWalls.focusIndex === sample.index) return;
  const samples = state.practiceProfile.samples;
  $("practice-wall-previous").disabled = sample.index <= samples[0]?.index;
  $("practice-wall-next").disabled = sample.index >= samples.at(-1)?.index;
  editingWalls.focusIndex = sample.index;
  viewport.focusOn(sample);
}

function closeWallEditor() {
  imageHandles?.cancel();
  if (!editingWalls) return;
  const { previousMode, previousSelection } = editingWalls;
  editingWalls = null;
  linked.select(previousSelection);
  viewport.focusOn(null);
  viewport.setMode(previousMode);
  renderWallTools();
}

$("practice-edit-walls").addEventListener("click", () => {
  if (!practiceMeasured() || !writable()) return;
  if (editingWalls) return;
  const samples = state.practiceProfile.samples;
  if (!samples.length) return;
  imageHandles.cancel();
  boundaryHandles?.cancel();
  const previousMode = viewport.mode;
  const previousSelection = linked.persistent;
  viewport.setMode("inspect");
  editingWalls = { profile: state.practiceProfile, edits: state.practiceWallEdits, previousMode, previousSelection };
  const sample = samples.find(point => point.index === previousSelection?.index) ?? samples[Math.floor(samples.length / 2)];
  linked.select(sample);
  $("practice-apply-walls").disabled = true;
  renderWallTools();
  renderLanding();
  updateLinked();
  $("viewer-surface").focus({ preventScroll: true });
});
$("practice-wall-previous").addEventListener("click", () => { if (editingWalls) stepPracticeSample(-1); });
$("practice-wall-next").addEventListener("click", () => { if (editingWalls) stepPracticeSample(1); });
$("practice-cancel-walls").addEventListener("click", () => {
  closeWallEditor();
  renderLanding();
  updateLinked();
  message("Walls updated. Previous simulations cleared. Review the new widths.");
  $("practice-edit-walls").focus({ preventScroll: true });
});
$("case-workspace").addEventListener("keydown", event => {
  if (!editingWalls || event.key !== "Escape") return;
  event.preventDefault();
  $("practice-cancel-walls").click();
});
$("practice-apply-walls").addEventListener("click", () => {
  if (!editingWalls || !practiceMeasured() || !writable() || $("practice-apply-walls").disabled) return;
  imageHandles.cancel();
  const sample = editingWalls.previousSelection?.index;
  const snapshot = state.practicePlan.snapshot();
  const route = activePracticePath();
  route.measurementId = crypto.randomUUID();
  route.wallEdits = editingWalls.edits;
  route.profile = editingWalls.profile;
  route.dips = practiceTools.practiceWidthDips(route.profile);
  route.plan = practiceTools.createPracticePlan(route.profile, { ...snapshot, simulations: [], selected: null });
  closeInlineComparison();
  closeWallEditor();
  linked.bind(state.practiceProfile);
  linked.select(state.practiceProfile.samples.find(point => point.index === sample) ?? null);
  render();
  updateLinked();
  $("practice-edit-walls").focus({ preventScroll: true });
  savePracticeWorkspace();
});
imageHandles = attachImageHandles({
  surface: $("viewer-surface"), viewport, signal: viewerEvents.signal,
  configuration: practiceImageHandle, preview: previewImageHandle, finish: finishImageHandle,
});

function renderPracticeDips() {
  const picker = $("practice-dip-choice");
  const dips = state.practiceDips;
  $("practice-width-dips").hidden = !practicePlanning() || !dips.length;
  const labels = dips.map((dip, i) => "Narrowing " + (i + 1) + " · " + dip.width.toFixed(1)
    + " px minimum · " + (dip.end - dip.start).toFixed(1) + " px span");
  const key = labels.join("|");
  if (picker.dataset.options !== key) {
    picker.replaceChildren(new Option("Detected narrowings", ""), ...labels.map((label, i) => new Option(label, String(i))));
    picker.dataset.options = key;
  }
  picker.disabled = !writable() || Boolean(editingWalls);
  const match = dips.findIndex(dip => dip.start === state.practicePlan?.interval.start && dip.end === state.practicePlan?.interval.end);
  picker.value = match < 0 ? "" : String(match);
}

$("practice-dip-choice").addEventListener("change", event => {
  if (!practicePlanning() || !writable() || editingWalls || event.target.value === "") return;
  const dip = state.practiceDips[Number(event.target.value)];
  if (!dip) return;
  changePracticeStent(plan => plan.setInterval({ start: dip.start, end: dip.end }));
  updateLinked();
});

function updatePracticeInterval(interval) {
  if (!practicePlanning() || !writable()) return;
  const hadSimulation = Boolean(state.practicePlan.selected);
  if (interval) state.practicePlan.setInterval(interval);
  if (hadSimulation || !interval) schedulePlot();
  renderLanding();
  updateLinked();
}

$("reset-interval").addEventListener("click", () => {
  if (practicePlanning()) {
    state.practicePlan.reset();
    updatePracticeInterval();
    savePracticeWorkspace();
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
  savePracticeWorkspace();
}

function changeAnnotations(update) {
  if (!tracing() || !writable()) return;
  cancelAnnotationGesture();
  update();
  $("selection-notices").replaceChildren();
  syncAnnotations();
}

function renderAnnotations() {
  renderWallTools();
  const draft = annotations.draft;
  const points = draft?.points || [];
  const marking = tracing() && writable();
  const model = practice() ? practicePaths(draft) : null;
  const drawing = model?.paths.find(path => path.id === practiceDrawingId) ?? model?.paths[0];
  if (drawing) practiceDrawingId = drawing.id;
  const count = points.filter(point => !point.role).length;
  const sideCount = (model?.paths.length ?? 1) - 1;
  const selected = annotations.selected;
  const key = selected ? pointKey(selected) : "";
  $("point-count").textContent = sideCount ? `${count} main · ${points.length - count} branch` : `${count} ${count === 1 ? "point" : "points"}`;
  $("cancel-selection").hidden = !draft;
  $("cancel-selection").disabled = !marking;
  $("branch-options").hidden = practice();
  $("practice-polarity-field").hidden = !dicomPractice();
  for (const id of ["seed-kind", "branch-group"]) $(id).disabled = !marking || practice();
  $("undo").disabled = !marking || !annotations.canUndo;
  $("redo").disabled = !marking || !annotations.canRedo;
  $("reset-points").disabled = !marking || !points.length;
  $("delete-seed").disabled = !marking || !selected;
  $("selected-seed").disabled = !marking || !points.length;
  $("confirm-seeds").disabled = !analysisCleared() || conflicts.has("confirm-seeds") || !marking || count < 6 || Boolean(model?.paths.slice(1).some(path => path.points.length < 2)) || draft?.frame !== state.frame;
  $("confirm-seeds").textContent = practice() ? "Analyze" : "Confirm trace";
  $("practice-suggest-trace").hidden = !practice();
  const anchors = drawing?.path.length ?? 0;
  $("practice-suggest-trace").disabled = !marking || anchors < 2 || anchors > 32 || state.shownFrame !== state.frame;
  $("practice-branch-tools").hidden = !practice() || (!selected && !sideCount);
  $("practice-branch-mode").disabled = !marking || !selected || sideCount >= practiceBranchLimit;
  $("practice-remove-branch").hidden = !drawing || drawing.id === practiceMain;
  $("practice-remove-branch").disabled = !marking;
  $("practice-draw-path-field").hidden = !sideCount;
  const drawPicker = $("practice-draw-path");
  drawPicker.disabled = !marking;
  if (sideCount) bindPracticeOptions(drawPicker, model.paths.map(path => [path.id, path.name]), practiceDrawingId);
  $("trace-guide").textContent = practice()
    ? (drawing?.id !== practiceMain ? drawing.name + ". Mark at least two points."
      : count < 2 ? "Mark the start and end of the vessel for a suggestion, or place six points in order."
      : count < 6 ? "Add " + (6 - count) + " more points or choose Suggest trace."
      : "Review the centerline. Drag to correct it, then choose Analyze to accept.")
    : pendingSelection ? "Submitting draft for validation…" : "Unconfirmed draft. Add at least six vessel points in order. Select or drag a point to correct it.";
  let vessel = 0, branch = 0;
  $("selected-seed").replaceChildren(new Option("None", ""), ...points.map(point => {
    const label = model?.labels.get(pointKey(point));
    const number = label ?? (point.role ? ++branch : ++vessel);
    return new Option((point.role ? "Branch point " : "Vessel point ") + number, pointKey(point));
  }));
  $("selected-seed").value = key;
  const lens = $("point-lens");
  const detail = lens.getContext("2d");
  detail.clearRect(0, 0, lens.width, lens.height);
  $("trace-detail").hidden = !fixedPractice() || !marking || !selected || !shownImage;
  if (!$("trace-detail").hidden) {
    $("detail-label").textContent = "Point " + (model.labels.get(key) || points.indexOf(selected) + 1);
    detail.drawImage(shownImage, selected.x_px - 60, selected.y_px - 27, 120, 54, 0, 0, 480, 216);
    detail.beginPath();
    detail.arc(240, 108, 8, 0, Math.PI * 2);
    detail.strokeStyle = "#142030";
    detail.lineWidth = 5;
    detail.stroke();
    detail.strokeStyle = "#64f4ef";
    detail.lineWidth = 2;
    detail.stroke();
  }
  const group = $("selected-group");
  $("selected-role-field").hidden = $("selected-group-field").hidden = practice() || !selected?.role;
  group.disabled = $("selected-role").disabled = !marking || !selected?.role;
  if (selected?.role && !practice()) {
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
    if (practice()) {
      const path = practicePaths(annotations.draft).paths.find(item => item.id === practiceDrawingId);
      if (!path || path.points.length >= 512) return;
      const branch = practiceDrawingId === practiceMain ? null : { role: practiceBranchRole, branch_group_id: practiceDrawingId };
      annotations.add(state.frame, position, branch);
      return;
    }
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
function chooseAcquisition(id) {
  const series = state.case?.series.find(item => item.series_id === id);
  if (!series || series.series_id === state.series?.series_id) return;
  rememberNavigation();
  retainNavigationData();
  invalidateOperations();
  const epoch = ++state.epoch;
  resetSeries(series);
  act(async () => {
    await refresh(epoch, true);
    if (epoch === state.epoch) visitNavigation();
  });
}
$("series").addEventListener("change", event => chooseAcquisition(event.target.value));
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
  closeWallEditor();
  const frame = state.frame;
  const tool = viewport.mode;
  invalidateOperations();
  editReturnFrame = frame;
  editReturnTool = tool;
  viewport.setMode('select');
  annotations.start(session.capture(), true);
  if (practice()) practiceDrawingId = practiceActiveId;
  syncAnnotations();
}
$("edit-selection").addEventListener("click", editSelection);
$("practice-add-branch").addEventListener("click", () => {
  if (!practiceMeasured() || editingWalls) return;
  editSelection();
  $("selected-seed").focus({ preventScroll: true });
});
$("practice-branch-mode").addEventListener("click", () => {
  if ($("practice-branch-mode").disabled) return;
  changeAnnotations(() => {
    practiceDrawingId = annotations.startPracticeBranch() ?? practiceDrawingId;
  });
});
$("practice-draw-path").addEventListener("change", event => {
  if (!practice() || !writable() || !annotations.draft) return;
  cancelAnnotationGesture();
  practiceDrawingId = event.target.value;
  syncAnnotations();
});
$("practice-remove-branch").addEventListener("click", () => changeAnnotations(() => {
  const route = practicePaths(annotations.draft).paths.find(path => path.id === practiceDrawingId);
  annotations.removePracticeBranch(practiceDrawingId);
  practiceDrawingId = route?.parent ?? practiceMain;
}));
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
for (const button of document.querySelectorAll("#trace-detail [data-offset]")) {
  button.addEventListener("click", () => {
    const point = annotations.selected;
    if (!point || !tracing() || !writable()) return;
    const [dx, dy] = button.dataset.offset.split(",").map(Number);
    const x_px = point.x_px + dx, y_px = point.y_px + dy;
    if (x_px >= 0 && y_px >= 0 && x_px < viewer.width && y_px < viewer.height)
      changeAnnotations(() => annotations.move({ x_px, y_px }));
  });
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
$("practice-suggest-trace").addEventListener("click", async () => {
  if ($("practice-suggest-trace").disabled || !practice() || !annotationAllowed()) return;
  const context = session.capture();
  const draft = annotations.draft;
  try {
    practiceTools ??= await import("./practice.mjs");
    if (!session.owns(context) || draft !== annotations.draft || !annotationAllowed()) return;
    const route = practicePaths(draft).paths.find(path => path.id === practiceDrawingId);
    if (!route) return;
    const { points, profile } = practiceTools.suggestPracticeTrace(shownImage, route.path, $("practice-polarity").value);
    const own = route.anchor ? points.slice(1) : points;
    changeAnnotations(() => {
      if (!annotations.replacePracticePoints(state.frame, route.id, own)) throw new Error("Trace marks changed");
      traceProposal = { points: annotations.draft.points, profile, branch: Boolean(route.anchor) };
    });
    drawFrame(shownImage);
    notices($("selection-notices"), [{ severity: "info", user_message: "Check the proposed path and walls, then Analyze." }]);
  } catch {
    if (!session.owns(context) || draft !== annotations.draft) return;
    notices($("selection-notices"), [{ severity: "info",
      user_message: "No reliable suggestion. Add a point on the uncertain section, check vessel contrast, or trace manually." }]);
  }
});
$("confirm-seeds").addEventListener("click", () => {
  if ($("confirm-seeds").disabled) return;
  cancelAnnotationGesture();
  return act(async () => {
    const context = session.capture();
    const body = annotations.payload();
    if (practice()) {
      practiceTools ??= await import("./practice.mjs");
      session.assert(context);
      const polarity = $("practice-polarity").value;
      const draft = annotations.draft;
      const routes = new Map();
      const { paths } = practicePaths(draft);
      for (const path of paths) {
        try {
          routes.set(path.id, measurePracticePath(path, polarity, {}, measuredPracticePaths.get(path.id)));
        } catch (error) {
          notices($("selection-notices"), [{ severity: "error", user_message: path.name + ". " + error.message }]);
          return;
        }
      }
      const recalculated = [...measuredPracticePaths.values()].some(path => routes.get(path.id)?.plan !== path.plan);
      const initial = measuredPracticePaths.size <= 1;
      const keepActive = routes.has(practiceActiveId) ? practiceActiveId : practiceMain;
      const comparison = initial ? undefined : practiceCompareId;
      annotations.commit({ owner: context, frame: body.frame_index, points: draft.points, branches: draft.branches });
      practiceDrawingId = keepActive;
      practicePolarity = polarity;
      traceProposal = null;
      setPracticePaths(routes, keepActive, comparison);
      if (recalculated) message("Trace updated. Changed paths were remeasured and their simulations cleared.");
      $("landing-notices").replaceChildren();
      $("simulation-notices").replaceChildren();
      state.hoveredArc = null;
      render();
      loadFrame();
      savePracticeWorkspace();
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
    rememberNavigation();
    state.view = button.dataset.view;
    state.hoveredArc = null;
    renderResults();
    loadFrame();
    visitNavigation();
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
  rememberNavigation();
  state.planOpen = !state.planOpen;
  presentationStage = state.planOpen ? 'planning' : null;
  state.view = "results";
  renderResults();
  renderLanding();
  renderWorkstation();
  if (state.planOpen) $("stent-card").scrollIntoView({ block: "nearest" });
  visitNavigation(!state.planOpen);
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
  imageHandles?.cancel();
  boundaryHandles?.cancel();
  change(state.practicePlan);
  updateLinked();
  const target = state.practicePlan.active.target;
  $("practice-target-width").value = Number.isFinite(target) ? target : "";
  renderLanding();
  schedulePlot();
  savePracticeWorkspace();
  if (!$("practice-inline-comparison").hidden) $("open-image-comparison").click();
}

$("practice-add-stent").addEventListener("click", () => changePracticeStent(plan => plan.addStent()));
$("practice-remove-stent").addEventListener("click", () => changePracticeStent(plan => plan.removeStent()));
$("practice-stent-select").addEventListener("change", event =>
  changePracticeStent(plan => plan.selectStent(Number(event.target.value))));
$("practice-target-width").addEventListener("input", event => {
  if (!practicePlanning() || !writable()) return;
  state.practicePlan.setTarget(event.target.value === "" ? null : event.target.valueAsNumber);
  renderLanding();
  updateLinked();
  schedulePlot();
});
$("practice-target-width").addEventListener("change", savePracticeWorkspace);
$("practice-polarity").addEventListener("change", savePracticeWorkspace);
$("practice-use-width").addEventListener("click", () => {
  if (!practicePlanning() || !writable()) return;
  const suggestion = state.practicePlan.suggestTarget();
  if (!suggestion) return;
  state.practicePlan.setTarget(suggestion.target);
  $("practice-target-width").value = suggestion.target;
  renderLanding();
  updateLinked();
  schedulePlot();
  savePracticeWorkspace();
});
for (const id of ["practice-contours", "practice-markers"]) {
  $(id).addEventListener("change", () => drawFrame(shownImage));
}
$("practice-show-widening").addEventListener("change", () => {
  drawFrame(shownImage);
  savePracticeWorkspace();
});
let comparisonSelection = null;
$("open-image-comparison").addEventListener("click", async () => {
  const simulation = state.practicePlan?.selected;
  if (!practiceMeasured() || !simulation || !shownImage || editingWalls || state.shownFrame !== state.frame) return;
  rememberNavigation();
  const route = activePracticePath();
  const profile = route.profile;
  const key = `${state.epoch}/${state.frame}/${route.id}/${simulation.id}`;
  const available = route.plan.simulations.filter(item => !item.unavailable);
  if (comparisonSelection?.key !== key) comparisonSelection = { key, a: '', b: String(simulation.id) };
  for (const side of ['a', 'b']) {
    const picker = $('comparison-plan-' + side);
    picker.replaceChildren(new Option('Measured baseline', ''), ...available.map(item =>
      new Option('Simulated · Plan ' + item.id, String(item.id))));
    if (!available.some(item => String(item.id) === comparisonSelection[side])) comparisonSelection[side] = '';
    picker.value = comparisonSelection[side];
    picker.onchange = () => {
      comparisonSelection[side] = picker.value;
      $('open-image-comparison').click();
    };
  }
  const planA = available.find(item => String(item.id) === comparisonSelection.a);
  const planB = available.find(item => String(item.id) === comparisonSelection.b);
  const widthsA = planA?.widths ?? profile.widths, widthsB = planB?.widths ?? profile.widths;
  const planLabel = (name, plan) => name + (plan ? ' · Simulated ' + plan.id : ' · Measured');
  $('comparison-plan-a-title').textContent = planLabel('Plan A', planA);
  $('comparison-plan-b-title').textContent = planLabel('Plan B', planB);
  const widthKeys = document.querySelectorAll('.comparison-width-key span');
  widthKeys[0].textContent = planLabel('Plan A', planA);
  widthKeys[1].textContent = planLabel('Plan B', planB);
  const dialog = $("image-comparison");
  const plot = $("comparison-chart");
  const pane = $("practice-inline-comparison");
  const inline = fixedPractice();
  const image = shownImage;
  const sequence = ++comparisonSequence;
  const current = () => !disposed && sequence === comparisonSequence && (inline ? !pane.hidden : dialog.open);
  let focusIndex = null;
  const drawComparison = () => {
    const location = profile.centerline[focusIndex];
    for (const id of ["comparison-measured", "comparison-simulated"]) {
      const canvas = $(id);
      canvas.style.transformOrigin = location
        ? `${100 * location[0] / image.naturalWidth}% ${100 * location[1] / image.naturalHeight}%` : "center";
      canvas.style.transform = "scale(" + $("comparison-zoom").value + ")";
    }
    const measured = drawReference($("comparison-measured"), image);
    const simulated = drawReference($("comparison-simulated"), image);
    for (const [context, plan] of [[measured, planA], [simulated, planB]]) {
      if (plan) paintPracticeWidening(context, profile, plan);
      for (const { interval } of plan?.spans ?? []) paintPracticeInterval(context, profile, interval, true);
    }
    for (const context of [measured, simulated]) {
      paintPracticeTrace(context, profile);
      if (comparedPracticePath()) paintPracticeTrace(context, comparedPracticePath().profile, "#d36a28", "#a34210");
      const center = profile.centerline[focusIndex];
      if (!center) continue;
      context.beginPath();
      context.arc(...center, 5, 0, 2 * Math.PI);
      context.strokeStyle = "#ffcc66";
      context.lineWidth = 2;
      context.stroke();
    }
  };
  $("comparison-zoom").onchange = drawComparison;
  const inPlan = index => [...(planA?.spans ?? []), ...(planB?.spans ?? [])].some(({ interval }) =>
    profile.distance[index] >= interval.start && profile.distance[index] <= interval.end);
  const showPoint = index => {
    if (!current() || !Number.isInteger(index) || !Number.isFinite(profile.distance[index])) return;
    focusIndex = index;
    const before = widthsA[index], after = widthsB[index];
    const summary = $("comparison-summary");
    if (Number.isFinite(before) && Number.isFinite(after)) {
      summary.replaceChildren(...[
        [planLabel('Plan A', planA), measure(before, "px") + " px"],
        [planLabel('Plan B', planB), measure(after, "px") + " px"],
        ["B − A width", measure(after - before, "px") + " px"],
        ["Along the trace", `${measure(profile.distance[index], "px")} px`],
      ].map(([label, value]) => {
        const metric = document.createElement("div");
        const caption = document.createElement("span");
        const reading = document.createElement("strong");
        caption.textContent = label;
        reading.textContent = value;
        metric.append(caption, reading);
        return metric;
      }));
    } else summary.textContent = "Choose a position on a width chart.";
    drawComparison();
    if (Number.isFinite(profile.distance[index])) {
      const x = profile.distance[index];
      const cursor = { type: "line", xref: "x", yref: "paper", x0: x, x1: x, y0: 0, y1: 1, line: { color: "#f1cb76", width: 1 } };
      for (const chart of [plot, $("comparison-gain-chart")]) {
        if (chart.layout) void window.Plotly.relayout(chart, { shapes: [cursor] }).catch(() => {});
      }
    }
  };
  let widestChange = null;
  for (let i = 0; i < profile.widths.length; i++) {
    if (inPlan(i) && profile.widths[i] !== null && (widestChange === null
      || simulation.widths[i] - profile.widths[i] > simulation.widths[widestChange] - profile.widths[widestChange])) {
      widestChange = i;
    }
  }
  const summary = simulation.spans.map(span => span.interval.start.toFixed(1) + "–" + span.interval.end.toFixed(1)
    + " px → " + span.target.toFixed(1) + " px");
  const focused = simulation.spans.findIndex(span => span.id === route.plan.active.id);
  $("comparison-settings").textContent = "Same study · Frame " + (state.frame + 1) + " · Simulated comparison";
  $("comparison-settings").title = summary.join(" / ");
  $("comparison-zoom").value = "1";
  if (inline) {
    playback.pause();
    document.body.setAttribute('data-comparing', '');
    $('viewer-pane').append(document.querySelector('.comparison-images'));
    $("comparison-title").textContent = measuredPracticePaths.size > 1 ? route.short + " stent comparison" : "Stent comparison";
    pane.hidden = false;
    renderDemoSteps();
    visitNavigation();
  } else if (!dialog.open) dialog.showModal();
  showPoint(widestChange);
  const comparedWidths = widthsB.map((width, index) => inPlan(index) ? width : null);
  const widthGain = comparedWidths.map((width, index) => Number.isFinite(width) && Number.isFinite(widthsA[index])
    ? width - widthsA[index] : null);
  const curve = (name, y, color, dash) => ({
    name, x: profile.distance, y, type: "scatter", mode: "lines", line: { color, dash, width: 2 },
    hovertemplate: "%{x:.1f} px along trace · %{y:.1f} px wide<extra>%{fullData.name}</extra>",
  });
  try {
    const plotly = await loadPlotly();
    if (!current()) return;
    const gainPlot = $("comparison-gain-chart");
    const layout = (element, axis, legend) => ({
      height: element.clientHeight, margin: { l: inline ? 40 : 38, r: 14, t: inline ? 4 : legend ? 35 : 8, b: inline ? 27 : 35 },
      paper_bgcolor: "#0f131c", plot_bgcolor: "#0f131c", font: { color: "#cbd7ee", size: 11 },
      xaxis: { title: { text: "Distance (px)", standoff: inline ? 2 : undefined }, fixedrange: true, gridcolor: "#293345",
        range: [profile.distance[0], profile.distance.at(-1)] },
      yaxis: { title: inline ? undefined : { text: axis }, nticks: inline ? 4 : undefined,
        fixedrange: true, gridcolor: "#293345" },
      showlegend: legend && !inline, legend: { orientation: "h", x: 0, y: 1, yanchor: "bottom", font: { size: 10 } },
      hovermode: "closest",
    });
    const options = { displayModeBar: false, responsive: true, displaylogo: false };
    await Promise.all([
      plotly.react(plot, [
        curve(planLabel('Plan A', planA), widthsA, "#83b0ff", planA ? "dashdot" : "solid"),
        curve(planLabel('Plan B', planB), widthsB, "#5ad7b0", planB ? "dash" : "solid"),
      ], layout(plot, "Width (px)", true), options),
      plotly.react(gainPlot, [curve("Width gain", widthGain, "#5ad7b0", "solid")], layout(gainPlot, "Gain (px)", false), options),
    ]);
    if (!current()) return;
    let pinned = widestChange;
    for (const chart of [plot, gainPlot]) {
      chart.removeAllListeners("plotly_click");
      chart.removeAllListeners("plotly_hover");
      chart.removeAllListeners("plotly_unhover");
      chart.on("plotly_click", event => {
        const index = event.points?.[0]?.pointIndex;
        if (Number.isInteger(index)) { pinned = index; showPoint(index); }
      });
      chart.on("plotly_hover", event => {
        const index = event.points?.[0]?.pointIndex;
        if (index !== focusIndex) showPoint(index);
      });
      chart.on("plotly_unhover", () => { if (focusIndex !== pinned) showPoint(pinned); });
    }
    showPoint(focusIndex);
  } catch {
    if (current()) $("comparison-summary").textContent += " · Width chart unavailable";
  }
});
const compareResize = new ResizeObserver(entries => {
  for (const { target } of entries) {
    if (!target.layout || !target.clientHeight || !target.clientWidth) continue;
    void window.Plotly.relayout(target, { width: target.clientWidth, height: target.clientHeight }).catch(() => {});
  }
});
for (const id of ["comparison-chart", "comparison-gain-chart"]) compareResize.observe($(id));
viewerEvents.signal.addEventListener("abort", () => compareResize.disconnect(), {once: true});

function clearComparison() {
  document.body.removeAttribute('data-comparing');
  $('comparison-content').insertBefore(document.querySelector('.comparison-images'), $('comparison-summary'));
  for (const side of ['a', 'b']) $('comparison-plan-' + side).onchange = null;
  $("comparison-zoom").onchange = null;
  $("comparison-settings").textContent = $("comparison-settings").title = "";
  if (disposed) return;
  comparisonSequence++;
  window.Plotly?.purge($("comparison-chart"));
  window.Plotly?.purge($("comparison-gain-chart"));
  drawReference($("comparison-measured"), null);
  drawReference($("comparison-simulated"), null);
  $("comparison-summary").textContent = "";
}

function closeInlineComparison() {
  const pane = $("practice-inline-comparison");
  if (pane.hidden) return;
  pane.hidden = true;
  clearComparison();
  renderDemoSteps();
  viewportLayout.refresh();
  schedulePlot();
}

$("image-comparison").addEventListener("close", () => {
  if (!$("image-comparison").open) clearComparison();
});
$("back-from-comparison").addEventListener("click", event => {
  if ($("practice-inline-comparison").hidden) return;
  event.preventDefault();
  closeInlineComparison();
  visitNavigation(true);
});
$("simulate").addEventListener("click", () => {
  if (practice()) {
    if (!practicePlanning() || !writable() || editingWalls) return;
    const issue = state.practicePlan.simulate();
    if (!issue) savePracticeWorkspace();
    updateLinked();
    notices($("simulation-notices"), issue ? [{ severity: "error", user_message: issue }] : []);
    renderLanding();
    renderDemoSteps();
    if (!$("practice-inline-comparison").hidden) $("open-image-comparison").click();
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
    if (!practiceMeasured() || editingWalls) return;
    state.practicePlan.select(event.target.value);
    $("practice-target-width").value = state.practicePlan.active.target ?? "";
    updateLinked();
    savePracticeWorkspace();
    renderLanding();
    renderDemoSteps();
    if (!$("practice-inline-comparison").hidden) {
      if (state.practicePlan?.selected) $("open-image-comparison").click();
      else closeInlineComparison();
    }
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
      ["Image", practiceImage("Bundled synthetic cine · reference image 1")],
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

function researchReport(compare = false) {
  const route = activePracticePath();
  const { profile, plan } = route;
  const selected = plan.selected;
  const renderImage = (simulation, comparisonImage = false) => {
    const canvas = document.createElement("canvas");
    const context = drawReference(canvas, shownImage);
    if (simulation) paintPracticeWidening(context, profile, simulation);
    paintPracticeTrace(context, profile);
    const spans = comparisonImage ? simulation?.spans : selected?.spans;
    for (const { interval } of spans ?? []) paintPracticeInterval(context, profile, interval, Boolean(simulation));
    return canvas.toDataURL("image/png");
  };
  const pathData = path => ({
    id: path.id, parent: path.parent, anchorLabel: path.anchorLabel, measurementId: path.measurementId,
    trace: path.path, wallEdits: path.wallEdits, distance: path.profile.distance, measuredWidths: path.profile.widths,
    projected_geometry: practiceTools.practiceProjection(path.profile, practiceCalibration),
    edgeCoverage: path.profile.coverage, tracked: path.profile.tracked, pooled: path.profile.assisted,
    maximumWidthChangeAtOnePixelShift: path.profile.sensitivity,
    simulations: path.plan.simulations, selectedSimulation: path.plan.selected?.id ?? null,
  });
  return {
    ...pathData(route), version: measurementVersion, purpose: "Research only · geometric illustration",
    source: practiceImage("Synthetic practice study"), units: "px",
    caseId: state.case.case_id, acquisition: state.case.case_id === importedCaseId
      ? practiceImport.reportId : state.series.series_id, frame: state.frame + 1,
    frameCount: state.series.n_frames, activePath: route.id, vessel: route.name,
    calibration: practiceCalibration, acquisitionReview, polarity: practicePolarity,
    frameSize: profile.size, display: { brightness: viewport.display.brightness, contrast: viewport.display.contrast },
    simulation: selected, measuredImage: renderImage(null), simulatedImage: selected ? renderImage(selected) : null,
    comparison: compare ? { views: ['a', 'b'].map(side => {
      const simulation = plan.simulations.find(item => !item.unavailable && String(item.id) === comparisonSelection?.[side]);
      return { label: 'Plan ' + side.toUpperCase() + (simulation ? ' · Simulated ' + simulation.id : ' · Measured'),
        simulation: simulation ?? null, image: renderImage(simulation, true) };
    }) } : undefined,
    paths: [...measuredPracticePaths.values()].map(pathData),
    limitations: [
      "Image-plane widths only. Widening is hypothetical. No clinical benefit or physiology is predicted.",
      "Review contrast, motion, vessel overlap and foreshortening. Missing samples are unavailable.",
      "Sensitivity uses four one-pixel trace translations before wall edits. This is not a confidence interval.",
      ...(profile.tracked.some(Boolean) ? ["Tracked edges need review."] : []),
      ...(profile.coverage < 1 ? ["Missing vessel edges. Gaps are excluded from measurements."] : []),
      ...(!practiceCalibration ? ["Physical calibration unavailable."] : []),
    ],
  };
}

function printView(report) {
  const doc = document.implementation.createHTMLDocument("CathLab research report");
  function add(parent, tag, value) {
    const element = doc.createElement(tag);
    if (value !== undefined) element.textContent = value;
    parent.append(element);
    return element;
  }
  add(doc.head, "meta").setAttribute("charset", "utf-8");
  add(doc.head, "style", `
    body{font:15px/1.45 system-ui;color:#152b42;margin:3% auto;max-width:940px;padding:20px}
    h1{border-bottom:3px solid #186d87;padding-bottom:12px}h2{font-size:17px}
    section{display:flex;gap:12px}figure{margin:0;flex:1}img{max-width:100%;max-height:330px}
    table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:5px;border-bottom:1px solid #bdcbd5}
    p{overflow-wrap:anywhere}strong{color:#9a4e00}tr,figure{break-inside:avoid}
    @media print{body{font-size:11px;margin:0;padding:0}img{max-height:240px}}`);
  const body = doc.body;
  add(body, "h1", "CathLab · Vessel geometry");
  add(body, "strong", report.purpose);
  add(body, "p", `Study ${report.caseId} · Acquisition ${report.acquisition} · Frame ${report.frame} of ${report.frameCount} · ${report.vessel}`);
  const figures = add(body, "section");
  const displayedImages = report.comparison ? report.comparison.views.map(view => [view.label, view.image])
    : [["Measured contours", report.measuredImage], ["Simulated widening", report.simulatedImage]];
  for (const [label, image] of displayedImages) {
    if (!image) continue;
    const figure = add(figures, "figure");
    add(figure, "figcaption", label);
    const bitmap = add(figure, "img");
    bitmap.alt = label;
    bitmap.src = image;
  }
  const calibration = report.calibration;
  add(body, "p", calibration ? `Projected spacing · ${calibration.method} · ${calibration.row_mm} × ${calibration.column_mm} mm/px` : "Calibration unavailable · pixels only");
  const minimum = Math.min(...report.measuredWidths.filter((w,i) => Number.isFinite(w) && !report.tracked[i]));
  add(body, "p", `Edge coverage ${(report.edgeCoverage * 100).toFixed(1)}% · Minimum measured width ${Number.isFinite(minimum) ? minimum.toFixed(2) + " px" : "unavailable"}`);
  const shifts = report.maximumWidthChangeAtOnePixelShift.filter(Number.isFinite);
  const uncertainty = shifts.length ? Math.max(...shifts).toFixed(2) + " px across " + shifts.length + " positions" : "Unavailable";
  add(body, "p", "Largest change with a 1 px shift · " + uncertainty + " · Wall edits " + report.wallEdits.length);
  const review = report.acquisitionReview;
  if (review) {
    const rate = Number.isFinite(review.fps) ? review.fps.toFixed(2) + " fps" : "Timing unverified";
    add(body, "p", [rate, review.intent || "Pixel origin unverified", review.angles ? "Angles recorded" : "Angles unverified"].join(" · "));
  }
  const displayedPlans = report.comparison ? report.comparison.views.filter(view => view.simulation)
    : report.simulation ? [{label: 'Simulation ' + report.simulation.id, simulation: report.simulation}] : [];
  for (const { label, simulation } of displayedPlans) {
    add(body, "h2", label + " · all values in pixels");
    const table = add(body, "table");
    const header = add(table, "tr");
    for (const name of ["Span", "Start", "End", "Target", "Min measured", "Min simulated"]) add(header, "th", name);
    for (const {id, interval, target} of simulation.spans) {
      const row = add(table, "tr");
      const localMin = values => Math.min(...values.filter((value,i) => Number.isFinite(value)
        && report.distance[i] >= interval.start && report.distance[i] <= interval.end));
      add(row, "td", id);
      for (const value of [interval.start, interval.end, target, localMin(report.measuredWidths), localMin(simulation.widths)])
        add(row, "td", Number.isFinite(value) ? value.toFixed(2) : "Unavailable");
    }
  }
  if (!displayedPlans.length) add(body, "p", "Measured geometry only");
  add(body, "h2", "Limitations");
  for (const warning of report.limitations) add(body, "div", warning);
  add(body, "p", `${report.version} · ${report.polarity} vessel · Measurement ${report.measurementId}`);
  return "<!doctype html>" + doc.documentElement.outerHTML;
}

function exportGeometry(printable, compare = false) {
  if (!practiceMeasured() || state.shownFrame !== state.frame || !shownImage || editingWalls
      || annotations.accepted?.frame !== state.frame || state.practiceLoading) {
    message("Finish editing and return to the measured frame before exporting.", true);
    return;
  }
  const report = researchReport(compare);
  if (printable) downloadReport(new Blob([printView(report)], { type: "text/html;charset=utf-8" }), "cathlab-report.html");
  else downloadReport(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }), "practice-widths.json");
}

$("print-research").addEventListener("click", () => exportGeometry(true));
$("comparison-report").addEventListener("click", () => exportGeometry(true, true));
$("report").addEventListener("click", () => act(async () => {
  if (practice()) return exportGeometry(false);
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
    const params = new URL(location.href).searchParams;
    const requested = params.get("case");
    const requestedSeries = params.get("series");
    const requestedFrame = /^[1-9][0-9]{0,2}$/.test(params.get("frame") || "") ? Number(params.get("frame")) - 1 : undefined;
    const reviewOnly = params.get("view") === "review";
    const chooseCase = state.config.practice_archive && requested && !reviewOnly
      && (requested === practiceCase.case_id || !requestedSeries);
    if (!await authentication.start(state.config)) return;
    if (disposed || !authentication.ready) return;
    if (authentication.enabled) {
      document.body.dataset.authenticated = "true";
      $("view-options").open = false;
      if (state.config.practice_archive) {
        const { createPracticeWorkspaceArchive } = await import("./practice-workspace.mjs");
        if (disposed) return;
        const archiveRequest = createApiClient(createSession({ epoch:0 }), authenticationRequired, fetch, authentication);
        practiceArchive = createPracticeWorkspaceArchive(archiveRequest, (record, text) => {
          if (record === practiceWorkspace) practiceSaveStatus(text, Boolean(record.error && record.error.status !== 409));
        });
      }
      document.body.toggleAttribute("data-practice-enabled", Boolean(state.config.practice_enabled));
      if (state.config.practice_enabled) $("practice-inline-comparison").append($("comparison-content"));
      $("cases-practice-card").hidden = !state.config.practice_enabled;
      patients.start(Boolean(state.config.practice_archive));
      $("case-management-actions").hidden = $("case-archive-filter").hidden = !state.config.practice_archive;
      $("case-menu-label").textContent = "Study options";
      if (state.config.read_only) {
        document.body.dataset.compactReview = "true";
        $("review-details-acquisition").append($("acquisition-panel"), $("case-menu"), $("open-studies"));
        $("review-details-notes").append($("capability-notice"), $("precheck-advisory"), $("landmark-key"), $("jobs"));
      }
      showEntry(chooseCase ? "cases" : requested ? "" : "dashboard", false);
      renderDashboard();
    }
    const bootContext = session.capture();
    $('capability-notice').textContent = state.config.capability_notice || '';
    $('capability-notice').hidden = !state.config.capability_notice;
    $("workspace-mode").textContent = state.config.practice_archive ? "Research workspace"
      : state.config.synthetic_upstream ? "Synthetic review" : "Synthetic demo";
    $("workspace-mode").hidden = !state.config.synthetic_mock && !state.config.synthetic_upstream;
    const registry = authentication.enabled ? await request("/reason-codes")
      : (await Promise.all([request("/me"), request("/reason-codes")]))[1];
    session.assert(bootContext);
    state.registry = registry.codes;
    const testView = state.config.synthetic_mock && new URLSearchParams(location.search).get("test") === "1";
    $("test-tools").hidden = !testView;
    $("developer").hidden = !testView;
    $("include-archived").disabled = false;
    $("create-case").hidden = Boolean(state.config.read_only);
    if (authentication.enabled && (!requested || chooseCase)) {
      void checkHealth();
      await caseList();
      if (chooseCase) {
        const selected = requested === practiceCase.case_id
          ? visibleCases.find(item => item.series.some(trainingAcquisition))
          : entryStudy(requested);
        if (selected) selectEntryCase(selected.case_id, true);
        visitNavigation();
      }
      return;
    }
    await checkHealth();
    const cases = await caseList();
    if (authentication.enabled && document.body.dataset.entry) return;
    const startInPractice = state.config.synthetic_mock && !requested
      && (!testView || location.pathname === "/practice");
    const initial = startInPractice ? practiceCase.case_id : requested || cases[0]?.case_id;
    if (initial) await openCase(initial, requestedSeries || undefined, requestedFrame, null, false, reviewOnly);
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
  if (document.hidden) { playback.pause(); previewPlayback.pause(); }
  if (!authentication.enabled || !authentication.ready || disposed) return;
  surfaceSuspended = document.hidden;
  document.documentElement.dataset.session = 'pending';
  $('auth-status').textContent = 'Verifying session…';
  $('auth-gate').hidden = false;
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

// A file picker or screenshot tool can blur a visible window. Revalidate on
// focus without hiding it. Actual hidden-tab and BFCache transitions stay gated.
window.addEventListener('focus', async () => {
  if (!authentication.enabled || !authentication.ready || disposed || document.hidden) return;
  surfaceSuspended = false;
  await authentication.verify();
});
