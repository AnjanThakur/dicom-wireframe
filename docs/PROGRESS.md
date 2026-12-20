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

## Image-focused layout follow-up — 2026-12-14

Authorized by the owner's follow-up UI request after pulling `665216b` on `dicom-2`. Added initially collapsed native workflow disclosure with current-stage identity; all five practice and six clinical steps are preserved. The right task column is sticky and independently scrollable on desktop, with normal flow on smaller screens. A larger surface uses the decoded frame aspect ratio and a neutral outer surround, preserving contain fitting, source coordinates, expanded viewing and clinical playback access.

Files: `web/cine.html`, `web/cine.js`, `web/workstation.css`, `tests/browser/workstation.spec.cjs`, the two existing viewer/extraction browser test files, the planning/design documents and two synthetic screenshots. No framework, calculation or backend changes. Initial viewport verification caught playback controls below the fold; clinical surface sizing was corrected without weakening those assertions. The first new sticky probe could not reach the sticky threshold on a short page; it now expands the existing landmark key before scrolling, representing a real longer workspace.

Browser evidence: the complete 134-case run passed 131 in 4.8 minutes and identified three tests assuming that the default view must be letterboxed. The tests were adapted to the requested fitted surface: the off-image click now targets the neutral spare area outside the image, and the DPR 1/2 landmark tests also verify fitted aspect before exercising the unchanged pixel/letterbox assertions in expanded viewing. All three passed in a focused 10.1-second rerun. Application source was unchanged between those runs. Thus all 134 distinct browser cases have passing evidence, including the two new layout cases; with 44 Node and 13 Python tests, 191 distinct tests passed across the recorded runs. This is not a claim of a single clean 134-case run after test adaptation.

Commands: `npm run test:browser -- --workers=2`; focused rerun `npm run test:browser -- cine-viewer.spec.cjs extraction-results.spec.cjs --grep "canonical landmark|zoom and pan gestures" --workers=2`; `node --test apps/cathlab_demo/tests/*.test.mjs`; `.venv/Scripts/python.exe -m unittest discover -s apps/cathlab_demo/tests -p 'test_cine_*.py'`. Validator functions were called without `main()` to preserve the supplied package.

Visually reviewed synthetic [practice tracing](screenshots/ui-layout-followup/practice-trace.png) and [clinical planning](screenshots/ui-layout-followup/clinical-planning.png). Native disclosure/keyboard, four viewport sizes, desktop sticky scrolling, control reachability, mobile flow, original-coordinate/DPR registration, playback, clinical and practice planning all have browser evidence. No horizontal document overflow was observed in the four viewport cases.

Static validation and official HTTP smoke returned no errors. Node: 44 passed. Python: 13 passed (existing dependency deprecation warnings). Package diff is empty and the original ZIP/PDF hashes match the Phase 6 baseline. Full human/clinical usability validation remains unverified. Phase 7 was not started. No commit or push is included in this UI request.

## Space allocation completion — 2026-12-14

Authorized by the owner's request to complete the UI space allocation after the initial follow-up. Replaced the fixed split/neutral side strips with a frame-sized image column and desktop tool rail; combined case/workflow header space; moved acquisition controls into a compact task card; removed the empty practice results placeholder; enlarged and responsively paired graphs. At 1366×768 the practice frame is 618×618 px and the clinical frame 578×578 px. Source image backgrounds remain intact. No filler graphs, source cropping, clinical calculations or backend changes were added.

The completed-workstation tests preserve all existing safety assertions and add image-stage/surface bound equality at four sizes. Compact lazy-gallery tests focus the second thumbnail before waiting for its preview. A full browser run caught expanded-dialog sizing inherited from the desktop rail; the image row was restored to stretch inside the dialog. The exact pixel and interval assertions were retained for replay.

Full browser run: 129 passed in 4.8 minutes; five expanded-view cases exposed the dialog sizing regression. After restoring its image-row height and retaining the tool rail at 801–999 px to avoid excessive wrapping on short landscape screens, all five passed in a 15.7-second focused rerun. All 134 distinct browser cases therefore have passing evidence. Together with 44 Node and 13 Python tests this gives 191 distinct passing tests across the recorded runs, rather than a claim of one clean final full-suite run. The earlier focused replay had four passes and one short-landscape selection timeout; that timeout was corrected in responsive source CSS, without relaxing its seed or pixel assertions.

Focused command: `npm run test:browser -- cine-viewer.spec.cjs extraction-results.spec.cjs interval-planning.spec.cjs --grep "canonical landmark|display controls|reference interval paint" --workers=2`. The full command remains `npm run test:browser -- --workers=2`. The companion chart's CSS and actual Plotly layout now both use 260 px; its shared-state browser case passed in the complete run after that correction.

Node: 44 passed. Python: 13 passed with existing dependency deprecation warnings. Static validation and official HTTP smoke passed without writing into the package. Frozen-package diff and original-resource hashes are checked separately. Source changes are limited to presentation HTML/CSS/orchestration, companion chart layout, related browser tests and documentation. No framework/dependency change, commit, push or Phase 7 work. See UI_UX_DESIGN.md for five reviewed synthetic workflow screenshots and current layout rationale.

Final visual review found an additional 126 px empty viewer row. Content-sized normal-flow tracks removed it, while expanded viewing retains its flexible image row. The subsequent 18-case replay passed 15 and found three new gap probes treating the deliberate 5 px grid spacing as excess space. The probe now measures only space beyond the configured row gap; source behavior and all existing safety assertions were retained. All four viewport cases then passed in 25.4 seconds. The final 18 distinct workstation/expanded-view cases therefore have passing evidence across these focused runs; repeated cases add no test count. Current screenshots were refreshed after the row correction.

## Single-page desktop correction — 2026-12-14

The owner supplied three screenshots showing an empty pre-analysis physiology panel and transit details below the window. These exposed limits of the previous content-height layout. The correction bounds the desktop shell to the viewport, derives image/Plotly dimensions from available space, uses compact acquisition/sample rows and puts planning beside the graph. Verified Diameter opens before physiology exists; unavailable physiology is disabled without submitting a job. The original source frame and all numerical/request/report data are unchanged.

Added `web/viewport-layout.mjs` and its asset allowlist entry in `cine.py`; modified presentation HTML/CSS, orchestration, acquisition-gallery paging display and companion chart resizing. Added `tests/browser/viewport-fit.spec.cjs` (five cases) and replaced the former desktop-scroll expectation in workstation tests with fixed-view visibility assertions. Existing safety/pixel/debounce assertions are retained.

