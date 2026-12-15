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
