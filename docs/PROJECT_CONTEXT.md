# Cine Physiology project context

Audit date: 2026-12-10 (Asia/Calcutta). Baseline commit: `60a5aa322bc1af243514706a3e760b5e785d7ace`. Repository: `https://github.com/AnjanThakur/dicom-wireframe.git`. The discovery findings below describe the audit baseline. Current evidence through Batch 1E is in [Phase 1 acceptance](PHASE_1_ACCEPTANCE.md).

Current implementation: Phases 2–5 were provisionally accepted; Phase 5 is checkpointed locally in `eb378de` after a clean 166-test rerun. Phase 6 adds the workstation presentation, acquisition previews, shared companion diameter profile, TIC stepping and owner-approved measurement display. [Phase 6 evidence](PHASE_6_ACCEPTANCE.md) and [design rationale](UI_UX_DESIGN.md). The historical source inventory below is not the current file/test count. Frozen contracts and original resources remain unchanged; real backend and clinical deployment approval remain separate.

## Objective and ownership

Build a compact, predictable coronary angiography workstation for cardiologists. The intended journey is case creation, API DICOM upload, acquisition review, cine browsing, ordered vessel/branch seeds, Stage A extraction, Stage B physiology, linked image/graph inspection, landing evaluation, virtual simulation, provenance and JSON report export. Eventual clinical use depends on the responsible team's validation and deployment approval.

Frontend owns interaction, image display, annotations, charts, API integration, reliable asynchronous UI state, workflow controls, accessibility and frontend tests. Backend owns DICOM processing, segmentation, extraction, medical algorithms, clinical classification, virtual-stent computations and authoritative state. The current handoff supplies PNG frames and display-safe arrays; a new DICOM decoder, AngioPy integration, Cornerstone3D, 3D viewer or medical engine is outside this assignment.

## Evidence available and missing

| Source | Availability and role |
|---|---|
| Teammate implementation | Cloned into this repository; main audit target is `apps/cathlab_demo/` |
| Bundled handoff | `apps/cathlab_demo/cine_package/`: frozen API, behavior/state docs, registry, 11 use cases, 17 scenarios, oracle fixtures, mock, validator |
| Untouched original handoff | Original `docs/ui_intern_package.zip` present; compared all 191 file entries in place, without overwriting bundled content |
| Original wireframe | `docs/wireframe.pdf` present; all six pages rendered and visually reviewed (page 1 blank) |
| Shared discussion | Read all five exchanges; original uploaded attachments/download contents were not accessible from the share page |
| Pasted instructions | User supplied the Phase 0 audit assignment, broader goals, preliminary findings and phased roadmap |
| Real backend/SSO/staging | Not supplied; live-mode routing tests are not integration evidence |

Use the original ZIP as the preserved handoff authority; its normative files match the bundled copies in content. Do not create fake originals or overwrite the improved mock. No application/package source was changed in this audit.

## Authority and mandatory rules

1. Original ZIP `api/openapi.yaml` (`1.0.0-ui-freeze`); bundled `cine_package/api/openapi.yaml` verified byte-identical.
2. Official UI behavior, state machine and narrative API guide.
3. Use-case acceptance criteria and reason registry.
4. Approved team clarifications.
5. Original wireframe.
6. Medis QFR and other references.
7. Existing implementation and architectural preferences.

Clinical messages/remediation belong to the API/registry. Lifecycle (`Queued`, `Running`, `Complete`, `Failed`, `Cancelled`) is separate from complete outcomes (`success`, `partial`, `indeterminate`) and residual classification. `no_call` is neutral success. Infrastructure failures must not suggest poor patient data. Do not manufacture progress percentages, medical formulas, classifications or recommendations. Display geometry in supplied mm and transit times in seconds, but suppress numeric physiology readouts and pressure/scalar/fused indices. Preserve backend report artifacts; numerical plotting arrays in valid JSON exports are not a license to expose numeric physiology in the UI. Simulated outputs require persistent labeling and visual distinction.

