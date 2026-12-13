# Progress and verification

Updated 2026-12-13 (Asia/Calcutta). Initial audit baseline `60a5aa322bc1af243514706a3e760b5e785d7ace`, branch `main`. The audit sections below are historical. Phase 3 is checkpointed locally in `9b1b683`; Phase 4 in `8856931`; Phase 5 in `eb378de`. Phase 6 is implemented in the working tree for review. The frozen API, fixtures, original resources and improved mock are unchanged.

## Phase tracker

| Phase | State | Evidence / next dependency |
|---|---|---|
| 0 Discovery/audit/planning | Complete for available material | Six documents; all 11 UCs mapped individually; code/contract/scenario review; baseline suites and HTTP smoke; limited browser walkthrough |
| Original package/wireframe comparison | Complete | Original ZIP compared in place; 70 original criteria covered; all six PDF pages visually reviewed |
| 1 Frozen-contract compliance | Batch 1E reviewed | Synthetic frontend acceptance is conditional. See the criterion matrix and open lineage, envelope and fixture issues. |
| 2 Professional viewer | Provisionally accepted | Bounded playback, shared source transform, display controls and expanded viewer. |
| 3 Vessel interaction | Provisionally accepted | Individual edits, bounded history, transformed drag and accepted-state ownership. |
| 4 Linked visualization | Provisionally accepted | Clean 156-test rerun and local checkpoint `8856931`. |
| 5 Stent interaction | Provisionally accepted | Clean 166-test rerun and local checkpoint `eb378de`. |
| 6 UI/UX improvements | Implemented for review | 180 tests passed; workstation shell, adjacent editing, acquisition previews, shared companion profile, TIC stepping and approved measurement display. |
| 7 Architecture/performance | Not started | Small module seams begin in Phase 1; broader extraction later |
| 8 Full acceptance/regression | Not started | Browser tests start in Phase 1; complete scenario evidence still pending |
| 9 Real backend integration | Blocked by missing external service | Staging gateway/API/SSO and approved inputs |
| 10 Handoff/deployment | Not started | Frontend evidence, real integration and responsible-team validation |

## Mock regression checks

Command used after installing declared dependencies into local `.venv`:

```powershell
.\.venv\Scripts\python.exe -u -m unittest discover -s apps/cathlab_demo/tests -p 'test_cine_*.py' -v
```

Result: **13 passed**: 10 `CineMockTests`, 3 `CineLiveTests`; 0 failures. Runtime reported 0.047 seconds outside the restricted environment. Initial system Python lacked FastAPI. Initial sandboxed asyncio runs hung; equivalent execution outside the sandbox passed. This is an environment restriction, not a failing application assertion. FastAPI/Starlette emitted Python 3.14 deprecation warnings for `asyncio.iscoroutinefunction`.

Mock method evidence keys used by the matrix:

| Key | Existing `test_cine_mock.py` method |
|---|---|
| M1 | `test_upload_check_select_extract_analyze_and_report` |
| M2 | `test_s1_fixture_is_used` |
| M3 | `test_advisory_prechecks` |
| M4 | `test_terminal_failures` |
| M5 | `test_neutral_no_call_and_partial_results_survive_export` |
| M6 | `test_queue_idempotence_and_cancel` |
| M7 | `test_service_unavailable` |
| M8 | `test_virtual_records_are_per_request_and_publish_on_completion` |
| M9 | `test_landing_zone_feedback` |
| M10 | `test_invalid_selection_and_version_gate` |

These call Python endpoint functions directly, not HTTP routing or browser controls. The 3 live-shell tests check fixture/live configuration separation, API routing-error response and sign-in URL validation. They do not connect to SSO or a medical backend.

## Geometric prototype regression checks

```powershell
node --test apps/cathlab_demo/tests/profile.test.mjs
```

Result: **10 passed**, 0 failures. Covers synthetic width/edge recovery, gaps, nearby branches, polarity and multiple/overlapping geometric spans. These tests do not establish Cine frontend acceptance or clinical algorithm accuracy.

## Package validation and HTTP smoke checks

Invoked the existing validator's `validate_static()` directly: returned `[]` (pass). Also invoked its `smoke(errors, 'http://127.0.0.1:8766')` after `validate_static()`: returned no errors. This deliberately avoided `main()`, which writes a validation report into the supplied package. No validator logic was rewritten. PyYAML was not installed; its existing text-fallback branch checked the OpenAPI endpoint, not full schema validity.

