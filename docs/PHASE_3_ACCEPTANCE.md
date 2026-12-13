# Phase 3 interactive vessel editing acceptance

## Delivered workflow

**Edit trace** opens an unconfirmed draft. When the workspace holds the server-echoed selection for the same case, acquisition and analysis version, the draft starts from those points and opens their reference frame. When only extraction geometry is available, the draft starts empty. Selecting a point highlights it, and dragging moves the point without changing its ID or insertion order. **Delete point** removes a selected point. The remaining vessel points are renumbered for display. New vessel points still append in the order entered. Branch points can be moved and assigned any of the three contract roles and a group ID.

| Interaction | Behavior |
|---|---|
| Select mode on empty image | A short click inside the source image appends a point of the current type. Letterbox and off-image clicks are ignored. |
| Select mode on a marker | Click selects. Moving at least 3 CSS pixels with the primary pointer begins a drag. The hit target has a minimum radius of 10 CSS pixels and grows to cover the visible marker at higher zoom. |
| Drag | The draft previews the valid source position. Pointer capture keeps the gesture active. Release outside the source or viewport restores the original position. Pointer cancellation, lost capture, tool changes, resize and expanded-view transitions also restore it. |
| Pan and Zoom | These tools affect the view. Their gestures leave points unchanged. |
| Draft frame | The first draft point locks the selected frame. Clearing releases the lock. Undo can restore the previous points and their original frame. Playback is paused while tracing. |
| Keyboard | Delete and Ctrl/Command+Z, Ctrl/Command+Shift+Z, or Ctrl/Command+Y work while the viewport or trace controls have focus. Text entry keeps its native keyboard behavior. |
| Expanded view | Selection and dragging use the same canvas, state and transform. Exit to use the branch fields and submission controls. |

## State and history

[annotation-editing.mjs](../apps/cathlab_demo/web/annotation-editing.mjs) separates accepted selection, draft, selected point, drag preview and history. It validates authoritative echoes and records the accepted case, acquisition, frame, analysis version and opaque hash. [annotation-pointer.mjs](../apps/cathlab_demo/web/annotation-pointer.mjs) owns hit testing and the pointer lifecycle. It uses the Phase 2 forward and inverse transform through [viewer-interaction.mjs](../apps/cathlab_demo/web/viewer-interaction.mjs). The Canvas paints selection in the same source space as all existing overlays. [viewer-overlay.mjs](../apps/cathlab_demo/web/viewer-overlay.mjs)

Undo and redo cover adds, completed drags, individual deletion, branch properties and clearing. Each completed drag records one operation. The history holds up to 50 changes, and a new edit discards redo. Cancelled gestures create no history entry. Acceptance, cancel, session disposal and invalidation clear the draft history.

[cine.js](../apps/cathlab_demo/web/cine.js) owns the pending operation and its captured session context. The draft hides prior results and extraction overlays while leaving the server-accepted state intact. Cancel restores the accepted display without submitting. Confirm sends only the frozen request fields. The client applies an echo only when the server confirms acceptance and validity with a matching frame, valid points and a newer authoritative version. Only then does it supersede earlier artifacts. Failed or inconsistent responses keep the draft editable. An in-flight submission disables local changes and duplicate confirmation. Navigation discards local draft ownership and prevents late echoes from attaching.

## Coordinate evidence

The Phase 2 1.2 source-pixel figure was a browser assertion limit per axis. It was not a reported maximum error. Pure forward/inverse transform tests run without browser pointer events and check errors below 10⁻¹⁰ source pixels per axis for the exercised fits. This addresses floating-point geometry independently from pointer delivery and rendered marker pixels.

Phase 3 measures two drags per DPR after zoom and pan, with one drag after resizing and one in expanded view. It compares requested CSS event positions with delivered browser positions, submitted source coordinates with intended endpoints, and the visible accepted marker’s color centroid with its projected center.

