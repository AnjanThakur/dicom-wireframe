# Implementation plan

The initial audit baseline was `60a5aa322bc1af243514706a3e760b5e785d7ace` on 2026-12-10. The owner conditionally accepted Phase 1 synthetic behavior and provisionally accepted Phases 2–5. Phase 5 has a clean 166-test checkpoint in `eb378de`. Phase 6 workstation UI/UX is implemented for review with verification recorded separately; Phase 7 remains pending. [Phase 6 acceptance](PHASE_6_ACCEPTANCE.md)

## Proposed first development phase: mandatory compliance

Each batch preserves current functionality, updates matrix IDs/evidence and adds executable browser checks. Do not report a whole use case as complete until every criterion and important failure path passes. Tests named below are planned, not existing.

| Batch | Deliverables and dependencies | Acceptance evidence required |
|---|---|---|
| 1A: state ownership and polling | Extract minimal API/session/poller seams. Capture case/version/series selection generation before asynchronous work; gate result application, report/provenance and auto Stage B by the original operation context. Resolve CI-08 job-series ambiguity with owner; meanwhile keep uncertain acquisition-bound actions disabled with neutral chrome rather than invent associations. Retain verified extraction `series_id` guards. Retry transient polling faults with bounded backoff and visible infrastructure state; do not retry submissions blindly. | Cross-case/series switching during requests, re-selection, stale results/simulations, archive, cancel/complete race, disconnect/reconnect. Pure mapping/state tests plus response-replay browser tests. No old response may change current views. |
| 1B: status and recovery | Derived status verbatim in case list/detail; queued/running stage/elapsed and terminal precheck status; advisory wording; zero-based visible frames. Implement endpoint-aware 401/403/404/409/413/422/503 handling with upload/selection/simulation/interval contexts. Distinguish missing frame from missing case. | UC01/02/10, frame 0/16/86, HTTP intercepts, SSO return URL, missing login config, failed precheck proceeds, 403 clears inaccessible case, missing case returns list, missing frame retains case. |
| 1C: extraction/results | Render geometry landmarks from supplied indexes/arc fractions; TIC kind/fraction/quality and distinct degraded/missing state; permitted timings. Show initial interval on first result. Preserve CI and value suppression. Render complete-indeterminate reasons and neutral state with new-analysis action. Review API-owned interpretation copy and partial/null fields. | UC04/05/08/09 and cross-cutting X rows; scenarios 01–09/15. Inspect tooltip/axis/DOM for prohibited values, geometry only on reference, and no retry on hard stop. |
| 1D: provenance/export and simulation integrity | Provenance in normal product mode, scoped to current version, selected safe fields including schema versions. Export backend artifact unchanged after ownership/version checks. Reject mislabeled/mismatched simulation payloads visibly. Preserve release debounce and baseline independence. | UC06/07/11; screenshots and interaction assertions for persistent Simulated label, invalid flags/axis, opaque hashes, version invalidation, export JSON/version, inline notices, release timing and multiple parameter records. |
| 1E: compliance review | Run all regressions and complete criterion/scenario replay. Capture unresolved contract conflicts separately. Only repair mock behavior in an explicitly authorized batch; never patch frozen specifications to satisfy tests. | All 70 criterion rows have direct evidence or a documented unresolved dependency. No false green from unit-only/source-only evidence. |

CI identifiers are in `CONTRACT_ISSUES.md`. Batch 1A was subsequently approved and implemented; its verification and CI-08 limits are recorded in Progress. A mock/staging service implementing indeterminate and full upload/auth failures is not supplied, so deterministic response interception must cover those paths without adding product test controls.

## Subsequent phases