The supplied smoke function verifies health, seeded extraction with 19 samples, and PNG frame 16 over HTTP. It does not test upload, full job lifecycle, authentication, simulation or export. Static checks verified 87 canonical frames, arrays/CI/coordinates, 17 scenario directories and forbidden-key checks on oracle JSON. They are not a full schema validator or a clinical validation study.

## Browser review

Used the background in-app browser against the real loopback workspace on port 8766. Observed the seeded case/reference image, Analyze submission, Queued position 1, Running elapsed time, completed baseline/CI, normal-mode hidden provenance, Plan stent controls and initial interval after opening the panel. Screenshot inspection confirmed the two-column light layout and reference centerline.

Observed defects: omitted Running stage; frame 16 displayed as 17 of 87; no interval before opening Plan stent; normal-mode View provenance invisible. No full browser acceptance suite was added or run. No claims of browser-tested no_call, hard-stop, cancellation, upload, simulation, missing-frame or race paths. Screenshot images were inspected in-tool, not saved as repository artifacts. Smaller viewport/accessibility review remains future work.

## Additional diagnostic probes

In a separate Python process, reset synthetic mock state and temporarily patched `TIMELINE` to zero for deterministic endpoint-function probes (no file changes):

- Accepted selection, submitted new Stage A/B, compared result `job_ids` against `current_jobs`: result stayed `job-a-oracle-001`/`job-b-oracle-001`, actual jobs were `job-stage_a-0002`/`job-stage_b-0003` (CI-18).
- Removed `seed_id` from one main seed and submitted branch role `unsupported`: response still had `accepted: true` (CI-17).
- Inspected all numbered scenario JSON top-level statuses/outcomes/errors and oracle sample qualities. S16 bounds details use legacy `[64,64]`; all oracle TIC samples are `good` (CI-22).

These probes demonstrate specific simulator discrepancies, not broad contract compliance. Repro recipe: import `apps.cathlab_demo.cine_package.mock_server.main`, `reset_mock_state()`, patch all `TIMELINE` entries to `(0,0)`, submit fixture `vessel_selection_reference.json`, call Stage A/B and compare `results()['job_ids']`; reset, remove ID/add unsupported role and call `vessel_selection`.

## Deliverables and working-tree hygiene

- [Persistent rules](../AGENTS.md)
- [Consolidated context](PROJECT_CONTEXT.md)
- [Criterion-level matrix](REQUIREMENTS_MATRIX.md)
- [Implementation sequence/architecture](IMPLEMENTATION_PLAN.md)
- [Contract and implementation issues](CONTRACT_ISSUES.md)
- This progress/evidence record.

No application source edits, contract edits, fixture edits, framework migration, commits or pushes were performed. A local `.venv` was created and dependencies installed from declared requirements; its own ignore file excludes its contents. Root `.gitignore` was absent and not added during documentation-only scope. Generated Python caches from the audit were removed after validating their resolved paths remained inside this workspace. The final working tree contains only AGENTS.md and the five docs Markdown files as untracked changes; the local virtual environment is ignored. The loopback audit server and hung sandbox attempts were stopped. Do not add identifiable medical records.

Final documentation verification: 70 unique acceptance IDs and all 17 scenario IDs present; status counts are 53 implemented in source, 11 partial, 5 missing, 1 unverified. All six requested documents exist and their local Markdown links resolve. `git diff --exit-code -- apps README.md` passed, confirming no tracked application/package changes.

## Next review point

Review proposed Phase 1A in the plan. The audit does not authorize implementation. Original wireframe/handoff are now reviewed and owner questions CI-25 through CI-28 are recorded; confirmed frontend gaps remain actionable after phase approval. Maintain the matrix as implementation and browser evidence accumulate. Full frontend acceptance, real backend integration and clinical deployment readiness remain unestablished.

## Follow-up: original resources and acceptance comparison

Original resources now available: `docs/ui_intern_package.zip` and `docs/wireframe.pdf`. The previous sections record the initial audit's tests and environment; this follow-up did not rerun application suites or start implementation.

### Original package check

Read every ZIP file entry, compared corresponding bundle bytes, then normalized CRLF/LF for differing text files. Compared JSON data content as well. Of 191 file entries: 171 byte-identical, 16 newline-only, 2 substantive changes, 2 absent generated artifacts; no additional bundled files. All 11 original use-case files, OpenAPI, freeze document, behavior guide, narrative and state machine are byte-identical. Reason registry and all fixture content match. Substantive differences are only `mock_server/main.py` and `mock_server/requirements.txt` (adds python-multipart). Full normalized mock diff reviewed; improved backend retained.

