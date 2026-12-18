# Authentication gateway: M4 workstation integration

Separate FastAPI BFF. M2 supplies authentication/session core. M3 adds clinical API routing only through an explicitly synthetic trust profile and a separate authorization-aware fixture. M4 serves the actual allowlisted workstation with session/bootstrap/CSRF/activity/logout and protected-state cleanup. Real-backend clinical authorization and advanced IdP revalidation remain deferred. The bundled mock and frozen contract remain unchanged. The authenticated synthetic product profile is explicitly read-only.

M2-only runs with the M1 base and `compose.gateway.yaml` (clinical forwarding disabled). Add `infra/auth/compose.m3.yaml` for isolated synthetic routing. Startup/testing/shutdown: [M3 runbook](../../docs/AUTH_M3_ACCEPTANCE.md); historical core evidence: [M2 acceptance](../../docs/AUTH_M2_ACCEPTANCE.md).

## Boundaries

- `config.py`: immutable configuration; production HTTPS/verified PostgreSQL TLS guards. Explicit development mode only allows public/issuer loopback origins. Optional internal transport origin is development-only; issuer validation always uses the public issuer.
- `oidc.py`: Authlib Authorization Code + S256 and HTTPX; joserfc signature validation and Authlib CodeIDToken/JWTClaims claim validation. RS256 only, issuer-origin endpoint restriction, no redirects or automatic retries. Configurable signed token/claim source for approved roles; default validated access JWT `realm_access.roles`. Providers with opaque access tokens can put roles in the signed ID token (`OIDC_ROLE_TOKEN=id_token`).
- `security.py`: random 256-bit identifiers, SHA-256 hashes and repeatedly decoded/normalized return-target validation.
- `store.py`: parameterized PostgreSQL transactions only; single-use login DELETE RETURNING, atomic session rotation/revocation, no memory fallback. Connections use 3-second connection/statement/lock limits. A simple connection-per-operation boundary avoids introducing a pool before load evidence; pooling/load/backpressure are future hardening.
- `migrate.py` + `migrations/001_sessions.sql`: separate owner credentials, transaction/advisory lock, normalized-text SHA-256 ledger checks. Runtime cannot change the ledger or create regular/temporary tables.
- `app.py`: secure cookie, callback/session ownership, CSRF, `/api/v1/me`, `/bootstrap`, `/auth/activity`, POST logout. OIDC exchange has a 12-second overall network budget and 4-second individual HTTP timeouts. M3 forwarding has its own ASGI deadline described below.
- `ops.py`: separate loopback-only container listener on 9001; `/ops/health` is absent from the published gateway listener.

## Session policy

`session` is a 256-bit opaque value; only its SHA-256 digest is stored. Login rotates the ID and revokes an old supplied session in the same database transaction. Idle defaults to 900 seconds, absolute to 28800; both can be shortened with environment settings. OIDC `max_age` requests `auth_time`; the absolute limit is also capped by provider authentication time, so old SSO cannot reset it. `/me`, bootstrap and unknown clinical routes never update activity. Only CSRF-protected deliberate `POST /auth/activity` does; the existing frontend does not call it yet. M4 must never call it from polling/playback timers.

CSRF is random and session-bound, stored hashed plus encrypted for bootstrap recovery across process restarts. ID tokens and login nonce/verifier payloads use established Fernet authenticated encryption with an ignored deployment key. Access tokens are not persisted. Never rotate/delete this key implicitly; losing it requires invalidating affected sessions/transactions and a deliberate recovery procedure.

Local revocation commits before best-effort provider logout. An IdP failure cannot undo local logout. An unavailable database yields 503 and cannot be represented as a successfully committed revocation. Advanced provider revocation, role-change detection and back-channel logout are not implemented in M2.

Expired/revoked sessions are rejected on lookup. New login starts purge expired transactions and sessions whose absolute expiry is over 24 hours old. There is no scheduled retention worker or production retention claim.

## Tests and dependencies

Runtime and test lock files are separate, fully version-pinned, with no changes to existing application dependencies. The runtime image excludes tests and pytest, uses UID 10001, read-only root, dropped capabilities and bounded resources. Test-only TLS keys live in container tmpfs. The fake IdP and gateway use genuine TCP/TLS, with a dedicated `cine_auth_m2_test` database and an explicit name guard before any TRUNCATE. This local test database shares M1 synthetic runtime/migrator roles; it is not a separate production security tenant.

Use the test container's default command (`--assert=plain --tb=short`) so pytest failure introspection cannot print callback secrets. Do not enable Playwright traces, HAR files, raw URL diagnostics, access logs or HTTP client debug logging for auth probes.


## M3 routing and trust boundary

`route_policy.py` explicitly enumerates frozen v1 paths/methods/query names. GET /api/v1/me remains gateway-owned. Unknown/admin/mock/auth/ops paths and unsupported methods cannot reach the upstream. Paths accept canonical ASCII unreserved segments only, with no encoded/dot/backslash/duplicate-slash aliases; production backend identifiers and operational limits need agreement (CI-41).

