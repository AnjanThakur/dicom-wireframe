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

## Image-focused layout follow-up — 2026-12-14

The owner requested sticky right-side controls, initially collapsed workflow navigation and more emphasis on the Canvas image with less dark padding. The workflow now uses a native keyboard-operable disclosure, closed on initial load, with the current stage visible in its summary. All five practice steps and all six clinical steps retain their existing availability rules. Clinical messages and contextual guidance remain outside the disclosure.

At desktop widths of at least 1000 px, the right task column sticks 50 px below the window top and scrolls internally when its content exceeds the remaining viewport. The scrollbar remains available; tab focus scrolls controls into view. Below that width it returns to normal document flow. The image column scrolls normally.

The fitted image uses the decoded frame's actual width/height ratio to size its surface. The surrounding spare area is neutral gray rather than a dark letterbox. Object-fit remains contain, with no default crop or zoom; the shared source-coordinate transform remains unchanged. At 1366×768 the practice image surface is 468 px high (previously 353 px), while the clinical surface is 403 px high to retain on-screen playback controls. Expanded viewing retains its original full dialog surface. No clinical or practice measurement, API request or frozen resource changed.

Synthetic screenshots: [practice tracing](screenshots/ui-layout-followup/practice-trace.png) and [clinical planning after scrolling](screenshots/ui-layout-followup/clinical-planning.png). To review, open the default practice page, expand/collapse Workflow with Enter, trace and analyze, then open planning and scroll the page/task panel. Resize below 1000 px to check normal panel flow. Clinical playback controls remain below the fitted image.

## Space allocation completion — 2026-12-14

This replaces the initial follow-up's gray surround and fixed split. On desktop, the image column is sized from the decoded frame aspect ratio, viewport height and a compact 104 px tool rail. The image stage and fitted surface have the same bounds: no extra gray/white strips are reserved inside the viewer. The full source frame remains intact. Blank pixels supplied by the image are not removed or stretched.

Case identity and the initially collapsed workflow share one header row. The workflow opens as an anchored menu instead of pushing the image downward. Tools sit vertically beside the image on desktop and return to a horizontal toolbar on smaller screens. The expanded dialog retains its full-height image row and horizontal tools. Clinical playback remains beneath the frame.

Acquisition selection, exact quality copy, a compact lazily loaded preview and secondary details now share a short card in the task column. Thumbnail navigation remains bounded, scrollable and keyboard accessible; focusing an off-screen acquisition reveals it before its preview loads. The separate full-height acquisition rail is removed. The empty pre-analysis practice results card is not displayed; real results and all clinical action/error states retain their existing rules. A data-free task area is not filled with fabricated results or decorative content.

Main charts are 286 px high, or 238 px during planning. The companion diameter plot uses an actual 260 px Plotly layout, matching its container. Where the task panel is at least 760 px wide, the two profiles share a row. Otherwise they stack. The shared selection/interval state is unchanged. Graph overflow is contained during responsive Plotly reflow. The sticky task column and mobile normal flow remain.

At 1366×768 the fitted practice frame is 618×618 px and the clinical frame 578×578 px, versus 468×468 and 403×403 after the initial follow-up. Those are layout measurements, not clinical accuracy claims. Shorter screens reserve sufficient space for playback; mobile panels stack with a full-width, aspect-preserving frame.

Current synthetic captures: [tracing](screenshots/ui-space-allocation/practice-trace.png), [practice simulation](screenshots/ui-space-allocation/practice-simulation.png), [clinical results](screenshots/ui-space-allocation/clinical-results.png), [clinical planning](screenshots/ui-space-allocation/clinical-planning.png), [wide linked profiles](screenshots/ui-space-allocation/wide-linked-profiles.png). Previous screenshots remain historical comparisons.

Normal-flow viewer rows use content sizing; this removes the former 126 px unused row beneath playback. The deliberate 5 px spacing between controls is retained. The dialog uses a bounded flexible image row instead. Browser checks reject additional trailing blank space beyond that configured gap.

## Single-page desktop correction — 2026-12-14

The owner's three screenshots demonstrate that the prior content-sized workstation could still leave an empty physiology panel before analysis and overflow vertically in transit view. This section supersedes its desktop scrolling behavior. At widths ≥1000 px and heights ≥650 px, the shell fits the actual viewport: header and case context have natural height; image/task space consumes the remaining height. Image, playback, reference controls, normal graph controls and sample metadata stay inside the window. Smaller/shorter screens retain document flow for readability.