Newline-only list:
- `api/reason_codes.json`
- `fixtures/oracle_spline_single/extraction_display.json`
- `fixtures/oracle_spline_single/landing_zone_covers_focal.json`
- `fixtures/oracle_spline_single/landing_zone_too_short.json`
- `fixtures/oracle_spline_single/PROVENANCE.json`
- `fixtures/oracle_spline_single/results_happy_s0.json`
- `fixtures/oracle_spline_single/series_meta.json`
- `fixtures/oracle_spline_single/vessel_selection_reference.json`
- `fixtures/oracle_spline_single/virtual_stent_examples.json`
- `fixtures/scenarios/scenario_01_happy_s0/01_upload_series_201.json`
- `fixtures/scenarios/scenario_01_happy_s0/04_vessel_selection_200.json`
- `fixtures/scenarios/scenario_01_happy_s0/10_results_200.json`
- `fixtures/scenarios/scenario_01_happy_s0/11_landing_zone_drag_200.json`
- `fixtures/scenarios/scenario_01_happy_s0/README.md`
- `mock_server/run_mock.bat`
- `mock_server/run_mock.sh`

Original generated files absent from bundle: `validation/VALIDATION_REPORT.json` and `validation/__pycache__/validate_package.cpython-312.pyc`. Neither is a normative requirement or runtime feature. No originals were extracted over the bundle and no original code/bytecode was executed.

### Original criterion coverage check

Parsed the original acceptance sections, including both UC09 failure sections, and matched every criterion text to matrix rows. Counts 5/6/7/7/8/5/7/6/8/5/6 = 70; zero unmapped. Matrix also retains five UC03 acceptance-test outputs, cross-cutting rules and 17-scenario mapping. Implementation inventory unchanged: 53 source-implemented, 11 partial, 5 missing, 1 unverified. Matching source requirements is not browser acceptance.

### Wireframe check

Used Poppler `pdftoppm -scale-to 1400 -png` and visually inspected all six pages. `pdftotext -layout` returned only page breaks: PDF is image-based. Page 1 blank; pp2-6 mapped as WF01-WF12. No dedicated Deployment screen exists. Added acquisition gallery/context, reference/acceptance states, linked interval ticks and unsupported clinical workflow distinctions. New issues CI-25-CI-28 and phase amendments are in the updated documents. Retained vanilla JavaScript/incremental modularization.

### Resource integrity and follow-up verification

SHA-256 of original ZIP: `68c2c43dda1644fde55e4aa8fb9ef6d47b15aef4025ea44ebb3fbafeecf43387`.
SHA-256 of original PDF: `ed6a87d0a4353feba6ed5fd3e1602cb28adb76afcbf312a057cca4932c2b4981`.

All six planning documents updated; original files preserved. Follow-up adds documentation evidence only, with no new runtime/clinical validation claim. Application, improved mock, frozen files and fixture contents remain unchanged. Rendered pages and comparison scratch files are temporary audit artifacts, not product assets.

## Batch 1A implementation delivery (2026-12-11)

Explicitly approved scope: state ownership, minimal modularization, polling reliability and browser-testing foundation only. Batch 1B has not started. Initial audit/follow-up descriptions above retain historical context; this section describes current source.

### Files created and modified

Created:

- `apps/cathlab_demo/web/session.mjs`: frozen operation snapshots and verified local submission associations.
- `apps/cathlab_demo/web/api-client.mjs`: request/error/timeout boundary, stale checks and in-flight identical mutation deduplication.
- `apps/cathlab_demo/web/job-poller.mjs`: per-job timers, authoritative terminal handling, transient GET/reconciliation retry and backoff.
- `apps/cathlab_demo/tests/ownership.test.mjs`: six helper tests.
- `apps/cathlab_demo/tests/browser/ownership.spec.cjs`: nineteen deterministic browser tests using shipped frontend assets and synthetic transport interception.
- `package.json`, `package-lock.json`, `playwright.config.cjs`: reproducible browser-testing setup (lock resolves Playwright 1.65.2); no framework/build migration.
- `.gitignore`: local environment, dependency, cache, test-output and credential exclusions.

Modified `apps/cathlab_demo/web/cine.js` to integrate those modules, guard every asynchronous continuation, invalidate obsolete work before navigation, retain owned automatic chaining, and conservatively handle CI-08. Modified `apps/cathlab_demo/cine.py` only to allowlist the three new JS module assets. Updated AGENTS and all five planning documents. No edits to geometric algorithms, mock backend, frozen contract, fixtures or original handoff/PDF; no commit or push.

