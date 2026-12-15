# Contract and implementation issues

Audit: 2026-12-10 at `60a5aa322bc1af243514706a3e760b5e785d7ace`. No package or application fixes made. Severity below is an engineering priority, not a clinical risk score. Source line numbers refer to this baseline. Original ZIP and all PDF pages have now been compared/reviewed; details below supersede earlier availability limitations.

## Confirmed frontend gaps

| ID / priority | Evidence and impact | Proposed resolution and verification |
|---|---|---|
| CI-01 High: case status | `web/cine.js:120–138,432–434` renders labels/archive only, omitting `derived_status`. UC01 empty/processing distinction absent. | Display server string without locally deriving clinical state; test empty, queued, processing, results and archived records. |
| CI-02 High: job stage/precheck completion | `jobStatus:391–395` omits stage; `renderJobs:383–389` removes completed precheck rows. Browser observed `Analysis · Running · 4 s` without stage. | Stage/elapsed and explicit terminal advisory precheck status; test queued -> running -> complete and warning/failure prechecks. |
| CI-03 Medium: indexing | `renderFrameControls:372` displays `frame+1`; browser reference index 16 appeared as `17 of 87`. API index itself is zero-based. | Show index 0–86 consistently with UC02; test first/reference/last frames. |
| CI-04 Medium: extraction details | `drawFrame:322–355`, `renderResults:511–515`, `renderPlot:597–617`: no geometry landmark rendering, no TIC arc fraction, no distinct degraded/missing styling. Oracle only has good samples. | Add landmarks under UC04 goal/scope, fraction/quality under explicit bullets; replay degraded/missing samples instead of assuming fixture coverage. |
| CI-05 High: initial interval | `renderPlot:590–595` adds a rectangle only for open plan or chosen simulation. Browser completed baseline had no interval; opening Plan stent exposed it. | Render API initial interval immediately; test before any planning interaction. |
| CI-06 High: provenance access | `web/cine.html:163–170` places ledger/control in `test-tools`; `initialize:893–895` hides outside synthetic `?test=1`. Browser confirmed View provenance invisible in normal mode. | Move product audit controls into normal workflow and verify version invalidation/field safety. Test controls stay hidden. |
| CI-07 High: HTTP and polling recovery | `failure:89–98`, `act:100–118` only special-case 503/409; upload has no inline target. `frameImage` uses Image decode, bypassing shared status/copy handling. `watch:229–270` exits after first thrown request and health recovery does not restart it. | Context-aware 401/403/404/409/413/422/503 handling; frame 404 stays non-destructive per UC02 while missing case returns list; bounded poll recovery and context cleanup. Test offline/reconnect without duplicate submissions. |
| CI-09 High: complete-indeterminate | `refresh:203` only fetches results when `has_curve`; `render:468–473` hides/disables Stage B for any Complete; `renderJobs` hides Complete and `renderResults:504` retains warning reasons only. Neutral placeholder exists but new-analysis action and error-severity indeterminate reasons may disappear. Mock has no indeterminate mode. | Replay normative Complete+indeterminate payload and approved reasons, retain neutral outcome versus failure distinction, provide permitted new-analysis action. Do not invent explanatory clinical copy. |
| CI-10 High: interpretation/null handling | `renderResults:498–503` humanizes residual enum and invents `Modifiable edge absent` for false; null/missing field handling risks implying absence. `no_call` phrase is explicitly sanctioned by behavior notes. | Review allowed enum presentation/copy with owner; render only supplied fields and API-owned interpretation. Test partial envelope null and nullable lever. |
| CI-11 High: asynchronous ownership | Epoch checks protect many refresh/frame/landing paths, but `currentJobs:27` includes every precheck and has no series binding. `watch:253–255` auto-starts Stage B using mutable selected series. `openCase` increments epoch after fetching detail. Provenance uses current version label without response version; report checks version only, not captured case. | Capture request context before fetch/mutation, gate follow-up jobs and exports. Test case switches, pending precheck, new acquisition and delayed responses. CI-08 limits guaranteed series association. These are source-identified risks, not a claim of observed cross-case data leakage. |
| CI-12 Medium: simulation disclosure | `refresh:215–224` rejects false/missing labels and mismatched axes; visible error exists. Persistent legend supplies Simulated, but no malformed-payload browser checks. | Keep checks; add explicit rejection/escalation test and persistent-label verification for comparison views. |

