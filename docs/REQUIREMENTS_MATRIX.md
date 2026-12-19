# Requirements traceability matrix

Audit: 2026-12-10, baseline `60a5aa322bc1af243514706a3e760b5e785d7ace`.

This matrix transcribes every acceptance bullet from the 11 bundled use cases: 70 individually identified criteria, including separate Stage A/B sections in UC09. Original ZIP contract and all 11 use-case files have now been compared against the bundle; all acceptance text matches. None of the 11 use cases has complete browser acceptance evidence; do not reuse earlier whole-use-case completion counts.

Status describes implementation, not certification: **Implemented** = code path present with no specific gap found in this criterion; **Partial** = code exists with a confirmed gap/limitation; **Missing** = required behavior absent; **Unverified** = available observation insufficient to decide. A passing backend test does not verify browser rendering. The final column is always a pending acceptance check unless the evidence column explicitly reports it observed.

Evidence: **JS** = [cine.js](../apps/cathlab_demo/web/cine.js), **HTML** = [cine.html](../apps/cathlab_demo/web/cine.html), **CSS** = [cine.css](../apps/cathlab_demo/web/cine.css), **MOCK** = [mock_server/main.py](../apps/cathlab_demo/cine_package/mock_server/main.py). Numbers are baseline source lines. **M1-M10** = existing passing mock methods in [PROGRESS.md](PROGRESS.md); those are direct Python endpoint-function tests. Browser evidence is a limited manual walkthrough, not an automated suite.

Historical implementation inventory at the audit baseline: **5 missing**, **53 implemented**, **11 partial**, **1 unverified**. Total **70**. These are criterion-level source findings, not percentages of clinical readiness.

## Historical audit inventory

The UC01–UC11 rows below preserve the original audit source references and dispositions. Current criterion evidence is in the batch updates at the end.

## UC01 — case list and upload

Source: [UC01_case_list_and_upload.md](../apps/cathlab_demo/cine_package/use_cases/UC01_case_list_and_upload.md).

| ID | Exact acceptance criterion | Implementation | Code | Finding and existing evidence | Pending acceptance check |
|---|---|---|---|---|---|
| UC01-01 | Case list renders server-provided `derived_status` without local reinterpretation. | Missing | JS 120-138, 432-434 | No derived_status in list/header; browser confirmed header lacks status. | Replay server-derived empty/queued/processing/results strings unchanged. |
| UC01-02 | Case labels are operator-local; no patient-name field is introduced. | Implemented | HTML 23-27; JS 703-713 | Operator-local case label only; no patient-name field. Source inspection. | Create case with synthetic label; inspect UI/request for prohibited patient field. |
| UC01-03 | After upload, series metadata is shown using `quality_metrics_display` verbatim. | Implemented | JS 446-447 | quality_metrics_display assigned directly via textContent. M1 confirms upload metadata; UI not upload-tested. | Upload synthetic file; assert exact display string including punctuation. |
| UC01-04 | Archived, empty, and processing states are visually distinct. | Partial | JS 128-132, 433-434 | Archived caption exists; empty/processing distinction absent (CI-01). | Open archived/empty/processing cases; assert visible distinct states. |
| UC01-05 | Any non-2xx response renders the standard error envelope message. | Partial | JS 47-64, 89-118, 279-312 | JSON requests share RequestError; image errors bypass envelope; upload remediation/recovery incomplete. | Intercept non-2xx envelopes in every operation and check exact message plus safe action. |

## UC02 — precheck and frame scrubber

Source: [UC02_precheck_and_frame_scrubber.md](../apps/cathlab_demo/cine_package/use_cases/UC02_precheck_and_frame_scrubber.md).

| ID | Exact acceptance criterion | Implementation | Code | Finding and existing evidence | Pending acceptance check |
|---|---|---|---|---|---|
| UC02-01 | User can scrub smoothly through all 87 frames. | Partial | JS 279-320, 367-380 | Lazy adjacent frames and range exist; browser saw reference 16 but visible counter is one-based. Smooth all-frame performance unmeasured. | Scrub 0 through 86 rapidly; verify final frame, index and responsiveness. |
| UC02-02 | Lazy/preloaded frames do not block interaction. | Implemented | JS 279-312 | Image.decode async, frame/epoch/map guards, neighbor preload and bounded window. Source plus observed reference load. | Delay frame fetches; continue input and ignore stale decoded images. |
| UC02-03 | Precheck job shows `Queued`, then `Running` with stage/elapsed time, then `Complete`. | Missing | JS 383-395 | Queued and elapsed observed; actual stage omitted; completed precheck removed. | Observe precheck Queued -> Running(stage/elapsed) -> Complete with persistent terminal indication. |
| UC02-04 | No percent-complete indicator is shown. | Implemented | JS 391-395 | No percentage code in Cine job row; browser observed queue/elapsed. | Replay lifecycle and assert no fabricated percentage/progress bar. |
| UC02-05 | Passed pre-check is phrased as advisory, not as a guarantee of clinical compute success. | Partial | JS 383-389, 446-447 | Warnings copied; successful precheck disappears and no explicit passed advisory status. M3 tests backend warnings only. | Passed advisory copy visible without guarantee; warning/failed advisory still allows selection. |
| UC02-06 | A missing frame response renders a non-destructive error or placeholder. | Implemented | JS 304-311 | Decode failure clears image and provides non-destructive placeholder. Not browser-injected. | Return missing frame 404; keep case/controls available and change frame to recover. |

## UC03 — vessel selection

Source: [UC03_vessel_selection.md](../apps/cathlab_demo/cine_package/use_cases/UC03_vessel_selection.md).

| ID | Exact acceptance criterion | Implementation | Code | Finding and existing evidence | Pending acceptance check |
|---|---|---|---|---|---|
| UC03-01 | Each click echoes immediately as a local pending marker. | Implemented | JS 684-701 | Click appends pending marker and redraws; local pending vs accepted colors in drawFrame. Source only. | Click reference image and assert marker before delayed server reply. |
| UC03-02 | Markers are ordered proximal to distal and numbered or otherwise ordered visually. | Implemented | JS 345-351, 788-789 | Insertion order retained, main seeds numbered; branch labels distinct. No geometric reordering inference. | Click six ordered points; inspect ordering and numbers in request/overlay. |
| UC03-03 | At least six vessel seeds are required before submission. | Implemented | JS 453-459 | Confirm disabled below six main seeds; branch seeds excluded. M10 verifies backend rejection. | Try five main plus branches, then sixth main; assert submission gating. |
| UC03-04 | On success, pending markers are replaced by server-echoed seeds. | Implemented | JS 785-796 | Success replaces marks with server-echoed seeds, accepted flag; M1 confirms echo endpoint. | Return altered accepted coordinates; verify server echo replaces draft. |
| UC03-05 | On 422, validation copy is shown inline and the selection remains editable. | Implemented | JS 89-96, 785-796 | Selection act has selection-notices target, preserves marks on rejection. M10 backend rejection passes. | Inject 422 with message; see inline copy and keep editable pending points. |
| UC03-06 | Out-of-bounds coordinates are rejected using the 512×512 frame bounds. | Implemented | JS 686-691 | Uses natural Canvas bounds/inverse contained fit; backend 512 bounds tested by M10. | Click letterbox/outside image and replay out-of-bounds 422; test resize and DPR. |
| UC03-07 | Re-selection increments `analysis_version`; old results/extraction displays are cleared or marked superseded. | Implemented | JS 141-151, 187-200, 794 | Accepted refresh sees version change, clears downstream artifacts/ledger. M10 verifies backend gate. | Accept re-selection after results/simulation/provenance; old version cannot remain active. |

## UC04 — stage a extraction display

Source: [UC04_stage_a_extraction_display.md](../apps/cathlab_demo/cine_package/use_cases/UC04_stage_a_extraction_display.md).

| ID | Exact acceptance criterion | Implementation | Code | Finding and existing evidence | Pending acceptance check |
|---|---|---|---|---|---|
| UC04-01 | Centerline overlay aligns with the dark/contrasted vessel path on frame 16. | Unverified | JS 322-337; oracle geometry | Reference image and centerline visibly present; dark proximal segment seen. Exact alignment along entire vessel lacks pixel/interaction assertions. | Measure overlay registration on frame 16 across sizes; compare supplied coordinates directly. |
| UC04-02 | The UI states or implies that pixel overlay coordinates are reference-frame coordinates. | Implemented | JS 326-327, 601 | Reference-frame equality gates geometry; diameter plot note names reference. Browser reference view observed. | Switch 16 -> other frame; overlay disappears and reference notice remains available. |
| UC04-03 | Diameter plot x-axis uses arc length in mm; y-axis may use geometric mm. | Implemented | JS 597-601 | Diameter trace uses supplied arc_length_mm/diameter_mm, mm axes. Source; M1 checks backend array length. | Open diameter tab; verify axes and exact plotted arrays. |
| UC04-04 | TIC plot y-axis is normalized intensity, never pressure. | Implemented | JS 604-608 | TIC x uses frame index/fps and y normalized contrast intensity. Source. | Open transit; assert time/intensity axes and no pressure labeling. |
| UC04-05 | User can select or hover a TIC sample and see its sample kind/arc fraction/quality. | Partial | JS 511-515, 609-613 | Kind in selector, quality in note; arc_fraction omitted. No TIC-position hover mapping. | Select each sample; inspect kind, exact arc fraction and quality. |
| UC04-06 | Arrival, time-to-peak, and MTT may be shown as extraction metrics with units seconds. | Implemented | JS 609-612 | Finite arrival/time-to-peak/MTT rendered with seconds; nulls omitted. | Replay finite/null timing fields and inspect units/no invented numbers. |
| UC04-07 | `missing` or `degraded` sample quality is visually distinct if present. | Missing | JS 606-613; CSS | Quality only humanized text; no missing/degraded-specific visual treatment; current fixtures all good. | Replay missing/degraded samples; distinct text/icon/style and safe plot/timing handling. |

## UC05 — results curve display

Source: [UC05_results_curve_display.md](../apps/cathlab_demo/cine_package/use_cases/UC05_results_curve_display.md).

| ID | Exact acceptance criterion | Implementation | Code | Finding and existing evidence | Pending acceptance check |
|---|---|---|---|---|---|
| UC05-01 | Curve renders as a shape/profile over vessel arc length. | Implemented | JS 572-583 | Baseline uses backend arc/curve directly; browser completed curve observed. | Compare Plotly series to supplied shape/arc without normalization. |
| UC05-02 | CI band renders behind or around the main curve. | Implemented | JS 576-581 | CI filled behind baseline, hover skipped. Browser baseline/band inspected. | Check band ordering/extent and suppression of CI hover values. |
| UC05-03 | Vertical axis is unitless or labeled as relative disturbance/loss distribution. | Implemented | JS 563, 625-627 | Relative pressure loss title, no units or numeric y tick labels; browser observed. | Inspect axes/DOM and hover for pressure units or numeric index interpretation. |
| UC05-04 | Horizontal hover may show arc position in mm. | Implemented | JS 574, 632-638 | Position-only hover and mm along-vessel message. | Hover multiple samples; allowed mm location visible. |
| UC05-05 | Hover must not show numeric curve values. | Implemented | JS 574-581 | Curve tooltip omits y; confidence band hover skipped. Source not hover-tested. | Inspect all baseline/CI/simulated hover labels for numeric physiology leaks. |
| UC05-06 | No distal scalar, aggregate index, pressure unit, or fused score appears anywhere. | Implemented | JS 493-505, 572-640 | No scalar score UI found in Cine paths; report artifact handled separately under UC11. | Inspect all views/errors/tooltips for pressure/distal/fused/aggregate values. |
| UC05-07 | Initial landing interval is visible on the curve using `landing_interval` from the response. | Missing | JS 590-595 | Initial interval stored on fetch but rectangle only when planning/simulation selected; browser confirmed. | First baseline render must include response landing_interval before Plan stent interaction. |
| UC05-08 | Residual and envelope panels render only the fields supplied by the API. | Partial | JS 493-505 | Uses supplied residual/envelope fields, but synthesized absence text and field-null behavior need review (CI-10). | Replay success/partial/null/lever cases; only supplied fields/approved interpretation appear. |

