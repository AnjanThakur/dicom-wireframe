# Phase 6 workstation UI/UX acceptance

## Scope and prerequisite

Phase 5 was provisionally accepted. Before Phase 6 source changes, the complete suite ran cleanly: 115 browser tests in 10.4 minutes, 38 Node tests and 13 Python tests, **166 total**. The intended Phase 5 source, tests and evidence were checkpointed locally in `eb378de`. Original ZIP/PDF files, dependencies, caches, Phase 6 work and unrelated files were excluded. Nothing was pushed.

The redesign prioritizes correctness, ease of use, operational efficiency, reliability, accessibility and maintainability. It retains vanilla JavaScript, Canvas, Plotly, the existing API/session/polling architecture and backend-owned clinical meaning. [Design rationale and sources](UI_UX_DESIGN.md)

## Delivered interaction changes

| Previous interaction/problem | Current behavior and purpose |
|---|---|
| Large header and separate case card consumed the first screen | Compact header, current case/acquisition/version identity, authoritative derived status and upload. The original server status string remains unchanged. |
| No persistent orientation | Six presentation stages expose current, available, completed and unavailable tasks, with explanations. Navigation does not submit jobs or invent backend states. |
| Acquisition choice required remembering IDs in a selector | Selected thumbnail cards, the native keyboard-accessible selector, supplied metadata and a visible verbatim quality summary. No locally inferred quality badge. |
| Tracing controls appeared below a tall image | Adjacent draft panel keeps Confirm, Undo, Redo, Clear, Cancel and selected-point/branch fields near the image. |
| Editing from Inspect/Pan required another tool-selection click | Explicit Edit trace activates Select, preserving zoom/display settings. Cancel restores the previous tool. Pan/Zoom continue to add no seeds. |
| Graph choice required opening More results | Diameter, physiology and TIC buttons remain exposed. Switching an available graph takes one click. Interpretation fields remain visible when applicable. |
| One profile at a time | Optional companion diameter chart shares inspected position and interval parameters; enabled by default at wide desktop sizes. Constrained layouts retain graph buttons. |
| Finding a measured TIC sample required searching the selector or exact vessel position | Previous/next sample controls navigate only supplied samples; the selector, kind, quality, fraction and optional timings remain available. |
| Long geometric decimal strings distracted from useful measurements | Owner-approved mm 2 / pixel 1 decimal presentation; selectable full precision. Internal values, requests and report bytes retain full precision. |
| Planning needed excessive vertical scrolling | Grouped P/D sliders, selected span, reset, evaluation state, server notices, diameter and simulation comparison. Proposed regions are orange/solid; simulated regions purple/dashed and persistently labeled. |
| Low-contrast or crowded annotations | Dark outlines, stronger label halos and offset landmark labels preserve the supplied point positions. Selected seeds have a ring; inspection has a diamond; interval endpoints have P/D squares. |
| Case dropdown could remain over the work area | Outside click closes it. Escape closes it and returns keyboard focus to Cases. |

These are interaction-count and layout improvements, not measured doctor time savings. No clinical usability study was performed.

Matching 1366×768 captures measured page heights of 1307→789 px for tracing, 1389→838 px for branch editing, 1242→918 px for landing and 1309→1046 px for simulation comparison. These include the complete page, not an arbitrary crop. Expanded audit and long warnings deliberately add vertical space. The source-coordinate tests retained their assertions; the final synthetic annotation probes measured maximum delivered-pointer difference 1.907×10⁻⁵ CSS px per axis and submitted-source error 1.753×10⁻⁵ px per axis, with raster centroid distances 0.3893 and 0.5457 device pixels at DPR 1 and 2 respectively. Those observations do not establish physical-device accuracy.

## Layout and state architecture

The workstation uses a compact shell, acquisition rail, central image and adjacent task/results column. On constrained widths the rail becomes a horizontal gallery and panels stack. At wide desktop sizes physiology and diameter can be visible together. Technical image details, precision settings and the audit ledger use progressive disclosure. Clinical/job reasons, validation messages, no_call, infrastructure notices and backend remediation remain outside those technical disclosures.