## Frozen specification conflicts and missing bindings

| ID / owner | Evidence | Clarification needed; interim position |
|---|---|---|
| CI-08 Backend/product: series ownership | Frozen Job schema has `case_id`/`analysis_version` but no `series_id`. Mock stores private `_series_id` and strips it in `public_job`. Extraction supplies series ID, results/provenance do not. Case version is global. | Confirm whether one analysis chain is globally active per case and how precheck/Stage B jobs bind to series after reload. Do not add a guessed Job field or pretend private metadata is public. Use verified extraction series binding and conservatively gate uncertain actions pending owner answer. |
| CI-13 Product: failed advisory precheck | Narrative permits selection after failed precheck; state-machine derived status says no successful precheck -> `needs_precheck`; UI `checked()` accepts `failed`, mock derivation also accepts it. | Define authoritative derived status and controls for failed advisory check. Preserve selection permission mandated by narrative; record conflicting status rules rather than invent a new state. |
| CI-14 Backend/product: partial landing response | `AnalysisResults.envelope/residual` allow null, but landing-zone response references non-null schemas. Mock partial mode returns `envelope: null` from landing evaluation. | Decide nullable fields for partial evaluation in a reviewed contract version. Frontend should not manufacture an envelope. |
| CI-15 Backend/tooling: diameter bound syntax | OpenAPI 3.0.3 uses `exclusiveMinimum: 0.5` without `minimum`; OAS 3.0 expects boolean exclusivity. UC07 and mock explicitly require `0.5 < d <= 6`. | Preserve documented bounds in UI/tests; owner must correct schema through versioned change control. Do not edit frozen YAML locally. |
| CI-16 Product: drag and report semantics | UC06 says drag; current sliders implement interval release/debounce but not direct graph handles. Earlier discussion implied removing numeric curve arrays from exports; normative JSON report includes `AnalysisResults.curve`. | Confirm direct handles as broader usability enhancement; retain accessible sliders. Preserve valid server JSON artifact unchanged and suppress numeric physiology UI readouts; do not silently redact reports. |

## Mock/fixture deviations and development limits