## UC06 — landing zone drag

Source: [UC06_landing_zone_drag.md](../apps/cathlab_demo/cine_package/use_cases/UC06_landing_zone_drag.md).

| ID | Exact acceptance criterion | Implementation | Code | Finding and existing evidence | Pending acceptance check |
|---|---|---|---|---|---|
| UC06-01 | An interval covering approximately 26.344–41.001 mm returns `clears_focal: true`. | Implemented | JS 664-681; MOCK 546-565 | Synchronous API response owns clearance. M9 confirms covering 26-42 interval true; exact endpoint example untested. | Use approximately 26.344-41.001; assert clears_focal from server and updated panels. |
| UC06-02 | The short interval around the throat returns `clears_focal: false`. | Implemented | JS 664-681; MOCK 546-565 | M9 confirms 31-35 interval false; UI does not infer clearance. | Use short 31.3-35.3 interval; assert returned false and panels. |
| UC06-03 | `EVAL.INTERVAL_DOES_NOT_CLEAR` renders inline near the interval control, not as a global error banner. | Implemented | JS 676-679 | API notices rendered in landing-notices; errors target same control. | Return EVAL.INTERVAL_DOES_NOT_CLEAR; assert inline info, not global/error banner. |
| UC06-04 | Inverted or impossible intervals are rejected or safely ignored. | Implemented | JS 527-530; HTML range defaults; MOCK 552-554 | Range controls constrain relative endpoints; proximal has default minimum zero, distal maximum vessel length. Backend rejects inverted/out-of-vessel intervals in source. | Try inverted, negative and beyond-vessel input via UI/API; assert rejection or safe clamping and inline copy. |
| UC06-05 | The baseline curve remains visible and does not refetch unnecessarily during drag. | Implemented | JS 651-681 | Local plot scheduling on input; release change calls synchronous POST after 300 ms, no baseline refetch. Source only. | Track network during moves/release; baseline stays visible; one POST after >=300 ms and latest response wins. |

## UC07 — virtual stent overlay

Source: [UC07_virtual_stent_overlay.md](../apps/cathlab_demo/cine_package/use_cases/UC07_virtual_stent_overlay.md).

| ID | Exact acceptance criterion | Implementation | Code | Finding and existing evidence | Pending acceptance check |
|---|---|---|---|---|---|
| UC07-01 | Virtual-stent controls are disabled until baseline results exist for the current analysis version. | Implemented | JS 26, 519-521, 483-484 | Planning hidden unless eligible current result; outputs clear on version change. M10 backend invalidation. | Before baseline/after re-selection no simulation submission; current successful/partial curve enables. |
| UC07-02 | Stent diameter input is bounded to the API rule: greater than 0.5 and at most 6.0 mm. | Implemented | HTML 154; JS 538-540; MOCK 593-595 | HTML bounds plus explicit >0.5 check; backend enforces <=6.0. OAS syntax issue CI-15. | Test 0.5 rejected, just above allowed, 6 allowed, >6 rejected; inline server validation. |
| UC07-03 | `stage_v` job shows stage plus elapsed time, never percent. | Missing | JS 391-405 | Stage V uses common row, omits backend stage even though elapsed is shown; no percent. | Run Stage V; show forward_solve and elapsed, no percentage. |
| UC07-04 | Simulated curve is visually distinct from baseline at all times. | Implemented | JS 584-587 | Simulated dashed teal vs solid baseline; only matching axes/label records used. M8 tests records, not visual. | Complete simulation and inspect line styles in comparison view. |
| UC07-05 | The word or label `Simulated` is persistent, not only a hover tooltip. | Implemented | JS 585, 542, 623 | Persistent Simulated legend and comparison option; source only. | Assert word Simulated without hover, including selected record and narrow viewport. |
| UC07-06 | User can compare multiple virtual-stent records by parameter set. | Implemented | JS 540-544, 831-834 | Parameter-labeled record selector, individual overlay; M8 verifies distinct backend records. | Run two parameter sets; switch records and verify correct params/curve. |
| UC07-07 | `labeled_simulated` is always true; if false/missing, treat the payload as invalid and escalate. | Implemented | JS 215-224 | Strict true check, axes/length checks, invalid-response notice; source only. | Inject false/missing label/mismatched axis; reject and display explicit payload issue. |

## UC08 — no call neutral rendering

Source: [UC08_no_call_neutral_rendering.md](../apps/cathlab_demo/cine_package/use_cases/UC08_no_call_neutral_rendering.md).

| ID | Exact acceptance criterion | Implementation | Code | Finding and existing evidence | Pending acceptance check |
|---|---|---|---|---|---|
| UC08-01 | `no_call` renders as neutral information, for example a gray/neutral badge. | Implemented | JS 497-499; CSS #no-call | Neutral no-call message and styling; M5 backend category/outcome passes. No browser no_call replay yet. | S08 full flow: neutral badge, successful completion. |
| UC08-02 | No red error styling is used. | Implemented | CSS #no-call; JS 497-499 | Neutral background, no failure class solely for category. | Inspect computed class/style for no_call. |
| UC08-03 | No failure banner is shown solely because residual is `no_call`. | Implemented | JS 493-505 | Residual category does not call failure; valid result remains eligible. | No failure banner triggered solely by no_call. |
| UC08-04 | Copy does not imply that the operator must retry. | Implemented | JS 498-499 | Sanctioned phrase No confident classification; no retry instruction generated for category. | Inspect surrounding copy/actions for implied forced retry. |
| UC08-05 | The rest of the valid results, including curve and envelope, remain visible. | Implemented | JS 26, 493-505, 572-583 | Eligibility depends on curve/outcome, not no_call; M5 confirms envelope/report retention. | Curve/envelope still present with no_call before/after landing update. |
| UC08-06 | UI copy distinguishes "system could not confidently classify" from "computation failed" only using API-provided copy. | Implemented | JS 498-499; behavior notes section 3 | Uses explicitly permitted no-call phrase; other reasons textContent from API. | Compare copy to behavior notes/API; distinguish true compute failure without invented interpretation. |

## UC09 — hard stop failures

Source: [UC09_hard_stop_failures.md](../apps/cathlab_demo/cine_package/use_cases/UC09_hard_stop_failures.md).

| ID | Exact acceptance criterion | Implementation | Code | Finding and existing evidence | Pending acceptance check |
|---|---|---|---|---|---|
| UC09-01 | Render `user_message` and remediation verbatim. | Implemented | JS 75-86, 418-421 | Reason user_message/remediation textContent verbatim; M4 backend reason codes. | S05 hard-stop exact copy/remediation visible. |
| UC09-02 | Use prominent hard-stop styling. | Implemented | JS 79-80; CSS .notice.hard_stop | Reason severity controls prominent hard-stop style. | Check non-dismissible hard stop remains until new version. |
| UC09-03 | Do not show a retry button. | Implemented | JS 426-486; HTML controls | No retry control present for Stage A hard stop; run-extraction hidden/disabled by severity. | S05/S06 cannot retry same stopped chain through UI. |
| UC09-04 | Keep Stage B, results, and virtual-stent controls disabled. | Implemented | JS 465-484, 26 | No extraction/result after failed gate; Stage B and simulation disabled/hidden; M4 backend gate. | Try keyboard/click actions after Stage A failure; results/Stage V unavailable. |
| UC09-05 | Offer only semantically new actions where available, such as re-select vessel or use a different acquisition. | Implemented | JS 451-452, 479 | Edit trace/new upload are available as new semantic actions. | S05 choose new selection/acquisition; new chain can proceed. |
| UC09-06 | Stage B failure renders as an analysis failure, distinct from Stage A extraction hard stop. | Implemented | JS 35-36, 383-421, 478-481 | Stage B reason severity/error vs Stage A hard stop/titles; M4 backend inversion failure. | S07 distinguish analysis failure from extraction stop and infrastructure. |
| UC09-07 | Extraction data may remain viewable if the product copy allows it, but results/virtual-stent controls remain disabled. | Implemented | JS 195-203, 468-484 | Stage A extraction retained after Stage B failure; results/planning remain unavailable. | S07 inspect extraction then verify no results/simulation until valid new analysis. |
| UC09-08 | Error copy comes from the API verbatim. | Implemented | JS 75-86, 418-421 | Same verbatim renderer for Stage B errors. | S07 exact API user_message/remediation without paraphrase. |

## UC10 — invalid input ordering cancel system

Source: [UC10_invalid_input_ordering_cancel_system.md](../apps/cathlab_demo/cine_package/use_cases/UC10_invalid_input_ordering_cancel_system.md).

| ID | Exact acceptance criterion | Implementation | Code | Finding and existing evidence | Pending acceptance check |
|---|---|---|---|---|---|
| UC10-01 | Validation errors render inline near the offending control. | Partial | JS 89-96, 719-732, 785-796, 828-830 | Selection/simulation/landing have targets; upload/create-case use global notice. M10 backend validation only. | 422 on each offending control including upload and diameter; preserve editability. |
| UC10-02 | Ordering errors refresh case/job state and disable the inappropriate control. | Partial | JS 108-112, 182-225, 465-473 | 409 in act refreshes state; correct disablement undermined by series ownership and poll errors. | S17 stale/early submit -> refresh case/jobs and disable wrong action; no compensating local state. |
| UC10-03 | Cancellation never assumes success immediately; UI keeps polling. | Implemented | JS 406-414, 229-270 | Cancel does not assign terminal state; finally watch; M6 backend terminal confirms. | S11 cancel/complete race and temporary failure, keep polling final server state. |
| UC10-04 | System unavailable is a neutral infrastructure banner, not a clinical/data failure. | Implemented | JS 79-80, 89-98, 427-428, 876-883 | System-origin notices neutral; health/503 banner. M7 backend health/submission tests. | S12 unreachable/compute false/timeout; no clinical-data blame or red clinical failure styling. |
| UC10-05 | All non-2xx responses use the shared error-envelope rendering path. | Partial | JS 47-64, 89-118, 279-312 | Shared JSON envelope path exists, but image loads bypass; some recovery missing; poll errors global. | All documented non-2xx request contexts, including frames/auth and malformed envelopes. |

## UC11 — provenance and report

Source: [UC11_provenance_and_report.md](../apps/cathlab_demo/cine_package/use_cases/UC11_provenance_and_report.md).

| ID | Exact acceptance criterion | Implementation | Code | Finding and existing evidence | Pending acceptance check |
|---|---|---|---|---|---|
| UC11-01 | Provenance is presented as audit/traceability information, not as a second clinical results page. | Partial | HTML 163-170; JS 836-855 | Ledger selects audit fields; inaccessible normally and omits schema_versions. Browser confirmed hidden. | Normal product provenance accessible; audit framing and safe field allowlist. |
| UC11-02 | Hashes are rendered as opaque identifiers with copy-to-clipboard behavior if desired. | Implemented | JS 842-852 | Opaque primitive hashes rendered without interpretation; clipboard optional and absent. | Show exact opaque identifiers without inferred content. |
| UC11-03 | Internal artifact names may appear only if already present in the API payload; do not infer or reconstruct internal content. | Partial | JS 842-852; MOCK 636-641 | Only selected supplied ledger fields/hash keys; arbitrary string values not sanitized for paths/stack traces. Static fixture provenance not analysis-specific. | Malformed API machine-path/stack content withheld/escalated; do not reconstruct internals. |
| UC11-04 | Report export is clearly associated with the correct `analysis_version`. | Implemented | JS 857-866 | Report checks current analysis_version and filename includes it; M1/M5 backend export checks. | Download JSON; verify correct captured case/version, result and provenance without stale response race. |
| UC11-05 | Re-selection or a new analysis version invalidates/supersedes old report/provenance views. | Implemented | JS 141-150, 187, 794 | Version change clears outputs and hides/empties ledger. Source; M10 backend version gates. | Re-select/open new case while audit/export in flight; no previous ledger/report presented current. |
| UC11-06 | No dimensional pressure or scalar/fused physiology value appears in the report view. | Implemented | JS 842-865; API report schema | Audit fields selected; valid backend report downloaded unchanged; no custom pressure/scalar UI. Plot arrays are contract-defined export content. | Assert report schema/forbidden keys and safe view; retain allowed backend plotting arrays rather than silently redacting artifact. |