Initial sizing probes found grid stretch, compact sample-row, reference-footer and linked-readout feedback issues; these were corrected in source. Focused viewport/workstation run: 17 passed before the additional practice case and playback-click checks. The broad regression run then exposed hover and drag reflow; layout measurement now waits during those interactions and resumes afterward. Complete browser run: 132 passed and seven failures in 6.7 minutes. The failures covered hover/drag reflow, a newly available diameter view after malformed physiology rejection, and seven pixels of practice-planning overflow. Source corrections stabilized active gestures and compacted the practice plan. The malformed-baseline regression now checks that only the valid Diameter trace remains and report controls stay unavailable, rather than requiring all extraction output to disappear. This preserves rejection of invalid physiology while allowing independently verified extraction data.

The 15-case correction replay passed cleanly in 53.8 seconds, including all seven affected cases, linked inspection, exact release debounce, no-scroll clinical views and practice planning. Thus all 139 distinct browser cases have passing evidence across runs; with 44 Node and 13 Python tests this is 196 distinct passing checks. This is not a claim of a single clean final full-suite run. A final five-case viewport replay additionally checks that the wrapped transit-axis title stays inside the graph at the smallest size: all five passed in 35.9 seconds.

The axis text is unchanged semantically; the words wrap below a 200 px graph height using 11 px chart text. No supplied timing, intensity, geometry, physiology array, input parameter or export byte is rounded or altered.

Node: 44 passed. Python: 13 passed with existing dependency deprecation notices. Static validation and official HTTP smoke passed; all 25 served JS/CSS assets returned 200, including the new module, and the served contract matched frozen bytes. Validation functions were called without writing a package report. Original handoff resources, fixtures and improved mock remain unchanged. Current source is local on `dicom-2`; no commit/push or Phase 7 work is included.

Matching synthetic review captures: [available extraction before physiology](screenshots/ui-single-page/available-extraction.png), [diameter](screenshots/ui-single-page/diameter.png), [transit](screenshots/ui-single-page/transit.png), [transit at 1280×720](screenshots/ui-single-page/transit-1280.png), [planning](screenshots/ui-single-page/planning.png). Captures use the viewport dimensions, not full-page cropping. Manual review: open the demo case, keep frame 35, switch all graph tabs, step a sample, return to reference and open planning; the normal desktop controls and supplied sample fields should remain visible without document/panel scrolling.

## Visible workflow navigation — 2026-12-14

The owner supplied a reference with visible task stages and rejected the dropdown interaction. The latest direction supersedes the previous collapsed menu. Workflow is now directly visible in the header, with six clinical tasks and five practice tasks. Current, completed and unavailable states have text/shape/semantic cues; original capability and submission rules remain. Practice output is explicitly labeled Measured width. No unsupported Deployment/Post stages were added.

Modified `web/cine.html`, `web/cine.js`, `web/workstation.css` and workstation browser cases. Updated the six context/design/planning/evidence documents and captured three synthetic review images. Removed the collapsed menu and its styling; desktop header height is retained.

`npm run test:browser -- workstation.spec.cjs viewport-fit.spec.cjs --workers=2`: 18 passed in 1.1 minutes. Covers direct/keyboard navigation, five/six visible steps, compact measurements, thumbnail ownership/access recovery, contrast/focus, linked graphs, no duplicate submissions and single-page clinical/practice workflows. A subsequent rendered-page probe verified the final label spans, all clinical steps within the viewport, direct planning with no extra POST and Measured width in practice. Visually inspected clinical desktop and 1280×720 planning captures. No full regression rerun is claimed for this navigation-only refinement.

The application was restarted on localhost:8766 for review. Frozen API, original handoff, fixtures, improved mock and clinical calculations remain unchanged. No Phase 7, commit or push is included.

Navigation follow-up validation also passed 13 Node tests (workstation helpers and geometric regressions), 13 Python regressions, package static validation and HTTP 200 for the running app. Existing module-type and dependency deprecation notices remain. `git diff --check` passed and the bundled-package diff is empty.

## M0 authentication checkpoint — 2026-12-15

M0 was limited to checkpointing the existing UI work, reviewing the four adapted browser tests, restoring reduced coverage in narrowly scoped corrections, verifying the baseline independently, and documenting the authentication architecture/decisions. **M1 was not started.** No auth dependency, container, image or system package was installed, no image was pulled, and nothing was pushed. The auth decisions are development direction, not institutional production policy.

### Baseline and coverage review

The pre-change clean baseline was 139 browser, 44 Node and 13 Python checks (196 total). The four adapted browser tests were reviewed against their original intent:

| Adapted test | Original coverage | Review and correction |
|---|---|---|
| `cine-viewer` off-image click | Click inside the surface but outside the rendered image (the old letterbox gutter) added no seed. | The fitted surface no longer has an internal gutter, so the adapted click moved outside the surface, which was weaker. Added a focused expanded-view letterbox test: a click at `surface.x + 2` adds no seed, while a click projected from source `(235,160)` adds one seed and renders at that source pixel. The fitted-surface assertions remain. |
| `extraction-results` letterbox/DPR | DPR 1/2 landmark registration exercised contain offsets and letterboxing in the default view. | The test now verifies default fitted aspect plus display registration, then opens the expanded view and asserts actual letterboxing (`letterboxed === true`) while retaining DPR 1/2 pixel registration. The screenshot mask helper is shared, so fitted and expanded registration use the same math. |
| `phase-one-acceptance` malformed physiology | A malformed baseline curve hid the whole chart. | The new behavior intentionally keeps the independently verified Diameter extraction and withholds invalid physiology. The test was strengthened to require exactly one trace named `Diameter` with the supplied `diameter_mm`, disable the Results tab, and hide result/transit tools. This is a behavior correction, not a relaxed assertion: no malformed physiology value is rendered. |
| `workstation` focus-before-preview | Lazy acquisition preview began from hover/visibility. | The test now focuses the second off-screen acquisition to trigger its native accessible preview. The bounded concurrency (`peak <= 2`), stale-context and 401/403 assertions are unchanged. This is a necessary interaction change, not weakened coverage. |

### Regression corrections and results

The focused four-spec run (cine viewer, extraction results, phase-one acceptance, workstation) passed **56 tests in 3.1 minutes** with exit code 0. It included the new expanded-letterbox test, both DPR registration cases and the strengthened malformed-physiology case. A separate `result-integrity` replay passed **9 tests in 57.2 seconds** after its synthetic report-error fixtures were aligned from the non-contract `AUTH.FORBIDDEN`/`SYSTEM.UNAVAILABLE` strings to the documented `AUTHZ.NOT_OWNER`/`SYSTEM.WORKSTATION_UNAVAILABLE` codes; product behavior and assertions were unchanged.