| ID / priority | Evidence | Action |
|---|---|---|
| CI-17 Medium: request validation | `mock_server/main.py:349–387` accepts dictionary seeds without enforcing IDs/roles. Direct in-memory probe removed a main seed ID and supplied unsupported branch role; response `accepted: true`. Invalid types may raise Python exceptions instead of standard envelope. | Backend team owns typed validation. Add later HTTP/schema tests; do not rely on permissive mock acceptance as contract compliance. |
| CI-18 High: stale audit metadata | `results:527–542` updates analysis version but leaves fixture `job_ids`; direct probe returned `job-a-oracle-001`/`job-b-oracle-001` while actual jobs were `job-stage_a-0002`/`job-stage_b-0003`. `provenance:636–641` always returns static PROVENANCE. | Owner must supply coherent per-analysis provenance and job linkage; frontend must not reconstruct hashes. Test report/results/provenance after multiple selections and S1 mode. |
| CI-19 Medium: precheck status | `advance:109–115` updates job Running, but associated series remains `queued` until completion. Current tests check completion only. | Document mock divergence from SeriesMeta `running`; test intermediate state in authorized backend batch. |
| CI-20 Medium: series delete granularity | `delete_series:308–316` treats any case job as consuming every series; frontend also hides delete if any jobs exist. Normative endpoint only blocks consumed target series. | Confirm consumption semantics and fix in approved batch; test unused second series alongside consumed first. |
| CI-21 Medium: error realism | Upload mock accepts arbitrary bytes and never validates size/modality/DICOM; mock identity never expires and has no ownership checks. Framework request-validation errors may use default FastAPI envelope. Unknown-case extraction/results use `require_*` and may return 409 instead of documented missing-resource 404. | Use browser interception/HTTP tests for 401/403/413/422 and malformed input; live backend is needed for real validation evidence. Distinguish intentional simulator limits from production behavior. |
| CI-22 Medium: incomplete scenario coverage | 17 fixture directories, 12 mode names; no dedicated indeterminate/missing-frame/auth/upload rejection modes. Queue positions in the live mock stay at 1. S16 out-of-bounds fixture details still say `[64,64]`, contradicting canonical 512 by 512. Some precheck fixtures advertise physiology output flags; mock precheck does not. | Replay numbered fixtures deliberately, label legacy/stale metadata, request corrected official fixtures; do not modify frozen copies during audit. |
| CI-23 Medium: schema/registry/404 boundaries | Mock emits codes such as `VALIDATION.SEEDS_TOO_FEW`, `VALIDATION.STENT_DIAMETER` and state/auth envelope codes outside the reason registry; some are also official scenario codes. Contract permits HTTP-level codes, but validation remediation ownership is unclear. | Owner should distinguish registry Reason objects from envelope code families and supply approved missing display/remediation mappings. Always preserve received error.message. |
| CI-24 Low: version history and package identity | Original handoff now verified equivalent for normative/fixture content; no root `.gitignore`; tests generate untracked `__pycache__`. Broad Python dependency ranges resolve newer packages; installed FastAPI/Starlette produce Python 3.14 deprecation warnings. | Preserve original ZIP separately. Add ignores/lock strategy in a setup batch. Do not stage environment/cache or claim original package equivalence. |

## Earlier reported mock problems rechecked

Existing passing mock tests demonstrate current-version gates, Stage B ordering after selection, completed precheck state, no_call/partial report consistency, Stage V publication only on completion, per-request simulations and valid landing feedback. Multipart dependency is present. Same-origin mounting avoids a separate frontend CORS requirement in this setup; absence of CORS middleware is not itself a defect here. Inverted interval rejection exists in source, although the checked-in landing test only exercises covering/non-covering intervals. Keep these improvements; do not replace the mock with an older package.

## Resolution workflow

For each issue, capture endpoint/body/status and current case/series/version with synthetic data only; map to matrix row and a failing acceptance test. Request owner clarification for normative conflicts. Apply frontend fixes only in an approved phase; API/fixture changes require explicit scope and contract change control. Close issues with executed evidence, not source presence alone. No issue is marked resolved by this audit.

## Original-resource comparison and new wireframe discrepancies

Original `api/openapi.yaml`, behavior/state/narrative rules, freeze document and all use cases are byte-identical to the bundle; registry and all fixtures have identical content (some CRLF/LF differences). Thus CI-08 and CI-13 through CI-23 are inherited specification/simulator limitations, not evidence that the teammate altered frozen requirements. Full mock diff was inspected after newline normalization. Preserve version/series gating, precheck completion/cancellation fixes, expanded modes, S1 support, delayed Stage V publication, report consistency, bounds checking and multipart dependency improvements. Generated validation report and Python 3.12 bytecode absent from bundle are not missing requirements.

| ID | New discrepancy | Required disposition |
|---|---|---|
| CI-25 Acquisition/reference semantics | PDF pp2-3 names raw pixels, two angles, wash-in and End diastole; frozen SeriesMeta has no dedicated result fields for those tests or cardiac phase. | Use API-supplied quality summary/reasons and operator-chosen frame; do not manufacture pass badges or automatic end-diastole labeling. Product/backend must specify additional data if requested. |
| CI-26 Abstain versus no_call | PDF p4 links run disagreement/low certainty to disabled landing and Wire vessel action. Frozen no_call is successful neutral classification; indeterminate and Failed are separate concepts. | No automatic mapping. Preserve valid no_call outputs/capabilities and test S08 independently. Owner must define any future abstention/capability fields and copy. |
| CI-27 Sizing and numeric physiology | PDF pp4-5 contains numeric u interval/axis, transit slope, certainty tiers and a reference sizing range. V1 prohibits physiology readouts and supplies geometry without a recommended diameter range. | Do not copy numeric physiology, derive certainty tiers, or calculate clinical sizing ranges from geometry. Retain permitted diameter data and explicit backend parameters only. |
| CI-28 Deployment/post-stent scope | PDF pp2/5/6 shows Deployment/Post, actual Pre/Post curves and treatment actions; no deployment screen or supporting real-post analysis contract is supplied. | V1 remains baseline versus labeled Simulated. No Post labels for simulations, treatment advice or unsupported stage buttons. A future workflow needs approved API, alignment semantics, inputs and copy. |