The existing viewer, source transform, frame cache, annotation model, linked-selection store, interval state and simulation records remain authoritative. Expanded viewing moves the same viewer pane into its existing dialog. No second viewer or clinical state machine was introduced.

`acquisition-gallery.mjs` renders at most eight cards per page, observes visible cards lazily and permits two preview reads in flight. It uses an associated extraction's supplied reference frame where verified; otherwise it explicitly labels frame 0. It does not fetch all cine frames or infer cardiac phase. Context checks discard stale responses and object URLs are revoked on rebuild/navigation/disposal. Gallery navigation delegates to the existing series-change path.

Owned thumbnail 401/403 responses use the existing authentication/access recovery. Clearing a case also clears retained gallery and companion DOM state, including a gallery rebuilt by terminal-poller cleanup. Two explicit access-loss replays verify that protected views, identity and thumbnail cards are cleared, without job submissions. Stale preview responses from another context remain ineligible for recovery or painting.

`companion-chart.mjs` presents supplied diameter samples with gaps retained. It receives the current owned extraction and existing shared position/interval data. One listener set delegates hover/click to the existing selection handler. Shape updates preserve traces during inspection and interval changes. Ownership checks withhold obsolete asynchronous plots. Case/version/draft invalidation clears the companion view.

`workstation.mjs` contains display formatting and presentation-stage helpers; `workstation.css` scopes the design to Cine. The main orchestrator connects these small presentation boundaries to existing validated capabilities. It does not change API requests, calculations or polling rules.

## Precision, graphs and preservation

The owner explicitly approved two decimal places for millimetres and one for image pixels, with a full-precision option. Formatting affects readouts, geometric hover and parameter captions. Range values, untouched endpoints, pending evaluations, submitted diameter/interval parameters and backend artifacts remain exact. Unavailable values remain distinct from zero. API-owned messages and quality summaries are not reformatted.

The main chart retains declared margins and an explicit arc-length range. Planning uses a compact 184 px plot; other main views use 228 px. Handles use the actual chart box and the same declared margins, so resizing and reflow preserve alignment. The companion diameter plot has its own declared layout but consumes the shared selected position and interval. TIC coordinates remain seconds. No numerical physiology vertical-axis ticks, hover readouts, pressure units, distal indices, fused scores, treatment recommendation or actual Post-stent screen was added.

The existing 300 ms release debounce, latest-response ownership, nullable evaluation handling, fixed simulation parameter identity, persistent Simulated label and conservative multi-acquisition gating remain. Draft editing suppresses old interpretation and overlays while preserving accepted server truth until a new selection is accepted.

## Execution evidence

| Check | Actual result |
|---|---|
| Clean pre-change suite | 166 passed: 115 browser, 38 Node, 13 Python. |
| Node suite after redesign | 41 passed, including three new presentation/capability tests. |
| Python regressions | 13 passed. Existing FastAPI/Starlette deprecation notices remain. |
| Focused workstation and linked-selection run | 13 passed before final refinements: desktop/constrained layouts, compact/full precision, supplied TIC stepping, shared profiles, bounded/stale thumbnails and keyboard/draft behavior. |
| Complete browser run before preview access addition | 124 passed cleanly in 6.0 minutes using two independent test-file workers (serial within each file). |
| Thumbnail access and ownership replay | Three passed, including two new 401/403 recovery cases. |
| Final complete browser run | 126 passed cleanly in 6.0 minutes using two test-file workers; no failures. |
| Static and HTTP checks | `validate_static()` and official `smoke()` returned no errors. All 22 allowlisted assets (19 JavaScript, three CSS) returned HTTP 200. `/contract.yaml` matched frozen bytes. |
| Resource integrity | Package diff against `eb378de` empty. Original ZIP and PDF hashes match the preserved baseline. |

The full browser suite retains the previous control, coordinate, playback, annotation/history, all-17-scenario, no_call, hard-stop, recovery, stale-response, cancellation, debounce, exact parameter, simulation validation and export-byte checks. New checks cover 1280×720, 1366×768, 1920×1080 and 760×900, no horizontal document overflow, cine control visibility on desktop, interval alignment after resize, dual-profile synchronization, thumbnail ownership, keyboard focus/escape, core text contrast and minimum control targets.