## Additional official checks and scope requirements

These supplement the 70 bullets and are not included in the inventory count above.

| ID | Requirement/source | Current implementation and evidence | Pending verification / phase |
|---|---|---|---|
| UC03-T1 | Oracle acceptance test: accepted true | M1 asserts accepted selection in happy flow; click/accept UI source present | Browser submit six reference seeds; accepted true |
| UC03-T2 | Six server-echoed vessel seeds | M1 exact seed echo assertion | Browser overlay reflects echoed coordinates/IDs in order |
| UC03-T3 | Empty branch_seeds for oracle | Fixture supplies empty branches; source echoes response; no separate browser assertion | Assert outgoing/returned branches remain empty in oracle case |
| UC03-T4 | Non-empty selection_hash | Mock hashes canonical selection; no existing explicit hash assertion | HTTP/browser response has non-empty opaque hash; no local hash reconstruction |
| UC03-T5 | validation.valid true | Mock returns true on success; frontend acceptance uses accepted flag | Assert both accepted and validation.valid, capture inconsistent payload for owner |
| X01 | UC04 goal/fixture: geometry landmarks | Missing: supplied 10 landmarks never read by frontend | Phase 1C; render supplied indexes/fractions safely on reference image/diameter context |
| X02 | UC06 behavior: release + debounce >=300 ms | Present: input updates preview; change schedules 300 ms POST | Browser request-count/timing assertion; keyboard change behavior too |
| X03 | UC06 response updates residual/envelope | Present: state.evaluation then renderResults; no browser evaluation tested | Mock covering/noncovering responses and updated panels |
| X04 | UC06 baseline independent of Stage V | Mostly present: active Stage V does not gate sliders; global busy briefly blocks inputs during submission | Test continued dragging throughout queued/running simulation and stale responses |
| X05 | UC03/narrative branch roles and grouping | Present: three typed roles, branch group input, colored B labels; no group role-specific glyph or editing | Browser request/overlay grouping; malformed roles rejected by real backend, CI-17 mock limit |
| X06 | State machine complete-indeterminate | Partial: neutral placeholder, but reasons/new-analysis recovery gaps (CI-09) | Phase 1C response replay with has_curve false, approved reasons and new-analysis action |
| X07 | Case/series/version isolation | Partial: epoch and extraction series guards present; jobs omit series binding, broad precheck filtering (CI-08/11) | Phase 1A; delayed case/series switch and owner clarification |
| X08 | HTTP 401 return to SSO | Configured live JSON calls support return_to; frames bypass helper; config absent in fixture mode | Phase 1B live gateway-style interception; do not assert live SSO tested |
| X09 | HTTP 403/404 recovery | Missing hide-case/return-list actions; per-frame placeholder intentionally distinct | Phase 1B endpoint-aware recovery |
| X10 | HTTP 413/422 upload remediation | Partial generic global message; no inline upload remediation target | Phase 1B invalid file/size replay with exact API message/remediation |
| X11 | Temporary polling failure recovery | Missing: watch exits catch, health recovery does not resume jobs | Phase 1A reconnect/retry tests without duplicate mutations |
| X12 | Hard-stop persistence until superseded | Source renders latest reason; no dismiss control; series/version context not proven | S05/S06 with refresh/reload/new acquisition and explicit supersession |
| X13 | System versus persistence failure severity | Source treats system origin and integrity mismatch as neutral; other persistence errors remain prominent | Review reason severity/origin policy for all registry entries; do not infer origin from status alone |
| X14 | No percent or pressure/scalar values anywhere | Source found no such Cine readouts; static validator scans only specified oracle keys | Full DOM/tooltips/report-view checks, malformed payload escalation, approved artifact export |
| X15 | Mock-only controls separated | Source testView gated by synthetic_mock and ?test=1; 3 live tests confirm no live mock endpoints | Browser confirm hidden in normal/live, visible only synthetic test mode |

## Scenario traceability

All 17 scenario READMEs and numbered JSON payloads were inspected. They have not all been replayed through a browser. Mode names are not equivalent to full fixture-sequence coverage. Existing evidence below is limited to the named passing Python methods/manual happy-path observation.

| ID | Fixture directory suffix | Mock access | Existing evidence | Required browser evidence |
|---|---|---|---|---|
| S01 | happy_s0 | happy seeded case | M1; manual seeded Stage B/reference/results walkthrough; HTTP smoke | Full create/upload/precheck/seed/A/B/landing/report journey, all criteria |
| S02 | happy_s1 | happy_s1 | M2 asserts baseline fixture and simulation arc axis | Same UI behavior, no pressure-step/scalar leakage |
| S03 | precheck_low_fps | precheck_low_fps | M3 advisory warning and allowed selection; source Stage A low FPS stop | Warning verbatim/advisory, selection allowed, Stage A terminal gate |
| S04 | precheck_motion | precheck_motion | M3 warning and selection | Warning styling/copy, continued interaction |
| S05 | stage_a_tic_failed | stage_a_tic_failed | M4 Failed reason/results gate | No retry, new selection/acquisition allowed, no downstream controls |
| S06 | stage_a_diameter_failed | stage_a_diameter_failed | M4 Failed reason/results gate | Diameter-specific hard-stop copy and workflow |
| S07 | inversion_failed | inversion_failed | M4 Stage B failure | Distinct analysis failure, extraction retained, results unavailable |
| S08 | no_call | no_call | M5 success/neutral data retained/export consistency | Neutral UI without retry/error; curve/envelope stay visible |
| S09 | partial_result | partial_result | M5 null envelope/result/report consistency | Warning copy and partial outputs; no fabricated missing field semantics |
| S10 | in_progress | Natural mock timing, queue position always 1; replay needed for 3 -> 1 | M6 tests Queued idempotence only; manual Queued/Running observed | Ordered queue 3 -> 1 -> actual stages/elapsed, terminal display; no percent |
| S11 | cancelled | Cancel endpoint, no dedicated mode | M6 cancellation terminal | UI keeps polling, Complete-before-cancel and transient fault races |
| S12 | system_failure | system_down / system_timeout | M7 fleet unavailable; M4 timeout | Neutral infrastructure banner, exact API remediation, recovery |
| S13 | virtual_stent | happy plus virtual-stent endpoint | M8 record publication/parameter identity; M2 shared axis | Stage/elapsed, persistent Simulated/dashed comparison, multiple params |
| S14 | landing_zone_drag | happy plus landing-zone endpoint | M9 covering/noncovering backend response | Release debounce/network count, local preview, inline notice, no refetch |
| S15 | hashgate_failure | hashgate_failure | M4 integrity failure | Administrator remediation/system origin, blocked compute, no unsafe retry |
| S16 | invalid_selection | happy plus malformed selection POST | M10 too few/out-of-bounds checks; stale fixture frame_size 64 noted | Inline 422, editability, main vs branch count, natural 512 bounds |
| S17 | ordering_violation | happy plus early Stage B POST | M10 Stage B rejected after re-selection | Correct disablement and 409 refresh/recovery, no local state fabrication |

Additional scenarios absent from these fixtures: Complete+indeterminate, missing/degraded TIC, invalid simulation disclosure/axes, bad uploads/size, session expiry/ownership, missing-case/frame distinction, delayed/reordered responses and multi-acquisition races. They require new test-only response replay/interception in approved implementation phases, not changes to product clinical logic.

## Broader usability inventory (separate from acceptance-bullet count)

| Feature | Current Cine implementation | Planned phase |
|---|---|---|
| Playback/pause and metadata FPS | Missing; scrub/previous/next only | 2 |
| Zoom/pan/display brightness/contrast/reset/fullscreen | Missing | 2 |
| Individual seed dragging/deletion and redo | Missing; undo-last and clear exist | 3 |
| Branch role/group editing | Capture exists, individual editing absent | 3 |
| Shared persistent vessel selection | Missing; only graph hover -> image point, cleared on unhover | 4 |
| Image click -> corresponding graphs/readout | Missing; image clicks only add draft seeds during tracing | 4 |
| Direct graph interval handles | Missing; accessible release-based range sliders exist | 5, subject to CI-16 clarification |
| Landing/stent-region image highlight | Missing; centerline/hover point only | 5 |
| Persistent workflow stages/viewer toolbar | Missing; existing compact light two-column shell | 6 |
| Maintainable isolated modules | Partial: one 909-line Cine module plus shared styles/server asset utility coupling | Small seams in 1A; completion in 7 |
| Automated browser acceptance suite | Missing; manual happy-path inspection only | Begins in 1; full review in 8 |
| Real DICOM/SSO/backend integration | Unverified, external backend absent; separate prototype does not satisfy this | 9 |

No feature is certified clinically ready by this audit. See [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) for dependencies, [CONTRACT_ISSUES.md](CONTRACT_ISSUES.md) for mismatches, and [PROGRESS.md](PROGRESS.md) for commands and honest evidence limits.

## Original acceptance-criterion reconciliation

Checked each acceptance bullet from the original `docs/ui_intern_package.zip` use-case entries against this matrix, not just filenames or counts. All 70 original bullets are present, with no unmapped criterion. Per-file counts: UC01 5, UC02 6, UC03 7, UC04 7, UC05 8, UC06 5, UC07 7, UC08 6, UC09 8 (5 Stage A + 3 Stage B), UC10 5, UC11 6. The five UC03 acceptance-test outputs and cross-cutting behavior requirements are already separately mapped above. No implementation status was upgraded solely because the original resources arrived. Current inventory remains 53 implemented in source, 11 partial, 5 missing, 1 unverified; browser acceptance is still incomplete.

## Wireframe reconciliation (all PDF pages visually reviewed)

Classification: **Mandatory** means supported by the frozen handoff; **Usability** is a broader frontend improvement; **Unsupported** needs approved backend/product support; **Conflict** is superseded by the frozen v1 rules. PDF numbers below are physical pages, not screen labels.

| ID | Page / observed requirement | Classification and existing coverage | Plan / acceptance implication |
|---|---|---|---|
| WF01 | 1: blank page | No requirement | No missing screen inferred from blank page |
| WF02 | 2: four acquisition thumbnails with usable, low-FPS, presentation-only states | Usability: acquisition gallery/context; Mandatory: verbatim supplied quality/warnings, series isolation (UC01/02, X07) | Add gallery/context to Phase 6; do not infer suitability or create local gates from thumbnails |
| WF03 | 2: FPS, raw pixels, two angles, wash-in checks | FPS/quality display supported; other dedicated checks Unsupported, CI-25 | Show supplied quality text/reasons only; request backend fields before separate check indicators |
| WF04 | 2: Case -> Physiology -> Landing Size -> Deployment -> Post navigation | Usability: visible stage/context; deployment/post Unsupported | Phase 6 uses actual v1 journey; no dead deployment/post buttons implying implemented clinical stages |
| WF05 | 3: reference frame labeled End diastole, Accept trace, locked Physiology with trace-not-accepted explanation | Mandatory: accepted typed seeds/version and Stage A/B ordering (UC03/X07); Usability: explicit reference/accepted status and disabled reason; automatic cardiac phase Unsupported | Phases 2/3/6 make operator frame identity and accepted state visible; never label an arbitrary frame end diastole automatically |
| WF06 | 3: cine playback, frame/FPS readout and coordinate panel built after acceptance | Playback Usability Phase 2; coordinate feedback Usability Phase 4; mandatory original pixel seed/reference association already covered | Add explicit selection/coordinate readiness feedback without inventing a new clinical coordinate or local extraction |
| WF07 | 4: high-certainty focal transit-slope spike, numeric interval, numeric vertical axis | Conflict: v1 uses cumulative non-dimensional supplied profile without numeric physiology readouts; certainty interpretation Unsupported | UC05 suppression and API-only copy prevail; no UI thresholds or recreated spike graph |
| WF08 | 4: Abstain, disagreeing runs, low certainty; Mark landing/Defer disabled but Wire vessel available | Unsupported clinical semantics; Conflict if equated to successful no_call | CI-26: do not translate Abstain into no_call/Failed/indeterminate. S08 must retain valid curve/envelope; use server state for gates |
| WF09 | 5: interval endpoints on graph and corresponding image ticks, selected span; Land outside the spike | Usability: linked endpoints/region and direct handles Phase 5; Mandatory: server initial interval and evaluation (UC05-07); clinical instruction Conflict/Unsupported | Test graph/image endpoints share backend arc mapping; only server evaluates clearance, no local spike detection |
| WF10 | 5: reference diameter 2.7-3.1 mm and Medium certainty/weak edge prior | Geometric diameter allowed if supplied, but recommended range/certainty Unsupported | CI-27: no local percentile/reference sizing or certainty derivation; request explicit approved backend field if needed |
| WF11 | 6: dashed Pre vs solid Post, treated segment, resolved/persistent spike states | Actual pre/post clinical comparison Unsupported by v1; baseline vs Simulated comparison Mandatory UC07 is different | CI-28: never relabel simulated curve Post or infer treatment success. Phase 9 needs a separately specified real post-stent workflow |
| WF12 | 4-6: Wire vessel, Defer, Review deployment, Stop, Image if unsure, Post-dilate or image | Treatment recommendations Conflict with frozen prohibitions; deployment actions Unsupported | Exclude these clinical actions from v1 UI. Obtain owner-approved scope/copy before any future stage |