These discoveries add owner questions and usability acceptance checks, not new frozen API obligations. Existing contract-first Phase 1 sequence remains appropriate. A direct graph handle requirement remains a broader interaction objective; the PDF depicts markers but does not specify pointer mechanics.

## Batch 1A issue disposition

| Issue | Current disposition | Remaining limitation |
|---|---|---|
| CI-07 polling portion | Implemented bounded backoff, retry of GET status/artifact reconciliation, neutral interrupted-connection feedback and terminal-state cancellation handling | Endpoint-specific HTTP recovery remains Batch 1B; mutations are not replayed after errors/timeouts |
| CI-11 frontend response ownership | Implemented context guards for case/series/frame/selection-version/artifacts/landing/audit/export and automatic Stage B; action tokens prevent old finally blocks releasing a newer operation lock; refresh/job revisions prevent older snapshots overwriting newer job observations | Does not establish backend lineage or prevent other clients changing backend state without a version/association signal |
| CI-08 | Remains open; no invented series_id and no private mock metadata consumed. Explicit submissions establish local job association; extraction uses its real series_id | Reloaded/unassociated jobs remain case-level; existing baseline may require an explicit Analyze. Multi-acquisition virtual-stent submission disabled because public records lack association. Owner must define reload job, result/provenance, and simulation lineage/capabilities |
| CI-18 | Unchanged backend discrepancy | Fixture job_ids/provenance still static; this batch does not repair/reconstruct them or claim semantic report lineage verified |
| CI-06 and other Batch 1B-1D gaps | Unchanged | Provenance access, case statuses, job stage/completed precheck display, landmarks, TIC detail and initial interval remain later work |

Mutation timeouts can leave an unknown server outcome. The client deduplicates pending identical submissions and never blindly retries; a backend idempotency/reconciliation mechanism remains necessary for exactly-once guarantees across timeout/reload or separate browser clients. Cancellation is best effort and terminal truth is obtained by polling, not by optimistic local status assignment.

## Batch 1B disposition

| Issue | Batch 1B evidence and remaining constraint |
|---|---|
| CI-01 | Verbatim derived status appears in list and detail. Browser assertions distinguish archived, empty, processing, and completed badges. |
| CI-02 | Common job rendering includes supplied queue position, stage, elapsed time and terminal state. Browser tests retain completed and failed advisory pre-check rows. |
| CI-03 | Frame readouts and controls use 0 through 86 on the canonical cine. Frames now use the shared transport and preserve the active case after a missing-frame response. |
| CI-07 | Verified synthetic recovery for 401, 403, 404, 409, 413, 422, 503 and malformed envelopes. Production SSO and gateway behavior still require live integration. |
| CI-13 | Open. Failed advisory pre-check permits selection using the series pre-check field. The case badge still displays the exact supplied derived status, even when it says `needs_precheck`. |
| CI-08 and CI-18 | Open. Public job and simulation acquisition association, and backend report/provenance lineage, still require owner clarification. |

A rejected compute control stays blocked for the current context after a 409. Changing case or acquisition, or starting a new trace, clears that context. A new simulation interval or diameter can clear a simulation-specific conflict. The mutation is never replayed automatically.

## Batch 1C disposition