| Phase | Dependency | Deliverables | Exit checks |
|---|---|---|---|
| 0 Audit/documentation | Repository | Six requested files, baseline execution, criterion matrix, issue inventory, architecture decision | Completed including original-resource comparison; runtime acceptance remains as recorded |
| 1 Contract compliance | Approval, verified original/bundled normative files, owner decisions for material conflicts | Batches 1A–1E above | All mandatory criteria tested; unresolved external constraints exposed |
| 2 Cine viewer | Stable response ownership and frame identity | FPS-driven play/pause, previous/next/scrub, zoom/pan, display brightness/contrast, reset, expanded/fullscreen, accessible controls | Playback based on metadata; slow/missing frames handled; source pixels/compute inputs unchanged; correct inverse coordinates at DPR 1/2, resized/letterboxed/zoomed/panned |
| 3 Vessel interaction | Shared transform and stable draft/accepted state | Individual parent/branch seed drag/delete, ordered numbering, clear, undo/redo, branch groups; preserve accepted state until server accepts replacement | Six-seed/order/bounds checks, branch roles, cancel edit restores draft backup, delayed rejection remains editable; frame/version isolation |
| 4 Linked visualization | Geometry and selection module | Shared selected arc; image-to-graph and graph-to-image, persistent markers, supplied diameter readout, safe off-vessel handling | Nearest segment/arc mapping tests with endpoints, ties/gaps; reference mismatch suppresses image marker; no numerical physiology readout |
| 5 Landing and stent interaction | Linked position/geometry | Graph boundary dragging alongside keyboard controls; vessel-region overlay; synchronous release evaluation; backend-only simulation | >=300 ms after release, no POST per move, latest response wins, inverted/out-of-range input handled, baseline remains interactive during Stage V |
| 6 Clinical UX | Verified interactions and reviewed original wireframe | Persistent stages, compact header, large image, toolbar, contextual controls, readable responsive layout | Desktop and smaller supported widths, keyboard/focus review, disabled-state explanations, warnings never color-only, screenshot review |
| 7 Architecture/performance | Prior incremental module seams | Finish splitting large orchestration; frame cache/render scheduling and cleanup; remove unnecessary coupling to prototype imports | Behavior-preserving regressions, frame memory/window behavior, no orphan polling/listeners, module asset smoke tests |
| 8 Acceptance/handoff evidence | All frontend work | Browser suite for 11 UCs and 17 scenarios plus uncovered failures | Matrix cites actual test names/results, full suite passes, human workflow review; testing begins in Phase 1, not delayed to Phase 8 |
| 9 Real backend integration | Approved staging URL, gateway, SSO, backend and approved de-identified inputs | Same-origin integration, real DICOM-to-results workflow, real error/session behavior | Backend/identity ownership and version agreement, staging traces and export fidelity; mock data never mistaken for clinical computation |
| 10 Handoff | Frontend evidence and staging results | Setup/architecture guides, demo workflow, limitations, ownership and unresolved readiness items | Team reviews frontend acceptance; clinical/regulatory/deployment approval remains the responsible team's gate |

## Architecture and component inventory

Retain HTML/CSS/ES modules, Canvas, Plotly, Python serving and the improved mock. Prefer small reviewable extractions over React migration. No build tool is needed solely to split an ES module. If TypeScript or a framework is later proposed, compare team support, incremental cost, deployment changes and measurable maintainability benefits first.

| Module boundary | Existing home | Proposed responsibility |
|---|---|---|
| API client/errors | `request`, `RequestError`, `failure`, `act` | Fetch/error envelope, authentication and endpoint-specific recovery; no clinical computation |
| Case/series session | `state`, `openCase`, `resetSeries`, `clearOutputs`, `refresh` | Context keys, authoritative data, drafts, request generations and version invalidation |
| Job service/panel | `watch`, `startJob`, `renderJobs`, `jobRow` | Poll lifecycle, transient recovery, cleanup, stage/elapsed and cancellation |
| Viewer/cache | `frameImage`, `loadFrame`, `setFrame`, `drawFrame` | Source frame identity, bounded lazy cache, playback and display transform |
| Coordinates/annotations | Canvas click handler, seed controls | Forward/inverse transforms, draft history, typed seed rendering and editing |
| Scientific charts | `renderPlot`, `schedulePlot` | Diameter/TIC/physiology adapters, CI, safe hover, landmarks and shared selection |
| Landing/simulation | `updateInterval`, `evaluateLanding`, `renderLanding` | Preview, release debounce, request ordering, parameters and distinct simulated records |
| Notices/audit/export | `notices`, provenance/report listeners | API copy, infrastructure versus clinical display, safe ledger and frozen JSON export |

`cine.py` allowlists JS/CSS assets; any later module addition must update serving plus HTTP checks. The Cine shell currently imports `plotly_bundle` through `__main__.py`, pulling NumPy/Pillow/pydicom into frontend startup; separate that shared asset utility only when refactoring is authorized.

## Test strategy