The wireframe does not establish numeric thresholds, automatic cardiac-phase algorithms, exact hit targets, point-drag mechanics, undo/redo, zoom/pan, or brightness/contrast implementation. Those interaction improvements derive from the broader user objective and existing plan, not hidden mandatory PDF acceptance criteria.

## Batch 1A evidence update

The original criterion text and earlier source-line references remain the audit baseline; line numbers have moved after extraction. Use named functions/modules and the tests below for current ownership behavior. No whole UC is declared fully accepted by these batch tests. The earlier 70-row inventory is an audit snapshot, not a claim that all current browser acceptance is complete.

| Matrix area | Current change | Executable evidence |
|---|---|---|
| X07 / UC03-07 / UC11-05 | Frozen context includes case, series, version, epoch, selection generation and archive; stale artifact application blocked | ownership helper context tests; browser late case, acquisition/extraction, physiology, re-selection and simulation tests |
| UC02-02 / UC02-06 | Existing lazy frame behavior retained; obsolete frame decode cannot paint current viewport | Browser late frame test (missing-frame recovery itself not expanded in 1A) |
| X11 / polling part of UC10-05 | Transient status/reconciliation failures retry GETs with 15-second capped backoff; no mutation replay | Helper backoff test; browser temporary interruption/recovery with one POST |
| UC10-03 | Cancellation does not assign terminal status optimistically | Browser Cancelled and Complete race cases both poll final truth |
| UC06-05 / X02-X04 | Release debounce and local baseline retained; sequence/context reject old landing results | Browser two releases completed out of order, then context switch while request pending |
| UC11-04/05 | Audit/export requests capture original context and reject stale continuations | Browser delayed provenance/report while changing cases; no stale download |
| X07 automatic chaining | Stage B uses verified submitted Stage A context; original selection/generation must still own it | Browser original chain submits once; acquisition switch prevents Stage B |
| X07 CI-08 fallback | Unknown jobs shown as case-level/unverified; cannot enable acquisition compute; multi-acquisition simulation disabled | Browser unknown job gating and multi-acquisition simulation-disable tests; helper ignores private metadata |
| Archive/session cleanup | Obsolete timers/controllers and follow-up tasks stopped; no navigation-era finally unlock | Browser archive, pagehide/double-submit and 401 session-expiry cases |

These tests establish the named asynchronous paths only. They do not verify all UC01-UC11 criteria, clinical results, real SSO, all 17 scenarios, all HTTP recovery variants, or production multi-client backend lineage. Batches 1B onward remain pending.

## Batch 1B criterion evidence

The entries below update the applicable audit rows. They record specific assertions against the shipped page with synthetic interception. Whole-use-case disposition still depends on the remaining criteria.

| Criterion | Batch 1B disposition | Browser evidence |
|---|---|---|
| UC01-01, UC01-04 | Verified for the displayed states | Case list and detail show the supplied status verbatim. Empty, processing, results available, and archived badges are visually distinct. |
| UC01-05 | Verified for configured and unavailable sign-in, inaccessible and missing cases, upload rejection, and malformed envelopes | Cases remain selectable after a different case is denied or missing. Upload message and remediation appear inline. Unexpected response bodies use neutral copy. |
| UC02-01, UC02-02, UC02-06 | Frame indexing and missing-frame recovery verified | Canonical frames 0, 16, and 86, reference return, rapid/delayed scrub isolation, and recovery by choosing another frame. Full cine playback performance is outside this check. |
| UC02-03, UC02-04, UC02-05 | Lifecycle and advisory paths verified | Queued position, Running stage and fractional seconds, successful/warning Complete and failed advisory paths. The warning and remediation are rendered verbatim and vessel selection remains available. |
| UC07-03 | Verified for the Stage V lifecycle fields | Simulation displays Queued position, Running stage and seconds, then Complete. Job elements contain no fabricated percentage. |
| UC10-01, X10 | Inline error paths verified for tested operations | Upload 413 and 422, and 422 for case creation, pre-check, vessel selection, analysis, landing and simulation. Label, draft seeds and diameter survive rejection. |
| UC10-02 | Ordering conflict and endpoint-specific rebound verified | 409 refreshes case/jobs and blocks the contradicted action. Missing report preserves the case. Missing case returns to filtered case list. |
| UC10-03, UC10-04, X11 | Prior polling safeguards retained, neutral infrastructure feedback verified | Both cancellation races, temporary poll interruption, and 503 submission with neutral backend copy. |
| X08, X09 | Verified against synthetic responses | Configured SSO redirect preserves return path and query. Unavailable login clears the workspace. 403 hides inaccessible case from the current session, including when access is revoked during use. Late mutation errors from another case are ignored. |

S03 and S04 advisory behavior and S10/S17 lifecycle/ordering have focused synthetic checks. This batch does not execute every original scenario end to end. See the earlier scenario matrix for pending evidence.

## Current criterion progress after Batch 1C

The source behavior and specific browser assertions below supersede corresponding historical findings. Batch 1A and 1B sections remain the current evidence for ownership, polling, status and recovery. Full product acceptance and real-backend validation remain pending.

| Criteria | Implemented source behavior | Executed or remaining acceptance evidence |
|---|---|---|
| UC04-01–02, X01 | Native detector pixels, reference frame and dimension guards, numbered ordinal-to-supplied-landmark key. Fall back from absent landmark index to nearest existing projected point by supplied arc fraction. Invalid points break the path. | Pixel checks against the synthetic frame, screenshot coordinate checks at two viewport sizes and DPR 1/2, unrelated-frame and version/case/series switching. This does not certify anatomical accuracy. |
| UC04-03 | Plot supplied arc and diameter without transforms on sample values. Null and invalid samples produce gaps. | Browser checks exact arrays, rendered mm titles, real pointer hover and highlighted image pixels. Browser and helper checks cover absent geometry, invalid arrays and isolated gaps. |
| UC04-04–07 | Sample kind, supplied arc fraction, quality text and distinct styling. Convert the supplied frame/timebase to seconds. Omit unavailable timing fields. | Browser checks actual time and normalized intensity axes, exact samples and times, selection, good/degraded/missing quality and null/omitted timings. |
| UC05-01–02 | Plot supplied physiology arrays and confidence bounds behind the baseline. | S01/S02 browser replay checks visible paths, exact arrays, bound order and fill. |
| UC05-03–06 | Unitless loss axis with numeric y ticks hidden. Position-only hover on baseline and simulation. | Browser checks SVG titles, ticks, legends and hover text. Report/provenance content is outside this display test. |
| UC05-07, X02–04 | Initial backend interval visible immediately. Existing landing evaluation, debounce and stale-response guard retained. | S01/S02 assert the rendered landing shape before opening the plan. Landing replay and original ownership tests verify updates and latest-release ownership. |
| UC05-08 | Residual and envelope display supported fields independently. Explicit false is labeled false. Null and omitted fields produce no clinical inference. | S09 and synthetic landing replay verify partial data, independent fields and intact curves. Residual-only partial replay verifies independent display without a curve. CI-14 remains open at the API boundary. |
| UC08-01–06 | Neutral no-call label and original valid output capabilities. | S08 checks visible curve and supplied envelope, neutral styling, absence of failure/retry presentation and available planning. |
| UC09-01–05, X12 | Verbatim reasons and prominent hard-stop style. Extraction chain remains blocked until superseded. Hashgate uses infrastructure styling. | S05/S06/S15 fixture replay checks exact text and disabled downstream actions. S05 verifies persistence after revisit and while editing, and removal only after accepted version change. |
| UC09-06–08 | Stage B failure shows the supplied reasons and leaves Stage A data available. | S07 replays the failure and renders diameter and TIC afterward. S12 adds neutral terminal infrastructure timeout alongside the existing submission-level 503 test. |
| X06 | Complete-indeterminate stays terminal and displays available reasons. New analysis opens a draft trace. | Synthetic replay checks no results fetch, neutral notice, absent physiology/simulation, and no automatic job submission from the new-analysis control. |
| Remaining | CI-08 acquisition lineage, CI-13 derived-state conflict, CI-14 nullable landing responses and CI-18 provenance lineage remain unresolved. | Phase 1E will review case status freshness, persistent 409 recovery and full end-to-end scenario coverage. Batch 1C uses the relevant numbered responses from S01–S09 and S15, without replaying every request in each original scenario. |

The existing CI-08 rules still govern acquisition ownership where public job and artifact schemas offer no linkage. Synthetic browser replay does not validate a real DICOM, computation or SSO backend.

## Current criterion progress after Batch 1D

| Criterion | Delivered behavior and executed evidence |
|---|---|
| UC04-05 | Confirmed Batch 1C shows the supplied fractional position beside the selected TIC sample. The browser assertion compares exact fixture `arc_fraction` text. |
| UC06-01 | Tests submit 26.344–41.001 mm and show the authoritative covering replay. An independent check of the unchanged mock returned false for those rounded inputs and true for 26.343–41.002 mm and the initial full-precision bounds. Contract-owner verification for rounded intervals remains pending. |
| UC06-02 | The short 31.3–35.3 mm replay and unchanged mock check report false. Browser replay also checks both original S14 parameter sets. |
| UC06-03 | S14 reason text appears beside the interval and the global error banner stays hidden. |
| UC06-04 | Helper and browser checks reject inverted, negative and beyond-axis intervals at input/submission. Native range inputs also constrain editing. |
| UC06-05, X02–X04 | Local preview moves without POSTs. The browser checks zero calls through 290 ms after release and one call after the 300 ms debounce. Baseline samples and fetch count stay unchanged. S14 checks residual/envelope updates, prior reordering/null replays remain green, and S13 exercises landing evaluation during Stage V. |
| UC07-01 | Before results and after re-selection the controls are unavailable. With verified results, multi-acquisition cases still show a disabled simulation action and the ownership reason. |
| UC07-02 | Browser and helper checks cover 0.5, 0.5001, 6.0 and 6.001 mm. The submission path validates the numeric interval and diameter. CI-15 remains open for the OpenAPI syntax. |
| UC07-03 | S13 Queue and Complete replay, with deterministic Running stage and elapsed fields, verifies lifecycle display without percentages. |
| UC07-04–05 | Browser checks solid baseline, dashed simulation and visible Simulated legend. Existing rendered-chart tests verify position-only hover and no numeric physiology vertical ticks. |
| UC07-06 | Browser selects two compatible records by their supplied parameters and checks the selected curve and the record interval. Prior navigation/version tests remain green. |
| UC07-07 | Invalid labels, incompatible axes, wrong array lengths, malformed rows and invalid collections are rejected with an integrity notice. S13's original 60-point overlay is rejected against the 200-point canonical baseline. Compatible comparison uses the canonical simulation fixture. |
| UC11-01–03 | Browser opens the audit panel without test mode. Supplied audit fields, schema versions and opaque identifiers are checked. Null, path-like, nested, and stack content is withheld with notice. |
| UC11-04 | Browser downloads `A-analysis-v1.json` and compares every byte against the served artifact. Mismatched top-level/nested analysis versions, conflicting case ID, invalid arrays and malformed JSON produce no file. HTTP 404, 403 and 503 use shared recovery. |
| UC11-05 | Re-selection removes old audit fields. Browser intercepts valid late audit/report responses during case or acquisition changes. Earlier ownership tests remain green. |
| UC11-06 | Audit panel exposes allowlisted traceability fields. The downloaded bytes retain contract-defined physiology plotting arrays. Browser checks the audit panel for prohibited values and previous chart restrictions. |