The complete browser suite passed **140 tests in 9.5 minutes on the final tree** with the default single worker and exit code 0 (an earlier clean run before the test-fixture code alignment took 10.1 minutes). Node passed **44 tests** with exit code 0. Python passed **13 tests** with exit code 0, verified independently with `Start-Process ... -PassThru` (`$p.ExitCode`) rather than inferred from stderr. The combined M0 baseline is **197 checks** (140 + 44 + 13). Python emitted existing Starlette/`asyncio.iscoroutinefunction` deprecation warnings on stderr; the suite itself reported `OK`.

A parallel two-worker browser attempt was not clean: 134 passed and six workers/processes failed with resource exhaustion (`Zone Allocation failed - process out of memory`, `ERR_INSUFFICIENT_RESOURCES`, worker exit codes `134`/`3221226505`), not assertion failures. Re-running the full suite with the config default single worker produced the clean 140-pass result above. The parallel attempt is recorded as an environment limitation, not hidden or reported as an app failure.

Commands:

```powershell
npx playwright test apps/cathlab_demo/tests/browser/cine-viewer.spec.cjs apps/cathlab_demo/tests/browser/extraction-results.spec.cjs apps/cathlab_demo/tests/browser/phase-one-acceptance.spec.cjs apps/cathlab_demo/tests/browser/workstation.spec.cjs --workers=2
npx playwright test
$files = Get-ChildItem apps/cathlab_demo/tests -Filter *.test.mjs | ForEach-Object { $_.FullName }
node --test @files
.venv\Scripts\python.exe -m unittest discover -s apps/cathlab_demo/tests -p 'test_cine_*.py'
```

### Frozen-resource integrity

- `docs/ui_intern_package.zip` SHA-256: `68C2C43DDA1644FDE55E4AA8FB9EF6D47B15AEF4025EA44EBB3FBAFEECF43387`.
- `docs/wireframe.pdf` SHA-256: `ED6A87D0A4353FEBA6ED5FD3E1602CB28ADB76AFCBF312A057CCA4932C2B4981`.
- `git diff -- apps/cathlab_demo/cine_package` was empty; the frozen package and improved mock were not modified.
- `validate_static()` returned zero errors and exit code 0; validation was invoked without `main()` so no report was written into the supplied package.
- `git diff --check` passed. No tracked `.env`/credential files or secrets were found in the intended diff; `tmp/` and `test-results/` remain ignored.

### Authentication decisions recorded

The M0 design record is [AUTH_ARCHITECTURE.md](AUTH_ARCHITECTURE.md), with threats and required proofs in [AUTH_THREAT_MODEL.md](AUTH_THREAT_MODEL.md). The approved development direction includes a separate FastAPI gateway/BFF; provider-agnostic OIDC with Keycloak only proposed; PostgreSQL isolated databases/least-privilege roles; gateway-owned `/api/v1/me` with the frozen schema; existing `operator`/`admin` roles with no invented admin privileges; 15-minute idle and 8-hour absolute sessions; multiple revocable sessions; IdP-enforced MFA; no public registration; gateway-owned authenticated bootstrap; no unauthenticated clinical API exemptions; session-bound CSRF plus strict origin; POST-only logout; and fail-closed 503 behavior.

The design corrects the earlier open points: `AUTH.FORBIDDEN` is not used because it is absent from the frozen registry/UI contract; a 20-second gateway timeout is rejected against the 15-second browser budget; identity assertions have audience, short expiry, request binding and replay protection; IdP disable/role-change/revocation must be proven rather than assumed from UserInfo; direct backend access is a required negative test; the browser may navigate to the IdP origin while assets/API stay same-origin; proxy compression/streaming/report bytes are preserved; access logs omit query strings containing codes/state/nonce; and the pip dry-run is not treated as compatibility proof.

### Outstanding production decisions and M1 readiness

Unresolved: production IdP/tenant and MFA policy; TLS/hostnames/reverse proxy; backend trust mechanism and key/replay-cache ownership; real-backend identity propagation; session-store HA/backups/encryption; audit retention/access; operational on-call ownership; backend timeout/job/report-size guarantees; dependency compatibility; and Docker/Compose/PostgreSQL availability. Docker Desktop, Compose and `psql` are absent on this workstation; Java 25 is present but is not a substitute. Keycloak is only a proposed development IdP. Exact prerequisite checks are in `AUTH_ARCHITECTURE.md` §17.

M1–M7 are recorded in [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). At the M0 checkpoint, M1 had not started and remained blocked on owner approval, Docker/Compose/PostgreSQL, an available IdP, TLS/operational ownership and backend trust agreement. The M1 section below records the subsequently authorized local infrastructure; production prerequisites remain open. M0 is design-ready, not environment-ready and not production-approved.

### Checkpoint

The intended UI, test, documentation and auth-design changes are committed locally as the M0 checkpoint: `7f795b1c01b05bb89f5c4e76b7642bb865e50c4f` (`Checkpoint viewport layout, single-page fit and visible workflow navigation`, 36 files). This evidence update records the identifier. No remote push, M1 implementation or clinical-deployment claim is included.

## M1 local authentication infrastructure — 2026-12-15

M1 was authorized as **local, synthetic-only authentication infrastructure**. The implemented scope is Docker Compose, PostgreSQL and a replaceable Keycloak development IdP. The gateway, OIDC callback/session handler, session cookie/CSRF, frontend authentication, clinical proxy, identity assertion and clinical authorization were deliberately **not** implemented. The earlier plan's gateway skeleton and gateway-owned login proof moved to M2.

Full evidence is in [AUTH_M1_ACCEPTANCE.md](AUTH_M1_ACCEPTANCE.md). This section records the outcome and limitations.

### Implemented

- `infra/auth/compose.yaml`: pinned Keycloak `26.8.2` and PostgreSQL `18.7` by tag and digest; loopback-only Keycloak `8080`; private management `9000`; no PostgreSQL host port; `auth_edge`/internal `auth_backend` networks; healthchecks, resource limits, `no-new-privileges` and bounded logs.
- `infra/auth/postgres/init/01-databases.sh`: separate `keycloak`, `cine_auth` and `cine_clinical` databases; `keycloak`, `cine_auth_migrator`, `cine_gateway` and `cine_clinical_owner` login roles; revoked `PUBLIC` connect/create; empty `gateway` schema owned by the migrator; DML-only runtime grants for `cine_gateway`.
- `infra/auth/realm/cathlab-realm.json`: `cathlab` realm, `cathlab-gateway` confidential client, exact redirect/post-logout URIs, PKCE S256, audience mapper, `operator`/`admin` roles, two synthetic operators and one synthetic administrator, disabled registration, password/brute-force policy and conditional TOTP.
- `infra/auth/scripts/init-secrets.*`: ignored local secret generation without printing values; placeholder-only environment examples.
- `infra/auth/scripts/verify-oidc.mjs`: real-Chromium IdP probe for discovery/JWKS, client/realm settings, Authorization Code + PKCE S256, state/nonce, token claims/introspection, disabled password/implicit flows, unregistered redirect, missing PKCE, wrong client secret, SSO persistence, logout/token invalidation, post-logout sign-in requirement and brute-force lockout/reset.

