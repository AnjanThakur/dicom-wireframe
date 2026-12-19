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

These are design/implementation issues for the gateway/BFF. They do not change any frozen API, fixture, reason code or clinical behavior. M1 supplies local infrastructure and M2 now supplies gateway/session/CSRF core (AUTH_M2_ACCEPTANCE.md); clinical proxy/ownership now have explicitly synthetic M3 evidence; real clinical authorization and full frontend integration remain unimplemented. The current mock's lack of identity/ownership checks remains covered by CI-21. CI-29 is partially addressed by the verified M2 core; external/backend/production issues are not closed by local tests.

| ID / owner | Evidence and impact | Required disposition |
|---|---|---|
| CI-29 Gateway/session implementation | M2 core remains covered by 84 tests; M3 9a8ab1b adds a frozen-route authenticated proxy and a separate verified synthetic upstream, with 103 new tests and live browser/network proof. | M3 complete for local review. Full clinical frontend integration remains M4 and real clinical backend authorization remains unverified. Existing standalone fixture is not secured or promoted into a multi-user clinical backend. |
| CI-30 Cookie name/attributes | M2 verifies fixed session cookie Secure/HttpOnly/Path=/SameSite=Lax/no Domain, hash-only session storage, rotation and actual browser behavior. | Local core attributes verified. Contract still prevents __Host- prefix; future rename requires explicit versioned owner approval. Chromium loopback HTTP proof is not production TLS/cross-browser acceptance. |
| CI-31 Backend identity assertion | M3 synthetic-only private profile uses a dedicated RS256 key, exact issuer/audience, short expiry, single-use jti and method/raw-target/body/header binding. Fixture verifies crypto and durable replay; compatibility acknowledgement rejects unaware upstreams. | Partially implemented for authorized synthetic verification only. The acknowledgement is not cryptographic peer authentication. Real backend/security owners must approve institutional TLS/service identity, protocol, keys/rotation, replay operations and actual case authorization. |
| CI-32 IdP revalidation/revocation | M3 preserves initial ID/access-token issuer/subject validation and local session expiry/revocation; no periodic provider disable/role-change detection or back-channel logout was added. | Open for future milestones; explicitly outside authorized M3. Existing local sessions do not consult the provider on every /me or clinical request. UserInfo alone is not revocation proof. |
| CI-33 Timeout/outcome ambiguity | Actual api-client.mjs uses 15 seconds for every request, including upload/report. M3 timer includes session checks through final body delivery: 12 seconds total, landing 5, with up to 0.5 seconds reserved for errors. Unknown mutations are never retried. | Local deadline/stream/DB-delay/unknown-outcome tests passed. Do not enable the earlier 50-second proposal until M4 pairs longer browser/server budgets. Full-size upload/report throughput and real backend timing remain unverified; after-header failures abort, not rewrite a committed status. |
| CI-34 Test upstream/direct access | M3 delivers a separate synthetic owner-aware upstream, private replay/case state and static supplied artifacts. Original shared mock/fixtures remain byte-identical. Unaware-upstream misconfiguration now fails closed. | Synthetic authorization/transport evidence only. No medical algorithm, complete clinical workflow or genuine production multi-user backend claim. Real backend integration and advanced lifecycle proof remain future work. |
| CI-35 Auth error codes and envelopes | M3 preserves backend clinical envelopes and existing 401/503/upload-limit codes. No approved generic clinical gateway-CSRF/policy code exists; AUTHZ.NOT_OWNER would misrepresent ownership. | Open representation conflict: generic gateway rejections use bare HTTP statuses, without invented fields/codes. This is not claimed complete frozen-error-envelope acceptance. M4 neutral presentation is implemented and tested; the owner must still resolve the frozen generic denial envelope/contract policy. Frozen registry remains unchanged. |
| CI-36 Query/token logging | Captured M3 logs and actual live-container scans exclude assertions, credentials, callback parameters, cookies/CSRF, query/body labels and internal upstream URLs. Controlled route templates and aborted transport outcomes are logged. | Verified for local M2/M3 routes. Production retention/access/tamper resistance and operations remain unapproved; no clinical audit compliance claim. |
| CI-37 Proxy byte fidelity | M3 genuine HTTP tests passed PNG/report/JSON and gzip/deflate/Brotli raw bytes, multipart boundary, conditional/content headers, status/error envelopes and cookie stripping. Browser PNG/report hashes also match. | Verified synthetic transport only. Preserve raw streaming/no serialization; actual backend large artifacts, upload validation, overload, compression sizes and production performance remain unverified (CI-41). |
| CI-38 Direct backend trust and network policy | M3 synthetic upstream is unpublished on an internal network with only its public verification key. Actual direct HTTP and private peer-container requests fail without a valid bound assertion. Network isolation alone is not authority. | Real backend network/service identity and host/container direct-access tests remain external. Local upstream HTTP is synthetic only, not mutual TLS or production peer authentication. |
| CI-39 Production auth operations | Local gateway/KC/PG and startup/shutdown runbook exist. Production IdP/TLS/CA/HA/backups/rotation/audit/on-call ownership and clinical identity propagation remain unresolved. | Production/institutional and deployment gates remain open. No MFA or clinical readiness claim. Local M2 authorization does not require resolving production operations first. |
| CI-40 Dependency compatibility | No dependency versions changed in M3. Actual 3.14.2 runtime evidence now includes 187 M2/M3 HTTP/PG tests, 197 regressions, 10 M2 and 11 M3 live checks; host/runtime pip check and test-lock audit passed. | Compatibility retained locally. Authlib HTTPX deprecation, wheel-hash locks, OS/image scanning and future upgrade retesting remain M6. C space is constrained; M3 temp data/build layers stayed on D. |