Accepted re-selection increments `analysis_version`; extraction, physiology, simulations, provenance and report views must be cleared or marked superseded. Isolate cases, acquisitions, reference frames and response generations. Advisory pre-check failures allow selection. Stage A hard stops end that analysis chain without retry; new selection/acquisition is a new action. Cancellation is best effort; poll to a terminal response. Landing-zone POST is synchronous, triggered on release after at least 300 ms debounce, and independent of simulation jobs.

## Existing repository

| Area | Files and behavior |
|---|---|
| Main workspace | `cine.py` serves `web/cine.html`, `cine.css`, `cine.js`, shared `styles.css`, and locally bundled Plotly; synthetic API mounted in fixture mode |
| Frontend orchestration | `cine.js` has 909 lines, one mutable state object, shared request helpers, generation guards, polling, Canvas rendering, Plotly, selection, evaluation, export and listeners |
| Mock backend | `cine_package/mock_server/main.py`: in-memory cases, time-based jobs, 12 selectable modes, version gates, fixture extraction/results and display-only simulation transformations |
| Frozen evidence | `cine_package/api/`, `use_cases/`, `fixtures/oracle_spline_single/`, `fixtures/scenarios/` |
| Existing tests | 10 mock regression methods; 3 live-shell tests; 10 Node geometric tests. No checked-in browser acceptance suite |
| Separate prototype | `__main__.py`, `web/index.html`, `app.js`, `profile.js`: local DICOM/geometric research demo, default port 8765 |

Synthetic oracle facts: 87 PNG frames at 512 by 512, approximately 19.77 fps, reference frame 16, 200 centerline/diameter/arc samples, 10 geometry landmarks and 19 TIC samples. All current oracle TIC qualities are `good`; degraded/missing coverage requires additional response replay. These are fixture facts, never product constants. CI and virtual transformations are display placeholders, not clinical algorithm validation.

## Current findings

Existing foundations include case CRUD-like navigation/archive, multipart upload, lazy frames, parent/branch seed capture, server-echoed acceptance, version invalidation, reference-only centerlines, diameter/TIC/physiology charts, confidence band, hover-to-image highlight, debounced landing sliders, asynchronous simulations and JSON export. Browser review observed the seeded case, reference image, queued/running analysis, completed baseline and stent panel.

Confirmed frontend gaps include absent derived status, absent job stage/completed precheck display, one-based visible frame numbering, missing TIC arc fraction/quality styling, hidden initial interval, test-only provenance and incomplete HTTP recovery. Geometry landmarks are absent despite explicit UC04 scope/goal; its seven acceptance bullets do not separately mention landmarks, so the matrix records this scope requirement separately. Indeterminate completion hides new-analysis controls and can lose non-warning reasons. Poll failures exit the watcher. Series binding is under-specified in the frozen Job shape and cannot be fixed by assuming a public `series_id` exists.

Viewer playback, zoom/pan, display brightness/contrast, fullscreen, editable individual seeds/redo, bidirectional persistent selection, directly dragged graph boundaries and image segment highlight are broader usability work. They should not be counted as already mandated by every use-case acceptance bullet. The exact UC06 dragging mechanism merits owner confirmation; accessible range sliders currently implement release-based interval interaction.

## Architecture decision

Retain vanilla JavaScript, Canvas and Plotly. The existing module script is adequate for incremental extraction into `api/client`, `state/session`, `jobs/poller`, `viewer/coordinates`, `viewer/frames`, `viewer/annotations`, `charts/*`, and `features/*`. First isolate response ownership and polling so safety fixes can be tested; do not postpone these small separations until a late cosmetic refactor. Avoid a parallel rewrite. React/TypeScript may become useful if team support and component complexity justify a measured migration, but it does not solve stale ownership, contract ambiguity or copy policy automatically.

Keep Canvas initially; a shared invertible image/display transform should underpin later viewer/editing work. Existing click scaling accounts for contained image fit, but zoom/pan/DPR need explicit transformation tests. Use a shared selected arc position for image/diameter/physiology views, based solely on provided geometry. Do not modify clinical arrays to make the UI look convenient. `cine.py` serves only an allowlist; new ES modules require corresponding asset-serving changes and tests.