### Verification

- Compose config validated with `--quiet`; startup succeeded. PostgreSQL was healthy before Keycloak started; Keycloak reported five consecutive healthy checks.
- Private readiness on management port `9000` returned `HTTP/1.0 200 OK` with `"status": "UP"` and `Graceful Shutdown`/`Keycloak Initialized` both `UP`. `9000` was not published.
- Discovery issuer was exactly `http://127.0.0.1:8080/realms/cathlab`; authorization, token, JWKS, introspection and end-session endpoints were present; PKCE S256 was advertised.
- The live probe passed 18 checks with exit code `0`, including synthetic `operator.one` sign-in, role/audience/introspection, SSO persistence, logout and post-logout invalidation, and `operator.two` brute-force lockout/reset. Negative checks rejected direct password, implicit flow, an unregistered redirect URI, a missing PKCE challenge and a wrong client secret.
- Database isolation was proven with live connections: `cine_gateway` connected only to `cine_auth`; `CONNECT` to `keycloak`, `cine_clinical` and `postgres` was denied; `keycloak` was denied `cine_auth`; gateway DDL was denied; DML on a migrator-created table succeeded. The `gateway` schema contained zero user tables; no session schema was invented.
- Ordinary `down`/`up -d` preserved `cine-auth-postgres-data`; Keycloak logged `Realm 'cathlab' already exists. Import skipped`; users, roles and the audience mapper survived and the probe passed again.
- Secret scan: 11 generated secret names against 175 tracked and 9 untracked non-ignored text files plus both container logs produced **0 hits**. `.gitignore` covers `infra/auth/secrets/`; no values were printed.
- Resource observation: Keycloak ~616.9 MiB/1.5 GiB (40.17%), PostgreSQL ~74.83 MiB/1 GiB (7.31%); the local Docker allocation was 12 CPUs/~7.9 GB. These are local observations, not production sizing.

### Regression and frozen resources

- Node: **44 passed**, exit `0`. Python: **13 passed**, exit `0`. Browser: **140 passed**, exit `0`, default one worker.
- Original ZIP SHA-256 `68C2C43DDA1644FDE55E4AA8FB9EF6D47B15AEF4025EA44EBB3FBAFEECF43387`; PDF SHA-256 `ED6A87D0A4353FEBA6ED5FD3E1602CB28ADB76AFCBF312A057CCA4932C2B4981`; both match M0.
- Frozen package diff empty; `validate_static()` returned zero errors without writing a report; `git diff --check` exit `0`.
- `/demo-config` remains fixture-compatible (`sign_in_url: null`); live mode still returns the documented 503; the port-8765 geometric prototype was untouched.

### Limitations and next gates

M1 is not gateway authentication or clinical authorization. It does not provide session tables, the opaque `session` cookie, CSRF, idle/absolute expiry, `/me`, authenticated bootstrap, revalidation/back-channel logout, proxy byte fidelity, direct-backend denial or production TLS/HA/audit. Keycloak runs `start-dev` over loopback HTTP with `sslRequired=none`; PostgreSQL uses local-container `trust` for socket/loopback and SCRAM for cross-container TCP, with TLS off. TOTP is configured but not enrolled. The sign-in URL validator still accepts an absolute HTTPS URL and cannot distinguish a gateway login URL from an IdP authorization URL; M2/M4 must enforce the gateway origin. Polling/playback/auto-refresh must not extend the idle timeout; M2 must implement that rule. Gateway CSRF/auth failures must not be reported as `AUTHZ.NOT_OWNER` or invent `AUTH.FORBIDDEN`.

The next authorized milestone is M2 (gateway OIDC/session core), not started. Production decisions remain unresolved.

### Checkpoint

M1 is committed as a local checkpoint: `f5f476b1f53df1cf4a442bc0f6d57434b0a0e979` (`Add M1 local authentication infrastructure`, 18 files). This evidence update records the identifier. No remote push, gateway implementation, clinical-authorization claim or production-readiness claim is included.


Independent M1 audit/remediation (2026-12-15): see [AUTH_M1_AUDIT.md](AUTH_M1_AUDIT.md). Windows secret ACL and runtime TEMP defects corrected; real IdP probe 18 PASS, exit 0.


## M2 complete for local review - 2026-12-15

Latest status supersedes earlier historical M1/M2-not-started notes. Independent M1 audit corrected Windows secret ACLs and runtime TEMP in d4f239c/fa119ac, with an 18-check actual IdP probe exit 0. M2 implementation checkpoint is **24d015d**; full evidence/runbook: [AUTH_M2_ACCEPTANCE.md](AUTH_M2_ACCEPTANCE.md).

Delivered separate FastAPI gateway, Authlib/HTTPX established OIDC/JOSE validation, PostgreSQL migrations/atomic expiring login transactions, hashed opaque sessions, fixed secure cookie, CSRF, exact /me, idle/absolute/SSO-age limits, explicit activity, independent sessions, immediate local revocation and safe audit logs. Private ops health and reproducible least-privilege overlay are in place. Existing clinical app, original package/fixtures/mock and geometric prototype are unchanged.

Actual results: **84 new auth tests passed**; **10 actual gateway/Keycloak browser checks passed**, including real process restart and live log scan. Complete baseline **140 browser (one worker, 9.2m) + 44 Node + 13 Python = 197**, all exit 0. Static validation/smoke, isolated Windows/Linux 3.14.2 checks, pip check, runtime/test lock audits, live DB permissions and migration checksum passed. One Authlib HTTPX fallback deprecation remains documented. Original ZIP/PDF hashes match.

Gateway, Keycloak and PostgreSQL are healthy; only gateway 127.0.0.1:8443 and Keycloak 127.0.0.1:8080 are published. Test containers remove themselves. Resource measurements and stop commands are in acceptance. M3 has not started. Clinical proxy/frontend auth, backend trust/ownership, advanced revalidation, institutional identity/TLS/operations and production/clinical approval remain open. Local checkpoints only; no remote push.


## M3 complete for local review - 2026-12-15