S13 and S14 have focused interaction replays. The fixture observations and remaining backend dependencies are recorded in the contract issues. CI-08, CI-14, CI-15 and CI-18 remain open.

## Batch 1E consolidated frozen acceptance criteria

This section supersedes the historical source inventory. The requirement wording comes directly from the original handoff ZIP. “Verified” means the named frontend behavior passed against the unchanged synthetic HTTP backend or deterministic browser replay. It does not establish backend algorithm accuracy or clinical deployment readiness. See [Phase 1 acceptance](PHASE_1_ACCEPTANCE.md) for commands, scenario scope, and aggregate results.

Implementation references use [cine.js](../apps/cathlab_demo/web/cine.js) unless another file appears. Browser test names refer to [Phase 1E workflow and scenario tests](../apps/cathlab_demo/tests/browser/phase-one-acceptance.spec.cjs), [ownership](../apps/cathlab_demo/tests/browser/ownership.spec.cjs), [status and recovery](../apps/cathlab_demo/tests/browser/status-recovery.spec.cjs), [extraction and results](../apps/cathlab_demo/tests/browser/extraction-results.spec.cjs), and [result integrity](../apps/cathlab_demo/tests/browser/result-integrity.spec.cjs).

| Criterion | Exact frozen requirement | Current implementation | Automated evidence | Executed result | Remaining limitation | Status |
|---|---|---|---|---|---|---|
| UC01-01 | Case list renders server-provided `derived_status` without local reinterpretation. | `caseList`, `renderCaseStatus`, `refreshCaseBadge` | Status/recovery ‘verbatim derived status’; S10 lifecycle snapshots | Browser passed | Badge freshness follows submissions, job state changes and terminal reconciliation. | Verified |
| UC01-02 | Case labels are operator-local; no patient-name field is introduced. | `cine.html` case form; `create-case` handler | S01 normal-mode workflow checks exact `{label}` body | Browser passed | Synthetic operator label. | Verified |
| UC01-03 | After upload, series metadata is shown using `quality_metrics_display` verbatim. | `upload` handler; `render` series metadata | S01 normal-mode workflow compares returned string exactly | Browser passed | Mock upload substitutes cine fixtures. | Verified |
| UC01-04 | Archived, empty, and processing states are visually distinct. | `renderCaseStatus`; `cine.css` case states | Status/recovery ‘distinct case state badges’; S10 queued/processing | Browser passed | Server supplies the state. | Verified |
| UC01-05 | Any non-2xx response renders the standard error envelope message. | `api-client.mjs` `RequestError`; `recover`, `failure` | Status/recovery 401/403/404 and 413/422 upload/create; S01 successful create/upload | Browser passed | Covered representative case/upload failures. The suite does not enumerate every status for every endpoint. | Implemented but not fully verified |
| UC02-01 | User can scrub smoothly through all 87 frames. | `setFrame`, `loadFrame`, `renderFrameControls` | Phase 1E ‘scrubs all 87 positions’; S01 navigation | Browser passed | All positions and successful synthetic frame responses. Hardware throughput was outside the test. | Verified |
| UC02-02 | Lazy/preloaded frames do not block interaction. | `frameImage`, `loadFrame` | Ownership ‘late frame decode’; Phase 1E ‘scrubs all 87 positions’ | Browser passed | Delayed frame response cannot replace newer selection. | Verified |
| UC02-03 | Precheck job shows `Queued`, then `Running` with stage/elapsed time, then `Complete`. | `startJob`, `renderJobs`, `jobStatus` | S01 actual precheck Queued, Running and Complete | Browser passed | CI-19 concerns series metadata, separate from the job row. | Verified |
| UC02-04 | No percent-complete indicator is shown. | `jobStatus`, `jobRow` | S10 snapshots and Stage V status/recovery assert no percentage | Browser passed | Stage and elapsed are supplied. | Verified |
| UC02-05 | Passed pre-check is phrased as advisory, not as a guarantee of clinical compute success. | `renderJobs` advisory; `checked` | S01 passed advisory and S03/S04 browser replay | Browser passed | CI-13 leaves failed-advisory derived-state semantics open. | Verified |
| UC02-06 | A missing frame response renders a non-destructive error or placeholder. | `frameImage`, `loadFrame` | Status/recovery ‘canonical zero-based indices and missing-frame recovery’ | Browser passed | Missing frame preserves case and allows navigating away. | Verified |
| UC03-01 | Each click echoes immediately as a local pending marker. | Viewer click listener; `drawFrame` | S01 reads pending-marker color before acceptance | Browser passed | Synthetic Canvas pixels. | Verified |
| UC03-02 | Markers are ordered proximal to distal and numbered or otherwise ordered visually. | Viewer click listener; `drawFrame`; `confirm-seeds` handler | S01 verifies six ordered outgoing positions and marker color; X05 branch replay | Browser passed | Markers are numbered in insertion order. | Verified |
| UC03-03 | At least six vessel seeds are required before submission. | `render` seed gating | S01 five points disabled and sixth point enables; S16 too-few response | Browser passed | Only vessel seeds count. | Verified |
| UC03-04 | On success, pending markers are replaced by server-echoed seeds. | `confirm-seeds`; `drawFrame` | Phase 1E ‘renders accepted server echo’; S01 verifies accepted marker color | Browser passed | Replayed changed echo coordinates are painted. | Verified |
| UC03-05 | On 422, validation copy is shown inline and the selection remains editable. | `recover`; `confirm-seeds` | S16 both original 422 envelopes; status/recovery draft rejection | Browser passed | Draft points and undo retained. | Verified |
| UC03-06 | Out-of-bounds coordinates are rejected using the 512×512 frame bounds. | Viewer click inverse fit and bounds | S16 letterbox click, 512-pixel registration tests and original bounds warning | Browser passed | S16 response still contains legacy 64×64 details. Client bounds use decoded dimensions. | Verified |
| UC03-07 | Re-selection increments `analysis_version`; old results/extraction displays are cleared or marked superseded. | `confirm-seeds`; `refresh`; `clearOutputs` | S01 reselection increments version and hides chart/landmarks/simulation/audit/export | Browser passed | Cross-client lineage remains CI-08/18. | Verified |
| UC04-01 | Centerline overlay aligns with the dark/contrasted vessel path on frame 16. | `drawFrame`; `extraction-display.mjs` | Extraction/results ‘canonical landmark and centerline pixel registration’ at DPR 1 and 2 | Browser passed | Canonical synthetic PNG and points checked at two viewport sizes. | Verified |
| UC04-02 | The UI states or implies that pixel overlay coordinates are reference-frame coordinates. | `drawFrame`; `renderPlot` diameter note; `landmark-key` | Extraction/results canonical reference 16, unrelated frame and context-switch checks | Browser passed | Only reference-associated detector-pixel overlay. | Verified |
| UC04-03 | Diameter plot x-axis uses arc length in mm; y-axis may use geometric mm. | `renderPlot` diameter; `sampledValues` | Extraction/results ‘diameter keeps supplied points, units and graph-to-image marker’ | Browser passed | Unusable samples show gaps. | Verified |
| UC04-04 | TIC plot y-axis is normalized intensity, never pressure. | `renderPlot` transit | Extraction/results ‘TIC sample quality, supplied intensities and optional timings’ | Browser passed | Normalized intensity and seconds. | Verified |
| UC04-05 | User can select or hover a TIC sample and see its sample kind/arc fraction/quality. | `renderTransitMeta`; `transit-sample` | Extraction/results TIC selector compares exact arc fraction, kind and quality | Browser passed | Selection supplies the sample details. | Verified |
| UC04-06 | Arrival, time-to-peak, and MTT may be shown as extraction metrics with units seconds. | `renderTransitMeta` | Extraction/results TIC finite and null/omitted timing checks | Browser passed | Reports supplied seconds only. | Verified |
| UC04-07 | `missing` or `degraded` sample quality is visually distinct if present. | `renderTransitMeta`; `cine.css` quality styles | Extraction/results TIC degraded and missing replay | Browser passed | Synthetic additions needed because oracle samples are good. | Verified |
| UC05-01 | Curve renders as a shape/profile over vessel arc length. | `renderPlot` results; `refresh` | S01/S02 exact baseline arrays; Phase 1E malformed-profile replay | Browser passed | Invalid length withheld. | Verified |
| UC05-02 | CI band renders behind or around the main curve. | `renderPlot` CI traces | S01/S02 actual Plotly bound arrays and fill order | Browser passed | Synthetic band has no statistical validation. | Verified |
| UC05-03 | Vertical axis is unitless or labeled as relative disturbance/loss distribution. | `renderPlot` relative loss axis | S01/S02 SVG y axis title and absent numeric ticks | Browser passed | No dimensional pressure unit. | Verified |
| UC05-04 | Horizontal hover may show arc position in mm. | `renderPlot` controlled hover | S01/S02 actual baseline and simulated hover show mm position | Browser passed | Synthetic plot events. | Verified |
| UC05-05 | Hover must not show numeric curve values. | `renderPlot` hover and hidden CI hover | S01/S02 baseline and simulated hover; no numeric y ticks | Browser passed | No curve value in chart hover. | Verified |
| UC05-06 | No distal scalar, aggregate index, pressure unit, or fused score appears anywhere. | `renderPlot`, `renderResults`, audit allowlist | S01/S02 rendered plot checks; result-integrity audit and screen assertions | Browser passed | Safety checked in covered UI flows. Downloaded artifact is separately governed. | Verified |
| UC05-07 | Initial landing interval is visible on the curve using `landing_interval` from the response. | `refresh` landing_interval; `renderPlot` shape | S01/S02 actual initial shape before planning | Browser passed | Shape follows supplied initial endpoints. | Verified |
| UC05-08 | Residual and envelope panels render only the fields supplied by the API. | `renderResults` | S09 partial, residual-only and false/null/omitted landing replays | Browser passed | CI-14 nullable landing disagreement remains open. | Verified |
| UC06-01 | An interval covering approximately 26.344–41.001 mm returns `clears_focal: true`. | `renderLanding`, `updateInterval`, `evaluateLanding` | S14 covering replay and exact endpoint retention test | Browser replay passed. Mock boundary differs. | Unchanged mock returns false for rounded 26.344–41.001 and true at supplied full-precision limits. Confirm normative boundary with owner. | Blocked by external dependency or specification conflict |
| UC06-02 | The short interval around the throat returns `clears_focal: false`. | `evaluateLanding` clearance display | S14 short replay at 31.3–35.3 and original short response | Browser passed | Server owns the decision. | Verified |
| UC06-03 | `EVAL.INTERVAL_DOES_NOT_CLEAR` renders inline near the interval control, not as a global error banner. | `evaluateLanding`; `landing-notices` | S14 original noncovering reason inline; global notice hidden | Browser passed | Supplied reason copy preserved. | Verified |
| UC06-04 | Inverted or impossible intervals are rejected or safely ignored. | `updateInterval`, `evaluateLanding`; `validInterval` | S14 invalid preview cases and Node interval-bounds tests | Browser passed | No POST for inverted, negative or out-of-range values. | Verified |
| UC06-05 | The baseline curve remains visible and does not refetch unnecessarily during drag. | `schedulePlot`, `updateInterval`, `evaluateLanding` | S14 no results refetch and retained baseline; S13 editing while Stage V runs | Browser passed | Range controls used. Direct plot dragging is future design. | Verified |
| UC07-01 | Virtual-stent controls are disabled until baseline results exist for the current analysis version. | `render`, `renderLanding`, `startJob` | Result-integrity diameter and baseline gate; S01 and reload/reselection; multi-acquisition regression | Browser passed | CI-08 restricts multi-acquisition comparison. | Verified |
| UC07-02 | Stent diameter input is bounded to the API rule: greater than 0.5 and at most 6.0 mm. | `validDiameter`, `renderLanding`, `startJob` | Result-integrity boundaries 0.5, 0.5001, 6.0, 6.001 and Node helper | Browser passed | CI-15 remains a schema syntax conflict. | Verified |
| UC07-03 | `stage_v` job shows stage plus elapsed time, never percent. | `jobStatus`, `renderJobs` | S13 Stage V lifecycle; status/recovery Stage V stages | Browser passed | No percent assertion passed. | Verified |
| UC07-04 | Simulated curve is visually distinct from baseline at all times. | `renderPlot` baseline and simulation traces | S13 real Plotly solid/dashed overlay and S01 two mock records | Browser passed | Backend supplies curves. | Verified |
| UC07-05 | The word or label `Simulated` is persistent, not only a hover tooltip. | `renderPlot`; `renderLanding` comparison | S13 visible persistent legend and parameter option without hover | Browser passed | Label also persists in comparison options. | Verified |
| UC07-06 | User can compare multiple virtual-stent records by parameter set. | `renderLanding`, `simulations` handler; `simulationRecords` | S13 selects and checks two compatible parameter sets; S01 two actual mock jobs | Browser passed | Original S13 record is incompatible and quarantined. | Verified |
| UC07-07 | `labeled_simulated` is always true; if false/missing, treat the payload as invalid and escalate. | `simulationRecords`; `refresh` visible integrity feedback | S13 mismatch and result-integrity false/missing labels and malformed shapes | Browser passed | Frozen S13 has 60 samples against canonical 200. | Verified |
| UC08-01 | `no_call` renders as neutral information, for example a gray/neutral badge. | `renderResults`; `no-call` | S08 original no-call neutral copy and style | Browser passed | Uses contract-sanctioned presentation text. | Verified |
| UC08-02 | No red error styling is used. | `renderResults`; job notice styling | S08 no failure styling on no-call | Browser passed | Unrelated server errors retain normal semantics. | Verified |
| UC08-03 | No failure banner is shown solely because residual is `no_call`. | `renderResults`; `render` | S08 hides failure presentation | Browser passed | Stage B remains Complete. | Verified |
| UC08-04 | Copy does not imply that the operator must retry. | `render`, `renderResults` | S08 no retry inference and planning remains available | Browser passed | No-call alone does not gate capabilities. | Verified |
| UC08-05 | The rest of the valid results, including curve and envelope, remain visible. | `renderResults`, `renderPlot` | S08 curve and non-null envelope remain visible | Browser passed | Valid capabilities retain gating by context. | Verified |
| UC08-06 | UI copy distinguishes "system could not confidently classify" from "computation failed" only using API-provided copy. | `renderResults`; `notices`; `jobRow` | S08 no-call copy compared with S07 inversion and S12 system timeout | Browser passed | No-call phrase is explicitly sanctioned by behavior notes. | Verified |
| UC09-01 | Render `user_message` and remediation verbatim. | `notices`, `jobRow` | S05/S06 exact Stage A reason/remediation | Browser passed | API text preserved. | Verified |
| UC09-02 | Use prominent hard-stop styling. | `notices`; `cine.css` hard-stop style | S05/S06 hard-stop styled and S15 neutral system integrity contrast | Browser passed | Severity comes from reason. | Verified |
| UC09-03 | Do not show a retry button. | `render`, `startJob` hard-stop gate | S05/S06 no stopped-chain retry; S05 persistence through revisit/edit | Browser passed | Accepted new version can start a new chain. | Verified |
| UC09-04 | Keep Stage B, results, and virtual-stent controls disabled. | `render`, `startJob`, `hashgateFailed` | S05/S06/S15 downstream controls withheld | Browser passed | Clinical hard stop and system integrity handled separately. | Verified |
| UC09-05 | Offer only semantically new actions where available, such as re-select vessel or use a different acquisition. | `editSelection`; series selector and `render` | S05 new trace permitted while old stop remains blocked until superseded | Browser passed | No automatic retry. | Verified |
| UC09-06 | Stage B failure renders as an analysis failure, distinct from Stage A extraction hard stop. | `jobRow`, `render`, `isHardStop` | S07 inversion failure versus S05 hard stop | Browser passed | Stage A and B identities are distinct. | Verified |
| UC09-07 | Extraction data may remain viewable if the product copy allows it, but results/virtual-stent controls remain disabled. | `refresh`, `renderResults` | S07 diameter and TIC remain, physiology and simulation absent | Browser passed | Only verified Stage A artifact stays usable. | Verified |
| UC09-08 | Error copy comes from the API verbatim. | `notices`, `jobRow` | S07 reason/remediation exact fixture text | Browser passed | No local interpretation. | Verified |
| UC10-01 | Validation errors render inline near the offending control. | `recover`, `failure` and inline notice targets | S16 both 422 errors; status/recovery upload, selection, analysis, landing and simulation | Browser passed | Shared envelope path. | Verified |
| UC10-02 | Ordering errors refresh case/job state and disable the inappropriate control. | `recover`, `refresh`, `recheck-analysis` | S17 original 409 and blocked/wrong-series/valid recheck; older generic persistent 409 regression | Browser passed | Only recognized ordering rejection has an explicit recheck. Unknown conflicts stay blocked within context. | Verified |
| UC10-03 | Cancellation never assumes success immediately; UI keeps polling. | `jobRow` cancel; `job-poller.mjs` | S11 original cancellation; ownership Cancelled and completion-race tests | Browser passed | Terminal status belongs to polled job endpoint. | Verified |
| UC10-04 | System unavailable is a neutral infrastructure banner, not a clinical/data failure. | `failure`, `render`; polling connection notices | S12 original 503 plus terminal timeout; status/recovery neutral service feedback | Browser passed | Synthetic infrastructure replay. | Verified |
| UC10-05 | All non-2xx responses use the shared error-envelope rendering path. | `api-client.mjs`; `recover`; `checkHealth`; lifecycle badge refresh | S11/S12/S16/S17 plus 401/403/404/413/422/503 status/recovery | Named browser checks passed. A coverage gap remains. | Action endpoints passed. Background health and best-effort badge refresh can show generic feedback or retain the previous badge instead of displaying each envelope. | Partial |
| UC11-01 | Provenance is presented as audit/traceability information, not as a second clinical results page. | `cine.html` audit panel; `provenance` handler | Result-integrity normal-mode audit panel and test scenario separation | Browser passed | Audit framing distinguishes selected context from backend lineage. | Verified |
| UC11-02 | Hashes are rendered as opaque identifiers with copy-to-clipboard behavior if desired. | `auditFields`; `provenance` handler | Result-integrity exact supplied identifiers and malformed audit fields; Node helper | Browser passed | Opaque tokens. Clipboard support is optional. | Verified |
| UC11-03 | Internal artifact names may appear only if already present in the API payload; do not infer or reconstruct internal content. | `auditFields`; `provenance` text nodes | Result-integrity path/stack and typed-field cases; Node drive-relative path cases | Browser passed | Display allowlist limits internal information. | Verified |
| UC11-04 | Report export is clearly associated with the correct `analysis_version`. | `report` handler; `validReport`; API artifact reads | S01 actual mock report and result-integrity byte equality, context checks and HTTP recovery | Browser passed | Request ownership verified. Semantic backend lineage remains CI-18. | Verified |
| UC11-05 | Re-selection or a new analysis version invalidates/supersedes old report/provenance views. | `clearOutputs`, `session.mjs`; report/provenance handlers | S01 reselection and result-integrity pending valid artifacts across contexts; reload regression | Browser passed | Old downloads cannot materialize after selection supersession. | Verified |
| UC11-06 | No dimensional pressure or scalar/fused physiology value appears in the report view. | Audit allowlist and opaque JSON download | Result-integrity checks DOM for prohibited numbers and preserves arrays in original bytes | Browser passed | There is no rendered report physiology readout. | Verified |