M1 audit/remediation is in AUTH_M1_AUDIT.md; M2 executed evidence is in AUTH_M2_ACCEPTANCE.md. No compensating clinical behavior was introduced. The preserved mock, frozen API, original ZIP/PDF and clinical calculations remain unchanged.

### CI-41 - operational limits and identifier compatibility (backend/owner)

Frozen v1 specifies a 500 MB file limit but no JSON/report/opaque-ID size profile. M3 guards the complete multipart envelope at 501,048,576 bytes (file validation remains backend-owned), JSON at 1 MiB, raw responses at 128 MiB, headers at 32 KiB and path/query at 4096 bytes; canonical identifiers use unreserved ASCII segments. These are explicit operational safety limits, not frozen clinical schema changes. Configuration is bounded and production forwarding is disabled. Backend owner must confirm actual payload sizes/identifier encodings and agree on any future changes; no 500 MB throughput or universal v1 identifier compatibility is claimed. Coordinate any longer upload/report deadline with the M4 client timer (CI-33). M3 does not infer medical behavior to compensate.

M3 actual evidence: AUTH_M3_ACCEPTANCE.md, implementation 9a8ab1b. M4 has not started. Frozen API/registry, original handoff, improved mock, clinical source and geometric prototype are unchanged.

### M4 dispositions — 2026-12-16

- **CI-29:** actual workstation now served by gateway, identity/bootstrap/CSRF/activity/logout/expiry integrated. Local synthetic frontend evidence only; real backend remains unapproved.
- **CI-08:** unchanged/open. No public Job series_id, no private metadata or version-only acquisition inference. Read-only supplied extraction may bind by its own supplied series_id; unverified Stage B physiology/reports and arbitrary simulation remain withheld. Backend needs a versioned, verifiable acquisition association.
- **CI-35:** frontend no longer treats generic bare 403 as AUTHZ.NOT_OWNER. Bare denial uses neutral transport feedback and retains the owned case; explicit backend ownership rejection still removes it. Frozen contract generic-denial representation remains unresolved; no new reason code/schema field was invented.
- **CI-33:** browser 15 seconds / gateway 12 seconds / landing 5 seconds unchanged. Forwarded timeout is unknown, interrupted artifacts rejected, mutations never automatically replayed. Real backend/full-size throughput remains unverified.
- **CI-41:** existing payload/header/identifier operational guards unchanged. No universal opaque-ID compatibility, 500 MB browser upload throughput or production sizing claim; owner/backend agreement still required.
- **CI-32:** advanced IdP role/disable/revocation detection and back-channel logout remain future work; M4 focus checks validate the local gateway session only.

No frozen API, registry, fixture or original handoff change accompanies these dispositions. The separate synthetic transport fixture's static mutation responses are not acceptance of corresponding clinical workflows.

The signed-in entry flow uses the existing case list, case details and frame routes. Production patient storage and the real imaging backend remain deployment dependencies.

The worklist preview uses one protected frame at a time through the existing acquisition API. The viewer starts on the frame chosen in the preview. This does not establish a clinical reference frame or change analysis state.

The synthetic dashboard previews the built-in practice frame. The case list contract has no search parameter. Filtering and sorting apply to the loaded group of cases and other groups remain available through pagination.