Latest status: implementation **9a8ab1b**; [AUTH_M3_ACCEPTANCE.md](AUTH_M3_ACCEPTANCE.md) is the actual evidence/runbook. Delivered explicit frozen API routing, session/CSRF enforcement including multipart, dedicated bound RS256 assertions, isolated owner-aware synthetic upstream, durable replay checks, byte-exact raw streaming, bounded spooling/admission and complete 12-second/5-second landing transport budgets. Gateway /me and all M2 authentication guarantees remain intact. The unchanged shared mock is not the authenticated upstream; an unaware-upstream guard prevents silent substitution.

Actual execution: **187 API tests = 84 retained M2 + 103 new M3**, **140 browser (one worker, 10.7m) + 44 Node + 13 Python = 197** existing tests, all exit 0. Additional **10 M2** and **11 M3** real Keycloak/browser/private-network checks passed, including owner/admin isolation, PNG/report hashes, direct/forged/replayed assertions and log scans. Static/HTTP smoke, host/runtime pip check, unchanged dependency audit and original integrity checks passed. No tests skipped or weakened; no dependency/contract/clinical source changes.

M3 profile now runs four healthy local services: gateway 8443 and Keycloak 8080 on loopback; PG/ops/synthetic upstream unpublished. Temp/spool/fixture state is on D. C reached ~1.78 GiB during verification; final recorded free space ~2.45 GiB remains constrained; no unrelated files/volumes/settings were changed. Initial startup JWK loading and fixture stream-wrapper errors were caught and corrected before final acceptance.

CI-35 generic gateway-denial representation, CI-31 real backend trust and new CI-41 operational size/identifier compatibility remain open; advanced revalidation/production operations remain future milestones. M4 has not started. Full clinical frontend authentication, actual backend integration and production/clinical readiness are not claimed. Local checkpoint only; nothing pushed.

## M4 in progress — 2026-12-16

Stage A environment recovery verified: C ~129 GiB and D ~354 GiB free; all four existing Docker services healthy. Restarted only the stopped synthetic upstream, without rebuild/reset/secrets regeneration. Persisted gateway sessions (14), migration, CathLab realm and four synthetic cases survived; SQLite integrity `ok`. See [AUTH_M4_ACCEPTANCE.md](AUTH_M4_ACCEPTANCE.md) for capability inventory and exact staged work remaining. M4 source changes and browser acceptance are pending. No M5 work or remote push.

Stage B verified: actual workstation shell/shared asset allowlist served through gateway; no practice/test/geometric assets or clinical unauthenticated exemptions. Vendored existing Plotly bundle (unchanged, embedded MIT license) avoids introducing a plotting runtime dependency. Synthetic frame addressing corrected; supplied extraction job declares successful supplied-artifact availability. Eleven new actual-HTTP checks passed (exit 0). Stage C auth client/cleanup and Stage D browser/final acceptance remain pending.

### C — frontend session ownership verified incrementally

Memory-only authentication bootstrap now gates clinical traffic; identity is rendered from `/me`. Central API client supplies CSRF for JSON/empty/multipart mutations, preserves native boundaries and rejects external targets. All current-session 401s (including stale-case image responses) revoke the view. Confirmed logout clears DOM/canvas/charts/frame cache/drafts/controllers/pollers/URLs and broadcasts an event only. Unconfirmed logout retains the view. Explicit trusted operator events alone invoke throttled activity. Pagehide conceals/clears protected surfaces; BFCache pages reload; focus revalidates identity/session before display. Generic 403 no longer invents ownership loss.

Actual incremental evidence: 14 new Node tests passed (exit 0), six corrected real-HTTP browser scenarios passed (exit 0), plus two initial real-HTTP shell/render checks passed. The initial 27-browser development run had 21 passes and six fixture/assertion failures; all six corrections passed a focused rerun. An overlapping standalone run failed artifact cleanup due to shared Playwright output; authenticated results now have a separate output directory and subsequent browser runs are serialized. No failed run is counted as acceptance. Final complete runs remain pending.

Remaining Stage D: complete 27 authenticated browser tests on final source; 140 standalone browser +44 retained Node +13 Python +84 M2 +103 M3 and 11 new serving tests; real Keycloak live scripts and M4 screenshots; static/smoke/integrity/secret checks; planning updates and final checkpoint. No M5 or push.

Stage D final regression started: **58 Node tests (44 retained +14 M4) and all 13 Python tests passed**, exit 0. Final 27-case authenticated browser suite is in progress. Remaining: finish that suite, single-worker 140-case standalone suite, 198 HTTP API tests (187 retained +11 serving), live M2/M3/M4 scripts, static/smoke/integrity/secret checks and final documentation/checkpoint.

Stage D browser foundation verified: **all 27 new authenticated browser tests passed**, one worker, exit 0 (1.3 minutes). Disposable actual TCP gateway/fake OIDC/assertion-verifying upstream; controls only over parent-process stdin. All six earlier test assertions corrected, with no skipped/weakened retained test. Local checkpoint records this independently verified stage. Remaining final baseline/API/live/integrity/documentation checks listed above.

Final 140-browser run exposed one intentional behavior change in the retained playback expiry setup: a prefetch 401 now clears immediately, before playback began. The test now holds that response until playback starts, preserving its original expiry/stop/no-new-requests assertions. No application behavior was relaxed. Full run continues; focused adapted scenario will be rerun after it finishes. Both rebuilt runtime containers are healthy; no persistent state reset.

Final gateway suite: **198 passed (84 retained M2 +103 retained M3 +11 new serving), exit 0**, 199.77 seconds; only previously documented Authlib deprecation. Read-only static/smoke: zero errors, exit 0. ZIP/PDF hashes and complete frozen package/improved mock/prototype diff match baseline. Final UI review added blur/hidden concealment before foreground revalidation; the authenticated suite now includes a dedicated hidden-tab expiry case (28 total), pending final rerun. Remaining: finish standalone run/adapted playback check; fresh dependency/browser availability checks required by AGENTS; final 28-auth/live browser runs, resource/secrets/diff review and final documents/checkpoint.

Final review refinements: hidden/blurred tabs conceal before fresh server validation; current 401 messages/remediation remain verbatim in the signed-out recovery panel; read-only profile instructions now direct users to available supplied graphs rather than disabled Analyze, and internal CI identifiers are omitted from product notices. These auth/read-only-only changes require the final authenticated rerun and updated runtime image, not another full clinical regression cycle.

Authenticated thumbnail evidence tightened: the isolated fixture now lets the foreground PNG succeed and denies only the second (gallery) request. This avoids counting a foreground image failure as proof of thumbnail cleanup. Final 28-case rerun remains pending after the standalone worker finishes.

