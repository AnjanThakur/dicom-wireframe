# M4 — implementation evidence (in progress)

M4 is authorized for local synthetic development only. No M5 or production approval is implied.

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

## Remaining stages

1. B: shared allowlisted workstation serving, explicit gateway configuration/capabilities, correct synthetic frame addressing; focused HTTP verification and checkpoint.
2. C: memory-only authentication bootstrap, central CSRF, activity, logout, all-response 401 cleanup and cross-tab/navigation protection; targeted Node/browser checks and checkpoint.
3. D: isolated actual-HTTP authenticated browser coverage, real Keycloak workflow, sanitized evidence; final full 384-test baseline plus M4 additions, static/smoke/integrity/secret checks, documentation and checkpoint.

All implementation and browser acceptance below remain pending. Proposed coverage is not verification.

### B — same-origin serving

Shared `apps/cathlab_demo/assets.py` allowlist is used by standalone server and gateway. Gateway imports neither the geometric prototype nor shared mock. Existing Plotly bundle is vendored unchanged with its digest/license. CSP script policy omits unsafe-eval; rendered compatibility remains pending. Public `/demo-config` contains no identity/token and declares read-only limitations. Actual frame index now addresses supplied PNG; out-of-range returns 404. Static extraction job outcome describes supplied artifact availability, not a newly executed calculation.

Focused Docker test run: **11 new HTTP tests passed**, exit 0, existing test image with source read-only bind; no build/install. Checkpoint follows. Remaining: C and D above.

### C — frontend session ownership verified incrementally

Memory-only authentication bootstrap now gates clinical traffic; identity is rendered from `/me`. Central API client supplies CSRF for JSON/empty/multipart mutations, preserves native boundaries and rejects external targets. All current-session 401s (including stale-case image responses) revoke the view. Confirmed logout clears DOM/canvas/charts/frame cache/drafts/controllers/pollers/URLs and broadcasts an event only. Unconfirmed logout retains the view. Explicit trusted operator events alone invoke throttled activity. Pagehide conceals/clears protected surfaces; BFCache pages reload; focus revalidates identity/session before display. Generic 403 no longer invents ownership loss.

Actual incremental evidence: 14 new Node tests passed (exit 0), six corrected real-HTTP browser scenarios passed (exit 0), plus two initial real-HTTP shell/render checks passed. The initial 27-browser development run had 21 passes and six fixture/assertion failures; all six corrections passed a focused rerun. An overlapping standalone run failed artifact cleanup due to shared Playwright output; authenticated results now have a separate output directory and subsequent browser runs are serialized. No failed run is counted as acceptance. Final complete runs remain pending.

Remaining Stage D: complete 27 authenticated browser tests on final source; 140 standalone browser +44 retained Node +13 Python +84 M2 +103 M3 and 11 new serving tests; real Keycloak live scripts and M4 screenshots; static/smoke/integrity/secret checks; planning updates and final checkpoint. No M5 or push.

### D1 — authenticated browser foundation

Final corrected run: **27/27 passed**, one worker, exit 0, 1.3 minutes. `playwright.auth.config.cjs` uses a disposable real HTTP gateway, fake IdP and signature/ownership-aware fixture. No browser interception or product hooks. Test controls are stdin-only; test ports 8770/8771 are loopback only via a separate test overlay. Generated test DB is guarded as `cine_auth_m2_test`; never run concurrently with the API test suite. Synthetic fault deadlines are fixture-local. Retained baseline acceptance is still pending.