Retain current Python (13 total) and Node (10 geometric) tests. Add browser tests against the synthetic service with deterministic fixture response replay and request interception for unsupported branches. Test callbacks under delayed/reordered responses instead of only fast happy paths. Keep test-only endpoints/config outside live mode. Add pure coordinate and selected-arc tests for later viewer features. A browser runner dependency/setup is future implementation work; no browser suite was added during this audit.

Use exact criterion IDs from the matrix, plus scenario IDs S01–S17. Include invalid upload types/size, missing frames, seed bounds/order/branch roles, cancel races, network interruption, partial/indeterminate/no_call, hard stops/system failures, release debounce, invalid simulation labels, 401/403/404/409/413/422/503 and export identity. Run appropriate checks after each batch; avoid claiming clinical accuracy from synthetic behavior fixtures.

## Plan changes after original-resource review

1. Preserve the original ZIP in place as the reference baseline; no extraction into or replacement of `cine_package`. Normative contract/use cases/fixture content match, so the 70-criterion compliance scope and Phase 1A-1E order do not change.
2. Add a response-replay acceptance assertion in Phase 1C that wireframe-style abstention is never inferred from `no_call`, confidence, curve shape or local thresholds. Unsupported certainty tiers and treatment advice stay excluded. CI-25 through CI-28 are owner questions, not blockers for unrelated confirmed frontend fixes.
3. Phase 2/3: make selected reference frame and pending/accepted seeds explicit, including a reason when the next step is unavailable. Operator-selected reference frame must not be called End diastole without backend evidence. Typed ordered seeds remain the contract selection mechanism, not a new local tracing/segmentation engine.
4. Phase 5: explicitly verify corresponding proximal/distal ticks/segment highlighting between graph and reference angiogram. Keep accessible interval controls and server-owned clearance; never implement local spike detection or sizing recommendations.
5. Phase 6: add acquisition thumbnail/context review and stage gating explanations, based on existing API metadata/reasons. Use v1 Case/Precheck/Selection/Extraction/Results/Simulation/Audit workflow, not unsupported Deployment/Post labels. Page-by-page WF mapping supplies design rationale without requiring a dark theme or exact three-column reproduction.
6. Actual pre/post acquisition comparison, deployment review, cardiac phase identification, multi-run disagreement/abstention, additional acquisition gates, certainty tiers and clinical reference-sizing ranges remain future product/backend scope. Phase 9 integrates the approved v1 backend; it does not silently expand to these features. Future work requires separate approved requirements/API support.

Vanilla JavaScript, Canvas, Plotly and incremental module extraction remain the chosen approach. No new dependency, migration or application source change was made for this review. No new runtime tests were necessary for documentation-only reconciliation; previous runtime results remain historical evidence, not rerun results.

## Batch 1A delivery and boundary

Delivered minimal ES module extraction, immutable operation ownership, navigation/selection/version invalidation, request/reconciliation ordering, guarded frames/artifacts/exports, owned automatic Stage B and resilient polling. Browser-testing foundation uses Playwright with real frontend assets and deterministic synthetic interception; helper tests cover context/deduplication/backoff. See Progress for final execution evidence.

Conservative CI-08 controls are part of this batch, not a contract amendment: unknown active jobs block acquisition actions while polling their case-level state; unassociated completed jobs do not activate physiology; extraction requires its actual series ID. Multi-acquisition simulation is disabled pending record lineage support. Do not claim CI-08 resolved or persist associations across reload without a verified contract mechanism.

Batch 1B delivered case status, lifecycle display, advisory pre-check, zero-based frame indexing, and endpoint-specific recovery. See the matrix and progress record for executed evidence. Provenance remains in the existing synthetic test footer until Batch 1D; this batch tests ownership through that existing access path. Original mock metadata/job IDs are not repaired here. No layout redesign or medical calculations were introduced.

Batch 1C linked detector-pixel landmarks to their displayed key, kept chart data in supplied units, and completed extraction and outcome display for the scoped scenarios. Phase 1E retains case-status freshness and persistent 409 recovery review. The current criterion evidence and backend dependencies are recorded in the requirements matrix and contract issues.

Batch 1D adds normal-mode audit access and validates the current report before exporting its original bytes. Stage V requires a verified current baseline, a valid interval and compatible public records. Landing evaluation uses release-triggered sliders and displays the server's clearance and notices. Phase 1E retains the frozen fixture discrepancies recorded in the contract issues. Direct graph dragging and vessel-region overlays remain Phase 5 work.