Retained browser run finished **139 passed, 1 expected setup failure**, exit 1, 9.5 minutes. The adapted playback-expiry test then **passed**, exit 0, 5.9 seconds, retaining all original assertions; all 140 scenarios now have passing evidence without repeating the entire suite. `npm ci` (zero audit vulnerabilities), Chromium installation/availability, `npm run test:ownership` (6) and final auth Node tests (14) all passed, exit 0. Final 28-case authenticated suite is now running on the reviewed source. Remaining: its result, live M2/M3/M4, sanitized screenshots, source/log secret scan, final docs/checkpoint.

Final 28-browser development run: 27 passed, one native-tab visibility assumption failed in headless Chromium (tabs remain visible in this environment); focused actual-tab activation reproduced the same harness limitation. Lifecycle evidence is now explicitly an event-driven browser test with delayed real HTTP verification, not a claim of native OS/tab hiding. Added a suspension guard so a late successful verification cannot unhide a page after blur. Native desktop visibility/BFCache universality remains a manual/browser-compatibility limitation. Cross-tab logout continues to pass.

Final authenticated suite: **30/30 passed**, one worker, exit 0, 1.4 minutes. Added delayed case-list auth-generation guard/startup continuation guard and proof; persisted pagehide/pageshow is explicitly event-driven because Playwright disables native BFCache. All 28 requested acceptance topics map to tests, with native desktop lifecycle compatibility retained as manual/unverified. Remaining: live M2/M3/M4 probes (M2 now running), sanitized screenshots, final log/source scan and acceptance commit. No M5 or push.

## M4 final close-out — 2026-12-16

Resumed after Codex usage interruption at the fixture schema correction (`synthetic_upstream.py` Stage A `outcome` required flags and `derived_status: "extraction_complete"`; two new assertions in `test_proxy.py`). Rebuilt `cine-auth-gateway-test:m3` (all `runtime` layers cached), verified `cine-auth-gateway:m3` hashes match working-tree `cine.js`, `auth-session.mjs` and `workstation.py`, recreated only `cine-synthetic-clinical`, and validated live read-only upstream responses against frozen `openapi.yaml`.

Final serialized execution on the final source (all exit `0`): **200** gateway HTTP API tests (`test_gateway.py`: 84, `test_proxy.py`: 105 = 103 retained M3 + 2 new M4, `test_workstation.py`: 11; 196.55 s, 1 Authlib warning), **30** authenticated browser tests (1.4 m, 1 worker), clean **140** standalone retained browser tests (9.3 m, 1 worker — supersedes the earlier 139/140 run), **58** Node tests (all 11 files, 332.15 ms) and **13** Python tests (0.050 s). Unique automated total: **441 passed**. Additional live checks: **10** M2 (`verify-gateway.mjs --restart`), **11** M3 (`verify-proxy.mjs`) and **10** M4 (`verify-frontend.mjs`), total **31 passed**.

Refreshed and visually inspected all four sanitized `docs/screenshots/auth-m4-*.png` captures (showing `extraction_complete`). Read-only `validate_static()` and `smoke('http://127.0.0.1:8767')` passed with 0 errors and no report written. Source/log secret scan (18 secret labels, 237 files, 4 container logs) reported 0 secret/private-key/pattern hits. Original ZIP/PDF hashes match; frozen package, mock, prototype and lockfile diffs against `299f3c4` are empty; `git diff --check` exited `0`. Final C/D free: `120.27 GiB` / `354.09 GiB`; PostgreSQL `26` sessions (migration checksum unchanged); SQLite integrity `ok`, `8` cases, `69` replay rows. Verified source/test/screenshot commit: `408c60b` (`408c60bb1ded9cd7e6955dd3ecbcfb979493735c`). Full evidence and limitations: [AUTH_M4_ACCEPTANCE.md](AUTH_M4_ACCEPTANCE.md). M4 only; no M5 or remote push.
## Authentication lifecycle and study workspace

Local Keycloak lifecycle verification passed with two synthetic operators. The gateway stored signed back-channel notifications in PostgreSQL and revoked the associated sessions. Revalidation rejected a disabled account and responded 503 during a controlled Keycloak stop. The same session revalidated after service restoration. The Studies and image comparison layouts were checked at desktop sizes and retain the same-case acquisition binding and original trace geometry. [Acceptance evidence and scan results](AUTH_M5_M7_ACCEPTANCE.md) · [Installation and identity operations](AUTH_HANDOFF.md).

The authenticated root now opens a sign-in landing page, followed by Dashboard, Cases and the selected case’s angiograms. Selecting a case lists its acquisitions using the signed-in operator’s case response. Opening an angiogram verifies the current case and acquisition before loading frames. Existing case bookmarks still open through the gateway. The complete first-visit flow and sign-out passed in Chromium with the local Keycloak realm and a synthetic operator.

The redesigned shell and local Keycloak form share a dark palette and compact navigation. The case worklist shows the operator’s cases beside a single angiogram preview. Select an angiogram to load the first preview, scrub to another frame, or open the viewer. A change of case or sign-out discards the preview. Plotly loads when a user opens the viewer and remains off the case worklist. Chromium inspection with local Keycloak verified the complete flow, the 390-pixel mobile layout and the visible primary action at 1024×650 and 1280×720.

The read-only review layout now uses one header and gives the angiogram and measurements the remaining height. Acquisition metadata, job summaries, landmarks and the detailed capability notice are available in **Details**. The dashboard exposes the case list, preview, in-session resume and viewer shortcuts. Cases can be filtered and sorted within the loaded group, with paging for the list and acquisitions. Live Chromium checks with the local Keycloak realm verified both chart views fit without scrolling at 1024×650, 1280×720 and 1440×900.

The signed-in synthetic workspace now defaults to the untraced practice preview. Its compact Cases, Analyze and Compare strip follows the supplied samples. The existing practice fitter calculates widths in pixels from user-selected points. The comparison shows the measured and simulated images, width profiles and width change. Saved reviews remain accessible in Cases, with a separate Details layout and the two lower readout panels removed from the workspace.

The signed-in development Cases view now imports a grayscale DICOM for practice. Use Browse Files, preview a frame and select Analyze selected frame to start a fresh trace. The three desktop panes stay in place when viewing the inline comparison, which shows the measured and simulated images and width curves. Local Keycloak and Chromium verification used a generated two-frame DICOM. Frame 2 was manually traced and simulated, and the three panes fit without scrolling at 1440×900, 1280×720 and 1024×650.

With the local practice archive enabled, **New case** creates an operator-owned case and **Browse Files** saves each imported DICOM to the selected case. Saved angiograms can be previewed one at a time and reopened in the untraced practice workspace. Chromium verified two distinct uploads, repeat-upload deduplication, retrieval in a new signed-in browser and denial to another operator. A separate backend reinitialization check recovered both original DICOM byte streams from SQLite.

