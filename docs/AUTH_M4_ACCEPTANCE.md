# M4 — completed for local synthetic review, 2026-12-16

M4 is complete for local synthetic review. **441 unique automated scenarios pass on the final source** (all exit `0`, including a clean single-run 140/140 retained standalone browser pass), plus **31 live checks**. The earlier pre-fixture-fix retained run (139/140 plus adapted playback rerun) is retained below as historical development evidence. No M5, production security or clinical deployment approval is implied. Final results below supersede historical checkpoint notes.

## Verified stages

### A — restart readiness, 2026-12-16

- C free: 138,742,841,344 bytes; D free: 380,440,182,784 bytes.
- Docker 29.10.1 available; gateway, Keycloak, PostgreSQL and synthetic upstream healthy. Restarted the existing stopped synthetic upstream with `up -d --no-deps --wait`; no rebuild, volume reset or secret generation.
- PostgreSQL retained 14 sessions, migration `001_sessions.sql` and realm `cathlab`. Synthetic SQLite retained four cases; `PRAGMA integrity_check` returned `ok`.
- Existing branch `dicom-2`, initially clean at `299f3c4`. Local checkpoints only; no push.

## Capability inventory and implementation boundary

The separate M3 upstream verifies request assertions and ownership. It is not the improved bundled mock and is not a clinical engine.

| Capability | M3 source finding | M4 disposition |
|---|---|---|
| Cases | Owner-filtered persisted fixture records; create creates a pre-populated transport case | Read existing synthetic cases; creation is not a clinical workflow |
| Acquisitions | Supplied static metadata, one acquisition per fixture case | Supported read-only review |
| Frames | Always returned frame 16 regardless of requested index | Must serve the actual supplied frame index before playback acceptance |
| Upload | Consumes bytes but returns an existing series | Unsupported clinical operation; disable product upload in this profile; retain transport fidelity tests |
| Precheck | Returns an unrelated completed Stage A job | Unsupported; disable |
| Selection | Returns 204 without accepted-selection echo | Unsupported; disable |
| Jobs | Static completed Stage A record, no mutation lifecycle | Read-only case-level jobs; no invented acquisition association (CI-08) |
| Extraction | Supplied display artifact with verified case series association | Supported supplied-artifact review |
| Physiology | Supplied frozen result artifact | Supported review, subject to existing frontend integrity checks |
| Landing evaluation | Always returns one supplied interval result | Unsupported arbitrary evaluation; disable |
| Simulation | Static examples, unrelated submission response | Unsupported submissions; do not render as newly computed results |
| Provenance/report | Supplied provenance and byte-preserved JSON report | Supported when existing frontend validation accepts the artifacts |

## Original stage plan (completion evidence follows)

1. B: shared allowlisted workstation serving, explicit gateway configuration/capabilities, correct synthetic frame addressing; focused HTTP verification and checkpoint.
2. C: memory-only authentication bootstrap, central CSRF, activity, logout, all-response 401 cleanup and cross-tab/navigation protection; targeted Node/browser checks and checkpoint.
3. D: isolated actual-HTTP authenticated browser coverage, real Keycloak workflow, sanitized evidence; final full 384-test baseline plus M4 additions, static/smoke/integrity/secret checks, documentation and checkpoint.

At the Stage A checkpoint, implementation/browser acceptance was pending. Later stage results below supersede that initial status; proposed coverage is never counted as verification.

### B — same-origin serving

Shared `apps/cathlab_demo/assets.py` allowlist is used by standalone server and gateway. Gateway imports neither the geometric prototype nor shared mock. Existing Plotly bundle is vendored unchanged with its digest/license. CSP script policy omits unsafe-eval; rendered compatibility remains pending. Public `/demo-config` contains no identity/token and declares read-only limitations. Actual frame index now addresses supplied PNG; out-of-range returns 404. Static extraction job outcome describes supplied artifact availability, not a newly executed calculation.

Focused Docker test run: **11 new HTTP tests passed**, exit 0, existing test image with source read-only bind; no build/install. Checkpoint follows. Remaining: C and D above.

### C — frontend session ownership verified incrementally

