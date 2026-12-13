# Phase 1 frozen-contract acceptance

## Executive summary

The shipped browser completed the normal-mode S0 workflow against the unchanged synthetic HTTP backend, from creating a case through report export and invalidation after a new vessel selection. Focused fixture replay and regression tests covered the other scenarios and failure paths. The criterion review uses the exact 70 requirements from the original handoff ZIP. [Criterion-level matrix](REQUIREMENTS_MATRIX.md#batch-1e-consolidated-frozen-acceptance-criteria)

The acceptance decision is conditional. The frontend passes the named synthetic checks. The rounded landing boundary, comprehensive error-envelope evidence, and public artifact lineage still have documented gaps. The mock accepted synthetic bytes. Real DICOM ingestion, clinical calculation validation, and production deployment were outside this run.

## Criterion counts and use-case disposition

| Use case | Verified | Implemented but not fully verified | Partial | Missing | Blocked | Disposition |
|---|---:|---:|---:|---:|---:|---|
| UC01 Case list and upload | 4 | 1 | 0 | 0 | 0 | Successful workflow and representative error envelopes. Exhaustive endpoint/status combinations remain unverified. |
| UC02 Precheck and frame scrubber | 6 | 0 | 0 | 0 | 0 | Verified in the synthetic workspace. CI-13 and CI-19 concern server-supplied state semantics. |
| UC03 Vessel selection | 7 | 0 | 0 | 0 | 0 | Verified pending and server-echoed markers, inline validation and reselection. |
| UC04 Extraction display | 7 | 0 | 0 | 0 | 0 | Verified against supplied geometry, intensity and degraded/missing replay. |
| UC05 Results curve | 8 | 0 | 0 | 0 | 0 | Verified for the supplied synthetic profiles and rendering restrictions. |
| UC06 Landing evaluation | 4 | 0 | 0 | 0 | 1 | Response authority, precision retention and interactions passed. The exact rounded covering example remains disputed. |
| UC07 Virtual-stent overlay | 7 | 0 | 0 | 0 | 0 | Compatible single-acquisition comparison passed. The incompatible S13 data was withheld. |
| UC08 No-call | 6 | 0 | 0 | 0 | 0 | Neutral success and valid outputs verified. |
| UC09 Hard stop and analysis failure | 8 | 0 | 0 | 0 | 0 | Verbatim messages, distinct failure states and downstream gating verified. |
| UC10 Validation, ordering, cancellation and system | 4 | 0 | 1 | 0 | 0 | Foreground actions verified. Some background reads retain contextual or generic feedback. |
| UC11 Audit and report | 6 | 0 | 0 | 0 | 0 | Current context, stale rejection, safe audit display and byte preservation verified. Artifact lineage remains open. |
| **Total** | **67** | **1** | **1** | **0** | **1** | **70 criteria** |

## Full workflow and the additional UC03 output checks

The browser created a case using only an operator label, uploaded synthetic input, and matched the acquisition summary from the server. It observed the advisory precheck lifecycle, navigated to frame 16 and placed six ordered oracle seeds. Five seeds kept confirmation disabled. Pending and accepted markers used distinct Canvas colors. Stage A completed before automatic Stage B submission. The browser inspected landmarks, diameter, TIC, the profile and confidence band, the initial landing interval, and the supplied interpretation. It released a landing slider, checked the server response, ran two Stage V jobs, switched comparison records, opened provenance, and compared the downloaded report with the original response bytes. A second accepted selection incremented the analysis version and removed superseded outputs. A separate test exercised all 87 frame positions.

| Official UC03 check | Result |
|---|---|
| UC03-T1 | S01 received accepted true. |
| UC03-T2 | Six echoed seeds were checked in order. A separate replay checked that Canvas uses changed server-echo coordinates. |
| UC03-T3 | S01 request and response contained empty branch seed lists. A separate replay checked the selected branch role and group. |
| UC03-T4 | S01 received a nonempty opaque selection hash. |
| UC03-T5 | S01 received validation.valid true. A conflicting acceptance/validation replay kept the draft editable. |

## Official scenario execution

Full means the case workflow or complete interaction addressed by the scenario. Focused means the named numbered responses and assertions ran against the shipped page. Replay adapts case and version IDs to the test context and preserves outcome and display data. Several scenarios have additional numbered responses beyond this coverage.

| Scenario | Execution method and scope | Expected behavior | Observed behavior | Remaining limitation |
|---|---|---|---|---|
| S01 happy_s0 | Full mock HTTP workflow and focused original Stage B terminal/results replay | Complete the case workflow and display the supplied S0 profile | Create, upload, analysis, landing, simulation comparison, audit, byte-preserving export and supersession passed | Synthetic ingestion and calculation. Backend lineage remains static. |
| S02 happy_s1 | Focused original Stage B terminal/results replay and Python mock axis check | Render S1 profile and confidence band with safe axes and hover | Exact supplied profile, band and initial landing shape appeared | No second full S1 create/upload run. |
| S03 precheck_low_fps | Focused numbered terminal warning replay | Preserve the low-fps advisory and allow trace selection | Exact warning and remediation appeared. Trace panel remained available | Later stages were outside the replay. |
| S04 precheck_motion | Focused numbered terminal warning replay | Preserve the motion advisory and allow trace selection | Exact warning and remediation appeared with trace available | Synthetic motion fixture. |
| S05 stage_a_tic_failed | Focused numbered failed Stage A after submission | Prominent hard stop, verbatim copy and blocked stopped chain | Reason persisted through revisit and draft edit. Accepted new version superseded it | No clinical transit failure induced. |
| S06 stage_a_diameter_failed | Focused numbered failed Stage A after submission | Show hard stop and withhold downstream actions | Exact copy, no retry and no Stage B POST | Synthetic failure. |
| S07 inversion_failed | Focused numbered failed Stage B | Present analysis failure and retain valid extraction | Exact copy appeared. Diameter and TIC remained available | Synthetic inversion failure. |
| S08 no_call | Focused numbered Stage B Complete and results | Neutral classification with valid capabilities | Neutral approved phrase, curve, envelope and planning visible | No independent classification. |
| S09 partial_result | Focused numbered Stage B Complete/results and nullable replay | Retain valid outputs and omit unavailable fields | Curve and residual remained. Unavailable envelope was omitted | CI-14 still affects landing response nullability. |
| S10 in_progress | Full four-snapshot browser replay | Queue 3 → 1 followed by stage and elapsed updates | Inversion stage and 42 and 121.7 seconds appeared. Case badge fetched only on submission and Running transition | S10 supplies no terminal state. |
| S11 cancelled | Full original running/cancel interaction and delayed terminal polling | Wait for authoritative job confirmation | Cancel response alone left the row unsettled. Polling displayed the terminal reason. Separate race regression covers completion winning | Synthetic cancellation transport. |
| S12 system_failure | Focused both numbered responses in separate browser tests | Separate unavailable submission and timeout from clinical failure | Submission started no job and showed neutral feedback. Timeout copy remained exact | Real outage integration remains open. |
| S13 virtual_stent | Focused original submit/terminal/collection, compatible comparison replay and S01 mock comparison | Show lifecycle and overlay compatible labeled curves | Stage V lifecycle displayed. The incompatible record was withheld. Compatible records compared with a persistent dashed Simulated overlay | Original S13 curve has 60 samples against the canonical 200. |
| S14 landing_zone_drag | Full original response pair, UC06 examples, precision test and mock boundary probe | Use server clearance, debounce release and place the notice inline | Original 33–48 and 38–43 mm responses displayed. Request counts, baseline retention and untouched endpoint precision passed | The mock returns false for exact 26.344–41.001 mm and true for its full-precision bounds. |
| S15 hashgate_failure | Focused numbered terminal integrity replay | Neutral infrastructure style and downstream block | Verbatim reason and remediation, with no Stage B submission | No real persistence fault introduced. |
| S16 invalid_selection | Focused both original 422 responses and browser letterbox click | Reject invalid input without losing the editable draft | Letterbox click added no point. Both messages appeared and editing remained enabled | Original out-of-bounds details say 64×64. Client uses the decoded 512×512 image bounds. |
| S17 ordering_violation | Full original Stage B 409 and safe reconciliation replay | Refresh and block until eligible, then require explicit action | Ineligible state and wrong-series extraction stayed blocked. Current matching extraction enabled Analyze without replaying the POST | The explicit recheck applies to the documented Stage B ordering code. |

## Cross-cutting verification

| Check | Executed evidence and limit |
|---|---|
| X01 Reference geometry | Canonical registration, landmarks, unrelated-frame suppression, DPR and letterboxing passed. |
| X02 Release and debounce | S14 verified no movement requests and checked timing across 300 ms. |
| X03 Backend interpretation | S14 and nullable replays updated supplied residual/envelope fields and server clearance. |
| X04 Stage V independence | S13 kept landing interaction and baseline available during Stage V. |
| X05 Branch role and grouping | The echo replay captured the supplied daughter opening role and an explicit branch group. The UI exposes the other two roles. Backend coverage remains CI-17. |
| X06 Indeterminate | Complete remained distinct from failure with retained reasons and a new-analysis draft. |
| X07 Ownership | Case, acquisition, version, reselection, cancellation, archive, reload and reordered-response regressions passed. Reload did not submit another job. CI-08/18 remain external. |
| X08 SSO | Configured return and unavailable sign-in replay passed. Production SSO was outside this run. |
| X09 403/404 | Replays checked inaccessible-case clearing and non-destructive missing frame/resource handling. |
| X10 Upload remediation | Browser 413/422 checks verified exact inline guidance. The mock accepts arbitrary synthetic bytes. |
| X11 Poll recovery | Interruption and reconnect passed without duplicate mutation. |
| X12 Hard-stop persistence | S05 stayed blocked through revisit and draft editing until accepted version change. |
| X13 Infrastructure separation | S12 and S15 remained distinct from S05–S07 clinical/compute states. The tests cover the supplied reason families. |
| X14 Display safety | Rendered chart axes and hover, job rows and audit fields passed the prohibited-value checks. The reviewed views provided no treatment recommendation or actual Post-stent interpretation. Valid exports retain plotting arrays. |
| X15 Test-only controls | Browser normal mode hid mock controls. Live-shell regressions verified no mock endpoints. Source confirms the synthetic configuration gate. |

## Defects corrected

- Case badge refresh now reads the authoritative case on active-job submission and meaningful lifecycle changes. Position-only and elapsed-time-only updates do not trigger reads. Late responses are guarded by case, version, job revision and refresh sequence.
- A recognized Stage B ordering rejection offers a status recheck. It requires eligible server state and a fresh matching extraction. Analyze remains an explicit operator action. Unrecognized conflicts retain their context-specific block.
- Native landing controls preserve unrounded endpoints and supplied bounds. Moving one endpoint keeps the other endpoint exact. The display shows up to six decimals without changing serialization.
- An inconsistent selection echo keeps the draft editable. A malformed physiology profile is withheld with an integrity notice.

## Executed checks

| Command or check | Result |
|---|---|
| `.\.venv\Scripts\python.exe -m unittest discover -s apps/cathlab_demo/tests -p 'test_cine_*.py'` | 13 passed. Existing FastAPI/Starlette deprecation notices. |
| `node --test apps/cathlab_demo/tests/profile.test.mjs apps/cathlab_demo/tests/ownership.test.mjs apps/cathlab_demo/tests/extraction-display.test.mjs apps/cathlab_demo/tests/result-integrity.test.mjs` | 22 passed. Existing profile module-type notice. |
| `npm run test:browser` | 80 passed in 5.7 minutes, including 12 new tests. All 103 existing tests and 12 new tests passed across the three runners. |
| `npm run test:browser -- phase-one-acceptance.spec.cjs --grep 'S11 cancel response'` | 1 passed in 6.7 seconds after adding an assertion that the post-cancel poll was in flight. This repeats one of the 80 browser tests. |
| Supplied `validate_static()` and `smoke(errors, 'http://127.0.0.1:8766')` | Passed. All six application JavaScript asset routes returned HTTP 200 with JavaScript MIME types. The served contract matched the bundled bytes. |
| Git, frozen bundle and original ZIP/PDF comparison | Passed. The frozen bundle and improved mock have no changes against the Batch 1D checkpoint. Both original hashes match the audit record. All 182 compared original API, use-case and fixture entries match in content. |

Capture workflow screenshots with `$env:CINE_CAPTURE_PHASE_1='1'`. [Accepted trace](screenshots/phase-1-trace.png) · [Extraction and TIC](screenshots/phase-1-extraction.png) · [Baseline and initial interval](screenshots/phase-1-baseline.png) · [Simulation comparison](screenshots/phase-1-simulation.png) · [Provenance audit](screenshots/phase-1-audit.png)

## Remaining limitations and exit decision

Frontend limits include conservative handling of unbound jobs after reload, multi-acquisition simulation gating, generic or retained feedback for some background reads, and conservative series deletion where consumption cannot be established. Advanced viewer and graph interactions remain future work.

External dependencies include CI-08 acquisition/run lineage, CI-13 advisory precheck state, CI-14 nullable evaluation schema, CI-15 diameter-bound syntax, CI-18 semantic report/provenance lineage, S13 and S14 fixture disputes, and production SSO, ingestion, and validation. The issue register also tracks typed mock validation, precheck intermediate metadata, deletion granularity, envelope/remediation scope, tooling warnings, and future wireframe semantics. [Contract issues](CONTRACT_ISSUES.md)

**Recommended disposition** — accept the exercised frontend behavior for synthetic review. Hold unconditional frozen-contract sign-off until the owner resolves or explicitly accepts the remaining criteria and fixture conflicts. Clinical deployment approval depends separately on real backend integration, representative data, clinical validation, and the responsible team's decision. Phase 2 remains pending.

## Approved correction before Phase 2

The owner conditionally accepted verified synthetic behavior and approved Phase 2. The preceding counts describe Batch 1E. The separate correction upgraded UC10-05 from Partial to Implemented but not fully verified. UC01-05 remains Implemented but not fully verified with additional executed evidence. The current count is 67 Verified, 2 Implemented but not fully verified, 0 Partial, 0 Missing and 1 Blocked. Four focused background tests passed. UC06-01 and unconditional acceptance remain pending.