**180 distinct tests passed: 126 browser, 41 Node and 13 Python**, including all 166 previous tests and fourteen new checks (eleven browser, three helpers). Focused reruns repeat existing cases and are not counted again.

Initial verification found a landmark halo crossing a neighboring landmark and draft interpretation escaping its old disclosure parent. Both were corrected in source, without weakening pixel/behavior assertions. A long interactive-browser timeout coincided with one incomplete initialization test; its focused replay passed. The focus probe was corrected to use actual Tab navigation, because programmatic focus after pointer input does not require `:focus-visible`. The legacy full-value inspection regression now explicitly selects Full precision and keeps its exact-value assertions. The simulation caption expectation changed from `3.5` to approved `3.50`; exact parameter and curve assertions remain intact.

The viewport cases also restore their original size after the resize probe before capturing images. A focused rerun verifies those exact-size captures; it changes no application source and adds no distinct test count.

Commands from the repository root:

```powershell
npm run test:browser
npm run test:browser -- --workers=2
node --test apps/cathlab_demo/tests/*.test.mjs
.\.venv\Scripts\python.exe -m unittest discover -s apps/cathlab_demo/tests -p 'test_cine_*.py'
npx playwright test apps/cathlab_demo/tests/browser/workstation.spec.cjs apps/cathlab_demo/tests/browser/linked-selection.spec.cjs
git diff --check
git diff --exit-code eb378de -- apps/cathlab_demo/cine_package
Get-FileHash docs/ui_intern_package.zip,docs/wireframe.pdf -Algorithm SHA256
```

## Screenshot comparison and workflow review

Matching synthetic inputs drive both versions. The checked-in capture script serves Phase 5 checkpoint assets to the before browser without altering the workspace, original handoff or mock. After captures use the shipped current page. Both sets include actual trace/branch clicks, supplied extraction, analysis, landing, simulation and audit interactions. Separate replay contexts cover no_call, hard stop and degraded data.

| Workflow | Before | After |
|---|---|---|
| Case/acquisition | [Before](screenshots/phase-6-before/case-acquisition.png) | [After](screenshots/phase-6-after/case-acquisition.png) |
| Cine viewer | [Before](screenshots/phase-6-before/cine.png) | [After](screenshots/phase-6-after/cine.png) |
| Vessel tracing | [Before](screenshots/phase-6-before/tracing.png) | [After](screenshots/phase-6-after/tracing.png) |
| Branch editing | [Before](screenshots/phase-6-before/branch-editing.png) | [After](screenshots/phase-6-after/branch-editing.png) |
| Diameter | [Before](screenshots/phase-6-before/extraction-diameter.png) | [After](screenshots/phase-6-after/extraction-diameter.png) |
| TIC | [Before](screenshots/phase-6-before/extraction-tic.png) | [After](screenshots/phase-6-after/extraction-tic.png) |
| Physiology | [Before](screenshots/phase-6-before/physiology.png) | [After](screenshots/phase-6-after/physiology.png) |
| Linked inspection | [Before](screenshots/phase-6-before/linked-inspection.png) | [After](screenshots/phase-6-after/linked-inspection.png) |
| Landing editing | [Before](screenshots/phase-6-before/landing.png) | [After](screenshots/phase-6-after/landing.png) |
| Simulation comparison | [Before](screenshots/phase-6-before/simulation.png) | [After](screenshots/phase-6-after/simulation.png) |
| Provenance/report | [Before](screenshots/phase-6-before/provenance-report.png) | [After](screenshots/phase-6-after/provenance-report.png) |
| Neutral no_call | [Before](screenshots/phase-6-before/no-call.png) | [After](screenshots/phase-6-after/no-call.png) |
| Hard stop | [Before](screenshots/phase-6-before/hard-stop.png) | [After](screenshots/phase-6-after/hard-stop.png) |
| Missing/degraded | [Before](screenshots/phase-6-before/missing-degraded.png) | [After](screenshots/phase-6-after/missing-degraded.png) |
| Missing TIC | [Before](screenshots/phase-6-before/missing-data.png) | [After](screenshots/phase-6-after/missing-data.png) |