Memory-only authentication bootstrap now gates clinical traffic; identity is rendered from `/me`. Central API client supplies CSRF for JSON/empty/multipart mutations, preserves native boundaries and rejects external targets. All current-session 401s (including stale-case image responses) revoke the view. Confirmed logout clears DOM/canvas/charts/frame cache/drafts/controllers/pollers/URLs and broadcasts an event only. Unconfirmed logout retains the view. Explicit trusted operator events alone invoke throttled activity. Pagehide conceals/clears protected surfaces; BFCache pages reload; focus revalidates identity/session before display. Generic 403 no longer invents ownership loss.

Actual incremental evidence: 14 new Node tests passed (exit 0), six corrected real-HTTP browser scenarios passed (exit 0), plus two initial real-HTTP shell/render checks passed. The initial 27-browser development run had 21 passes and six fixture/assertion failures; all six corrections passed a focused rerun. An overlapping standalone run failed artifact cleanup due to shared Playwright output; authenticated results now have a separate output directory and subsequent browser runs are serialized. No failed run is counted as acceptance. Final complete runs remain pending.

Remaining Stage D: complete 27 authenticated browser tests on final source; 140 standalone browser +44 retained Node +13 Python +84 M2 +103 M3 and 11 new serving tests; real Keycloak live scripts and M4 screenshots; static/smoke/integrity/secret checks; planning updates and final checkpoint. No M5 or push.

### D1 — authenticated browser foundation

Final corrected run: **27/27 passed**, one worker, exit 0, 1.3 minutes. `playwright.auth.config.cjs` uses a disposable real HTTP gateway, fake IdP and signature/ownership-aware fixture. No browser interception or product hooks. Test controls are stdin-only; test ports 8770/8771 are loopback only via a separate test overlay. Generated test DB is guarded as `cine_auth_m2_test`; never run concurrently with the API test suite. Synthetic fault deadlines are fixture-local. Retained baseline acceptance is still pending.

## Integrated behavior and supported workflow

The actual workstation HTML/CSS/Canvas/Plotly/modules are served on the gateway origin. Public assets contain no loaded clinical records. `/me` and authenticated `/bootstrap` complete before registry/health/case traffic; the displayed operator comes from the server session. API redirects remain disabled. Identity and CSRF are memory-only and never broadcast or placed in URLs/DOM/storage. JSON, empty and FormData mutations use the same client; native boundaries and raw report artifacts survive. No mutation is replayed.

The existing header adds operator identity and Sign out. Explicit Sign in preserves only the current case selection through the gateway's validated return target. No automatic login loop follows 401/503. Confirmed local logout or current-session 401 clears clinical DOM, canvas pixels, Plotly data, decoded frames, thumbnail/report URLs, drafts, selections, pending requests, polling and timers. Mutation outcomes interrupted by revocation remain unknown, not failed/retried. Unconfirmed logout retains the current view with clear recovery text. Local success does not promise provider SSO termination.

Cross-tab event messages carry no tokens, identity or clinical data. Pagehide clears/conceals; BFCache pages reload. Hidden/blurred pages conceal and foreground restoration checks the gateway session before showing the view; a late verification cannot undo subsequent suspension. These checks do not implement advanced IdP role/session revalidation. Already downloaded reports, OS screenshots and external copies cannot be revoked.

Only trusted pointerdown, keydown, input and wheel events may renew inactivity, at most once per minute, without a renewal timer or automatic retry. Background reads, frame prefetch, charts, playback, polling, focus and visibility never renew idle time. Server idle/absolute lifetimes remain 900/28800 seconds. Browser request timeout stays 15 seconds; gateway stays 12 seconds and landing 5 seconds. No full-size 500 MB throughput claim.

Supported authenticated product workflow: select an owned synthetic case/acquisition; review the actual supplied PNG frames with playback, zoom/pan/display controls and reference overlay; inspect supplied extraction diameter/contrast profiles and samples. Unsupported clinical submissions remain disabled. Acquisition-unverified Stage B physiology, arbitrary landing evaluation, simulation and UI report/provenance workflow remain withheld rather than inferred from public jobs/version. Report transport itself is tested independently, byte-for-byte with full plotting arrays; this does not establish the disabled UI workflow. No clinical algorithms were added.