### Architecture and bugs addressed

Operations capture case ID, series ID, analysis version, view epoch, selection generation and archive state. Session invalidation aborts pending GETs and stops poll timers; mutation requests may finish server-side but cannot update an obsolete UI. Refresh sequence/job-revision ownership rejects reordered state snapshots. Older action finally blocks cannot unlock newer operations. Frames, chart continuations, extraction, physiology, simulations, landing evaluations, provenance, report downloads and automatic Stage B obey ownership checks. Draft trace edits invalidate asynchronous ownership while accepted server state remains authoritative until replacement acceptance/version refresh.

Poll GET failures use 1/2/4/8/15-second capped backoff; neutral infrastructure feedback clears on recovery. Terminal artifact reconciliation retries reads only. Automatic Stage B intent is consumed before POST so read retry cannot resubmit it. Cancellation relies on a final poll; case/series change, accepted version change, archive, pagehide and session expiry stop obsolete work. BFCache restoration reloads a fresh session. Identical pending mutation requests share a request; active identical simulations are deduplicated without blocking distinct parameter submissions for a single-acquisition case.

### Existing regression checks

Final existing suites executed: **13 Python tests passed** (`test_cine_*.py`) and **10 geometric Node tests passed** (`profile.test.mjs`): all 23 prior tests. Python tests run outside the sandbox because restricted asyncio hung during the baseline audit. Known FastAPI/Starlette Python 3.14 deprecation warnings remain. Node emits an informational module-type warning for the existing profile.js; no assertion failure.

### New helper checks

`npm run test:ownership`: **6 passed**. Covers every context identity dimension/generation/archive, association independence from private metadata, stale mutation rejection without replay, concurrent identical POST deduplication, GET abort/disposal, capped backoff and retry of terminal read reconciliation without re-polling/re-submitting completed work.

### New browser checks

Final browser run result: **19 passed, 0 failed** in the completed final run (1.7 minutes) against the delivered source. Total executed test assertions by suite: 23 existing regression tests + 6 new helper tests + 19 new browser tests = **48 passing tests**.

The nineteen tests cover late Case A detail after B, acquisition switch during extraction, stale physiology after case switch, re-selection during physiology, stale simulation collection after context change, out-of-order landing evaluations plus context change, provenance/report ownership, both allowed/blocked automatic Stage B paths, temporary poll outage/recovery with one mutation, Cancelled and Complete cancellation races, archive cleanup, pagehide/double-click submission, late frame decode, late job submission response, unknown-public-job gating, session expiry and multi-acquisition simulation disablement.

An early browser run had a test-only return-to-case assumption corrected: verified in-session associations can restore prior results, so a second Analyze click was inappropriate. A later run caught an unapplied unverified-job caption replacement, which was corrected. A completed run passed 19/19; source-ordering refinements and the interrupted last run warranted the final rerun above. Only the final completed result establishes the delivered source's full new-suite result.

### Static validation, HTTP smoke and integrity checks

Supplied `validate_static()` and `smoke(errors, 'http://127.0.0.1:8766')` passed with no errors. Invoked functions directly so no validator report was written into the package. All three new module asset routes returned HTTP 200 with JavaScript content type. Original ZIP/PDF SHA-256 values match those recorded above; `git diff --exit-code -- apps/cathlab_demo/cine_package` passed. `git diff --check` passed. The static validator's existing text-fallback OpenAPI check remains narrower than full schema validation.

### Remaining limits and backend dependencies

- CI-08 remains open. No public Job series_id is invented or private mock field consumed. Explicit successful submissions establish in-memory job associations, and extraction must match its supplied series ID. Unassociated existing jobs remain case-level and cannot enable acquisition-bound work or automatic follow-up.
- After reload, an existing completed physiology chain may require an explicit Analyze to establish a verifiable local association. Unknown active jobs are polled to terminal and conservatively gate acquisition actions. Association persistence is intentionally absent.
- Multi-acquisition simulation submission is disabled because public simulation records cannot identify an acquisition. Single-acquisition simulation remains available with verified current extraction/baseline. Backend clarification is required for full multi-acquisition lineage and capability restoration.
- Backend report/provenance and fixture job_ids inconsistency (CI-18) is unchanged. UI response ownership does not repair semantic backend provenance or establish cross-client exactly-once execution.
- Mutation timeout/transport errors can leave an unknown server outcome. The client never blindly replays a mutation; cross-reload/client idempotency and authoritative reconciliation still need backend support.
- Browser interception verifies frontend ownership paths, not a real medical backend, live SSO, clinical accuracy or all 17 official scenarios. No full UC01-UC11 completion or clinical readiness claim. Other audit gaps remain later batches.

