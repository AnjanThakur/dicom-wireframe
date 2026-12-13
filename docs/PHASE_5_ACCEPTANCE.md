# Phase 5 landing interval and stent planning acceptance

## Prerequisite and scope

Before implementation the corrected Phase 4 suite ran cleanly. All 107 Chromium, 36 Node and 13 Python tests passed, for 156 total. The Phase 4 checkpoint is local commit `8856931`.

Phase 5 adds draggable graph boundaries, synchronized range inputs and a reference-frame centerline highlight. All numerical measurements and evaluation decisions remain supplied by the backend. The interval span is the difference between geometric endpoints.

## State and evaluation

The application stores a copy of the initial supplied interval, the current editable interval, a copy of the last evaluated endpoints and a pending request context. Each selected simulation continues to own its original parameter object. Draft edits clear evaluation notices and clearance and make previous residual/envelope results unavailable for that draft. The UI distinguishes initial, unevaluated, waiting, evaluating, evaluated and unavailable states. Reset restores the original endpoints at full precision and schedules evaluation.

Every release schedules the existing synchronous POST after 300 ms. The request captures exact endpoints, selection generation, case, acquisition and version. Response sequence and endpoint checks reject older evaluations. A supplied response interval that disagrees with the request is withheld. Nullable response fields remain unavailable. Baseline curve arrays are retained and movement performs no baseline fetch.

This closes the stale-result presentation gap after local edits and prevents a mismatched response interval from supplying current clearance or residual data. Verification also caught and fixed a missing status refresh after successful evaluation. Cancelling a gesture restores a valid draft without submitting it; navigation cancels its work and clears owned interval state.

## Graph controls

[interval-interaction.mjs](../apps/cathlab_demo/web/interval-interaction.mjs) provides custom HTML pointer controls over the existing fixed-range Plotly chart. It uses the application’s declared margins and explicit arc-length range, with pointer capture and cancellation. It avoids Plotly editable-shape mutation and private axis transforms. Editable shapes would share Plotly’s plot interaction machinery and relayout events with inspection. Separate controls make the gesture boundary explicit and preserve the accessible range controls.

P and D handles update the same interval as the sliders. Pointer movement only changes local display. Release evaluates once after debounce. Invalid proposals are rejected. An invalid release or cancelled pointer restores the interval from before the gesture and leaves it unevaluated. Keyboard arrows adjust 0.1 mm, Shift+arrow adjusts 1 mm, and Home/End are accepted only when valid. These steps are interaction increments. Untouched endpoints retain their exact stored values.

The diameter and physiology tabs show the proposed interval in their arc-length coordinate system. Diameter handles, shading and image interval mapping require a valid geometry axis with the same exact domain endpoints as the baseline axis. Uncertain domains retain slider and physiology-graph editing. Existing charts keep pan/zoom disabled. Handle events stay outside Plotly inspection events. The inspection marker remains distinct and persistent. Marker updates use layout shapes rather than rebuilding baseline traces during dragging.

## Reference image mapping

[interval-overlay.mjs](../apps/cathlab_demo/web/interval-overlay.mjs) clips only valid adjacent supplied centerline segments against the endpoints. Linear interpolation is used solely to place visual endpoints within those adjacent display segments. Invalid points, non-increasing arc segments and missing data break the highlight. The overlay does not represent vessel walls or a deployed device.

The proposed interval uses an orange highlight and square P/D endpoints. A selected simulation uses a purple dashed highlight and its fixed parameter interval. Both are painted in the existing original-image coordinate system before the normal annotations and inspection marker. They appear only on the associated reference frame. Zoom, pan, resize and expansion reuse the shared viewer transform.

## Simulation identity

A simulation POST captures exact interval and diameter values. Editing remains available while Stage V runs. Selected records retain their original parameters and show a separate Simulated interval caption. While planning, the graph can show both the proposed rectangle and the simulation’s dashed rectangle. Baseline and Simulated curve labels and validation rules are preserved.

## Evidence

| Check | Result |
|---|---|
| Pre-implementation consolidated suite | 156 passed cleanly. |
| Node helper suite | 38 passed, including two new interval tests for endpoint precision, invalid proposals and gap-safe visual mapping. |
| Python regression | 13 passed. |
| Full browser suite | 114 passed in 7.7 minutes, including all 107 existing browser tests and seven new cases. |
| Final interval file | Eight passed in 49.0 seconds, including an additional reselection/raster cleanup test. Seven cases repeat the full run. |
| Final cleanup response synchronization | One passed in a focused rerun after strengthening the test to await obsolete response completion and a browser animation frame before asserting cleanup. |
| HTTP, assets and resource checks | Static validator and official HTTP smoke returned no errors; all 16 JS assets returned HTTP 200. Package diff and original ZIP/PDF hashes match the checkpoint. |