| Issue | Delivered behavior | Evidence or dependency |
|---|---|---|
| CI-04 | Numbered reference-frame landmarks and supplied kind/ID key. Diameter gaps remain gaps. TIC quality, fraction and optional metrics display independently. | Synthetic pixel registration at DPR 1/2 and letterboxing, exact plotted arrays, real hover registration and synthetic TIC quality replay. |
| CI-05 | Initial landing band rendered on first physiology chart. | Both happy response tiers assert the actual Plotly shape before opening planning. |
| CI-09 | Complete-indeterminate stays distinct from Failed, displays reasons and offers new vessel selection. Stage B failures preserve Stage A, while Stage A hard stops block the old chain. | Synthetic indeterminate replay and original S05/S06/S07/S15 terminal payloads. |
| CI-10 | Show supported residual/envelope fields only. Explicit false prints false; null or absent fields do not imply a negative finding. | S08/S09 and optional-field replays. No-call supported capabilities remain enabled. |
| CI-08, CI-13, CI-14, CI-18 | Open. No change to frozen API semantics. | Backend and contract owner clarification is still required. |

Phase 1E retains two review items from Batch 1B: case badges may lag a polled job because they reflect the latest server case snapshot, and a persistent 409 action block needs review against real-backend reconciliation. Batch 1C did not broaden status polling or change conflict recovery.

## Batch 1D disposition

| Issue | Frontend disposition and remaining dependency |
|---|---|
| CI-06 | Normal-mode audit control shows supplied schema versions, safe opaque identifiers and record time. The panel identifies the captured analysis context and states the public lineage limitation. Invalid or missing fields are withheld with feedback. |
| CI-12 | Stage V comparison requires explicit simulation labeling, compatible axes and valid parameter/curve arrays. The collection can contain valid and rejected records. Rejected records surface an integrity notice. |
| CI-08 and CI-18 | Open. Public simulation records and audit artifacts lack acquisition lineage. Multi-acquisition simulation remains disabled. Client gating and filename association establish request context only. Backend provenance and job lineage still require owner clarification. |
| CI-14 | Open. Nullable landing responses retain independently supplied residual/envelope fields without filling in missing clinical findings. |
| CI-15 | Open. Diameter requires strictly greater than 0.5 mm and at most 6.0 mm. The owner still needs to correct the frozen OpenAPI bound syntax in a versioned specification. |
| CI-16 | The report keeps the original JSON bytes, including its plotting arrays. Landing uses release-triggered sliders. Direct graph handles and vessel-region overlays remain Phase 5 design work. |

Two fixture observations remain for contract-owner review. S13 lists a 60-sample simulated curve and the canonical baseline has 200 samples. Combining those responses triggers the axis-integrity guard. The canonical virtual fixture supplies the matching 200-sample axis for compatible replay. The live synthetic mock evaluates full-precision S0 limits. Exact inputs of 26.344–41.001 mm return false, whereas 26.343–41.002 mm and the exact supplied initial interval return true. S14 provides authoritative covering and short response examples at 33–48 mm and 38–43 mm. Browser replay covers both its exact pairs and the approximate UC06 examples. The client displays the server's decision for each response.

## Batch 1E disposition