### Manual review instructions

1. Install Python requirements into `.venv`, run `.\.venv\Scripts\python.exe -m apps.cathlab_demo.cine --port 8766`, and open `http://127.0.0.1:8766/`.
2. In the synthetic seeded case, select Analyze. Confirm normal results and single-acquisition simulation still work. Reload: existing job association is intentionally not guessed; use explicit Analyze when available.
3. With multiple synthetic cases/acquisitions, throttle network in browser developer tools. Switch case/series during pending reads or analysis. Old charts, notices, audit panels and downloads must not populate the new context. Unknown jobs show case-level acquisition-unverified text; multi-acquisition Simulate is disabled with explanation.
4. Start analysis, temporarily interrupt network, restore it: neutral connection feedback appears and polling recovers automatically; no second job POST is sent. Cancel near completion and observe the server-polled final state. Archive a running case and verify obsolete polling stops.
5. Provenance remains in its existing `?test=1` synthetic footer (normal-mode access is later Batch 1D). Change context while provenance/report is pending; no old ledger/download should appear.
6. For reproducible delayed/reordered responses, stop any manual server on 8766, run `npm ci`, `npx playwright install chromium`, `npm run test:ownership`, then `npm run test:browser`. Playwright starts/stops its own loopback server; failure traces are retained under ignored `test-results/`. No product test hooks are installed.

Stop point: Batch 1A only; present results for review before Batch 1B. No UI redesign, React migration, medical calculations or frozen-resource modification.

## Batch 1B status display and recovery

Batch 1A is checkpointed in local commit `36c5661`. The checkpoint explicitly stages the reviewed implementation, tests, setup and planning files. Original ZIP/PDF remain outside that commit. The checkpoint was not pushed.

Modified `cine.js`, `cine.html`, and `cine.css` for case badges, lifecycle, advisory pre-check, viewer feedback and inline recovery. Updated `api-client.mjs` for guarded frame blobs and validated error envelopes, and `job-poller.mjs` to pass infrastructure errors to the shared banner. Extracted the existing browser fixture harness into `synthetic-workspace.cjs`, updated the original scrub assertion in `ownership.spec.cjs`, and added `status-recovery.spec.cjs`. Before/after synthetic UI captures are under [screenshots](screenshots).

### Verification

- Python mock and live regression tests: 13 passed.
- Existing geometric Node tests: 10 passed.
- Batch 1A ownership helper tests: 6 passed.
- Final browser suite: **39 passed** in 2.3 minutes (19 prior browser tests and 20 new Batch 1B tests). All 48 prior tests and 20 new tests passed, for 68 total.
- Frozen package static validation and HTTP smoke passed on loopback. All four frontend module asset routes returned HTTP 200 with JavaScript content types.
- Original ZIP/PDF still match the recorded hashes. The bundled frozen API, fixtures and mock are identical to the checkpoint.

The browser tests verify criterion evidence in the matrix. Network, SSO and HTTP error fixtures are synthetic. Production SSO, CI-08, CI-13 and CI-18 remain pending. The derived case badge reflects the last authoritative case snapshot. Case status is never inferred from a job payload.

### Manual review

1. Start `.\.venv\Scripts\python.exe -m apps.cathlab_demo.cine --port 8766` and open `http://127.0.0.1:8766/`. Use the synthetic workspace.
2. Open **Cases** and compare the badge in the list and detail. Run **Analyze** and inspect Queued, Running, actual stage and elapsed time, and the retained terminal row.
3. Drag to frames 0 and 86, then use **Reference frame** to return to 16. Select another frame after any missing-frame notice.
4. Use a synthetic upload to try the pre-check. Verify the advisory label, completion state and continued vessel selection after an advisory failure. Browser tests simulate that failure and the rest of the HTTP error paths.
5. Stop the manual server and run `npm run test:browser` for deterministic recovery and race coverage. For specific paths run `npm run test:browser -- status-recovery.spec.cjs`.

## Batch 1C extraction and physiology visualization

Batch 1B is checkpointed in local commit `5ff14d3`. The checkpoint includes the reviewed implementation, tests, planning documents and synthetic before/after screenshots. The original resources were excluded and the commit was created locally.