## Acceptance coverage mapping

| Requested criteria | Actual test evidence |
|---|---|
| 1–4 unauthenticated shell, sign-in, identity, owner cases | New real-HTTP anonymous/login/canvas/profile tests; live frontend script |
| 5–6 other operator and admin isolation | New frame/job/artifact negative tests plus retained M3 authorization suite |
| 7–9 JSON/multipart CSRF and neutral denials | Central-client Node tests; actual gateway browser JSON/multipart hash tests, bare 403 and invalid CSRF |
| 10–12 frame/thumbnail/poll/playback expiry | Dedicated foreground 401; foreground succeeds before gallery-only 401; server-clock playback/poll expiry |
| 13–15 activity, background inactivity, absolute expiry | Trusted-event Node tests, actual server last-seen comparisons and server clock expiry tests |
| 16–20 logout, cookie replay, history, user switch, delayed response | Confirmed/unconfirmed/provider-failed logout; two tabs; Back/reload; delayed prior-operator extraction; explicit blur/focus lifecycle restoration |
| 21 exact report bytes | Browser module reads artifact via gateway and compares golden SHA-256, including delta_p arrays; retained M3 raw-byte suite |
| 22–24 failed stream, timeout/no mutation replay, infrastructure no redirect | Broken report stream, forwarded unknown mutation timeout, polling recovery, startup 503 |
| 25–26 honest synthetic capabilities and isolated test controls | Disabled product mutations/physiology/report, persistent capability notice; no practice/mock endpoints/assets |
| 27–28 standalone fixture and geometric prototype | Complete retained regression execution, static/HTTP smoke and empty protected-source diff |

Original clinical matrix criteria and S01–S17 remain covered by the standalone regression suites. New authenticated coverage does not claim those full clinical workflows against the limited M3 upstream. CI-08 stays open; CI-35 frontend conflation is corrected while its frozen envelope question remains open; CI-33 budgets and CI-41 bounds are unchanged. Real backend ownership/trust, production TLS/operations and CI-32 advanced provider lifecycle checks remain unapproved.

## Developer startup and manual verification

Existing secrets and volumes must already exist; do not rerun provisioning or reset state. In PowerShell from the repository root:

```powershell
$docker = 'C:\Users\Gaurav Choithramani\AppData\Local\Programs\DockerDesktop\resources\bin\docker.exe'
& $docker compose -f infra/auth/compose.yaml -f infra/auth/compose.gateway.yaml -f infra/auth/compose.m3.yaml up -d --wait
```

Open **http://127.0.0.1:8443/**, select Sign in, and use an existing local Keycloak operator account. Credentials remain in ignored local provisioning files; they are not copied into this report. If source changes after the current images, run the same Compose files with `build gateway gateway-test` once before `up`. The existing image tags retain `:m3` for overlay/probe compatibility; their current source includes M4. Runtime image has no test control server; test fixture lives only in the test image.

1. Confirm the header operator, open an owned case, switch between Diameter and Contrast over time, select the next sample, play/pause frames and return to reference. Zoom/pan/display controls preserve original pixels.
2. Confirm unsupported upload/analysis/planning/export controls are disabled with the visible synthetic capability explanation. The preserved standalone app remains available independently on 8766 using `.venv/Scripts/python.exe -m apps.cathlab_demo.cine --port 8766`.
3. Open a second gateway tab. Sign out in one tab; both must lose protected content. Back/reload must show the sign-in state. A new operator cannot open the prior operator's case URL; choose their owned case from Cases after the explicit denial.
4. Hide a gateway tab, allow server expiry, then restore it. The old surface must stay concealed until verification and clear on 401. Polling/playback alone cannot keep the session alive. Automated expiry fixtures use deterministic clocks rather than shortening runtime policies.
5. If sign-out cannot be confirmed, keep the window open, read the recovery notice and try again; an interrupted request may already have revoked the server session. A confirmed local sign-out may still leave provider SSO available.

Test commands (serialize browser runs and serialize DB-using auth suites):