[1280×720 planning](screenshots/phase-6-after/desktop-1280-720.png) · [1366×768 planning](screenshots/phase-6-after/desktop-1366-768.png) · [1920×1080 planning](screenshots/phase-6-after/desktop-1920-1080.png) · [760×900 adaptation](screenshots/phase-6-after/desktop-760-900.png) · [Simultaneous linked profiles](screenshots/phase-6-after/dual-linked-profiles.png)

The current application and source references were inspected in the interactive browser. That browser later timed out during the extraction/TIC walkthrough; a completed interactive end-to-end review is not claimed. Deterministic acceptance tests and the capture workflows perform the broader synthetic workflows. They do not replace validation with representative doctors, physical pointing devices, clinical displays or a production backend.

## Files created and modified

Added `web/workstation.mjs`, `web/acquisition-gallery.mjs`, `web/companion-chart.mjs`, `web/workstation.css`, `tests/workstation.test.mjs`, `tests/browser/workstation.spec.cjs`, `tests/capture-workstation.cjs`, this acceptance report, UI_UX_DESIGN.md and the screenshot sets. Modified `cine.py` asset serving, `web/cine.html`, `web/cine.js`, `web/viewer-interaction.mjs`, `web/viewer-overlay.mjs` and the two legacy tests described above. Updated project context, requirements matrix, implementation plan, issue register and progress. No dependency or framework migration was needed.

## Manual verification

1. Run `.\.venv\Scripts\python.exe -m apps.cathlab_demo.cine --port 8766` and open the synthetic workspace. Review case status, acquisition identity, preview and the verbatim quality summary. Open/close Cases using keyboard and Escape.
2. Review extraction with the exposed Diameter and Contrast over time controls. Step between supplied TIC samples, including unavailable/degraded replay in browser tests. Do not interpret a missing TIC as zero.
3. Choose Edit trace from Inspect or Pan. Verify Select becomes active, points stay in original image coordinates, and Undo/Redo/Delete/branch properties and Confirm stay beside the image. Cancel and check the prior tool/display settings return.
4. Analyze, inspect image/graph positions and use the companion diameter profile at 1920×1080. Resize and expand/exit the single viewer. Check persistent versus hover position and reference-frame suppression.
5. Open Planning; drag P/D or use sliders/keyboard. Observe exact release evaluation and inline notices. Run simulation, continue editing and compare fixed simulated intervals with the proposed draft. Change measurement display without changing input values.
6. Open provenance and export the current JSON report. Reselect, switch acquisitions/cases and verify obsolete measurements, plots, previews and audit state disappear. Review no_call and hard-stop synthetic scenarios through the browser suite.
7. With the server running, reproduce screenshots using `node apps/cathlab_demo/tests/capture-workstation.cjs before` and `after`. Stop the manual server before `npm run test:browser`; the test runner owns port 8766. Set `$env:CINE_CAPTURE_PHASE_6='1'` to capture viewport and dual-profile evidence from tests.

## Limits and external dependencies

CI-08/18 acquisition/job/artifact lineage, CI-14 nullable evaluations, UC06-01 rounded-boundary disagreement and the other existing contract/mock dependencies remain open. Multi-acquisition simulation stays disabled. Unassociated public jobs remain case-level; thumbnails do not establish analysis ownership. A frame-0 preview can be uninformative until a verified reference is available. The eight-card gallery is deliberately paginated. Long API warnings and expanded audit/branch details can require vertical scrolling; critical content is not clipped to enforce a fixed-height dashboard. The companion view is diameter-only; constrained screens switch named main graphs. Arbitrary graph-position keyboard inspection, screen-reader end-to-end validation, physical-device ergonomics and real clinical display evaluation remain unverified.

Original ZIP SHA-256: `68c2c43dda1644fde55e4aa8fb9ef6d47b15aef4025ea44ebb3fbafeecf43387`. Original PDF: `ed6a87d0a4353feba6ed5fd3e1602cb28adb76afcbf312a057cca4932c2b4981`. Frozen API, original resources, fixtures and improved mock remain unchanged. Phase 7 was not started.
