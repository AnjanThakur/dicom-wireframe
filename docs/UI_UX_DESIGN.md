# Cine workstation UI/UX design

Phase 6, 2026-12-13 (Asia/Calcutta). This is an interaction redesign of the existing vanilla JavaScript workstation. Clinical correctness, ease of use, efficiency, reliability, accessibility and maintainability take precedence over appearance. Synthetic evaluation does not establish clinical usability or deployment approval.

## Observed problems and intended corrections

The running Phase 5 page at approximately 1280 by 720 used a 70-pixel brand header and a large separate case card. Playback controls fell below the first screen. Chart navigation required opening More results. Trace editing appeared below the image, while planning appeared below the results. Selected-position readouts repeated long decimal strings. There was no acquisition overview, persistent workflow orientation, convenient transit stepping or simultaneous anatomy/physiology view.

| Decision | Operator benefit and error prevention |
|---|---|
| Compact case identity and persistent six-stage strip | Recognition of the current task and available next actions without recalling the endpoint sequence. Stages are presentation only, derived from verified capabilities. |
| Acquisition rail with selected indication, explicit IDs, metadata and supplied-reference/first-frame previews | Faster acquisition recognition without claiming image quality, cardiac phase or suitability. Keep the native selector for keyboard navigation and many acquisitions. |
| One central image, one toolbar, adjacent task controls | Preserves visual context and source coordinates. Place Confirm, Undo, Redo and Delete beside the image rather than below a tall card. |
| Expose graph navigation and useful result fields | Remove the More results prerequisite click. Secondary ledger and technical image fields retain progressive disclosure. Warnings remain visible. |
| Optional companion diameter profile, enabled at wide desktop sizes | Compare supplied geometry with physiology while keeping one shared inspection and interval state. Narrow layouts retain named graph controls. |
| Previous/next TIC sample buttons | Navigate actual supplied samples without searching for a point with a measured TIC. No interpolation of missing transit data. |
| Compact planning group with explicit proposed, evaluated and fixed simulated identity | Avoid confusing old simulation parameters with a current draft. Keep release debounce, exact coordinates and server-owned evaluation. |
| Light controls around a dark image surround | Existing synthetic frames have bright backgrounds; neutral dark surround delineates the viewport while light control surfaces support text and warning readability. This is a usability choice, not a dark-mode requirement. |
| Consistent owner-approved measurement display | Two decimals for mm and one for pixels, with an operator full-precision option. Owner approved this policy in chat. Stored values, request parameters and report bytes remain unchanged. |

## Layout and component hierarchy

Compact header contains the product, synthetic/live identity and case menu. The current case bar holds authoritative derived status, acquisition identity and upload. A persistent navigation strip presents Case/acquisition, Trace, Extraction, Physiology, Planning and Review/export. It never starts a job merely because a stage is selected.

The desktop workspace has an acquisition rail, central angiogram and adjacent contextual analysis column. The annotation panel occupies the contextual column during drafting. Graphs, job notices, interpretation, interval controls and export stay in that column. The image retains its own toolbar, cine controls and reference action. At constrained widths the acquisition rail becomes a horizontal section and the layout stacks without horizontal page scrolling. At 1920 by 1080 a companion diameter graph can remain visible with the physiology graph. The same DOM viewer moves into the existing expanded dialog.

Implementation review moved precision and the companion-view preference into the acquisition rail's secondary disclosure, keeping exposed graph navigation near the data. The verbatim quality summary stays visible above the gallery; numerical pixel spacing and upload metadata remain secondary. Planning uses a shorter main graph and paired endpoint controls so image/graph context and frequent actions remain nearby. Long warnings may extend the page rather than be clipped.

Case/series/analysis ownership is retained in the existing session module. Presentation helpers receive current data; they do not create a second clinical state machine, selection store, frame cache or simulation history. Thumbnail work is bounded, lazy and guarded by the current operation context. It uses only public frame endpoints and is discarded on ownership loss. Owned preview authentication/access failures use existing recovery and clear protected content; stale errors cannot disrupt the newly selected context.

## Visual and interaction rules

Use Segoe UI/system sans-serif, 13–14 px primary controls and readable chart labels. Use 4/8/12 px spacing, plain panel separators and small corner radii. No decorative animation, gradients or glass effects. Preserve visible focus outlines and at least 32-pixel ordinary control targets. Keep text labels alongside familiar image/playback symbols; expose names and tooltips. Selected tools use both pressed state and a border/background change.

Use neutral navy/slate for shell and text, blue/teal for interaction, amber for supplied warnings, and red only for supplied error/hard-stop severity. Neutral no_call remains neutral. Geometry seeds, branches, inspected positions, proposed P/D endpoints and dashed simulated intervals use distinct labels/shapes as well as color. Do not infer severity or clinical success from a thumbnail, a curve, or a derived local score.

Graph axes and data remain supplied. Physiology vertical ticks and numeric values remain suppressed. Only geometry and permitted timing values are formatted for display. Custom interval controls continue to use the actual declared graph margins and explicit range; verify alignment after layout transitions, resizing and DPR changes.

Frequent actions stay visible. Technical details use disclosure. Clinical warnings, hard stops, validation messages and infrastructure notices are never moved into a collapsed technical drawer. New focus/keyboard behavior must preserve native text-entry shortcuts and existing Escape/annotation behavior.

## Reference review

- [Original wireframe](wireframe.pdf), all six pages reviewed again: retain acquisition context, image/graph proximity and workflow gates. Exclude unsupported End diastole, certainty tiers, treatment advice, Deployment/Post and numerical physiology readouts.
- Original `ui_intern_package.zip`: re-read behavior, state machine, narrative and all eleven use cases in place. Frozen rules remain authoritative over references.
- [Medis QFR manual](https://medisimaging.com/wp-content/uploads/2025/04/QFRUserManual_3.0.36.6_en_CE.pdf), sections 9–10: viewport-local controls, explicit analysis-frame return and guided review informed placement. Its dual-acquisition, ED identification and clinical calculations are outside this contract.
- [Medis walkthrough](https://www.youtube.com/watch?v=CVv7Cr1SGSc): visually sampled in the browser around 0:07, 0:25 and 0:41. Image and planning diagram share a workspace. No audio interpretation or proprietary clinical behavior was adopted.
- [OHIF viewer](https://viewer.ohif.org/): inspected study list, acquisition thumbnails and basic viewer with the public Water Phantom example. Local image tools and series context informed the rail/toolbar. No patient fields are added to Cine.
- [3D Slicer interface](https://slicer.readthedocs.io/en/latest/user_guide/user_interface.html): contextual module panel and nearby data probe inform task controls and selected-position display.
- [Plotly examples](https://plotly.com/examples/): scientific workspace reference; reuse the shipped Plotly library and fixed arc-length axes, without a framework migration.
- [Nielsen heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/): visible status, consistency, recognition, error prevention, user control and recovery guide the decisions above. These heuristics are design guidance, not medical validation.

## Evaluation plan

Before source changes, rerun all 166 Phase 5 tests and checkpoint only intended Phase 5 changes locally. Capture before and after views for case/acquisition, cine, tracing, branches, diameter/TIC, physiology, inspection, planning, simulation, audit/export, no_call, hard stop and missing/degraded data. Exercise actual synthetic workflows at 1280×720, 1366×768 and 1920×1080, plus a constrained width. Check keyboard paths, warnings, scrolling, overflow, registration, interval alignment, stale thumbnails, simultaneous graphs and duplicate requests/listeners. Record actual outcomes and limitations in PHASE_6_ACCEPTANCE.md; proposed checks remain pending until executed. Stop before Phase 7.
