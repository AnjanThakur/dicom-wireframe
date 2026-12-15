# M2 authentication gateway

Separate synthetic-only FastAPI BFF. Clinical proxy, clinical authorization, full frontend integration and periodic IdP revalidation are deferred. The existing clinical workspace and mock are unchanged.

Run with the M1 base Compose file plus `infra/auth/compose.gateway.yaml`; complete startup, test and shutdown instructions are in [AUTH_M2_ACCEPTANCE.md](../../docs/AUTH_M2_ACCEPTANCE.md).

## Boundaries

- `config.py`: immutable configuration; production HTTPS/verified PostgreSQL TLS guards. Explicit development mode only allows public/issuer loopback origins. Optional internal transport origin is development-only; issuer validation always uses the public issuer.
- `oidc.py`: Authlib Authorization Code + S256 and HTTPX; joserfc signature validation and Authlib CodeIDToken/JWTClaims claim validation. RS256 only, issuer-origin endpoint restriction, no redirects or automatic retries. Configurable signed token/claim source for approved roles; default validated access JWT `realm_access.roles`. Providers with opaque access tokens can put roles in the signed ID token (`OIDC_ROLE_TOKEN=id_token`).
- `security.py`: random 256-bit identifiers, SHA-256 hashes and repeatedly decoded/normalized return-target validation.
- `store.py`: parameterized PostgreSQL transactions only; single-use login DELETE RETURNING, atomic session rotation/revocation, no memory fallback. Connections use 3-second connection/statement/lock limits. A simple connection-per-operation boundary avoids introducing a pool before load evidence; pooling/load/backpressure are future hardening.
- `migrate.py` + `migrations/001_sessions.sql`: separate owner credentials, transaction/advisory lock, normalized-text SHA-256 ledger checks. Runtime cannot change the ledger or create regular/temporary tables.
- `app.py`: secure cookie, callback/session ownership, CSRF, `/api/v1/me`, `/bootstrap`, `/auth/activity`, POST logout. OIDC exchange has a 12-second overall network budget and 4-second individual HTTP timeouts. These are auth budgets, not evidence for the future clinical proxy budget.
- `ops.py`: separate loopback-only container listener on 9001; `/ops/health` is absent from the published gateway listener.

## Session policy

`session` is a 256-bit opaque value; only its SHA-256 digest is stored. Login rotates the ID and revokes an old supplied session in the same database transaction. Idle defaults to 900 seconds, absolute to 28800; both can be shortened with environment settings. OIDC `max_age` requests `auth_time`; the absolute limit is also capped by provider authentication time, so old SSO cannot reset it. `/me`, bootstrap and unknown clinical routes never update activity. Only CSRF-protected deliberate `POST /auth/activity` does; the existing frontend does not call it yet. M4 must never call it from polling/playback timers.

CSRF is random and session-bound, stored hashed plus encrypted for bootstrap recovery across process restarts. ID tokens and login nonce/verifier payloads use established Fernet authenticated encryption with an ignored deployment key. Access tokens are not persisted. Never rotate/delete this key implicitly; losing it requires invalidating affected sessions/transactions and a deliberate recovery procedure.

Local revocation commits before best-effort provider logout. An IdP failure cannot undo local logout. An unavailable database yields 503 and cannot be represented as a successfully committed revocation. Advanced provider revocation, role-change detection and back-channel logout are not implemented in M2.

Expired/revoked sessions are rejected on lookup. New login starts purge expired transactions and sessions whose absolute expiry is over 24 hours old. There is no scheduled retention worker or production retention claim.

## Tests and dependencies

Runtime and test lock files are separate, fully version-pinned, with no changes to existing application dependencies. The runtime image excludes tests and pytest, uses UID 10001, read-only root, dropped capabilities and bounded resources. Test-only TLS keys live in container tmpfs. The fake IdP and gateway use genuine TCP/TLS, with a dedicated `cine_auth_m2_test` database and an explicit name guard before any TRUNCATE. This local test database shares M1 synthetic runtime/migrator roles; it is not a separate production security tenant.

Use the test container's default command (`--assert=plain --tb=short`) so pytest failure introspection cannot print callback secrets. Do not enable Playwright traces, HAR files, raw URL diagnostics, access logs or HTTP client debug logging for auth probes.