| Issue | Classification and current disposition |
|---|---|
| CI-01–03 | Frontend defects corrected. S01 and S10 check authoritative lifecycle badge updates, queued/running stage and elapsed data, and zero-based frames. CI-19 applies separately to intermediate acquisition metadata. |
| CI-04–06 | Frontend defects corrected. Browser checks cover reference landmarks, exact TIC metadata, the initial landing interval, and normal-mode audit access. |
| CI-07 | Frontend action recovery and polling behavior have synthetic evidence. Recognized Stage B ordering rejection now permits a guarded status check and a later explicit Analyze. Background health and best-effort badge reads can retain prior status or use generic feedback. Production gateway behavior remains open. |
| CI-08 | External lineage dependency. Reloaded jobs have case-level status and no inferred acquisition. Multi-acquisition simulation remains disabled. |
| CI-09–12 | Frontend behavior exercised for indeterminate completion, nullable presentation, delayed ownership, and malformed simulation rejection. Batch 1E also withholds malformed baseline curves and inconsistent selection echoes. |
| CI-13–15 | Open specification conflicts. Preserve advisory selection, safe nullable display, and the documented diameter bounds. The contract owner needs to settle derived state, nullability and OpenAPI syntax. |
| CI-16 | Frontend preserves exact report bytes and uses release-triggered interval sliders. Direct plot handles and vessel overlays are future interaction work. |
| CI-17 | Mock validation limitation. Browser checks typed branch submission and selected geometry scope. Production backend must validate all input shapes, IDs and roles. |
| CI-18 | External lineage dependency. Mock provenance and artifact job IDs can be static. The frontend verifies response ownership and report version fields. |
| CI-19 | Mock limitation. Precheck job lifecycle is visible independently of the lagging intermediate SeriesMeta status. |
| CI-20 | Mock and public lineage limitation. Series deletion remains conservative when consumption is unknown. |
| CI-21 | Mock limitation. Synthetic upload, identity, gateway errors and endpoint behavior are not production integration evidence. |
| CI-22 | Fixture/mock limitations. All 17 scenario rows now have recorded scope and evidence. S13 axis, S14 boundary precision, S16 legacy bounds and incomplete mock modes remain documented. |
| CI-23 | Contract/gateway distinction remains open. Received messages are preserved in the exercised foreground paths. The owner should clarify registry and HTTP-level code families. |
| CI-24 | Repository and tooling. Root ignore rules are now present. Existing dependency warnings remain observable. Original handoff identity is independently verified. |
| CI-25–28 | Future product and backend requirements. Cardiac/acquisition semantics, abstention, sizing thresholds, and actual post-stent/deployment workflows stay outside v1. No new inference added. |

The range controls now retain the untouched server endpoint exactly. In the unchanged S0 mock, 26.343826–41.001259 mm returns true, 26.344–41.001 mm returns false, and 31.3–35.3 mm returns false. UC06-01 remains blocked for the exact rounded example pending owner clarification. No local tolerance was added.

## Phase 2 scope and carried dependencies

The separate pre-viewer correction adds representative background error rendering and deduplication to CI-07. Production gateway and exhaustive combinations remain open. The viewer uses authoritative FPS and source dimensions and leaves playback disabled when FPS is missing or invalid. It adds no assumptions about cardiac phase or acquisition lineage. CI-08, CI-13, CI-14, CI-15, CI-18 and UC06-01 remain open. Viewer tests use synthetic PNGs and exercise UI projection and state.

## Phase 3 selection boundary

The selection endpoint returns an authoritative echo on accepted submission. The frozen API has no selection-read endpoint. Phase 3 copies only a matching accepted echo held by the active workspace and continues to treat extraction landmarks as display data. CI-08, CI-17 and CI-18 remain open for lineage and production validation. Invalid or contradictory responses retain the draft for correction. No frozen behavior or mock validation changed.

## Phase 4 visualization boundary

The linked position uses verified extraction series identity and its source geometry. It does not establish missing public job or provenance lineage. CI-08/18 remain open. Nearest geometry samples supply numeric diameter and coordinates without interpolating missing measurements. TIC fractions establish spatial lookup while TIC time coordinates remain separate. Sparse or ambiguous image hits can remain unselected. All earlier contract conflicts remain recorded.

## Phase 5 interval boundary

Direct handles edit geometric parameters only. The server owns focal clearance, residual and envelope interpretation. UC06-01, CI-14 and lineage CI-08/18 remain open. Display endpoint interpolation is limited to verified adjacent centerline samples. It never fills clinical measurement gaps. The original API, mock and fixtures remain intact.

## Phase 6 presentation boundary

The workstation stage strip describes available presentation tasks; it does not replace server derived_status or create new clinical states. Gallery previews use public frame endpoints and verified extraction references (otherwise explicit frame 0). They establish no acquisition quality or job/artifact lineage. The companion plot reuses supplied diameter and the existing shared spatial state; TIC stepping uses supplied samples only. The owner approved mm 2 / pixel 1 decimal presentation, with an operator full-precision option; requests and reports remain exact. CI-08, CI-13–15, CI-17–23, CI-25–28 and UC06-01 retain their existing dispositions. No frozen contract, fixture, original resource or improved mock changed. Phase 6 cannot establish clinical usability validation or backend integration readiness.