Batch 1E exercised the entire synthetic frontend workflow and mapped all 70 criteria and 17 scenarios to current evidence. The exit review retains the rounded landing boundary, background envelope coverage, and external lineage issues. The next viewer phase remains separately scoped and gated on owner review.

The separately checkpointed Phase 1 correction extended representative error-envelope handling before viewer implementation. Phase 2 added source-pixel transforms, bounded asynchronous playback, explicit tool modes, display adjustments and single-pane expansion.

Phase 3 separates accepted selection, draft, drag preview, focus and bounded history. It reuses the Phase 2 transform and the existing API and session boundaries. Bidirectional graph synchronization and landing graph handles remain separately scoped.

Phase 3 was provisionally accepted and checkpointed as `9b1b683`. Phase 4 adds the shared spatial selection and read-only inspection. Nearest-sample mapping, conservative ambiguity rejection, persistent graph interaction and supplied TIC fractions are documented in Phase 4 acceptance. Phase 5 was subsequently approved and implemented as described below.

Phase 4 was provisionally accepted after a clean 156-test rerun and checkpointed as `8856931`. Phase 5 added graph boundary controls, separate evaluation identity and the reference-frame region overlay. Phase 6 was subsequently approved as described below.

Phase 5 was provisionally accepted and checkpointed as `eb378de`. Phase 6 retains the existing API and interaction architecture and adds small presentation seams: bounded acquisition previews, a shared-state companion diameter plot, formatting helpers and scoped workstation CSS. Current case/acquisition identity, six presentation stages, adjacent annotation controls, exposed graph navigation, TIC stepping and compact planning prioritize correctness and operational efficiency. Owner approved mm 2 / pixel 1 display precision with a full-precision option. Frozen resources, medical calculations and acquisition lineage semantics are unchanged. See the design/acceptance documents for actual checks and limitations. Do not start Phase 7 until directed.

## Authorized layout follow-up — 2026-12-14

After pulling `665216b` on `dicom-2`, the owner requested a focused UI iteration: sticky desktop task controls, workflow navigation initially collapsed, greater Canvas emphasis and reduced dark side padding. This uses the existing HTML, scoped CSS and decoded image dimensions; it is not Phase 7 architecture work. Retain all workflow stages, supplied data, source transforms and safety messages. Verify desktop/mobile scrolling, keyboard disclosure and control access, canvas coordinates and both practice/clinical workflows. Record actual results in Progress.

### Space allocation completion

The owner's follow-up explicitly required completing the allocation of usable space. Replace fixed image/panel fractions with aspect-aware image sizing, a desktop tool rail, compact shared case/workflow header, acquisition controls in the task panel and larger responsive graphs. Remove the empty practice results placeholder; preserve source frames and all clinical messages/capabilities. This is still the authorized UI iteration, not Phase 7. Progress records actual validation and any corrected regressions.

### Single-page desktop correction

The owner explicitly rejected remaining empty space and vertical scrolling in three screenshots. Replace desktop content-height allocation with viewport-bound tracks and measured Plotly dimensions; compact acquisition/sample controls; place planning beside results; select an available extraction graph before physiology. Preserve all source pixels, values, clinical notices and ownership. Test normal desktop paths for actual document/panel overflow and final-control visibility, and retain mobile/short-window flow. This remains UI work and does not start Phase 7.

### Visible workflow navigation

The owner prioritized task visibility and practical UI interaction over a collapsed menu. Replace the disclosure with an always-visible header stepper, retain capability gating/current/completed states, and preserve desktop height. Keep secondary technical details disclosed. Validate direct and keyboard navigation, no duplicate job submissions, clinical/practice step visibility and the existing single-page graph/planning workflows. This is presentation refinement within the current UI scope.

## Authentication and authorization milestones (M0–M7)

These milestones are separate from the earlier frontend Phases 7–10. Phase 7 (architecture/performance) remains pending and must not be conflated with auth work. M0 is documentation/checkpoint only. **M1 local infrastructure is complete for synthetic development**; M2 gateway/callback/session/cookie/CSRF is now complete locally; clinical proxy and frontend auth remain M3/M4+. The implemented M1 scope is infrastructure only, as authorized; the earlier plan's gateway skeleton and gateway-owned login proof are deferred to M2.