The signed-in desktop practice viewer now gives the chart the full right pane and anchors the stent controls in a 180-pixel strip beneath it. The chart and controls keep their positions when switching between Analyze and Compare. Live Chromium verification covered 1917×910, 1440×900, 1280×720, and 1024×650, with neither page scrolling nor an internal stent-control scrollbar in the tested workflow.

Saved DICOM workspaces now auto-save accepted traces, draft edits, stent plans and simulation history by angiogram and frame. Reopening a saved angiogram previews its most recently edited frame. Browser verification restored a draft in a fresh session and recovered two simulations after a later sign-in. Image tools sit under the angiogram, and validation messages use a reserved row below the stent controls. Ordinary window blur leaves visible work in place. A hidden tab gates restoration on session verification and shows a verification message.

The Cases screen now shows recorded DICOM timing, presentation intent and available positioner angles. The built-in practice sample includes labeled High certainty and Abstain examples after trace analysis. Live browser checks at 1024×650 and 1440×900 confirmed that both examples preserve the fixed panes. Abstain disables Review landing while the manual stent simulation and comparison remain available. Uploaded images display physiology as unavailable until an approved backend supplies a result.

The signed-in practice chart can split one analyzed trace at selected width samples. Whole trace and individual parts share the chart holder and the original distance coordinate. Compare follows the selected part, and the control strip remains fixed. Browser checks covered three parts, chart selection, a live stent-handle drag in a part, and restoring the split and selected part after reopening an archived angiogram.

## Assisted practice tracing and landing review

- A local image-guided path proposal uses ordered anchors on one reference frame. The operator reviews the proposal and confirms it with **Analyze**. Weak proposals leave the manual marks available.
- **Edit walls** changes a local measured cross-section and blends the change into adjacent samples. Apply updates the profile and retains stent inputs. Earlier simulations used a different baseline and are cleared. Corrections are included in the saved practice workspace and width export.
- Image-side and graph-side landing handles edit the same interval. Width dips are geometric review candidates with measurable neighboring widths. The comparison menu identifies saved simulations by peak simulated width gain.
- DICOM with an explicit geometry or fiducial calibration supplies a projected width and trace distance for the selected sample. The practice graph and stent inputs remain in pixels. Projection calibration does not establish 3-D geometry or patient-specific physiology.

### Inline wall close-up

Edit walls is an optional toolbar action after analysis. It focuses the selected measured sample at 4× in the existing angiogram panel. Two separated 40-pixel handles point to the measured edges. The chart and previous/next buttons navigate samples. Cancel discards the draft, and either exit restores the prior image view.

Chromium exercised drag, cancel, and apply in the practice suite. The authenticated synthetic DICOM case confirmed that the image, chart, toolbar, and stent controls retain their bounds at 1024×650 with no added scrolling or dialog.

### Junction-based practice traces

The branch begins at an existing numbered point and adds its own numbered marks. The main path can continue before or after marking the branch. Analyze measures each route independently on the same frame, shows both width profiles, and keeps planning on the full main vessel. Draft and accepted branch points save under the same angiogram and frame.

Chromium measured separate 1–20 and 5–5.10 paths in a synthetic fork. Authenticated synthetic DICOM tests verified two displayed width profiles, fixed pane dimensions, restored branch measurements, and preserved main-vessel stent history.

### Multiple practice paths and graph selection

The tracing editor can start a branch at a selected point on any path. Draw on selects where new marks go. Assisted tracing, wall corrections, stent intervals, target widths, and simulation history are available independently on the selected vessel. Removing a draft branch also removes its attached children, and Undo restores them.

Active vessel selects the path for the editing and stent controls. Compare with adds one second full-width graph without changing the active plan. The practice archive stores the junctions, path-specific plans and wall corrections, and both graph selections. Older single-branch archives are accepted.

### In-app Back and Forward
The header exposes Back and Forward across Dashboard, Cases, angiogram review, analysis and comparison. Existing modal screens carry the same controls while open. Case selection and the preview frame are restored when revisiting the worklist. Returning to a practice acquisition restores the trace and stent state through its existing workspace path.

### Research workstation review

The workstation now keeps the selected acquisition, frame, trace and simulation inputs together. The research path blocks spans with missing or tracked widths, presents translation sensitivity, and exports the selected geometry with annotated images. See [workstation review](WORKSTATION_REVIEW.md) for evidence and scope.

### Practice chart layout

The width chart uses space previously reserved for repeated instructions and empty feedback. Desktop comparison places the two fitted images in a narrow left column and aligns the width and gain plots to their right.

### Training cine and case management

The signed-in worklist opens the chosen synthetic cine frame in the same trace, width and comparison workspace as imported DICOMs. Back and Forward navigate screens, selected acquisitions and opened panels. The chosen simulation and trace edits remain attached to the frame. New case, rename, archive and restore are available for operator-owned saved cases.

### Owner-directed study workstation and permanent patient links

Delivered visible Study/Studies terminology with original backend identifiers;
removed Find a case and its navigation/filter listeners. The selected source frame
stays in the right desktop half in Studies, Trace, Analyze and Compare. Narrow
screens put the viewer first. Choose stent/target/Place virtually controls are
above the width plot. View, display, analytical, acquisition and boundary details
use disclosures; inline warnings remain visible. Redundant P/D sliders are replaced
by read-only details and the existing keyboard/drag-capable image/graph handles.

The owner confirmed strict explicit backend pass gating for authenticated Analyze.
Unknown, pending, failed and warning-only results stay disabled; stage submission
also checks the pass. DICOM metadata is not an acquisition assessment. Current
uploads remain previewable but blocked without a backend pass. Standalone legacy
practice retains its advisory behavior. The physiology plot was explicitly deferred.

Permanent patient references/labels and study links are implemented in the owned
synthetic archive, with additive SQLite tables, authenticated/CSRF-protected
extension routes, paged patient study lists and patient create/edit/link/unlink UI.
New studies link to the chosen patient without replaying uncertain mutations.
An uncertain link after successful study creation is reported separately. Archive
persistence is now the synthetic profile default; existing volumes/secrets and
records were not reset. See PATIENT_WORKSPACE_API.md for scope and dependencies.

Plan A/B independently select measured baseline or existing simulations on the
same frame/path. Both image/plot labels identify simulated output. Comparison
exports capture both displayed plans rather than silently exporting another
selected workspace simulation. Clinical report byte transport is unchanged.

Executed evidence (all final checks listed here exited 0):

