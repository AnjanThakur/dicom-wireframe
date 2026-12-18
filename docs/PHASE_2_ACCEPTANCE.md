# Phase 2 professional cine viewer acceptance

## Scope

The existing Cine Physiology workspace has one interactive Canvas viewer for the backend PNG frames. Phase 1 synthetic acceptance remains conditional. The separately recorded Phase 1 patch covers representative background error envelopes and leaves exhaustive error coverage and UC06-01 open. [Phase 1 acceptance](PHASE_1_ACCEPTANCE.md) · [Contract issues](CONTRACT_ISSUES.md)

## Viewer behavior and evidence

| Area | Delivered behavior and evidence |
|---|---|
| Playback | Play, pause, previous/next, scrub, 0.5×/1×/2× speed, zero-based frame index and total frame count. The supplied FPS is shown separately. Playback stops at the last frame, and Play there starts from zero. Invalid FPS disables playback and leaves manual navigation available. |
| Loading and identity | The case/acquisition/session owns each request and each final paint. Slow frames show a loading placeholder and missing frames show a non-destructive message. An obsolete frame cannot overwrite a different frame, and playback pauses when the operator scrubs. |
| Coordinate accuracy | Node tests exercised round trips across different aspect ratios, letterbox and pan, using CSS and device units with error below 10⁻¹⁰ source pixels per axis in the tested cases. The browser checked displayed landmark pixels at DPR 1 and 2 after zoom, pan and resize. All six transformed clicks were within 1.2 source pixels per axis in the submitted request. |
| Zoom and pan | Zoom buttons work from fit through 5×. Zoom mode consumes wheel input over the image, anchoring the cursor where image bounds allow. Pan mode uses a captured pointer. Zoom and pan do not create points. |
| Display settings | Brightness and contrast independently adjust the drawn image from 50% to 150%. Browser checks compared visible pixels, unchanged source PNG pixels, stable landmark colors and the reset result. |
| Expanded view | A native dialog presents the same Canvas and controls. Escape restores the embedded pane and focus. Browser checks verified the exact Canvas element, frame, reference label, brightness/contrast and transform on exit. |
| Annotation safety | Draft creation pins the frame after the first point. Playback is unavailable during tracing. Before the first point, the operator can choose a frame manually. Existing accepted and draft points remain scoped to their own selected frame. Graph-hover and reference-only overlays remain registered. |
| Cleanup | Browser checks change case and acquisition during playback, expire the session while loading, and dispatch page cleanup. Old frame results remain ineligible to paint. |

## Architecture

| File | Responsibility |
|---|---|
| [cine-playback.mjs](../apps/cathlab_demo/web/cine-playback.mjs) | Monotonic playback timing, asynchronous frame advancement, pause/resume, speed and ending. |
| [frame-cache.mjs](../apps/cathlab_demo/web/frame-cache.mjs) | Demand priority, bounded queue/concurrency, cached PNG decodes, prefetch cancellation, and blob URL release. |
| [viewport-transform.mjs](../apps/cathlab_demo/web/viewport-transform.mjs) | Fit, shared coordinate conversion, cursor anchoring and viewport-aware pan bounds. |
| [viewer-interaction.mjs](../apps/cathlab_demo/web/viewer-interaction.mjs) | Tool state, pointer/wheel events, scoped keyboard shortcuts, display controls and single-pane expanded behavior. |
| [viewer-overlay.mjs](../apps/cathlab_demo/web/viewer-overlay.mjs) | Source-pixel painting of image, landmarks, centerline, draft and accepted seeds, and chart-hover markers. |
| [cine.js](../apps/cathlab_demo/web/cine.js) | Connects frame state to the existing session/API/job architecture and preserves clinical workflow gates. |

The playback scheduler anchors the requested index to elapsed monotonic time. It computes the target from elapsed time × acquisition FPS × selected speed. At most one playback-driven request advances at a time. When that request settles, the scheduler recalculates the target and can skip intermediate frames to avoid accumulated delay. A manual seek pauses the clock. Loading or error placeholders replace the previous pixels before a different frame number appears.

The Canvas stays at the decoded PNG’s natural resolution. The source image and annotations are painted in the same source-pixel space. Define the display scale as the smaller of the viewport-to-image width and height ratios, multiplied by zoom. The forward transform applies that scale with the centered fit offset and pan. Selection inverts the same transform and rejects points outside the source image. The browser compositor maps CSS pixels to the active device pixel ratio and clips the transformed Canvas to the viewport. No annotation coordinates are rewritten on resize, expansion or reset.