Modified `cine.js`, `cine.html`, and `cine.css` for numbered reference landmarks, TIC metadata and quality, initial landing interval, supported result fields, and outcome-specific rendering. `cine.py` serves the new `extraction-display.mjs` module. Added Node adapter tests (`extraction-display.test.mjs`), browser replay tests (`extraction-results.spec.cjs`) and eight synthetic screenshots. The earlier request ownership, polling and error recovery modules were preserved.

### Verification results

- Python mock/live regression tests: 13 passed.
- Existing Node geometry and ownership tests: 16 passed.
- New display adapter helper tests: 2 passed.
- Chromium regression and display suite: 59 passed in 3.5 minutes (39 existing and 20 new). Across Python, Node and Chromium, all 68 existing and 22 new tests passed.
- Supplied static validation and HTTP smoke passed. All five JS asset routes returned 200 and JavaScript content types. Frozen bundle and mock diff versus checkpoint is empty. Original handoff ZIP and wireframe SHA-256 values match the audit record.

### Synthetic screenshots

- [Reference-frame landmarks](screenshots/batch-1c-landmarks.png)
- [Diameter and linked pointer marker](screenshots/batch-1c-diameter.png)
- [TIC with degraded sample metadata](screenshots/batch-1c-tic.png)
- [Physiology, confidence band and initial landing interval](screenshots/batch-1c-physiology.png)
- [Neutral no-call](screenshots/batch-1c-no_call.png)
- [Partial result](screenshots/batch-1c-partial_result.png)
- [Complete-indeterminate](screenshots/batch-1c-indeterminate.png)
- [Stage A hard stop](screenshots/batch-1c-hard-stop.png)

### Manual review

1. Start `.\.venv\Scripts\python.exe -m apps.cathlab_demo.cine --port 8766` and open `http://127.0.0.1:8766/`.
2. Open the synthetic case from **Cases**. On reference frame 16, open **Landmarks** and match the numbered points to the supplied kind and ID. Resize the window. Move off the reference frame and confirm the overlay disappears.
3. Open **More results** and select **Diameter**, then hover over a plotted point to see the linked image marker. Select **Contrast over time**, switch samples, and inspect the metrics and quality.
4. Run **Analyze**. Inspect the baseline, confidence band, and initial landing interval before opening **Plan stent**. The vertical axis has no numeric physiology labels. Hover shows distance in mm only.
5. With the manual server stopped, run `npm run test:browser -- extraction-results.spec.cjs` for fixture-based outcome replay. Optional screenshot refresh uses `$env:CINE_CAPTURE_BATCH_1C='1'` in PowerShell before running that command.

CI-08, CI-13, CI-14 and CI-18 still need backend or contract-owner decisions. Phase 1E retains case status freshness, persistent 409 recovery and full scenario acceptance. The pixel checks confirm display registration against the synthetic fixture. They do not validate anatomical detection or establish clinical readiness. Batch 1D is pending review.

## Batch 1D audit, report and simulation integrity

Batch 1C was checkpointed locally in `6fd96f0`. The original ZIP and PDF were excluded. Batch 1C's TIC arc fraction was confirmed from the render path and the exact-value browser assertion.

The results workspace now includes normal-mode provenance. The audit panel displays supplied schema versions, identifiers and timestamps through a display allowlist. Report export validates required data and context before downloading the original HTTP response bytes. Stage V guards enforce verified baseline ownership, bounds, declared simulation labeling and exact axis compatibility. Landing sliders update a local preview and show the server's clearance and notices after a debounced release.

### Verification

- All 13 Python regression tests passed.
- All 22 Node geometry, ownership, extraction and integrity tests passed, including 4 new tests.
- All 68 Chromium tests passed in 4.3 minutes, including 9 new tests. Across Python, Node and Chromium, all 90 existing and 13 new tests passed.
- Static package validation and official HTTP smoke passed. All six application JavaScript routes returned HTTP 200 with JavaScript content types. The ZIP and PDF hashes match the audit record, and the frozen bundled package has no changes relative to the checkpoint.
- Byte-for-byte report equality was verified with a synthetic JSON response containing a UTF-8 BOM, tabs, a trailing CRLF and clinical plotting arrays. Shared missing, access and unavailable service paths were replayed.
- An additional HTTP check exported the unchanged mock's seeded case after Stage B completed. The report contained 18,421 bytes and 200 curve samples. The job and both report analysis versions matched, and the frontend validator accepted the artifact.