`proxy.py` is a pure ASGI boundary outside the M2 JSON middleware. It owns admission, session checks, CSRF, bounded request spooling, HTTP client/response lifetime and byte delivery in one deadline. Every clinical route, including health/reason registry, needs a session. Re-check after receiving the body catches expiry/revocation while an upload is pending. No clinical request renews inactivity; explicit POST /auth/activity remains separate. Multipart retains exact bytes/boundary, and requires the same token/Origin/Sec-Fetch checks; only content-type policy is specialized.

`assertions.py` uses established joserfc RS256 signing with a dedicated key unrelated to OIDC or session encryption. The synthetic private profile binds issuer, stable session user ID, approved roles, audience, iat/nbf/exp (30 seconds), random jti, auth_time, method, raw path/query, full raw-body SHA-256 and forwarded application-header SHA-256. Browser identity, Authorization, forwarding headers, cookies and hop-by-hop headers are not trusted/relayed. Assertions never reach the browser. This profile is not approved for any real clinical backend.

The separate `tests/synthetic_upstream.py` verifies signatures/claims/binding and stores single-use replay IDs and owner-specific cases in SQLite on its own D-drive mount. Owner checks cover nested series/frames/jobs/artifacts; admin gains no cross-owner privilege. Main fixture startup requires explicitly initialized state; missing/empty replay storage fails closed. Replay rejection survives process restart. Static supplied artifacts exercise transport only; no medical calculations, clinical workflow engine or shared-mock authorization claim is implemented. The runtime gateway image excludes the fixture/test suite. Fixture service receives only the public key, has no PostgreSQL/client credentials and lives only on the private clinical network.

The gateway requires an upstream verified-profile acknowledgement before releasing a response. This compatibility guard blocks accidental routing to the unchanged assertion-unaware mock. It is not cryptographic peer authentication; local upstream HTTP remains explicitly synthetic and production rejects the profile. A separate public synthetic-environment response label makes this scope explicit.

All clinical request classes currently have a 12-second total budget from ASGI entry (landing: 5 seconds). Processing/delivery reserves up to 0.5 seconds inside that total for a safe error response. The timer includes DB checks, body receipt/spooling/hash/signature, connection, transmission, processing and response delivery. HTTP inactivity limits are separate (connect 2/read 4/write 4 seconds). The existing frontend uses 15 seconds even for upload/report; the old 50-second proposal is not enabled. M4 must coordinate any future longer client/server budgets.

Defaults: 8 active clinical requests, 2 uploads, 64 server connections; 32 KiB application request/response headers; 4096-byte path and query; 1 MiB JSON; 500,000,000 bytes plus 1 MiB multipart overhead; 128 MiB raw response. Request memory spooling threshold is 64 KiB with overflow only in the configured D-backed spool directory. Backend retains DICOM/file validation. These guards are operational limits, not new clinical schema constraints or 500 MB throughput proof.

Responses use aiter_raw without decompression or JSON rewriting. Content/conditional headers and exact encoded lengths survive; upstream cookies and hop-by-hop/internal headers do not. Redirects are rejected without leaking Location or following them. First downstream headers wait for first raw bytes/EOF, allowing an early failure to return JSON 503. After headers, interrupted/over-limit/deadline streams abort the connection rather than append a fake artifact/error body. Client disconnect cancels upstream I/O and releases capacity/spool/client/response resources. Audit transport outcome records aborted streams even when their already-sent HTTP status was 200.

No clinical mutation is retried. A forwarded mutation with no authoritative response has unknown outcome and needs reconciliation. API 401/503 use existing codes. Generic gateway policy/CSRF rejections use bare HTTP responses because CI-35 has no approved generic clinical error code; upstream clinical error envelopes remain byte-exact. This mapping remains an explicit M4/contract gate.

Run the full auth/proxy suite in one process at a time: it uses the dedicated M2 test database. Test TLS trusts a generated test CA instead of disabling verification. M3 browser/private-network probes are verification tools, not frontend integration. The production profile, TLS/service identity, real backend protocol/ownership, advanced revalidation, load/HA/rotation and clinical deployment remain unapproved/unverified.

## M4 frontend

See [M4 acceptance and complete startup/testing instructions](../../docs/AUTH_M4_ACCEPTANCE.md). `workstation.py` uses the shared clinical asset allowlist, with an empty public shell and strict same-origin CSP; `auth-session.mjs` owns memory-only auth state. `/demo-config` supplies public mode/capability information only; `/me` and `/bootstrap` supply validated identity and session CSRF before clinical requests. Unsupported synthetic clinical submissions and acquisition-unverified physiology/reports are disabled. The isolated browser fixture has stdin-only controls and is not part of the runtime image. New authenticated tests use `playwright.auth.config.cjs`, one worker, ports 8770/8771; do not run alongside the DB-using API suite.
