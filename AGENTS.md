# Cine Physiology project rules

## Scope and authority

- Improve the existing Cine Physiology workspace (`apps/cathlab_demo/cine.py`, `web/cine.*`). The port 8765 geometric prototype is a separate research demo; never reuse its narrowing or stent calculations as clinical results.
- Read `docs/PROJECT_CONTEXT.md`, `docs/REQUIREMENTS_MATRIX.md`, `docs/IMPLEMENTATION_PLAN.md`, `docs/CONTRACT_ISSUES.md`, and `docs/PROGRESS.md` before changes.
- Precedence: original `docs/ui_intern_package.zip` entry `api/openapi.yaml` (verified equivalent bundled copy at `cine_package/api/openapi.yaml`); behavior/state/narrative rules; use cases and reason registry; approved team clarifications; original wireframe; reference applications; implementation preferences. Paths here are relative to `apps/cathlab_demo/` unless explicit.
- Preserve the frozen contract, fixtures and supplied package. Contract changes require explicit owner approval and a new contract version. Record conflicts; do not invent compensating clinical behavior. Keep `docs/ui_intern_package.zip` untouched and separate from the improved bundled mock.
- Phase 0 and the original-resource follow-up are audit/documentation only. Do not implement application changes until the user approves a development phase. Later explicit user instructions define the authorized scope.

## Product behavior

- Backend owns DICOM processing, segmentation, calculations, clinical meaning and authoritative states. Frontend renders supplied data and captures interactions.
- Show API clinical messages/remediation verbatim. Separate lifecycle, outcome, clinical reasons and infrastructure notices. `no_call` is successful neutral information.
- Never display dimensional pressures, distal/aggregate indices, fused scores, treatment advice, or numerical physiology curve values, including axis ticks and hover/custom readouts. Supplied geometry in mm and transit timing in seconds are allowed. Preserve valid backend JSON report artifacts; do not strip plotting arrays from exports.
- Simulations need persistent `Simulated` labeling and a distinct line style. Reject and report missing/false `labeled_simulated` or incompatible axes.
- Use actual queue, stage and elapsed fields; never invent percentages. Follow server terminal states after cancellation. Hard stops have no retry action; advisory pre-check failure does not hard-block selection.
- Guard responses by case, series, analysis version and request generation. Clear/mark superseded downstream views after accepted selection/version changes. Draw geometry only on its reference frame. Draft edits do not themselves change server truth.
- Preserve original pixel coordinates through resizing/zoom/pan/DPR. Use supplied centerline and arc arrays for linked selection; do not infer clinical measurements.
- Landing evaluation is synchronous, release-triggered, debounced at least 300 ms; ignore stale responses. Baseline interaction remains available during simulation jobs.
- Implement documented 401/403/404/409/413/422/503 recovery. Keep mock controls outside normal product UI.

## Engineering and verification

- Retain working vanilla JavaScript/Canvas/Plotly and incrementally modularize; justify new frameworks/dependencies with evidence. `cine.py` currently allowlists assets, so module extraction must update serving and tests together when authorized.
- Use synthetic inputs only. Never commit virtual environments, caches, credentials or identifiable patient records. No root `.gitignore` existed at audit time; add one in an approved implementation/setup batch before staging files. `.venv/` supplies its own ignore file.
- Run the relevant regression suites using `.venv/Scripts/python.exe` on Windows: `-m unittest discover -s apps/cathlab_demo/tests -p 'test_cine_*.py'`; `node --test apps/cathlab_demo/tests/profile.test.mjs`.
- Run package static/smoke checks; validator CLI writes a report into the bundled package. For a read-only audit, invoke `validate_static()`/`smoke()` without `main()` instead.
- Add browser acceptance coverage in implementation phases; backend/unit passes alone do not establish UI acceptance. Map evidence to individual matrix IDs and all 17 scenarios. Mark proposed tests as pending.
- Update matrix, issues and progress after each phase. Distinguish observed results, source findings, mock limitations and unverified behavior. Frontend acceptance is separate from real-backend and clinical deployment approval.

## Original-resource review rules

- Original handoff and wireframe are now available at `docs/ui_intern_package.zip` and `docs/wireframe.pdf`. The ZIP was compared without extraction or execution; all original acceptance criteria are covered in the matrix.
- Frozen specifications/use cases/fixtures match the bundled package in content. Preserve the improved bundled mock; original mock behavior does not override normative specifications.
- Wireframe review is recorded as WF01-WF12 in the matrix. Do not implement its numerical transit-slope readouts, certainty thresholds, multiple-run interpretations, treatment actions, automatic end-diastole detection or actual pre/post comparisons from UI assumptions. These require approved backend support or conflict with v1 prohibitions.
- Wireframe `Abstain` must not be mapped automatically to `no_call`, indeterminate or Failed, nor used to disable landing controls solely because residual is `no_call`. Follow API outcome/capability fields.
- Acquisition thumbnails, explicit reference-frame confirmation, linked endpoint markers and visible workflow gates inform later usability phases. Mandatory v1 controls and messages remain governed by the API/state/behavior/use-case documents.

## Batch 1A implementation conventions

- Batch 1A is approved and implemented; later batches still require user direction. Keep `session.mjs`, `api-client.mjs`, and `job-poller.mjs` as the small ownership/API/polling boundaries.
- Capture operation context before await; do not attach stale responses after navigation, version/archive change or selection-generation invalidation. Mutation requests are never automatically replayed; timed-out mutation outcomes must be reconciled, not assumed failed.
- Public jobs without a verified local submission association are case-level only. Extraction must match its supplied series ID. Do not infer job acquisition from analysis version or private mock fields. Multi-acquisition simulation remains disabled because public simulation records lack an acquisition binding; CI-08 remains open.
- Run `npm ci`, `npx playwright install chromium`, `npm run test:ownership`, and `npm run test:browser` for ownership changes. Browser tests own loopback port 8766 and replay synthetic transport responses against the shipped page; do not add product test hooks.