## Image-focused layout follow-up — 2026-12-14

Sticky task controls, a collapsed workflow disclosure and frame-aspect-based surface sizing are presentation changes only. No API, job association, clinical message, computation, practice algorithm or original-resource change is introduced. Existing lineage and clinical validation dependencies remain open. Clinical notices remain outside the collapsed navigation.

The space-allocation completion relocates acquisition controls and viewer tools without adding backend semantics. Source-frame aspect determines layout only; the frontend does not crop pixels, infer vessel extent or create measurements to occupy unused space. Empty practice results are withheld until data exists; clinical actions, notices and authoritative outcomes retain their visibility rules. No existing CI disposition is closed by layout verification.

The single-page correction changes presentation availability only: an extraction may show Diameter while physiology is absent, and the unavailable tab does not invent or submit a result. The new layout observer consumes public DOM/frame dimensions, not private job metadata. Clinical reason/remediation copy, no_call, hard stops and CI-08/18 lineage restrictions remain unchanged. Unusually long notices remain accessible rather than being clipped to force a no-scroll claim.

The visible header stepper uses the existing supported presentation stages and availability checks. No new clinical state, Deployment/Post capability, acquisition/job binding or result computation is inferred from the reference image. All existing contract issues retain their disposition.

## Authentication and authorization issues — 2026-12-15

These are design/implementation issues for the gateway/BFF. They do not change any frozen API, fixture, reason code or clinical behavior. M1 supplies only the local PostgreSQL/Keycloak infrastructure recorded in `AUTH_M1_ACCEPTANCE.md`; it does not implement the gateway, session, CSRF, proxy or clinical authorization. The current mock's lack of identity/ownership checks remains covered by CI-21. CI-29 is only partially addressed by M1 infrastructure; no AUTH issue is closed.