### Pre-Phase 2 error-envelope correction

| Criterion | Updated implementation and executed evidence | Current status |
|---|---|---|
| UC01-05 | Case-status refresh uses the shared envelope formatter. A 502 replay retained the active case and polling with exact remediation. A delayed 429 from another case was withheld. Existing foreground create/upload and access replays remain applicable. | Implemented but not fully verified. Representative endpoints and statuses were exercised. |
| UC10-05 | Health, case-status and conflict reconciliation use the shared formatter. Four browser cases passed, including a repeated health 503, transient badge failure, stale badge failure and a failed follow-up GET after a 409. Identical notices retain one live-region entry. | Implemented but not fully verified. Background envelope handling now has direct evidence. Production gateway and exhaustive status combinations remain unverified. |

UC06-01 remains externally blocked. [Correction tests](../apps/cathlab_demo/tests/browser/background-errors.spec.cjs)

## Phase 2 viewer acceptance

Phase 2 extends the usability inventory without adding to the 70 frozen criteria. [Executed evidence and limits](PHASE_2_ACCEPTANCE.md)

| Scope | Current implementation and acceptance evidence |
|---|---|
| UC02-01/02 and viewer playback | Monotonic metadata-driven playback, explicit seek/pause and a bounded cache. Browser exercises all 87 positions, speeds, end/replay, unavailable FPS, slow or missing frames and stale rendering. |
| UC03-01/02/04/06 and draft safety | Shared inverse transform, off-image rejection and a draft frame lock. Browser captures the submitted source pixels after zoom and pan, and checks that other tools do not place seeds. |
| UC04-01/02 and X01 | One Canvas composite and explicit reference identity. Browser checks DPR 1/2, letterbox layouts, zoom, pan, resize, graph-hover marker and reference-only geometry. |
| X07 and viewer cleanup | Existing session ownership extended to cancelled playback, acquisition switches, hidden-page pause, session expiry and delayed frame loads. |
| Viewer usability | Tool selection, scoped shortcuts, fit/reset, display-only brightness and contrast, expanded viewing with Escape and retained state. Synthetic screenshots and direct pixel checks document the behavior. |

## Phase 3 interactive vessel editing

Phase 3 extends the existing 70-criterion evidence without changing the frozen requirements. [Acceptance evidence](PHASE_3_ACCEPTANCE.md)

| Scope | Implementation and evidence |
|---|---|
| UC03-01/02 and X05 | Select, drag and delete individual points while preserving identity and insertion order. Branches remain distinct and keep explicit role and group. Browser coverage checks visual selection, original-pixel dragging, renumbering and the ordered request. |
| UC03-03/06 | Only main-vessel points count toward six. Off-image clicks are rejected. Invalid drag releases restore the pre-drag point. Browser coverage tests minimum count, transformed source coordinates, cancelled gestures and frame locking. |
| UC03-04/05/07 and X07 | Accepted server echo and unconfirmed draft remain separate. Confirmation validates echo, ownership and server version. Browser coverage checks cancellation, stale replies, duplicate rejection, server validation copy and supersession. |
| Viewer editing and history | 50-operation undo/redo for adds, moves, deletes, branch changes and clear. Browser tests cover keyboard and controls. Pure and browser tests report coordinate and raster evidence separately. |

## Phase 4 linked visualization