| Synthetic case | Max delivered-pointer difference per axis | Max submitted-source error per axis | Rendered centroid distance |
|---|---:|---:|---:|
| DPR 1 | 1.526 × 10⁻⁵ CSS px | 9.413 × 10⁻⁶ source px | 0.7241 device px |
| DPR 2 | 1.526 × 10⁻⁵ CSS px | 9.413 × 10⁻⁶ source px | 1.3510 device px |

The raster measurement includes screenshot crop quantization, antialiasing and the color-mask sampling method. Synthetic browser pointer delivery does not establish physical-device pointing error or clinical annotation accuracy.

## Executed checks

| Check | Result |
|---|---|
| `node --test apps/cathlab_demo/tests/*.test.mjs` | 33 passed, including five new annotation helper tests. |
| `.\.venv\Scripts\python.exe -m unittest discover -s apps/cathlab_demo/tests -p 'test_cine_*.py'` | 13 passed. |
| `npm run test:browser` | 102 passed in 6.5 minutes, including eight new editing tests. All 135 existing tests and 13 new tests passed across the three runners. |
| Static validation, HTTP smoke and frozen-resource integrity | Passed. All 13 JavaScript application assets served. The contract endpoint matched the bundled bytes. The frozen bundle and mock have no diff from the Phase 2 checkpoint, and both original resource hashes match. |

The original workflow, registration, stale-operation, 422 and viewer assertions remain in the suite. Phase 3 also exercises branch edits and stable identities, local history, duplicate and stale submissions, off-image rollback, pointer cancellation, frame lock and transformed drag measurements. The existing regression assertions were retained.

## Files and screenshots

The implementation adds the annotation model and pointer module above, [Node tests](../apps/cathlab_demo/tests/annotation-editing.test.mjs) and [browser tests](../apps/cathlab_demo/tests/browser/annotation-editing.spec.cjs). The integration updates [cine.js](../apps/cathlab_demo/web/cine.js), [cine.html](../apps/cathlab_demo/web/cine.html), [cine.css](../apps/cathlab_demo/web/cine.css), the viewport and overlay modules, and the [serving allowlist](../apps/cathlab_demo/cine.py). Planning updates are in the [Requirements matrix](REQUIREMENTS_MATRIX.md), [Implementation plan](IMPLEMENTATION_PLAN.md), [Contract issues](CONTRACT_ISSUES.md) and [Progress tracker](PROGRESS.md).

[Selected point](screenshots/phase-3-selected-point.png) · [Edited position](screenshots/phase-3-edited-position.png) · [Branch editing](screenshots/phase-3-branch-editing.png) · [Validation](screenshots/phase-3-validation.png)

## Manual verification

1. Start `.\.venv\Scripts\python.exe -m apps.cathlab_demo.cine --port 8766` and open the [local synthetic workspace](http://127.0.0.1:8766/). On the synthetic case, choose **Edit trace** and add six vessel points in order.
2. Click a point, drag it and undo and redo. Delete a point and check Confirm is disabled until six vessel points exist again. Drop a point outside the viewport and check it returns to its original position.
3. Add a branch point and change its role and group. Confirm, then reopen **Edit trace**. Move a point and cancel. The accepted marker returns and the analysis version stays the same.
4. Zoom, pan, resize or enter **Expand** before dragging. Check the selected point follows its original image location and that Pan gestures leave the draft unchanged. Exit expanded view to confirm.
5. Stop the manual server and run `npm run test:browser -- annotation-editing.spec.cjs` to replay validation and delayed responses. Set `$env:CINE_CAPTURE_PHASE_3='1'` to refresh screenshots.

## Limits and backend dependencies

The frozen API does not provide a selection-read endpoint. The app can prefill only a verified accepted echo retained for the current workspace context. It does not infer editable seeds from extraction landmarks. Production typed validation and lineage remain CI-17, CI-08 and CI-18. The remaining Phase 1 contract issues, including UC06-01, stay open. Phase 4 and Phase 5 were outside this batch.