### Synthetic screenshots

- [Normal-mode provenance](screenshots/batch-1d-provenance.png)
- [Landing-zone evaluation](screenshots/batch-1d-landing.png)
- [Virtual-stent comparison](screenshots/batch-1d-simulation.png)

### Manual review

1. Start `.\.venv\Scripts\python.exe -m apps.cathlab_demo.cine --port 8766` and open [the local workspace](http://127.0.0.1:8766/). Open the seeded synthetic case and run **Analyze**.
2. Open **View provenance**. Check the analysis context, supplied schema versions and opaque identifiers. Select **Download report** and check the case/version filename and the top-level and nested versions in the downloaded JSON.
3. Open **Plan stent**. Move the interval sliders, check the local shade and release to evaluate. Use about 26–42 mm for a covering interval in the seeded mock case. Try 31.3–35.3 mm for the inline non-covering response.
4. Run two simulations at different valid diameters. While a job is active, check its server stage and time and move the landing sliders. Switch the comparison parameter set and verify the persistent Simulated label and dashed line.
5. Stop the manual server and run `npm run test:browser -- result-integrity.spec.cjs` for deterministic failure, stale-response and fixture replay. Use `$env:CINE_CAPTURE_BATCH_1D='1'` to refresh the screenshots.

CI-08, CI-13, CI-14, CI-15 and CI-18 remain open. Phase 1E retains case-status freshness, persistent 409 reconciliation, full scenario acceptance and fixture follow-up.

## Batch 1E consolidated acceptance

The reviewed Batch 1D files were checkpointed in local commit `2272878`. The original ZIP/PDF and generated dependencies and caches were excluded. No remote push was made.

Case badge refresh now follows job transitions. The known Stage B ordering rejection has an explicit context-checked reconciliation action. Landing sliders retain the untouched full-precision endpoint. The frontend rejects contradictory vessel acceptance and malformed physiology curves. A normal-mode browser run completed the synthetic case from creation through export and reselection. The remaining scenarios used scoped numbered fixture replay and regressions.

The consolidated inventory has 67 verified, 1 implemented but not fully verified, 1 partial, 0 missing and 1 blocked. All 115 tests passed, including all 103 existing and 12 new. Package validation, official HTTP smoke, six asset routes, the served contract comparison, and frozen-resource integrity checks passed.

The Phase 1 exit recommendation is conditional synthetic frontend acceptance. Phase 2 was not started. [Full workflow, scenarios, tests and screenshots](PHASE_1_ACCEPTANCE.md)

## Pre-Phase 2 error-envelope correction

Batch 1E was checkpointed locally as `99a8f2e`. This separate patch adds shared message and remediation rendering for applicable background failures. Health notices clear when service recovers. Scoped case notices clear on navigation, and stale responses are withheld. Repeated equivalent messages retain one neutral live-region entry.

All four focused Chromium tests passed with `npm run test:browser -- background-errors.spec.cjs`. UC01-05 and UC10-05 have representative evidence. Exhaustive endpoint and status coverage remains unverified. UC06-01 remains blocked externally. Neither the frozen contract nor the mock changed.

## Phase 2 professional viewer

The Phase 1 correction is recorded separately in local commit `ed5aee3`. Phase 2 adds metadata-timed playback, a bounded frame cache, one transform for image and source-pixel overlays, explicit Select/Pan/Zoom tools, independent display controls and a single-pane expanded view. Editing a draft pins its frame after the first seed. Case, acquisition, page and session transitions stop obsolete playback work.

All 135 tests passed, including all 115 existing, 4 corrective and 16 viewer tests. Static validation, official HTTP smoke, all 11 JavaScript assets, the served contract comparison and frozen-resource integrity checks passed. Phase 3 was not started.

[Phase 2 acceptance, test commands, screenshots and limits](PHASE_2_ACCEPTANCE.md)

## Phase 3 interactive vessel editing

Phase 2 was checkpointed locally as `93f638c` without a push. Phase 3 adds stable individual editing, branch roles and groups, bounded undo/redo, accepted-state restoration and safe frame and gesture ownership. It uses the existing Canvas transform and selection endpoint.

All 148 tests passed, including all 135 existing and 13 new. Static validation, official HTTP smoke, all 13 application JavaScript assets, the served contract comparison and original resource hashes passed. Phase 4 and Phase 5 were not started.

[Phase 3 architecture, coordinate measurements, tests and screenshots](PHASE_3_ACCEPTANCE.md)

## Phase 4 linked visualization

Phase 3 was checkpointed locally as `9b1b683`. Phase 4 adds shared persistent and hover position state, an Inspect tool, graph spatial lines, selected sample information, clickable landmarks and TIC spatial association.

All 148 existing tests have passing evidence. The eight new Phase 4 tests comprise three helpers and five browser cases. The full browser run passed 105 tests and found two new test-code errors. After correction all five linked cases passed in a focused rerun. Python passed 13 tests and Node passed 36. Static validation, official HTTP smoke, all 14 JS assets and frozen-resource integrity passed.

[Architecture, evidence, screenshots and manual review](PHASE_4_ACCEPTANCE.md)

## Phase 5 landing and stent planning

Before implementation all 156 tests passed in a clean consolidated run. Phase 4 was checkpointed locally as `8856931`. Phase 5 adds graph boundary controls, synchronous release evaluation state, exact reset, and proposed-versus-simulated reference-frame overlays.

The full browser run passed 114 tests in 7.7 minutes. A subsequent eight-case interval run passed and adds one distinct reselection/raster cleanup case; seven are repeats. Node passed 38 tests and Python passed 13, giving 166 distinct passing tests (115 browser, 38 Node, 13 Python). The Phase 4 prerequisite had all 156 tests pass before changes. Static validation, official HTTP smoke, all 16 JS routes and the served contract byte comparison passed. Package diff is empty and original ZIP/PDF hashes are unchanged. Phase 6 was not started.

## Phase 6 professional workstation

The owner provisionally accepted Phase 5. Before source changes the complete 166-test suite passed cleanly (115 browser in 10.4 minutes, 38 Node, 13 Python); Phase 5 was checkpointed locally as `eb378de`, without pushing. Phase 6 adds a compact case/acquisition shell, six capability-based presentation stages, bounded lazy previews, nearby tracing controls, exposed graph navigation, a shared companion diameter profile, TIC sample stepping, compact planning and owner-approved mm 2 / pixel 1 measurement display with a full-precision option. API messages, server status, exact parameters and report bytes retain their existing semantics.

The final complete Chromium run passed 126 tests in 6.0 minutes with two test-file workers. Node passed 41 and Python passed 13: **180 total**, including all 166 previous tests and fourteen new checks (eleven browser, three helpers). Owned thumbnail 401/403 replays also verify access-loss cleanup without duplicate submissions. Pixel/ownership assertions were retained. The exact-value inspection test selects Full precision; one simulation caption assertion reflects the approved two-decimal display. Static/HTTP and served-asset checks passed. Original resources and the entire bundled package remain unchanged. The interactive browser inspection later timed out; no completed human clinical usability review is claimed.

[Design rationale](UI_UX_DESIGN.md) · [Acceptance, matching screenshots, commands, manual review and limitations](PHASE_6_ACCEPTANCE.md). Phase 7 remains pending user direction. Real-backend integration and clinical/deployment approval are separate.

[Acceptance report and manual review](PHASE_5_ACCEPTANCE.md)

## Practice target width

The synthetic practice planner suggests a pixel width from the two median widths just outside the selected span. It requires at least three measured samples and 75% coverage on each side. The suggestion follows the current boundaries, and applying it is explicit. The practice browser suite passed five tests, including suggestion updates, preservation of the entered width, and missing measurements beside a boundary. The existing interval-planning and result-integrity browser tests also passed. The frozen clinical sizing scope (CI-27) remains open.

On the bundled practice image, a 13.2 px target previously produced a flat 13.2 px result at 30 of 36 samples in one representative span. The synthetic preview now scales the target along the nearby taper, blends widening into the measured width at each endpoint, and limits the chart overlay to the simulated spans. For the same trace and span, two samples round to 13.2 px and both endpoints equal the measured width. The demo keeps missing samples and leaves the full sampled result available in the JSON report.

The synthetic angiogram comparison now draws the measured walls and overlays the chart's simulated width increase along their original cross-sections. The image and chart are linked, and the image overlay can be toggled while retaining the chart comparison. Geometry tests cover centered expansion, clipping to selected spans, overlapping spans and missing cross-sections. Browser tests verify placement on the synthetic vessel, registration through zoom, visibility toggling, and linked measured and simulated widths. This change passed 23 targeted browser tests, 44 JavaScript tests, and 13 Python tests. The package validation and HTTP smoke checks passed. This work is scoped to synthetic practice, with the clinical comparison dependency still recorded under CI-28.