The shared position is bound to verified extraction geometry and reference identity. It supports image inspection, graph hover/click, persistent restoration, landmarks and spatial TIC selection. The panel displays sampled geometry and supplied metadata. Phase 4 tests supplement UC04/05 and X01/X07 evidence. The physiological vertical values remain suppressed. [Acceptance evidence and mapping limits](PHASE_4_ACCEPTANCE.md)

## Phase 5 interval interaction

UC06, UC07 and X02–X04 now include custom graph handles and reference-image interval paint, synchronized with the existing range inputs and exact backend request parameters. Draft, initial, evaluated and simulation intervals have distinct presentation and ownership. Old evaluations are withheld after an edit. Gap-safe visual interpolation supplies endpoint rendering only. [Phase 5 evidence](PHASE_5_ACCEPTANCE.md)

| Criterion | Added Phase 5 evidence | Boundary |
|---|---|---|
| UC06-01/02/03 | Direct interval submissions preserve exact coordinates; inline notices and clearance remain supplied. | Rounded UC06-01 example remains unresolved; no local tolerance or clearance rule. |
| UC06-04 | Invalid proposals, cancelled drags, incompatible graph domains and mismatched returned endpoints are rejected. | Sliders and physiology controls remain available on a valid baseline. |
| UC06-05, X02 | Live preview uses shape updates, preserves traces, performs no baseline refetch and schedules one POST after the release delay. | Browser timing and network-count assertions. |
| UC07-01/04/05/06, X03 | Stage V captures fixed parameters while draft editing continues; proposed and selected simulation regions remain distinct. | Existing multiple-record, invalid-label and axis tests retained. |
| UC04-01/02, X07 | Reference-only interval overlay, gap-safe adjacent-sample endpoints and transformed raster checks at DPR 1/2. | No vessel-wall inference; uncertain arc domains withhold interval image mapping. |

Execution results and the exact commands are recorded in Phase 5 acceptance. Earlier criterion-level evidence and unresolved dependencies remain applicable.

## Phase 6 workstation presentation

The original 70 criteria and 17 scenario dispositions remain unchanged. Phase 6 adds usability evidence rather than new clinical acceptance thresholds. [Execution, screenshots and limits](PHASE_6_ACCEPTANCE.md) · [Design decisions](UI_UX_DESIGN.md)

| Criteria / scope | Added implementation and evidence |
|---|---|
| UC01-01/03/04, WF01–02, X07 | Compact case/acquisition identity, unchanged derived_status, visible verbatim quality summary, selected gallery and bounded lazy previews. Workstation paging/ownership and preview 401/403 recovery tests supplement existing case/upload/archive tests; access loss clears retained workspace and thumbnail DOM. |
| UC02, UC03, X01/X05/X07 | Adjacent tracing controls, explicit Select on Edit and prior-tool recovery on Cancel. Existing source-coordinate, DPR, playback, pointer/history and asynchronous tests retained. |
| UC04-03/05/07, UC05, WF07 | Exposed graph navigation, optional simultaneous diameter/physiology profiles, shared persistent/hover selection and supplied TIC previous/next controls. No transit interpolation or numerical physiology readout. |
| UC06-03/04/05, UC07, X02–04 | Compact P/D controls and consistent proposed/simulated region styles. Resize-alignment, exact parameter, evaluation ownership/debounce and simulation comparison tests retained. |
| UC08–10, X06/X12/X13 | Neutral no_call and authoritative hard-stop/partial/indeterminate messages remain visible. Draft interpretation suppression restored after disclosure reorganization. Existing recovery/scenario replays remain applicable. |
| UC11, X14/X15 | Accessible review/export, secondary ledger/precision controls, unchanged artifact bytes and test-only separation. Full-precision inspection and two-decimal caption assertions reflect the explicitly approved display policy. |
| Usability/accessibility | 1280×720, 1366×768, 1920×1080 and constrained 760×900 cases; keyboard/escape, core contrast/targets, no horizontal overflow and trace/graph workflows. Human clinical usability remains unverified. |

The acceptance report distinguishes actual runs from source review and external limitations. CI-08/18 and UC06-01 remain open; no visual redesign resolves them.

## Image-focused layout follow-up — 2026-12-14

UC02/03, X01/X05/X07 and Phase 6 usability evidence are supplemented by the updated workstation browser cases. The disclosure starts collapsed, preserves five practice/six clinical steps, and keeps current-stage identity visible. New browser cases exercise sticky desktop task controls, keyboard reachability, mobile normal flow, fitted image dimensions and practice disclosure operation. Existing coordinate, gesture, graph, debounce and precision assertions remain. Execution results are recorded in Progress; no original criterion or scenario disposition is changed.

The completed space-allocation iteration adds stage/surface boundary equality checks at all four viewport sizes and verifies that no empty pre-analysis practice results card is shown. Existing thumbnail tests now reveal the off-screen second acquisition using native focus before waiting for its lazy preview; stale-context and 401/403 assertions are retained. The off-image gesture probe targets the actual outside-surface gap now that internal gutters are removed. Expanded-view pixel and interval registration assertions remain unchanged. Acquisition quality copy stays visible beside its selector.

### Single-page desktop acceptance

UC02/04/05/06/07 and X01–07 receive additional UI evidence from `viewport-fit.spec.cjs`: four desktop sizes exercise initial available-graph selection, Diameter/Physiology/TIC, sample stepping, playback, frame 35/reference recovery and planning without document or normal task-panel scrolling. A fifth case covers practice simulation at 1280×720. Existing workstation resizing assertions retain exact interval-handle alignment. Hover and interval gestures must remain stable while layout measurements update. These checks add presentation evidence; original criterion/scenario dispositions and external backend limitations do not change.

### Visible primary navigation

Updated workstation cases verify six visible clinical steps, five visible practice steps, direct graph/planning navigation, native keyboard activation and unchanged mutation counts. Combined workstation/viewport execution also retains no-scroll checks at all four desktop sizes and interval-handle alignment after resize. Current/completed/unavailable rendering uses existing capabilities. The original 70 criteria and 17 scenario dispositions are unchanged.

## Authentication and authorization requirements (M3 synthetic routing verified locally)

These rows supplement the clinical criteria without changing the original 70 criteria or 17 scenarios. M1 supplies infrastructure; M2 now supplies the tested gateway/session core. M3 proxy/ownership is verified only against the separate synthetic upstream; complete frontend integration and real clinical authorization remain subsequent milestones. Evidence is scoped below; local core verification does not establish production or clinical deployment approval. The preserved mock has no auth/ownership checks and cannot satisfy these rows.

| ID | Requirement | Design decision / expected evidence | Status |
|---|---|---|---|
| AUTH-01 | Sign-in uses OIDC Authorization Code with PKCE, state, nonce, exact redirect URI and issuer/audience validation. | AUTH-D02/D16; wrong/reused state, nonce, issuer, audience and code tests. | Verified locally M2: 84-case HTTP suite and actual gateway/Keycloak browser flow; signature/claim/state/nonce/replay/concurrency negatives. See AUTH_M2_ACCEPTANCE.md. |
| AUTH-02 | The session cookie is opaque, server-side, `Secure; HttpOnly; Path=/; SameSite=Lax`, no `Domain`; the raw ID is not stored. | AUTH-D17; cookie/storage/rotation tests. | Verified M2: Secure/HttpOnly/Path/SameSite/no Domain; hash-only DB IDs, rotation and actual browser isolation/restart. |
| AUTH-03 | Idle and absolute timeouts are server-enforced at 15 minutes / 8 hours and configurable. | AUTH-D06; expiry tests with a controlled clock. | Verified locally M2/M4: server 900/28800-second idle/absolute policy retained; trusted deliberate-event activity and no background renewal verified by Node/HTTP browser tests. Native desktop lifecycle compatibility remains manual. |
| AUTH-04 | Multiple sessions are independently revocable; logout revokes server state and is POST-only. | AUTH-D07/D13; old-cookie replay, second tab and IdP-unavailable logout tests. | Verified locally M2/M4: POST/CSRF local revocation, independent sessions, old-cookie replay, cross-tab clearing, unsuccessful logout retention and provider outage. Advanced IdP revocation remains AUTH-10. |
| AUTH-05 | Mutations require a session-bound CSRF token and exact same-origin/`Sec-Fetch-Site` checks. | AUTH-D12; cross-site, missing/wrong Origin/token, cross-session token and GET logout tests. | Verified M3/M4: server session/Origin/Sec-Fetch enforcement retained; central memory CSRF covers JSON/empty/FormData without changing multipart boundaries. Generic denial representation remains CI-35. |
| AUTH-06 | `/api/v1/me` is gateway-owned and exactly `{user_id, display_name, roles}` with only `operator`/`admin`. | AUTH-D04/D05; schema/unknown-role/no-role tests. | Verified locally M2/M4: exact /me schema retained; sequential /me/bootstrap gate and displayed server-confirmed identity. No identity/token browser persistence. |
| AUTH-07 | Case ownership is enforced by the clinical backend from the asserted subject; `admin` gains no invented cross-case access. | AUTH-D05/D18; cross-operator 403 and admin negative tests. | Partial: M3 synthetic backend owner checks passed across cases/series/frames/jobs/extraction/results/simulations/provenance/reports; operator/admin have no cross-owner privilege. Real clinical backend authorization remains unverified. |
| AUTH-08 | Gateway-to-backend identity has audience, short expiry, method/URL/body binding and replay protection (or approved mTLS equivalent). | AUTH-D18; forged/replayed/stale/wrong-audience/body-mismatch tests. | Partial: M3 dedicated RS256 synthetic assertions bind audience/issuer/subject/roles/time/jti/method/raw target/body/headers; invalid/concurrent/durable replay tests passed. Real production trust protocol requires owner agreement (CI-31). |
| AUTH-09 | Direct backend access without the gateway/assertion fails; loopback is not an auth boundary. | Host, container and loopback negative tests; network policy review. | Partial: M3 private upstream unpublished; actual loopback HTTP negatives and another private-network container reject missing/forged/replayed assertions. Real-backend host/service policy remains future verification. |
| AUTH-10 | IdP disable, role removal, session revocation and back-channel logout are detected within the configured interval/next request; UserInfo alone is insufficient. | AUTH-D19; refresh exchange and scoped signed logout events; controlled PostgreSQL and actual Keycloak checks. | Live local Keycloak passed role addition/removal, account disablement and independent session revocation. Due sessions require provider verification. See [M5–M7 acceptance](AUTH_M5_M7_ACCEPTANCE.md). |
| AUTH-11 | Session-store/identity failure returns 503 fail-closed and does not become 401/redirect or anonymous access. | AUTH-D14; DB/IdP outage tests; no stale protected views. | Verified within local M2/M3 scope: DB refusal, required IdP failures, upstream refusal/timeout and missing replay storage fail closed; no anonymous fallback or mutation replay. Periodic revalidation/frontend recovery remain outside M3. |
| AUTH-12 | No `/api/v1` route is exempt from auth, including `/health` and `/reason-codes`; ops probes are outside the clinical API. | AUTH-D11; unauthenticated route matrix and `/ops/health` network restriction. | Verified M3 route dispatch: exact frozen allowlist, health/reason registry authenticated, /me gateway-owned, private ops absent publicly, mock/admin/test/auth routes blocked. No production backend acceptance implied. |
| AUTH-13 | Authenticated-mode bootstrap comes from the gateway with an allowlisted **gateway login URL** (which establishes state/nonce/PKCE before redirecting to the IdP) and no tokens; fixture mode remains `sign_in_url: null`. | AUTH-D10; response/URL validation and fixture-mode tests. | Implemented M4: public empty-shell config, sequential authenticated /me/bootstrap, same-origin /auth/login, memory CSRF and case return URL. Standalone fixture mode retained. Evidence: AUTH_M4_ACCEPTANCE.md. |
| AUTH-14 | API 401/403 are JSON; API redirects are disabled; HTML navigation may go to the IdP while assets/API stay same-origin. | AUTH-D15/D16; `redirect:'error'` proxy tests, CSP/asset checks, case-URL preservation. | Implemented M4 recovery/assets: same-origin allowlisted workstation, API redirects disabled, all current-session 401s clear protected state including images; bare 403 stays neutral and explicit backend ownership rejection remains authoritative. CI-35 envelope remains open. |
| AUTH-15 | Gateway timeout is 12 seconds against the 15-second browser budget; uploads/reports use separate streamed budgets; mutations are never auto-replayed. | AUTH-D20; delayed-upstream, single-POST, report/upload budget and reconciliation tests. | Verified M3 synthetic transport: 12-second total/5-second landing with error reserve includes DB/spool/signing/I/O/delivery; timeout-unknown mutation commits once and reconciles. Current frontend is 15 seconds even for uploads/reports; longer budgets and full-size throughput remain pending. |
| AUTH-16 | Proxy passes compressed/streamed responses, PNG/report bytes, multipart boundaries and content headers without re-serialization. | Raw-stream tests with gzip/br, Content-Length/Disposition, multipart and report byte comparison. | Verified M3 synthetic transport: exact PNG/report/JSON and gzip/deflate/Brotli bytes, multipart boundary, conditional/content headers, no upstream cookies; failed/disconnected/oversized streams release resources and cannot fabricate complete artifacts. Real-backend large payload/load limits remain CI-41. |
| AUTH-17 | Access/auth logs exclude query strings containing codes/state/nonce/tokens/cookies and exclude bodies/secrets. | Path-only logging, redaction and captured-log assertions. | Verified M2/M3 captured and live logs exclude callback/credential/session/CSRF/assertion/query/body values. Clinical logs use controlled route templates and transport outcomes; production retention/access remain future work. |
| AUTH-18 | No public registration; MFA is IdP-enforced; dependency compatibility is proven by install/audit/full regression, not a pip dry-run. | IdP configuration review, `acr`/`amr` policy test, isolated install + `pip check` + CVE/audit + suite. | Partial: existing registration/brute-force controls retained; unchanged pins pass Windows imports/guards, Linux 187 API tests, pip check/audit and all 197 regressions. No MFA/acr/amr, production service TLS or OS/load acceptance claimed. |