The corrected sequence below replaces the earlier proposal in these respects: it uses the contract-documented `AUTH.SESSION_EXPIRED`/`AUTHZ.NOT_OWNER` codes rather than `AUTH.FORBIDDEN`; it rejects a 20 s gateway timeout against the 15 s browser timeout; it requires an authorization-aware test upstream separate from the preserved mock; it treats loopback as non-authentication; it includes compressed/streaming/report byte fidelity, sanitized query logs and direct-access tests; and it does not claim dependency compatibility from a pip dry-run.

| Milestone | Scope | Exit evidence | Status |
|---|---|---|---|
| M0: design and checkpoint | Record approved development decisions, threat model, identity/session/timeout boundaries, corrected plan and M0 regression evidence. Preserve frozen resources. | This plan, `AUTH_ARCHITECTURE.md`, `AUTH_THREAT_MODEL.md`, matrix/issues/progress updates, local checkpoint commit `7f795b1`, 197-test baseline. | Complete; no runtime auth. |
| M1: local auth foundation | Bring up the approved local stack: Docker/Compose, isolated PostgreSQL databases/roles, Keycloak development IdP, realm/client/users, private readiness and synthetic IdP sign-in/logout proof. **Infrastructure only; no gateway, callback/session handler or clinical proxy.** | Compose config valid; Keycloak/Postgres healthy; private readiness on `9000`; exact discovery issuer; synthetic browser IdP probe with PKCE/state/nonce, roles, SSO/logout/brute force; DB isolation and persistence; no secrets in source/logs; 197 baseline green. | Complete for local synthetic infrastructure — 2026-12-15; evidence in `AUTH_M1_ACCEPTANCE.md`. |
| M2: OIDC and session core | Implement the deferred gateway skeleton and ops-only health; PKCE/state/nonce, exact redirect URI, ID-token validation, server-side sessions, cookie/CSRF, idle/absolute expiry, multiple-session revocation, fail-closed session-store behavior, `/bootstrap` and gateway-owned `/me`. Polling/playback/auto-refresh must not extend idle timeout; bootstrap `sign_in_url` enters the gateway login endpoint. | Unit + integration tests for token/cookie/CSRF/expiry/revocation; 503 on session-store outage; `/me` exact schema; no auth route inside `/api/v1`. | Complete for local synthetic core; implementation 24d015d, 84 auth tests, actual Keycloak gateway flow and 197 baseline passed. See AUTH_M2_ACCEPTANCE.md; accepted for local synthetic development. |
| M3: authenticated proxy and identity assertion | Proxy `/api/v1/*` only with a valid session; no exemptions; signed/mTLS assertion to backend with audience, short expiry, request binding and replay protection; streamed/compressed/report/multipart byte fidelity; 12 s upstream budget; 401/403/503 behavior. | Proxy fidelity tests; direct backend rejection; assertion replay/expiry tests; timeout before browser abort; one POST and outcome reconciliation; `/health`/`/reason-codes` unauthenticated requests rejected. | Complete for local synthetic review: 9a8ab1b; 103 new proxy + 84 preserved auth tests, 197 baseline, 10 M2 and 11 M3 live checks passed. Real backend trust remains unapproved. |
| M4: frontend auth UX | Gateway bootstrap in authenticated mode; use `/me`; login redirect preserves case URL; authenticated health polling handles 401; 401/403/503 recovery; no protected view after logout/expiry; CSRF header on mutations; keep API `redirect:'error'` and 15 s client budget. | Playwright with a test IdP: sign-in return, case URL preservation, expiry/logout, 503 no redirect loop, no stale views, no auto-replay. | Complete for local synthetic review: 441 unique automated tests (140 clean standalone browser, 58 Node, 13 Python, 200 gateway API, 30 authenticated browser) + 31 live checks, all exit 0. See AUTH_M4_ACCEPTANCE.md. Native lifecycle compatibility/real clinical backend remain limited. |
| M5: identity lifecycle | Scheduled refresh, role updates, signed back-channel revocation, and concurrent session handling. | Verify disablement, role changes, logout and operator isolation on actual Keycloak accounts. | Live synthetic acceptance passed. The approved clinical upstream remains a staging dependency. |
| M6: security and acceptance hardening | CSRF, case scope, replay, browser cleanup, resource and outage tests, dependency and image assessment. | Review regression evidence and release dispositions. | Local evidence and container findings are recorded in [M5–M7 acceptance](AUTH_M5_M7_ACCEPTANCE.md). Image findings and production load remain release dependencies. |
| M7: staging integration and handoff | Reproducible installation, secret rotation, identity operations, acceptance records and deployment requirements. | Review the handoff and verify the actual staging integrations once provided. | [Handoff delivered](AUTH_HANDOFF.md). Institutional staging and patient-imaging infrastructure remain dependencies. |