```powershell
npm ci
npx playwright install chromium
node --test apps/cathlab_demo/tests/*.test.mjs
.venv/Scripts/python.exe -m unittest discover -s apps/cathlab_demo/tests -p 'test_cine_*.py'
npm run test:browser
npx playwright test -c playwright.auth.config.cjs
& $docker compose -f infra/auth/compose.yaml -f infra/auth/compose.gateway.yaml -f infra/auth/compose.m3.yaml run --rm --no-deps gateway-test
node infra/auth/scripts/verify-gateway.mjs --restart
node infra/auth/scripts/verify-proxy.mjs
node infra/auth/scripts/verify-frontend.mjs
```

Set process `TEMP`/`TMP` to ignored `D:\Projects\cine_1\tmp\m4-runtime` for these browser commands. Auth browser suite uses ports 8770/8771 and a disposable guarded test DB, a separate test-only Compose overlay and stdin-only controls. It has no product hooks/interception and no trace/video capture. Screenshots are sanitized synthetic evidence. Browser plugin unavailable; project Playwright used, one worker. Desktop evidence is 1440×900; institutional browsers/mobile/production TLS are not acceptance claims.

## Final execution results

| Execution | Actual result | Exit |
|---|---|---|
| Clean final standalone browser suite, one worker (`npm run test:browser -- --workers=1`) | **140 passed**, 9.3 minutes; zero failures, zero skips | 0 |
| Historical pre-fixture-fix standalone browser run, one worker | 139 passed; one playback setup failure after stronger prefetch-401 handling; 9.5 minutes (superseded by clean 140/140 final run above) | 1 |
| Historical adapted retained playback expiry scenario | Passed, original clear/stop/no-new-requests assertions unchanged; 5.9 seconds | 0 |
| Historical focused retained ownership/navigation/cleanup rerun | 3 passed (case switch, page cleanup/dedup, session expiry) | 0 |
| All Node suites (all 11 `*.test.mjs` files) | **58 passed** = 44 retained + 14 M4; 332.15 ms | 0 |
| Python clinical/server regression suite (`test_cine_*.py`) | **13 passed**; 0.050 s | 0 |
| Final real-HTTP gateway API suite (`gateway-test`, rebuilt image) | **200 passed** = 84 retained M2 + 105 `test_proxy.py` (103 retained M3 + 2 new M4 fixture tests) + 11 new serving; 1 Authlib warning; 196.55 s | 0 |
| Final authenticated browser suite, one worker (`playwright.auth.config.cjs`) | **30 passed**, 1.4 minutes, actual TCP gateway/IdP/upstream; no interception | 0 |
| Read-only live upstream schema probe (`synthetic-clinical`) | `/health`, `/cases`, `/cases/{id}`, `/series`, `/jobs`, `/extraction`, `/frames/0,16,86,87` match frozen `openapi.yaml`; `derived_status="extraction_complete"`, full Stage A `outcome`, no `series_id` on job, frame hashes match | 0 |
| Locked Node install / Chromium availability (earlier run; unchanged lockfiles) | `npm ci` successful, zero npm audit vulnerabilities; `git diff 299f3c4 -- package.json package-lock.json` empty; browser available | 0 |
| Read-only static validator / standalone HTTP smoke (port `8767`) | Zero errors; no package report written | 0 |
| Retained M2 live Keycloak script (`verify-gateway.mjs --restart`) | **10 checks passed**; server session survived actual gateway restart | 0 |
| Retained M3 live Keycloak/private-network script (`verify-proxy.mjs`) | **11 checks passed**; ownership/assertion/byte/log proof | 0 |
| New M4 live actual workstation script (`verify-frontend.mjs`) | **10 checks passed**; real sign-in/identity/owned images/diameter/contrast/playback/reference, 1280×720 fit, cross-tab logout/cookie replay/history/storage/runtime errors | 0 |

Unique automated total on final source: **140 retained browser + 58 Node + 13 Python + 200 API + 30 authenticated browser = 441**, including all 384 retained baseline scenarios plus 57 M4 additions (11 serving + 2 fixture schema/frame + 14 Node + 30 authenticated browser). Repeated focused runs, historical runs and the 31 live checks are not counted twice. No retained test was skipped or weakened. The changed retained playback test holds frame-21's 401 until playback starts; previously the new global prefetch handling correctly cleared the workspace during test setup. Its original assertions remain intact.