| ID / owner | Evidence and impact | Required disposition |
|---|---|---|
| CI-29 Gateway/session implementation | M1 brings up the local Keycloak realm/client and PostgreSQL databases/roles, but the repository still has no gateway, OIDC callback/session handler, session store, CSRF issuance or auth routes. Live mode returns 503. | M1 infrastructure is complete; implement the gateway/session in M2. Browser sign-in, session, logout and fail-closed tests required. Do not treat the M1 IdP probe, fixture `/me` or frontend redirect code as gateway auth evidence. |
| CI-30 Cookie name/attributes | Frozen OpenAPI fixes the cookie name to `session`, so the `__Host-` prefix is unavailable. The contract does not specify `Secure`/`HttpOnly`/`SameSite`/`Domain` behavior. | Gateway sets `Secure; HttpOnly; Path=/; SameSite=Lax`, no `Domain`. A future `__Host-` rename requires owner approval and a versioned contract change. Test attributes and raw-ID non-storage. |
| CI-31 Backend identity assertion | The public contract defines only the browser `ssoCookie`; it does not define how a gateway proves operator identity to the clinical backend or how case ownership is enforced. | Backend/security owner must approve signed assertion or mTLS, including audience, short expiry, method/URL/body binding and replay cache. The mock's permissive identity is not evidence. |
| CI-32 IdP revalidation/revocation | OIDC login alone does not prove that a disabled account, removed role or revoked session is detected. UserInfo is not sufficient. | Define refresh/introspection/back-channel strategy and interval; prove disable, role-change, revoke and back-channel cases; IdP outage must fail closed. |
| CI-33 Timeout/outcome ambiguity | `web/api-client.mjs` aborts at 15 s. A proposed 20 s gateway timeout would let the browser give up first, leaving an unknown mutation outcome. No idempotency mechanism exists in the frozen API. | Gateway budget 12 s for normal JSON, with separate upload/report budgets; no automatic replay; reconcile GET and require explicit operator retry. Backend idempotency requires a versioned contract change if ever added. |
| CI-34 Test upstream/direct access | The preserved mock accepts requests without real identity/ownership checks. M1 proves database-level isolation and private container networking, but there is no clinical backend or authorization-aware upstream in the stack. Loopback binding is still not an authentication boundary. | Add a separate authorization-aware synthetic upstream for M5 tests; run host/container/loopback direct-access negative tests. Keep the preserved mock for contract regression only. |
| CI-35 Auth error codes and envelopes | `ui_api_contract.md` documents `AUTH.SESSION_EXPIRED` (401) and `AUTHZ.NOT_OWNER` (403); the reason registry has no auth entries. `AUTH.FORBIDDEN` is not in the registry or UI contract. Gateway-generated 503s need a contract-compatible envelope. | Use only demonstrated contract-documented HTTP-level codes; do not use `AUTH.FORBIDDEN` unless an approved registry/contract change adds it. The M0 regression correction aligned an existing `result-integrity` 403/503 synthetic fixture from `AUTH.FORBIDDEN`/`SYSTEM.UNAVAILABLE` to `AUTHZ.NOT_OWNER`/`SYSTEM.WORKSTATION_UNAVAILABLE`; assertions and product behavior were unchanged. Preserve backend 401/403 messages; define gateway 503 copy outside clinical-reason semantics. Gateway-generated CSRF/origin failures are not case-ownership failures and must not use `AUTHZ.NOT_OWNER`; the exact non-clinical code remains open. |
| CI-36 Query/token logging | OIDC callbacks contain `code`/`state`; CSRF/session/token values must not appear in logs. Generic access logging often records full query strings. M1 scanned Keycloak/PostgreSQL logs for generated local secrets with zero hits, but no gateway access log exists yet. | Path-only access logs, secret redaction, no bodies/cookies/tokens; capture-log tests for callback/login/API and auth audit events. Retention/access is a production decision. |
| CI-37 Proxy byte fidelity | The gateway must proxy PNG frames and JSON reports without changing bytes, and must preserve gzip/br, multipart boundaries, `Content-Length` and `Content-Disposition`. Re-serialization could corrupt artifacts. | Raw streaming, no decompress/recompress or JSON rewrite; tests compare bytes and headers; report plotting arrays remain intact; upload size limits are enforced while streaming. |
| CI-38 Direct backend trust and network policy | A private/loopback backend port may still be reachable by another local process/container. M1 keeps PostgreSQL on an internal network with no host port and Keycloak management on unpublished `9000`, but no clinical backend or gateway assertion exists. The current frontend listener's same-origin check does not cover a backend. | Network policy plus assertion/mTLS; test direct access from host, another container and loopback; reject missing/forged/replayed assertions. |
| CI-39 Production auth operations | Keycloak `26.8.2` is only a local development IdP. Production IdP, TLS/CA, session-store HA/backups, secret/key rotation, audit retention, on-call ownership and real-backend identity propagation are unresolved. Docker/Compose/PostgreSQL are now available locally, but local availability is not production operations. | Resolve as M2/M7 entry criteria with named owners. Do not claim production readiness, institutional policy or clinical deployment approval. |
| CI-40 Dependency compatibility | M0's pip dry-run resolved Authlib 1.9.11, cryptography 51.0.1, psycopg 3.3.10, itsdangerous 2.2.0, pydantic-settings 2.16.4, httpx 0.29.0, pytest 9.2.0, pytest-asyncio 1.5.0, respx 0.23.1, freezegun 1.5.5 and pip-audit 2.10.1 on Python 3.14.2 with `pip check` clean. M1 added no Python auth dependencies. | Treat as planning input only. Isolated install, lock/audit, full regression and CVE review are required before claiming compatibility. No upgrades were performed in M0/M1. |

M1 records the local infrastructure evidence in `AUTH_M1_ACCEPTANCE.md` without implementing compensating auth behavior. The preserved mock, frozen API, original ZIP/PDF and clinical calculations remain unchanged.