## Setup and references

Use `.venv/Scripts/python.exe -m apps.cathlab_demo.cine --port 8766` after installing `apps/cathlab_demo/requirements-cine.txt` into `.venv`. Fixture mode accepts arbitrary upload content and substitutes synthetic data. Normal URL is `http://127.0.0.1:8766/`; mock tools appear only at `?test=1`. Live mode serves the shell and requires a same-origin gateway for the actual API and SSO. Root `.gitignore` is absent; do not stage caches or patient data.

References consulted on the audit date: [Plotly events](https://plotly.com/javascript/plotlyjs-events/) supports click/hover/relayout integration; [Plotly shapes](https://plotly.com/javascript/shapes/) demonstrates region overlays; [continuous error bands](https://plotly.com/javascript/continuous-error-bars/) demonstrates filled bands. These support retaining existing chart tooling. The [Medis QFR manual](https://medisimaging.com/wp-content/uploads/2025/04/QFRUserManual_3.0.36.6_en_CE.pdf) is a workflow reference, not this product's calculation specification. The supplied [video](https://www.youtube.com/watch?v=CVv7Cr1SGSc), [Plotly examples](https://plotly.com/examples/), [AngioPy](https://gitlab.com/epfl-center-for-imaging/angiopy/angiopy-segmentation) and [OHIF](https://viewer.ohif.org/) remain background references; this audit did not claim to run/watch them or integrate those projects.

See the requirements matrix for individual criteria/evidence, contract issues for conflicts, implementation plan for proposed batches, and progress for exact commands/results and remaining verification.

## Original-resource follow-up

The complete original archive comparison found 171 byte-identical files, 16 line-ending-only differences, 2 substantive mock implementation/dependency changes, and 2 original generated artifacts absent from the bundle. No fixture content, reason-registry meaning, behavior rule, state rule or use-case acceptance criterion changed. See Progress for exact file classes and hashes. Existing 70-row coverage and source implementation counts therefore remain valid; this is not new runtime acceptance evidence.

The wireframe is image-only: text extraction produced no useful text, so all pages were rendered with Poppler and inspected visually. Pages 2-6 show acquisition selection, trace acceptance/reference frame, high-certainty versus abstaining physiology, landing/size, and resolved versus persistent post-stent outcomes. Page 1 is blank, and the named Deployment stage has no dedicated screen. WF01-WF12 in the matrix separate these observations from v1 requirements.

Newly explicit usability considerations are an acquisition thumbnail gallery with per-acquisition messages, operator reference-frame/trace confirmation, stage gates with visible reasons, linked image/graph interval endpoints and a compact context panel. Unsupported clinical features include end-diastolic identification, raw-pixel/two-angle/wash-in gates, transit-slope/multiple-run certainty interpretations, recommended reference-diameter ranges, actual deployment/post-stent comparison and treatment decisions. No supplied API operation establishes these functions. They remain product/backend decisions, not frontend workarounds. The original wireframe's numeric physiology and treatment/defer controls conflict with the later frozen rules and must not be copied.

Vanilla JavaScript with incremental modularization remains the architecture choice. No new resource requires React, a new DICOM decoder or a clinical algorithm. Mandatory compliance still precedes broader interaction work; the later UX plan now includes acquisition context and explicit reference/acceptance states.

## Batch 1A architecture update

The frontend now imports three small modules: `session.mjs` captures frozen case/series/version/epoch/selection-generation/archive ownership and verified job associations; `api-client.mjs` centralizes guarded requests, timeouts, stale rejection and in-flight mutation deduplication; `job-poller.mjs` owns per-job timers, terminal reconciliation and bounded backoff. `cine.py` explicitly allowlists all three module assets. Rendering and clinical meaning remain in the existing app/backend boundaries.

Context invalidation precedes case fetching and series changes. Draft trace editing invalidates pending operations without declaring a new backend version; accepted selection refresh adopts the authoritative version. Refresh sequence and job-revision checks prevent late snapshots from overwriting fresher observations. Frame decode and Plotly continuations check operation ownership. Landing evaluations retain release/debounce and last-selection ordering. Provenance/report continuations must still own their captured case/version before displaying/downloading. Automatic Stage B uses the submitted Stage A context and is consumed once before posting.

Job polling retries transient GET failures at 1/2/4/8/15 seconds (maximum 15 seconds between attempts) with neutral infrastructure feedback. Terminal artifact reconciliation also retries reads; mutations are never retried automatically. Case/series/version changes, archive, session expiry and pagehide stop obsolete work. BFCache return reloads a fresh session.

CI-08 remains a backend dependency. Unknown jobs can be monitored/cancelled as case-level jobs but cannot enable acquisition-specific work or automatic chaining. Existing completed physiology may require an explicit new Analyze action after reload because local submission associations are intentionally not persisted or inferred. Multi-acquisition simulation is conservatively disabled: public records cannot identify their acquisition. Single-acquisition simulations remain available with verified extraction/local baseline ownership; the frozen deletion rule prevents consumed acquisitions from silently disappearing from the case. Cross-client changes and result/provenance metadata coherence still need backend clarification (CI-18); this batch establishes UI response ownership, not new backend lineage fields.

## Batch 1D integrity boundary

`result-integrity.mjs` validates audit display fields, report structure and versions, simulation records and geometric input bounds. The shared API client parses report bytes for verification and keeps the original response blob for download. Simulation comparison requires a public record for the current version and the exact baseline arc axis. The audit panel is available in normal mode when current results are associated with the verified extraction. Its selected analysis version describes the request context. The API still supplies the ledger and owns its lineage.

## Batch 1E acceptance boundary

The application retains vanilla JavaScript, Canvas and Plotly and delegates clinical meaning to the backend. Case status is refreshed from the server on lifecycle changes. The ordering recheck verifies a fresh, current extraction before enabling a new operator submission. The full workflow ran against the unmodified mock, with separate browser replays for unsupported or conflicting scenarios. Its upload data and numerical results are synthetic.

## Current layout follow-up — 2026-12-14

The working tree on `dicom-2` builds on pulled commit `665216b`. The owner authorized sticky right task controls, initially collapsed workflow navigation and a larger fitted Canvas view with less dark padding. See the follow-up design section and Progress for evidence. No Phase 7 or backend/contract change is included.

The subsequent space-allocation request supersedes the first follow-up's fixed columns and gray image surround. Current layout uses a desktop tool rail and aspect-aware image column, compact shared case/workflow header, acquisition tools in the right panel and larger responsive profiles. Current screenshots and layout measurements are in UI_UX_DESIGN.md. Source image pixels, clinical state and request parameters remain unchanged.

The subsequent single-page desktop correction supersedes the earlier content-sized/sticky-column layout at desktop sizes. A viewport-bounded shell and measured graph dimensions keep normal clinical graph, transit metadata, playback and planning controls visible without page scrolling. Before physiology is available, the verified diameter view opens automatically. New geometry/gesture-safe presentation sizing stays separate from API/session ownership. See UI_UX_DESIGN.md and Progress for tested dimensions and limitations.

The latest UI direction restores always-visible, directly accessible workflow steps in the header. It supersedes the earlier collapsed-navigation instruction. The single-page desktop layout and backend-derived capabilities remain. Practice presents five supported steps; clinical mode retains six. The reference's unsupported Deployment/Post workflows are not introduced.

UI and workflow usability are the current primary development focus: frequently used task controls should be visible and recognizable, while secondary technical details use progressive disclosure. This does not relax frozen-contract correctness or authorize later development phases.

## Authentication boundary — M0 design; M1 local infrastructure, 2026-12-15

The next development track is a separate FastAPI gateway/BFF using provider-agnostic OIDC. Keycloak `26.8.2` is the local, replaceable M1 development IdP; production IdP selection remains unresolved. The gateway (M2+) will own OIDC login/callback/logout, the server-side session store, CSRF/bootstrap configuration and the frozen `/api/v1/me` response. The clinical backend remains authoritative for case ownership, clinical state and calculations. Existing `operator`/`admin` role names are retained; no admin console or automatic all-case admin access is invented.

Sessions are server-side, opaque and multiple per operator, with a 15-minute idle and 8-hour absolute timeout (configurable). The contract-fixed cookie is `session`; `__Host-` is unavailable without a versioned contract change. Mutations require a session-bound CSRF token and strict same-origin checks, and logout is POST-only. IdP revalidation and revocation must be proven with disable/role-change/session-revocation tests; UserInfo alone is not sufficient. The browser may navigate to the IdP origin during sign-in, while assets and clinical API remain same-origin.

The gateway-to-backend identity assertion must have an audience, short expiry, request binding and replay protection (or an approved mTLS equivalent). Direct backend access is a required negative test: loopback binding is not an authentication boundary. The preserved mock has no real ownership/auth checks; a separate authorization-aware test upstream is required. Clinical API routes, including `/health` and `/reason-codes`, have no unauthenticated exemptions; operational probes live outside `/api/v1`.

Failures in identity or the session store fail closed with 503, not 401, to avoid redirect loops. The gateway budget is 12 seconds against the browser's 15-second timeout; there is no automatic replay of timed-out mutations, and reports/uploads use separate streamed budgets. Proxy behavior must preserve compressed streams, PNG/report bytes, multipart boundaries and response headers without re-serialization. Access logs must not contain query strings with codes, state, nonce, tokens or cookies.

M0 records these as development decisions, not production policy. M1 adds the local PostgreSQL/Keycloak infrastructure only (no gateway, sessions, cookie/CSRF, frontend auth or clinical authorization); evidence is in [AUTH_M1_ACCEPTANCE.md](AUTH_M1_ACCEPTANCE.md). Production TLS/operational ownership, backend trust, institutional IdP policy and clinical deployment approval remain unresolved. See [AUTH_ARCHITECTURE.md](AUTH_ARCHITECTURE.md), [AUTH_THREAT_MODEL.md](AUTH_THREAT_MODEL.md) and the M0/M1 sections of [PROGRESS.md](PROGRESS.md).


### Current authentication implementation - M2, 2026-12-15

M2 implementation 24d015d now supplies the separate local OIDC/session gateway described in AUTH_M2_ACCEPTANCE.md, with 84 new HTTP auth cases, 10 actual Keycloak gateway browser checks and the full 197-test baseline passing. M1 ACL/TEMP remediation is independently recorded. Secure opaque sessions, CSRF, expiry/revocation and /me are implemented; full clinical proxy/frontend auth, case authorization, advanced provider revalidation and production operations remain future milestones. Existing UI/mock/contract/fixtures/prototype are unchanged. M3 is not started; no production or clinical deployment approval is implied.


### Current authentication implementation - M3, 2026-12-15

M3 9a8ab1b adds explicitly synthetic authenticated API routing with a separate owner-aware/assertion-verifying fixture, not the unchanged shared mock. Frozen routes/bytes, session/CSRF, request binding/replay, private networking and bounded total transport deadlines are verified; /me stays gateway-owned. All 384 tests (197 baseline + 84 M2 + 103 M3), 10 M2 and 11 M3 live checks passed. Full evidence: AUTH_M3_ACCEPTANCE.md. Clinical UI/source, original resources/contract/fixtures/mock and prototype remain unchanged. CI-35/41 and real backend trust/operations remain open. M4, advanced revalidation and production/clinical integration have not begun.

### Current M4 integration — 2026-12-16

M4 now integrates the actual vanilla CathLab workstation into the same-origin gateway with memory-only identity/bootstrap, central CSRF, trusted explicit activity, confirmed logout/401 cleanup and cross-tab/history safeguards. The M3 synthetic upstream remains separate from the unchanged improved mock. Its supported profile is read-only supplied image/extraction/diameter/contrast review. Unsupported mutation workflows and acquisition-unverified physiology/reports are disabled, with visible explanation; CI-08 remains open. Source implementation is checkpointed incrementally; final acceptance status and runbook are in AUTH_M4_ACCEPTANCE.md and PROGRESS.md. No M5/production work or remote push is authorized by this completion.