- **67 Node tests**: `node --test apps/cathlab_demo/tests/*.test.mjs`.
- **13 retained Python regressions**: `.venv/Scripts/python.exe -m unittest discover -s apps/cathlab_demo/tests -p 'test_cine_*.py'`.
- **19 gateway/storage tests** in the existing Docker test image: `pytest -q -p no:cacheprovider .../test_workstation.py .../test_patient_store.py` (13 HTTP/static-boundary tests plus six patient storage/ownership/reopen tests). Host lacks pytest; no package installation was needed. Existing Authlib deprecation only.
- **30 retained Playwright tests**: `cine-viewer.spec.cjs` and `ownership.spec.cjs`; includes DPR 1/2 transforms, playback, zoom/pan, expiry, reordered frames/results, Stage B, cancellation, polling and duplicate-submit protection.
- **4 focused authenticated browser scenarios**: responsive research workflow with keyboard boundary editing and two-plan export; study create/rename/archive/restore; explicit acquisition gate replay; persistent patients with two linked studies, reload/edit, CSRF rejection and cross-operator denial. After final link-choice initialization correction, the patient scenario passed a focused rerun. Initial development failures are superseded, not counted as passes.
- Read-only package `validate_static()` and `smoke()` passed with zero errors and no validator report written. `git diff --check` passed. Frozen package, original ZIP and PDF have no diff.
- Live Keycloak/operator sign-in and synthetic workflow passed. At **1280×720, 1366×768, 1440×900, 1920×1080**, Trace/Analyze/Compare have identical right-pane bounds per viewport, no document overflow and no JS exceptions. The authenticated responsive suite additionally covers 1024×768, 1600×650, 820×1024 and 390×844. Source aspect ratio is preserved; mobile uses normal vertical flow.

Screenshots outside the repo: visualization directory `01a2610c-5379-7c32-b41b-a84e47c9c71e`, `workstation-before.png` and `workstation-after-{dashboard,studies,trace,analysis,compare}.png`. Latest desktop images were visually reviewed after chart resize settlement. Playwright was used because the Browser plugin/skill is unavailable in this session. All four runtime containers are healthy.

Verification scope is focused; the entire historical browser/API matrix was not
rerun and earlier clinical acceptance counts are not reused. Real patient identity,
institutional storage/security operations and real clinical acquisition assessment
remain backend dependencies. No new framework/dependency, frozen-contract edit,
clinical calculation change, commit or remote push.

Final deployed-asset hashes match local `cine.js`, `workstation.css`,
`patient-workspace.mjs` and `auth-session.mjs`. Anonymous patient reads return
401. The responsive scenario passed again with an additional assertion that the
entire Plotly figure fits its pane after resize; comparison export includes both
displayed plan labels. Total unique focused checks: **133 automated tests**
(67 Node + 13 core Python + 19 gateway/storage + 34 browser), plus live workflow,
HTTP/static smoke and screenshot review. No outstanding task in this batch;
backend acquisition assessment and production patient integration remain the
explicit limitations above.

Follow-up: removed the owner-rejected Sort by selector, its listener and history
field. Studies retain latest-added ordering. JavaScript syntax, all three
navigation helper tests, diff validation and a live Studies/Back/Forward browser
check passed with no JS errors. Gateway rebuilt and healthy; data unchanged.

### Synthetic physiology comparison

The Analyze view adds a relative-resistance chart under Vessel width for the
built-in synthetic frame and training cine. The model assumes circular lumen
cross-sections and steady laminar flow. Local resistance per unit length scales
with inverse diameter to the fourth power. Both curves use the same baseline
normalization, and missing or tracked edges leave gaps. The simulated curve uses
the selected plan's widening and is cleared when that plan is edited. The active
trace determines the chart position and its linked marker on the reference frame.
The chart is a research visualization with a qualitative vertical axis.
[Model background](https://openstax.org/books/college-physics-2e/pages/12-4-viscosity-and-laminar-flow-poiseuilles-law)

Follow-up: removed the entire visible Boundary details disclosure, including its
readouts/reset/suggestion controls. Internal backing fields remain hidden for the
existing interval logic; image/graph handles remain available. The responsive
browser workflow passed, explicitly asserting disclosure removal and keyboard
boundary editing before placement, comparison and export. Syntax/diff checks
passed; the updated gateway is healthy. No push was performed for this follow-up.

Follow-up: removed the Detected narrowings selector, its presentation renderer,
selection listener and obsolete layout rules. Manual image/graph handles and
placement remain. The focused responsive browser workflow passed with an explicit
absence check; syntax/diff checks passed and the rebuilt gateway is healthy.

Follow-up: suppressed only the local "Use the suggested width or enter your own
target width" instruction box. Empty-target validation still disables placement;
other issues remain visible. The focused browser workflow verified both conditions
and subsequent placement/comparison/export. Syntax/diff checks passed; running
gateway updated and healthy.

Main branch transition: owner requested moving development to main. Pulled origin/main at 7917bb7 and carried over local UI removals from checkpoint 411d1a9. Application files merged automatically; the sole PROGRESS.md append conflict was resolved by preserving both sections. Syntax/diff checks, 68 Node tests and 13 core Python regressions passed. Docker images were not rebuilt for this Git-only transition. No remote push.

Graph-space follow-up: removed Display options and Analysis details disclosures
and their layout rows. Measured edges and boundaries now render unconditionally;
their toggles/listeners are removed. Remaining image display controls and the
simulation selector use View options under the viewer; secondary research
information uses the existing top-level Details dialog. Clinical notices remain
in place. Short desktop windows use reduced heading/panel spacing without smaller
text or control targets. No calculation, physiology model or API change.

Syntax/diff checks and the focused authenticated responsive workflow passed.
That scenario asserts disclosure/toggle removal, keyboard boundary adjustment,
minimum chart height and full chart fit, placement, Plan A/B comparison and
export, across desktop and mobile sizes. A live synthetic workflow captured and
visually reviewed the two-graph screen with both overlays present and no JS
exceptions. The first short-window run found an undersized width plot at 650 px
height; the spacing correction passed the original minimum-height assertion.
Additional graph-focus mode or moving export actions out of the chart remain
suggestions, not implemented changes. No push.

Viewer follow-up: removed the Pan toolbar button. View options now opens its
controls as a bounded overlay above the disclosure bar, preserving image space
instead of reducing it. Native disclosure/keyboard behavior remains. Focused
browser acceptance verified unchanged viewer width/height on open and close at
1280×720 and 1440×900, zoom/reset, tracing, boundaries, both plots and comparison.
Syntax/diff checks passed; rebuilt gateway healthy. No API/calculation/data change
or push.