Browser coverage checks direct dragging, slider synchronization, no POST during movement, the release delay, exact request endpoints, keyboard changes, cancellation, invalid proposals, unchanged baseline fetch count, simulation identity and reference-only painting. Existing reordered-evaluation, stale context, nullable-field, simulation rejection and ownership regressions remain applicable. DPR 1 and 2 cases check source paint and actual endpoint raster location under viewer transforms.

Across the complete suite and focused additions, **166 distinct tests have passing evidence: 115 browser, 38 Node and 13 Python**. The extra cleanup case was added after the clean 114-test browser run; no application changes followed that run. It explicitly verifies that accepted reselection removes the interval controls and old colored endpoint paint while an obsolete landing evaluation is released. Focused reruns are not counted twice.

The direct-drag check records a capture-phase pointer-release performance mark and compares it with the actual fetch resource start time, asserting at least 300 ms. It also asserts no request during movement or the first 150 ms after release and exactly one request before another edit. The incompatible-domain check compares the entire source canvas before and after planning to verify that no uncertain interval overlay was added. Initial runs caught the status defect and errors in the new test setup; final execution results are recorded above.

Commands executed from the repository root:

```powershell
npm run test:browser
node --test apps/cathlab_demo/tests/*.test.mjs
.\.venv\Scripts\python.exe -m unittest discover -s apps/cathlab_demo/tests -p 'test_cine_*.py'
npx playwright test apps/cathlab_demo/tests/browser/interval-planning.spec.cjs
git diff --check
git diff --exit-code 8856931 -- apps/cathlab_demo/cine_package
Get-FileHash docs/ui_intern_package.zip,docs/wireframe.pdf -Algorithm SHA256
```

The package validator was called through `validate_static()` and `smoke(errors, 'http://127.0.0.1:8766')` without its report-writing entry point. HTTP checks needed execution outside the restricted sandbox to reach loopback. Every allowed JS asset was fetched through `/assets/`. The ZIP SHA-256 remains `68c2c43dda1644fde55e4aa8fb9ef6d47b15aef4025ea44ebb3fbafeecf43387`; the PDF remains `ed6a87d0a4353feba6ed5fd3e1602cb28adb76afcbf312a057cca4932c2b4981`. The package comparison includes the frozen API, fixtures and improved mock.

## Files and screenshots

| Change | Files |
|---|---|
| Added modules | `apps/cathlab_demo/web/interval-interaction.mjs`, `apps/cathlab_demo/web/interval-overlay.mjs` |
| Modified application integration | `apps/cathlab_demo/web/cine.js`, `cine.html`, `cine.css`; `apps/cathlab_demo/cine.py` module allowlist |
| Added tests | [interval-planning.test.mjs](../apps/cathlab_demo/tests/interval-planning.test.mjs), [interval-planning.spec.cjs](../apps/cathlab_demo/tests/browser/interval-planning.spec.cjs) |
| Added report and images | This report and the five screenshots below |
| Updated planning | `docs/REQUIREMENTS_MATRIX.md`, `IMPLEMENTATION_PLAN.md`, `CONTRACT_ISSUES.md`, `PROGRESS.md` |

The Phase 4 acceptance report's clean prerequisite result was included in checkpoint `8856931`. No previous test assertion was changed for Phase 5.

[Initial interval](screenshots/phase-5-initial.png) · [Active dragging](screenshots/phase-5-dragging.png) · [Reference vessel region](screenshots/phase-5-vessel-region.png) · [Evaluation notice](screenshots/phase-5-evaluation.png) · [Simulation comparison](screenshots/phase-5-simulation.png)

## Manual review

1. Start `.\.venv\Scripts\python.exe -m apps.cathlab_demo.cine --port 8766` and open the synthetic case. Analyze and choose Plan stent.
2. Drag the P or D graph handle. Observe the range inputs, orange image segment and unevaluated status. Release and wait for the supplied evaluation and notices.
3. Use the sliders or focus a handle and press an arrow. Reset the initial interval. Check that a cancelled or invalid drag leaves a valid interval.
4. Run a simulation and continue editing. Compare its fixed purple interval with the proposed orange interval. Navigate away from the reference frame and return, or expand the viewer to check alignment.

## Limits and unresolved dependencies

Before Phase 6 source changes, the complete current suite was rerun cleanly: 115 Chromium tests (10.4 minutes), 38 Node tests and 13 Python tests passed, for 166 total. The Phase 5 checkpoint contains the intended Phase 5 implementation and evidence, excluding original handoff files, dependencies, caches and Phase 6 work. Nothing was pushed remotely.

UC06-01’s rounded boundary discrepancy and CI-14 nullability remain open. CI-08/18 acquisition and artifact lineage remain open and multi-acquisition simulation stays disabled. Sparse or invalid geometry can leave visible gaps or unavailable endpoints. These tests validate synthetic UI behavior. Phase 6 remains pending.