The gateway exposes the built-in practice frame only in the synthetic development configuration and requires a session to load it. Practice widths and simulated width changes are calculated in pixels in the browser using the existing practice workflow. Saved reviews retain their read-only capability and frozen API.

The separate practice upload route requires an authenticated development session and CSRF validation. It accepts one grayscale DICOM up to 32 MiB, with 8-bit or 16-bit pixels, up to 300 frames and dimensions of 32–2048 pixels per side. Pixel decoding depends on the transfer syntaxes available to pydicom. The local gateway returns only a rendered PNG and frame count for the requested frame. It holds the upload in memory during that request. The browser keeps the file in the current tab for subsequent previews. Practice imports do not create a saved patient case or send data to the clinical API. This workflow measures and simulates image widths in pixels.

The local synthetic backend also supports an opt-in practice archive. When a saved case is selected, Browse Files uses the frozen case-series upload route. The backend verifies case ownership and stores original DICOM bytes in its local SQLite file. The separate practice workspace route saves the trace, in-progress edits, stent targets and simulation history per frame. A revision check prevents silent overwrites across sessions. The archive requires already de-identified DICOMs and case labels. The sample and temporary practice path use session-local state. Production patient storage, clinical processing and calibrated measurements require the approved clinical backend.

CI-25 and CI-26 remain open for clinical use. The research acquisition panel displays available DICOM timing, presentation intent and recorded positioner angles. A second distinct recorded angle pair indicates metadata coverage. Wash-in and raw acquisition provenance require backend assessment. An explicitly synthetic physiology example exercises the high-certainty and abstain branches on the built-in sample. The example gates only its Review landing action. The frozen clinical API and its outcome semantics are unchanged.

A practice branch starts at an existing point on the main vessel or another branch. Every measured path has its own width profile, wall corrections, landing spans and simulation history. The operator can display the active path and a second selected path without merging their distance axes. The local archive can read older workspaces containing a single branch or chart split indices. Clinical extraction and simulation requests use the existing supplied vessel and coordinates.

### Assisted tracing and virtual treatment follow-up

The practice workspace can propose a trace from ordered marks, accept local wall corrections, and compare simulated width changes. The frozen clinical API has no validated patient-specific post-treatment physiology output for uploaded practice DICOMs. Reconstructing a vessel from two aligned projections and validating any resulting treatment-physiology estimates require backend and reference-data work. Distinct DICOM angle pairs and a declared in-plane calibration do not establish either capability.

### In-app navigation
Navigation history lives in the current tab for the signed-in session and clears on sign-out. Reopening a saved acquisition uses the existing case and series reads and their authorization checks. Visiting a history entry submits no analysis or stent simulation. Existing practice archive rules determine which edits persist across sessions.

### Research geometry and image quality

The local archive accepts bounded research inputs. The practice workstation performs image-plane measurement and pixel widening. DICOM metadata and the teaching scenarios provide no validated clinical certainty or treatment sizing. Acquisition gating, physiological estimation and multi-view validation remain separate dependencies.

The practice chart layout revision changes presentation only and adds no contract dependency.

### Local case worklist

Rename, archive and restore use the opt-in synthetic archive endpoint and the existing owner-scoped storage. Training cine edits are retained by frame in the tab. Persistent DICOM saves continue to use the archive.

### Owner-directed workstation and patient extension

The owner now explicitly requires Analyze to remain disabled unless the selected
acquisition reports `precheck_status: passed`. This is a stricter UI entry policy,
not a new clinical assessment or a change to the frozen advisory precheck schema.
Uploaded practice DICOMs still report `not_run`; no raw-origin, two-angle or
wash-in pass is inferred. They remain previewable but cannot enter analysis until
the responsible backend provides a pass. This integration dependency is open.

The owner approved permanent patient records with multiple study links. The local
synthetic backend implements the separately documented [patient extension
v1](PATIENT_WORKSPACE_API.md), outside the frozen API. PostgreSQL identities and
sessions are unchanged. Production patient identity, shared access, retention,
backup and clinical-backend integration remain unresolved. The synthetic profile
now defaults to the persistent archive; existing data is retained.

The later synthetic-only request adds a local relative-resistance chart. The
chart has a qualitative vertical axis and displays distance on hover. It derives
both curves from the accepted synthetic trace geometry and uses the same
normalization for the baseline and the selected widening simulation. Clinical
physiology, scalar indices and treatment guidance remain outside this demo and
the frozen API.