## Final fixture schema review and close-out (2026-12-16)

Independently reviewed the two fixture corrections in `apps/auth_gateway/tests/synthetic_upstream.py` against frozen `openapi.yaml` and `state_machine.md`:

- `Job.outcome` on the static Stage A `Complete` job now includes all five required properties (`status: "success"`, `reason_codes: []`, `has_curve: false`, `has_residual: false`, `has_envelope: false`), matching Stage A (no hemodynamic curve/residual/envelope).
- Case `derived_status` is now `"extraction_complete"` (matching `state_machine.md` §3 rule 8: Stage A succeeded, Stage B not yet run) rather than `"results_available"`.
- Verified `apps/auth_gateway/tests/test_proxy.py` adds two tests covering those invariants, absence of fabricated `Job.series_id` (CI-08), extraction `series_id`/`analysis_version` binding, and requested/out-of-range frames (`0`, `16`, `86`, `87`).
- Confirmed frontend `read_only` gating (`writable()` / `landingEditable()`) keeps `Analyze` and submissions disabled even when `derived_status` is `"extraction_complete"`.
- Minor pre-existing test-harness note: `apps/auth_gateway/tests/browser_harness.py` toggles `job.status = "Running"` and pops `outcome` when `job_running[0]` is set, while leaving `derived_status` as `"extraction_complete"` and omitting `stage`/`elapsed_seconds`; left unchanged as out-of-scope fixture harness code.
- Rebuilt `cine-auth-gateway-test:m3` (all `runtime` layers cached; only `apps/auth_gateway/tests` rebuilt). Verified `cine-auth-gateway:m3` SHA-256 digests for `cine.js`, `auth-session.mjs` and `workstation.py` already match the working tree identically. Recreated only `cine-synthetic-clinical` (`up -d --no-deps --wait synthetic-clinical`); `gateway`, `keycloak` and `postgres` were not rebuilt.

Development failures were diagnosed before acceptance: missing test-only ingress network, invalid JSON parsing of a deliberately bare 403, inappropriate chart expectation for a running-job fixture, eager frame/activity expiry clearing before locator setup, explicit versus automatic owner-case recovery, native visibility assumptions in headless Chromium, and a compact-layout assertion reading before asynchronous chart resize. Initial foundation runs and failures are retained in PROGRESS.md; final positive evidence above is separate.

**Lifecycle limits:** headless Chromium keeps these test tabs visible and Playwright launches with native BFCache disabled. Blur/focus and persisted pagehide/pageshow branches are explicitly exercised with standard browser events against actual HTTP sessions, including delayed verification/expiry/reload. Actual Back/reload and cross-tab logout are tested. This is not proof of native BFCache hits, OS-level tab preview privacy, all browser lifecycle delivery, mobile behavior or production TLS. Those remain manual/institutional-browser checks.

## Local checkpoints

- `83fde3e`: verified restart readiness and capability inventory.
- `3ee2ab9`: shared allowlisted same-origin serving, 11 HTTP checks.
- `bc671bb`: session/bootstrap/CSRF/activity/logout/cleanup, focused tests.
- `54db40d`: 27-case actual HTTP browser foundation and live verification script (live run pending then).
- `408c60b`: final M4 lifecycle refinements, fixture schema corrections, two new `test_proxy.py` checks, updated `verify-frontend.mjs`, and refreshed sanitized screenshots (verified by 441 automated tests and 31 live checks).
- Final acceptance documentation checkpoint: the commit immediately following `408c60b` on `dicom-2` (`git log -n 1 --oneline`). Nothing pushed.

## Resource, integrity and security observations