M1 entry gate (satisfied for local infrastructure on 2026-12-15):

1. Owner authorized M1 local, synthetic-only infrastructure and the development decisions in `AUTH_ARCHITECTURE.md` §2.
2. Docker Desktop + Compose, Linux containers and PostgreSQL are available; the §17 checks pass on the current workstation.
3. Keycloak `26.8.2` runs as the replaceable local development IdP. A production IdP, tenant and MFA policy remain unconfirmed.
4. Gateway/backend trust, identity assertion, TLS/hostnames, production secret storage, operational ownership and the authorization-aware test upstream remain M2/M3/M7 entry criteria and are **not** satisfied by M1.

M0 installed no auth dependency, container, image or system package. M1 installed only the pinned container images; no Python auth packages were added. The pip dry-run resolved versions recorded in `AUTH_ARCHITECTURE.md` §15 remain planning input, not compatibility proof.


### M2 completion and next gate - 2026-12-15

Independent M1 audit/remediation is recorded in AUTH_M1_AUDIT.md. M2 core implementation 24d015d is verified by 84 real HTTP/PostgreSQL auth cases, actual gateway-to-Keycloak Chromium proof and all 197 baseline tests. Auth namespace CSRF failures deliberately use generic HTTP errors; CI-35 remains open for clinical proxy integration. Polling must never call the explicit activity endpoint. M3 has not started; backend identity assertion/trust, proxy byte fidelity and direct-access proof remain next-stage work requiring owner direction. Production/institutional identity/TLS/operations remain unresolved.


### M3 completion and M4 gate - 2026-12-15

M3 implementation 9a8ab1b is complete for local review; evidence and exact runbook are in AUTH_M3_ACCEPTANCE.md. The current client timer is 15 seconds for all requests, so M3 uses 12-second total/5-second landing deadlines, not the earlier proposed 50-second streaming budget. Any future longer upload/report budgets require paired M4 client/server changes. The verified synthetic assertion/ownership adapter is separate from the unchanged shared mock; a compatibility acknowledgement blocks misrouting to an unaware upstream. This is not production peer authentication or real clinical authorization.

CI-35 remains an explicit bare-HTTP gateway-denial representation gap; no new clinical code is invented. CI-41 records operational payload/identifier limits. Backend trust, institutional TLS/operations and advanced revalidation remain open. M4 is not started; owner review/authorization is required before frontend integration. Original clinical phases/scenarios and vanilla JS plan are unchanged.

### M4 current execution — 2026-12-16

Stages A environment, B serving, C auth ownership, D1 HTTP browser foundation and D2 final close-out are complete and locally checkpointed. Final verification on the corrected synthetic fixture schema passed all 441 unique automated tests and 31 live checks; see AUTH_M4_ACCEPTANCE.md and PROGRESS.md for exact results, resource snapshots and limitations. Preserve read-only synthetic capability limits and CI-08/32/33/35/41 dispositions. Stop after M4; M5 needs separate owner direction.

### Current owner-authorized workstation refinement

Keep vanilla JS/Canvas/Plotly and the existing session/API/polling boundaries.
Rename visible worklist terms to Study; retain backend identifiers. Anchor the
source viewer in the right desktop half on all workflow screens. Move secondary
display, endpoint and analytical details into disclosures, with keyboard graph
and image handles replacing redundant range sliders. Compare existing plans with
independent A/B selectors; do not change width fitting or simulation algorithms.

Require an explicit backend acquisition pass before Analyze in authenticated
workspaces. Uploaded DICOMs without this result remain viewable and blocked;
adding an acquisition-assessment engine is not part of this batch. The owner
deferred the additional physiology plot.

Permanent patients/study links are authorized as a separately versioned local
archive extension, documented in PATIENT_WORKSPACE_API.md. Use existing owned
storage and authenticated assertion/CSRF enforcement, additive tables, and no
volume resets. Production identity matching and clinical-backend integration
remain later work. Verify focused storage, ownership, browser workflow and
responsive behavior; retain full-source regression results separately from
earlier acceptance counts. No remote push is authorized.