A small `viewport-layout.mjs` measures available presentation dimensions with ResizeObserver and requestAnimationFrame. It sizes the image column from the actual frame aspect and available stage height, maintains a usable minimum width when linked readouts wrap, and derives Plotly height/width from graph space. It does not fetch data or modify clinical values. Observers/listeners are disposed on pagehide. Layout changes wait until hover/interval gestures finish so reflow cannot clear hover or cancel a release submission. Temporary hover uses the stable graph position readout; the full inspector opens for a persistent selection.

Before physiology exists, a verified extraction opens in Diameter. The unavailable Physiology tab is disabled until results exist; all supplied outcomes/reasons remain separate and unchanged. Choosing a graph never submits analysis. No placeholder clinical curve is fabricated.

Acquisition metadata and preview use a compact card, redundant single-acquisition paging count is suppressed, and the sample selector/navigation share a row. Transit metadata uses a compact grid with every supplied field retained. Planning controls sit beside the graph instead of stacking below it. The graph expands into unused space in simple views and contracts to accommodate sample details in transit view. Long technical disclosures or unusually long warning payloads can use accessible internal overflow; they are not clipped or discarded to enforce a screenshot. Normal desktop paths are tested for both document and panel scroll overflow, including final sample fields and reference controls.

Desktop acceptance sizes: 1280×720, 1366×768, 1920×985 (matching the owner's screenshots) and 1920×1080. Five new browser cases cover all clinical graph views at these sizes and practice planning. Exact coordinate, overlay, gesture, request ownership, debounce and export checks remain in the regression suite.

A transit-axis title wraps its three words in a graph below 200 px high, using the existing 11 px chart-text size so the full label fits. Final matching review images: [available extraction](screenshots/ui-single-page/available-extraction.png), [diameter](screenshots/ui-single-page/diameter.png), [transit](screenshots/ui-single-page/transit.png), [1280×720 transit](screenshots/ui-single-page/transit-1280.png), [planning](screenshots/ui-single-page/planning.png). The original white image background remains part of the source frame; the empty right-hand panel and below-window metadata shown in the owner's screenshots are corrected.

## Visible workflow navigation — 2026-12-14

The latest owner reference supersedes the collapsed workflow menu. Primary tasks stay visible in the header and are directly clickable: Case/acquisition, Trace, Extraction, Physiology, Planning and Review/export. Practice shows its five supported tasks and labels its local output Measured width. The reference's Deployment and actual Post-stent stages are not added; they remain unsupported contract scope.

The change removes an interaction before every stage choice and makes current/completed/unavailable states recognizable without opening a menu. Completed circles use a checkmark; the current step has an underline and heavier outline; disabled steps retain their capability-based explanation in the title and accessible status text. Native buttons preserve keyboard operation and focus. Availability and job submission rules are unchanged.

Desktop navigation shares the existing header height, preserving the single-page workspace. Narrower layouts show all steps in a separate wrapping header row rather than hiding them. Secondary image/audit details retain disclosures. This reflects the product priority: frequent task choices and meaningful next actions are exposed; cosmetic styling is secondary. Current captures: [clinical desktop](screenshots/ui-visible-workflow/clinical-desktop.png), [1280×720 planning](screenshots/ui-visible-workflow/clinical-planning-1280.png), [practice](screenshots/ui-visible-workflow/practice-1280.png).

## Authentication UX boundary — M0 design

No auth UI is implemented in M0. Future frontend work keeps the workstation's existing visual language: sign-in is a top-level redirect to the IdP, the case URL is preserved for return, and the authenticated page uses the gateway-owned `/api/v1/me` identity without adding fields to the frozen schema. Logout is an explicit POST action. 401 recovery preserves the case URL and clears protected views; 403 keeps the backend's ownership message; 503 is presented as infrastructure status, not a clinical error and not a redirect loop.

The page must not display admin capabilities, cross-operator case access, session-management controls or registration links unless those capabilities are explicitly approved. Session/CSRF bootstrap data is not rendered as clinical content. The login/logout design is specified in [AUTH_ARCHITECTURE.md](AUTH_ARCHITECTURE.md); browser acceptance is an M4 exit criterion.

## M4 authentication interaction — 2026-12-16

Keep clinical workflow/navigation/canvas/graphs intact. Add compact server-confirmed operator identity and Sign out in the existing header. Explicit signed-out and verification-failure states have clear Sign in/Reload actions; infrastructure failures do not redirect automatically. Unsupported synthetic operations remain disabled with a persistent capability explanation. Generic transport denials do not remove the selected case. Unconfirmed logout explains uncertainty and keeps the current view, while confirmed revocation removes protected content. Background work does not silently keep a session alive. Foreground restoration conceals the previous view until session verification completes. No new modal, admin console, password form, clinical interpretation or medical calculation is introduced.
