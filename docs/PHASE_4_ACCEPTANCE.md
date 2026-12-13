# Phase 4 linked visualization acceptance

## Delivery

The Inspect tool selects a supplied centerline sample from the reference angiogram. Diameter and physiology chart clicks persist a vessel position. Hover previews a position temporarily and pointer exit restores the persistent position. Existing tabs retain the position. Landmark buttons and the TIC selector can select spatial positions. Clear position removes both hover and persistent state.

The compact panel displays the selected centerline sample index, supplied arc length, image pixel coordinates and finite diameter where the geometry arrays correspond. It displays supplied landmark identity and type when chosen through a landmark. An associated TIC sample contributes its ID, kind, quality, fraction and finite timing fields. Missing fields stay unavailable. Numerical physiology values are excluded from the panel and the existing controlled chart hover remains in force.

## Mapping and ownership

[linked-selection.mjs](../apps/cathlab_demo/web/linked-selection.mjs) owns sample mapping and the shared hover/persistent state. [cine.js](../apps/cathlab_demo/web/cine.js) binds it to the verified extraction object inside the existing captured case, series, version and selection generation. The object supplies reference-frame identity and geometry identity. Context invalidation and extraction replacement clear selection. Draft editing suppresses inspection and extracted measurements. Existing CI-08 and CI-18 restrictions remain in effect.

The image policy uses supplied centerline points with a valid corresponding arc array. A click must be within 12 CSS pixels of a projected sample. The shared viewer transform handles source pixels, zoom, pan and device layout. Candidates on nonadjacent sample indices within one CSS pixel of the best hit are treated as ambiguous and rejected. Off-image clicks are rejected. These distances define interaction hit testing only.

Image selection uses a supplied sample directly. A graph position is mapped to the closest valid supplied centerline arc sample, including when the graph has a different sampling axis. The information panel identifies the sampled position explicitly. Out-of-range arcs are rejected. Missing geometry samples are omitted and missing diameter values are not interpolated. The client performs no clinical computation.

Landmarks use supplied indices or supplied arc fractions over the geometry axis. TIC spatial association uses supplied arc fractions and the closest centerline sample. Only TIC samples mapping to the selected sample index are associated. When none exists, the panel reports unavailable transit data. TIC horizontal coordinates remain seconds and never enter vessel mapping.

## Rendering

The angiogram marker uses the existing source-space overlay and appears only on the extraction reference frame. A spatial selection survives manual navigation and can be revisited with Return to reference. Chart markers use Plotly layout shapes with a fixed paper-height line, preserving curve data and hiding numerical physiology values. Hover uses relayout and cached-image redraw, without artifact fetches or Plotly.react. Event handlers are installed once on the existing plot.

## Executed evidence

| Verification | Result |
|---|---|
| Node helper suite | 36 passed, including three linked-selection helpers for nonuniform sampling, malformed geometry, distant/ambiguous hits and state restoration. |
| Python regression | 13 passed. |
| Full Chromium suite | 105 passed and two new test-code errors in 6.8 minutes. One assertion retained a position from before a later click, and one probe used an unsupported Plotly listener API. Both checks were corrected. |
| `npm run test:browser -- linked-selection.spec.cjs` | All five final linked tests passed in 15.5 seconds, including the corrected checks and added resize/pan/expanded coverage. Across these runs all 107 browser tests have passing evidence. Together with Python and Node, all 148 existing and eight new tests passed. |
| Static validation and official HTTP smoke | Passed. All 14 JavaScript modules served with the expected content type. The contract route matched the bundled bytes. |
| Frozen-resource and Git checks | Passed. Frozen bundle and mock match checkpoint 9b1b683. Original ZIP and PDF SHA-256 values match the audit record. |

The new browser checks exercise image selection, real physiology-graph clicking, diameter persistence, temporary hover, tab changes, landmark/TIC semantics, reference navigation, draft suppression, context changes, missing numerical fields and bounded event handlers. DPR 1 and 2 tests use the transformed image coordinates. Previous viewer tests retain coverage for pan, resize, expanded-view registration and existing chart-hover markers. These are synthetic frontend observations.

## Files

Added the mapping module, [helper tests](../apps/cathlab_demo/tests/linked-selection.test.mjs), [browser tests](../apps/cathlab_demo/tests/browser/linked-selection.spec.cjs), this document and screenshots. Updated the Cine orchestrator, HTML, module-serving allowlist and viewer mode access. The requirements matrix, implementation plan, issue register and progress tracker contain the current scope and evidence.

## Screenshots

[Image to graph and selected-position panel](screenshots/phase-4-image-to-graph.png) · [Graph to image](screenshots/phase-4-graph-to-image.png)

## Manual review

1. Start `.\.venv\Scripts\python.exe -m apps.cathlab_demo.cine --port 8766` and open the synthetic case. Analyze, choose Inspect and click near the vessel on its reference frame.
2. Open Diameter under More results. Hover another location and leave the plot to restore the persistent position. Click to persist a new sample. Switch to the physiology plot and inspect the spatial line and controlled hover.
3. Expand Landmarks and choose a landmark. Open Contrast over time and change the sample. Check its spatial fraction and timing fields without interpreting the time axis as vessel position.
4. Navigate away from the reference frame and return. Edit a trace and verify the old measurement panel is suppressed. Use Clear position to remove the shared selection.

## Limits

Before Phase 5, the complete corrected suite was rerun. All 107 Chromium tests, 36 Node tests and 13 Python tests passed in one consolidated run, for 156 total.

Nearest supplied samples are used throughout. Sparse centerlines can leave gaps in image hit testing. Ambiguous overlapping locations are rejected. Transit association is available only through the supplied fractions and the sampled index. Physical-device pointing performance and clinical measurement accuracy remain unvalidated. Phase 5 interaction was outside this batch.