The shipped layout and asset allowlist changed in [cine.html](../apps/cathlab_demo/web/cine.html), [cine.css](../apps/cathlab_demo/web/cine.css) and [cine.py](../apps/cathlab_demo/cine.py). New coverage is in [cine-viewer.test.mjs](../apps/cathlab_demo/tests/cine-viewer.test.mjs) and [cine-viewer.spec.cjs](../apps/cathlab_demo/tests/browser/cine-viewer.spec.cjs). The existing click helpers changed in [synthetic-workspace.cjs](../apps/cathlab_demo/tests/browser/synthetic-workspace.cjs) and [phase-one-acceptance.spec.cjs](../apps/cathlab_demo/tests/browser/phase-one-acceptance.spec.cjs). The planning updates are in [Requirements matrix](REQUIREMENTS_MATRIX.md), [Implementation plan](IMPLEMENTATION_PLAN.md), [Contract issues](CONTRACT_ISSUES.md) and [Progress](PROGRESS.md).

## Performance and cache observations

The frame cache retains at most 10 decoded frames per active viewer context, plus the currently displayed image reference if separate. It allows three fetch/decode tasks at once and limits background prefetch to two of those slots. It queues at most 96 tasks, prioritizes the newest requested visible frame and coalesces duplicates. Prefetch is limited to the previous frame and the next two frames. Superseded queued prefetch is discarded. Session invalidation aborts owned requests and prevents stale decoded frames from being committed.

The browser exercised all 87 positions without relaxing the existing scrub assertions. The helper tests directly checked coalescing, eviction, concurrency, supersession and the single advancing playback request. Two short headless Chromium samples used the mock's supplied 19.77 fps. Playback advanced 20 frame indices in 1,067 ms at 1× and 41 in 1,065 ms at 2×. The samples issued 20 and 41 frame requests respectively, with a peak of two simultaneous HTTP frame requests. These observations describe the local synthetic run.

## Executed verification

| Command | Result |
|---|---|
| `.\.venv\Scripts\python.exe -m unittest discover -s apps/cathlab_demo/tests -p 'test_cine_*.py'` | 13 passed. |
| `node --test apps/cathlab_demo/tests/profile.test.mjs apps/cathlab_demo/tests/ownership.test.mjs apps/cathlab_demo/tests/extraction-display.test.mjs apps/cathlab_demo/tests/result-integrity.test.mjs apps/cathlab_demo/tests/cine-viewer.test.mjs` | 28 passed, including six new helpers. |
| `npm run test:browser -- background-errors.spec.cjs` | All four focused correction tests passed before viewer work. |
| `npm run test:browser` | 94 passed in 6.2 minutes. Across the three runners, all 115 existing tests, 4 corrective tests and 16 new viewer tests passed. |
| Static validation, HTTP smoke, asset serving and repository integrity | Passed static validation and official HTTP smoke. All 11 JavaScript assets served with the expected content type. Served contract bytes, frozen bundle and original ZIP/PDF hashes matched their recorded references. |

Prior browser assertions were retained. The two click helpers now scroll the actual canvas into view before sending detector-relative pointer events in the taller viewer layout.

## Screenshots

[Default](screenshots/phase-2-default.png) · [Zoomed](screenshots/phase-2-zoomed.png) · [Panned](screenshots/phase-2-panned.png) · [Brightness and contrast](screenshots/phase-2-display-adjusted.png) · [Expanded](screenshots/phase-2-expanded.png)

## Manual verification

1. Run `.\.venv\Scripts\python.exe -m apps.cathlab_demo.cine --port 8766` and open [the local synthetic workspace](http://127.0.0.1:8766/). In the seeded case, play, pause, switch speed, scrub, and return to frame 16.
2. Use **Zoom** and scroll over the angiogram, or press **+** and **−**. Switch to **Pan** and drag. Check that landmarks move with the vessel and disappear on another frame.
3. Adjust brightness and contrast. Enter **Expand**, press Escape and verify frame and settings. **Reset** fits the view and restores the display values.
4. Edit a trace, choose the frame before placing the first point, and select the vessel. The draft locks navigation until confirmed, cleared or cancelled.

## Remaining limits

The run exercised Chromium and the supplied synthetic PNGs. It measured no production workstation SLA or clinical display fidelity. Slow delivery can expose a placeholder or skip intermediate playback frames. The expanded dialog stays within the browser window. Manual navigation remains the fallback when FPS is unavailable. The changes do not add clinical image processing, cardiac-phase identification, direct seed editing, or any change to the frozen contract or mock.