- Initial C free 138,742,841,344 bytes; D free 380,440,182,784 bytes. Final verified snapshot C `129,136,730,112` bytes (`120.27 GiB`); D `380,197,523,456` bytes (`354.09 GiB`). No global TEMP settings or unrelated files/volumes were changed.
- Docker 29.10.1, 12 CPUs, ~7.9 GB allocation. Final observed container memory: gateway `132.3 MiB / 512 MiB` (25.84%), synthetic upstream `44.26 MiB / 256 MiB` (17.29%), Keycloak `581.4 MiB / 1.5 GiB` (37.85%), PostgreSQL `79.58 MiB / 1 GiB` (7.77%). These local observations are not production sizing or load acceptance.
- All four runtime services healthy. Only gateway `127.0.0.1:8443` and Keycloak `127.0.0.1:8080` are published. PostgreSQL, ops and synthetic upstream are unpublished. Disposable browser/API containers remove themselves.
- Original persistence survived recovery: 14 gateway sessions, migration `001_sessions.sql` (checksum `a95d2a778896a66ac4807c2c2af373403ba3a56fc7097facdd5da645e417a474`), CathLab realm, four synthetic cases, SQLite integrity `ok`. Subsequent live probes legitimately created additional synthetic sessions/cases; final snapshot: **26 sessions**, **8 synthetic cases**, **69 replay rows**, migration checksum unchanged, SQLite integrity `ok`. No reset/secrets regeneration or PostgreSQL/Keycloak rebuild occurred. Only changed gateway/test asset layers were rebuilt as fixes were verified.
- Original ZIP SHA-256: `68C2C43DDA1644FDE55E4AA8FB9EF6D47B15AEF4025EA44EBB3FBAFEECF43387`.
- Original PDF SHA-256: `ED6A87D0A4353FEBA6ED5FD3E1602CB28ADB76AFCBF312A057CCA4932C2B4981`.
- Complete frozen package/API/registry/fixtures/improved mock and geometric prototype source diff against `299f3c4` is empty (`git diff 299f3c4 -- apps/cathlab_demo/cine_package apps/cathlab_demo/__main__.py apps/cathlab_demo/web/profile.js`). Lockfile diffs (`package.json`, `package-lock.json`, `apps/auth_gateway/requirements*.lock`) against `299f3c4` are empty. Existing Plotly vendor digest/license are recorded in `web/vendor/README.md`.
- Source/log secret scan: 18 secret labels collected from `infra/auth/secrets/*` (values never printed), **237 non-ignored text files scanned**, **0 secret hits**, **0 private-key hits**. All four container logs scanned (`cine-auth-gateway` 231,222 B, `cine-synthetic-clinical` 0 B, `cine-auth-keycloak` 43,297 B, `cine-auth-postgres` 35,763 B): **0 secret hits** and **0 pattern hits** (`HTTP Request:`, `x-cine-assertion`, callback `code=`/`state=`, `Set-Cookie: session=`, `http://synthetic-clinical`). `git diff --check` exited `0`. No passwords, raw tokens, callback URLs, patient data or private keys appear in committed screenshots. Existing Authlib HTTPX fallback, old FastAPI asyncio and Node module-type warnings remain documented; no dependency rewrite was introduced.

## Sanitized screenshot evidence

- [Actual Keycloak login, empty credential fields](screenshots/auth-m4-login.png).
- [Actual authenticated workstation and supplied diameter (`extraction_complete`)](screenshots/auth-m4-workspace.png).
- [Confirmed local sign-out, protected DOM removed](screenshots/auth-m4-signed-out.png).
- [Neutral bare transport denial retains the owned case (`extraction_complete`)](screenshots/auth-m4-transport-error.png).

Refreshed after recreating `cine-synthetic-clinical` with the corrected fixture schema; visually inspected to confirm sanitization and `extraction_complete` badge display. Captured at 1440×900; live functional bounds also passed 1280×720 after chart resize settled. These are synthetic records, not patient images. Browser plugin unavailable; project Playwright used. Native desktop visibility/BFCache compatibility remains manual, as stated above.

## M5 readiness and stopping point

M4 local frontend/authentication evidence is ready for owner review. Stop here. M5 needs separate approval and must address advanced IdP lifecycle/back-channel behavior and approved real-backend trust/ownership. CI-08 acquisition association, CI-35 generic frozen error representation, CI-33 real transport timing/throughput and CI-41 payload/identifier compatibility remain unresolved backend/owner dependencies. No production identity propagation, deployment, medical calculation, framework migration, clinical acceptance or all-browser security claim was added.