M2 re-executed the complete baseline: 140 browser (one worker), 44 Node, 13 Python = 197, all exit 0, plus 84 new auth cases and 10 real gateway/Keycloak browser checks. Evidence: [AUTH_M2_ACCEPTANCE.md](AUTH_M2_ACCEPTANCE.md), implementation 24d015d, M1 remediation d4f239c/fa119ac. Original 70 criteria and 17 clinical scenarios are unchanged; no clinical authorization or production approval is implied.

M3 evidence: [AUTH_M3_ACCEPTANCE.md](AUTH_M3_ACCEPTANCE.md), implementation 9a8ab1b. Full suites: 197 existing + 84 preserved M2 + 103 new M3 = 384 passed, all exit 0; 10 M2 live and 11 M3 live checks additionally passed. The original 70 criteria and S01-S17 dispositions are unchanged; no claim is made that the limited synthetic upstream executes complete clinical workflows. New proxy tests evidence the AUTH rows only. M4 has not started.

## M4 authentication frontend evidence — 2026-12-16

This adds authentication evidence; original clinical criteria and S01–S17 retain their established standalone fixture evidence and real-backend limitations. It does not promote the synthetic transport upstream into a full clinical implementation.

| ID | Requirement / evidence | Disposition |
|---|---|---|
| M4-01 | Public empty shell; /me + /bootstrap before clinical traffic; identity from session | Actual HTTP browser startup/login/identity tests; memory-only Node tests |
| M4-02 | Owner cases; other operator/admin denial on frames/jobs/artifacts | Actual gateway fixture browser tests + retained M3 owner tests |
| M4-03 | CSRF JSON/empty/multipart; native boundary; no external token forwarding | New Node and HTTP browser module tests; multipart SHA-256 equality |
| M4-04 | Generic 403 neutral; explicit ownership denial authoritative | Bare-frame-403/browser denial tests + retained explicit AUTHZ.NOT_OWNER tests; CI-35 open |
| M4-05 | 401 cleanup for image/thumbnail/playback/polling and all central API consumers | New auth generation/decoded URL tests and actual browser expiry paths; common client includes extraction/physiology/landing/simulation/provenance/report |
| M4-06 | Explicit trusted activity only, server idle/absolute limits | Node throttle tests and server last-seen browser comparisons; retained M2 lifetime suite |
| M4-07 | Logout confirmation, revoked cookie, cross-tab, Back/reload and stale prior user | Actual HTTP browser tests + live script; unconfirmed logout retains view |
| M4-08 | Artifact fidelity, failed stream, unknown timeout without replay | Exact report SHA-256/full array browser test; interrupted/timeout tests; retained M3 raw byte suite |
| M4-09 | Honest capabilities, no test controls in product gateway | Read-only notice/disabled controls and asset/API exclusion tests; detailed inventory in acceptance |
| M4-10 | Standalone 17 scenarios/prototype integrity | Clean single-run 140-browser, 58-Node, 13-Python baseline plus static/smoke/integrity; 441 total automated + 31 live checks passed (AUTH_M4_ACCEPTANCE.md) |

Acquisition-unverified physiology/reports and unsupported clinical mutations remain disabled. New auth suite tests report transport independently, not a completed UI clinical report workflow. All actual counts, failures/adaptations and exit codes are recorded in AUTH_M4_ACCEPTANCE.md; no proposed test is marked verified there before execution.

| Entry workflow | Acceptance |
|---|---|
| Sign in → Dashboard → Cases → Angiograms | Verified with local Keycloak and a synthetic operator. Browser regression checks the operator-scoped case list, explicit angiogram selection before a frame request, return to Cases and sign-out cleanup. |
| Case worklist and responsive preview | Chromium coverage checks no frame or chart download before the relevant action, keyboard frame selection, long labels at 320 pixels, retry after a failed preview, and explicit viewer opening. Desktop and mobile visual inspection used the real local Keycloak sign-in with a synthetic operator. |
| Compact read-only review | Browser checks cover the fitted image and chart, case filtering, review details, opening the selected frame and session-expiry cleanup. Live verification exercised diameter and contrast views at 1024×650, 1280×720 and 1440×900. |
| Signed-in synthetic practice | The development gateway serves the sample frame after session verification. The browser test exercises a blank trace, point placement, local width calculation, simulated comparison, return to Cases and the saved-review Details menu. |
| DICOM practice import and fixed comparison | Verified with a synthetic two-frame DICOM through the local Keycloak sign-in. The chosen frame opens untraced, widths are computed along the marked segment, and the simulated comparison loads inline while the angiogram and stent controls remain available. |
| Case-linked research archive | The opt-in synthetic backend saves angiograms under the selected case using the existing authenticated case and series routes. Browser coverage verifies multiple uploads, duplicate prevention, reopening after sign-in and isolation between owners. Backend persistence was checked by opening the same SQLite archive again. |
| Wide desktop practice chart and bottom stent controls | Live Chromium verified equal chart and control-strip widths, chart dominance over the image column, visible simulation controls and inline comparison at desktop sizes down to 1024×650. |
| Resume work on saved DICOMs | The owner-scoped practice archive stores frame-specific drafts, accepted traces, stents and simulation history. Browser coverage restores work after a fresh sign-in, checks fixed controls after adding a stent and exercises ordinary blur separately from hidden-tab restoration. |
| Acquisition checks and physiology examples | The acquisition panel displays observed metadata and explicit unavailable checks. Live browser coverage exercises High certainty, Abstain, the isolated Review landing gate and manual simulation at two fixed desktop sizes. |
| Branched practice trace | Practice browser coverage verifies sibling and nested branches, assisted tracing on a branch, two chosen width profiles, and independent wall corrections and stent simulations. The authenticated DICOM scenarios exercise fixed layout and reopening an angiogram with its saved simulation history. |

### Practice trace and landing extensions

| ID | Requirement | Verification |
| --- | --- | --- |
| PR-TRACE | Propose a path from anchors, preserve manual fallback, and review before measuring. | Practice browser tests cover a two-anchor proposal, rejection of an unsupported proposal, and manual tracing. |
| PR-WALL | Review and correct a wall locally, then persist the revised width baseline. | Browser tests check the optional inline 4× close-up, separate 40-pixel handles, drag and cancel, original view restoration, and a fixed 1024×650 workspace. The authenticated archive also checks restored wall edits and invalidated simulations. |
| PR-LAND | Move either landing boundary on the image in the existing layout. | Practice browser acceptance checks image-to-slider synchronization. The authenticated archive scenario checks fixed-size controls with multiple stents. |
| PR-CAL | Display projected measurements only for declared DICOM calibration. | Authenticated browser fixture supplies a geometry-calibrated DICOM. The clinical API and its outputs are outside these practice changes. |
| UI-NAV | Traverse visited cases, angiograms, workspace views and existing dialogs using Back and Forward. | Practice browser coverage verifies history through Studies and stent comparison with trace restoration. Signed-in browser coverage checks Dashboard, Cases, the selected preview frame, and Review details. Unit tests cover branching history and session reset. |

### Research workstation review

| Requirement | Verification |
| --- | --- |
| Bind comparisons and reports to the exact inputs | The practice browser test selects a prior target, checks both endpoints and inspects the selected export. Archive tests check mismatched saved inputs. |
| Refuse unsupported geometry | Unit tests cover out-of-range targets, tracked and missing edges, and invalid historical plans. |
| Preserve owned work | Signed-in browser tests trace, reopen persisted DICOMs, navigate across frame-specific work and verify logout clearing. Temporary samples live in the tab. |
| Keep control and plot positions accessible across sizes | The signed-in browser test checks six viewports with saved screenshots. The desktop acceptance suite also checks bounds, transformed placement and both tested pixel densities. |

The signed-in layout scenario also tests a 650 px tall workstation, minimum plot heights, left-column image fit and alignment of both comparison rows.

Training cine acceptance checks the exact selected frame, absent initial measurements, frame-specific trace restoration and comparison navigation. Case management acceptance checks creation, renaming, archive filtering and restore.

### Owner-directed study workstation refinement

This supersedes the preceding left-column comparison layout. Frozen acceptance
criteria are not rewritten by the visible terminology change.

| Owner request | Implementation and observed evidence |
|---|---|
| (a), (i): Study terminology; remove Find a case | Presentation labels changed; original API identifiers preserved. Search control and its listeners removed. Browser gate test asserts the control is absent. |
| (b): Explicit acquisition pass before Analyze | Strict selected-series pass helper; preview and header Analyze gates; analysis submission guard. Browser replay verifies not_run/running/failed/warnings disabled and passed enabled. Unauthenticated legacy practice remains advisory. |
| (c): Viewer remains on the same side | Equal desktop panes; viewer on the right through study preview, trace, analysis and comparison. Responsive browser scenario checks stable pane bounds and no desktop page overflow. Narrow screens place the viewer first. |
| (d), (h), (k): Collapse secondary information | View options, Display options, Analysis details, Acquisition details and Boundary details. Critical inline notices remain visible. Source-pixel and display-control regression evidence retained separately. |
| (e): Additional physiology plot | The synthetic training workflow shows baseline and simulated relative-resistance curves below Vessel width. Position selection is shared with the trace and width chart. The browser regression exercises linking, plan invalidation and desktop fit. |
| (f), (g): Place virtually; remove redundant sliders | Virtual placement label; graph/image handles retained, with read-only endpoint information and hidden numeric backing fields. Keyboard handle interaction remains the accessible editing path. |
| (j): Permanent patients with multiple studies | Owned SQLite records/links; patient create/edit, study link/unlink and automatic link of newly created studies. Six storage tests and a browser workflow verify persistence, multiple links, owner isolation and CSRF rejection. Selected-patient worklists are paged server-side. |
| (l): Plan A/Plan B | Independent selectors for measured baseline or existing simulated plans on the same frame/path; simulated labels and distinct line styles preserved. Responsive browser scenario compares simulations 1 and 2 and restores the selected simulation after resume. |

Real clinical acquisition assessment and production patient storage/identity
integration remain unverified backend dependencies, not completed clinical work.
