# M2 acceptance evidence - 2026-12-15

M2 is complete for local synthetic development and owner review. M3 has not started. This is not production security, clinical authorization or deployment approval. Implementation checkpoint: `24d015d`. M1 remediation: `d4f239c`, `fa119ac`. Nothing was pushed.

## Independent M1 audit

[AUTH_M1_AUDIT.md](AUTH_M1_AUDIT.md) records actual Git/live configuration inspection, severity and verification. Corrected inherited Windows secret-file access (high locally) and PUBLIC-inherited runtime TEMP permission (medium), without resetting volumes or rotating credentials. A repeat-run Set-Acl privilege issue was caught and corrected using a DACL-only .NET operation; two consecutive runs passed. Access is restricted to current user, SYSTEM and Administrators. Past exposure cannot be ruled out; rotate before shared/non-synthetic use.

Pinned images, confidential client, S256, exact redirects, synthetic users/roles, DB isolation, networks, private health and persistence match the M1 configuration. Re-executed real-browser M1 probe: **18 PASS, exit 0**. Conditional TOTP is configured but no user is enrolled; MFA is not proven. No remaining M1 blocker prevents isolated M2 development.

## Delivered files and architecture

- Separate `apps/auth_gateway/`: `app.py`, `config.py`, `oidc.py`, `security.py`, `store.py`, `migrate.py`, `ops.py`, entry point, SQL migration, runtime/test locks, Dockerfile and README. Small protocol/config/store boundaries preserve the existing vanilla JS/Canvas/Plotly application.
- Routes: `/auth/login`, `/auth/callback`, POST `/auth/activity`, POST `/auth/logout`, authenticated `/bootstrap`, exact GET `/api/v1/me`. Root is a minimal synthetic verification page. Other clinical paths authenticate then return 404: there is no clinical proxy or frontend integration.
- `migrations/001_sessions.sql`: login transactions and sessions, expiry indexes and approved-role constraints. The migration ledger uses normalized-text SHA-256 checksums and a transaction/advisory lock. Separate owner applies DDL; runtime cannot create regular/temporary tables or modify the ledger. Live checksum matches the runner's normalized-text algorithm.
- `infra/auth/compose.gateway.yaml`: M1 overlay, UID 10001, read-only root, dropped capabilities, no-new-privileges, 512 MiB/1 CPU. Only 127.0.0.1:8443 is published. Separate ops listener binds container loopback 9001; public `/ops/health` is absent. Test/migration services use explicit profiles. PostgreSQL remains unpublished.
- Setup: `init-gateway-secrets.py`, placeholder env example, explicit `postgres/test-database.sql`. No implicit overwrite, rotation or reset. `.venv-auth/` and generated secrets are ignored; `.dockerignore` excludes unrelated files/secrets. Runtime image excludes tests and pytest.
- `tests/conftest.py` and `test_gateway.py`: real TCP/TLS gateway and fake OIDC servers plus dedicated PostgreSQL `cine_auth_m2_test`; no ASGI transport, mocked token validation or interception. Test DB name is checked before TRUNCATE. It shares synthetic M1 runtime/migrator roles, not a production isolation boundary.
- `verify-gateway.mjs`: actual Chromium gateway/Keycloak flow, real container/process restart and live log scanning. No traces/HAR or raw callback diagnostic URLs.

Component rationale and configuration are in the [gateway README](../apps/auth_gateway/README.md).

## Security and session behavior

Login transactions expire after 600 seconds. State/browser binding are hashed; nonce, verifier and return target are Fernet-encrypted. Correct state/binding atomically consume the transaction before exchange. Wrong browser cannot burn a valid transaction; expired, duplicate, concurrent and replayed callbacks cannot create duplicate sessions. Failed/uncertain exchanges require a new login, with no automatic mutation replay.

Authlib handles Code + PKCE S256 and client authentication over HTTPX. Established joserfc signature checks and Authlib CodeIDToken/JWTClaims enforce RS256, exact issuer, audience/authorized party, subject, expiry, issued-at, not-before, nonce and optional at_hash. Unsecured/HS256/unknown-key/altered signatures are rejected. Discovery endpoint origins are restricted to the configured issuer; redirects are disabled. Development-only internal transport mapping never changes issuer validation.

Roles come from an explicitly configured validated access JWT (M1 default `realm_access.roles`) or signed ID token. Only explicit operator/admin roles survive; unknown/no roles grant nothing. Stable user IDs hash issuer-qualified subject, not email/display name. No case ownership or extra admin powers are inferred.

Sessions use random 256-bit opaque IDs; only SHA-256 ID hashes reach PostgreSQL. Old supplied session revocation and new session creation are atomic. Fixed cookie: `session; Secure; HttpOnly; Path=/; SameSite=Lax`, no Domain. No OIDC tokens reach browser storage. ID tokens needed for logout, CSRF recovery and transaction payloads use established Fernet encryption with an ignored deployment key. Access tokens are not persisted.

Idle default: 900 seconds; absolute: 28800, configurable downward. OIDC max_age requires auth_time; absolute expiry also caps old SSO authentication age. GET /me, bootstrap, polling and unknown routes do not extend activity. Only CSRF-protected deliberate POST /auth/activity does, capped by absolute expiry. The existing frontend does not call it; M4 must never add it to polling/playback timers.

Mutations require exact Origin, same-origin Sec-Fetch-Site when present, JSON content type and constant-time session-bound CSRF hash comparison. GET logout is 405. Local revocation commits before best-effort provider logout: IdP failure cannot undo local logout or cookie clearing. DB failure yields 503 and is never reported as committed revocation. Concurrent sessions remain independent.

DB and required IdP failures yield JSON 503 `SYSTEM.WORKSTATION_UNAVAILABLE`; expired/revoked sessions yield JSON 401 `AUTH.SESSION_EXPIRED`, with no API redirect. CSRF/callback errors are outside the clinical API and use generic HTTP errors with no invented code. CI-35 remains open for future clinical mutations. OIDC operations have a 12-second overall network budget and four-second individual HTTP limits; DB connection/statement/lock limits are three seconds. Complete clinical proxy/request timing remains unimplemented and unverified.

Audit events contain time, event, server request ID, status, allowlisted method and registered route template. No raw paths, queries, bodies, cookies or provider error details. Uvicorn access and HTTP/OAuth client logging are disabled. Auth pytest assertion rewriting is disabled to prevent callback-secret introspection on failures.

New login starts purge expired transactions and sessions whose absolute expiry is over 24 hours old. Logical expiry/revocation is enforced independently of cleanup. No scheduled production retention worker is claimed.

## Actual execution evidence

| Execution | Actual result / process exit |
|---|---|
| M1 real IdP `verify-oidc.mjs` | 18 PASS / **0** |
| New default gateway test container | **84 passed**, one deprecation warning, 59.51 s / **0** |
| Final image packaging smoke | 1 passed, 83 deselected / **0** |
| Windows Python 3.14.2 production guards | 4 passed / **0** (earlier suite revision; those four tests are unchanged) |
| Final runtime `verify-gateway.mjs --restart` | **10 PASS** / **0** |
| Existing `npm run test:browser -- --workers=1` | **140 passed**, one worker, 9.2 min / **0** |
| Existing Node `node --test apps/cathlab_demo/tests/*.test.mjs` | **44 passed** / **0** |
| Existing Python unittest discovery `test_cine_*.py` | **13 passed** / **0** |
| Package validate_static() and smoke() on temporary port 8767 | 0 errors, PASS / **0**, no validator report written |
| Host isolated and running container pip check | no broken requirements / **0** |
| pip-audit 2.10.1 runtime and test lock files | no known vulnerabilities reported, both / **0** |
| Compose, runtime privileges, private health, normalized migration checksum | PASS / **0** |
| Re-runnable test DB setup / generator overwrite refusal with content hashes | PASS / **0**, existing secrets unchanged |

Existing baseline remains **197/197**. No clinical application source changed afterward. The 84 additional tests cover login/PKCE/hash/cookie/schema; invalid signatures/issuer/audience/nonce/expiry/iat/nbf/azp/at_hash/auth_time and algorithm/key attacks; role denial/filtering; unsafe and valid return paths; invalid/expired/bound/replayed/concurrent transactions; fixation; independent sessions; cross-session CSRF and origin/content failures; POST-only logout; provider-stopped/503 logout; polling idle expiry and explicit activity/absolute cap; session/CSRF and pending-login restarts; metadata/JWKS/token/timeout outages; DB connection refusal; log leakage; runtime least privilege; production config guards; absent public ops/clinical proxy; ID-token role configuration; cleanup and rejected-grant consumption.

The live browser proves real callback, session issuance, exact /me, Secure/HttpOnly isolation using Chromium's loopback HTTP exception, real process restart, missing-CSRF denial, POST logout, revoked-cookie rejection, empty local/session storage, provider SSO termination and live log redaction. It uses a real form sign-in, no password grant or interception.

Intermediate checks caught and corrected test-server restart cleanup, CSP blocking same-origin fetch, Uvicorn resetting logger suppression, Authlib's integration-specific OAuthError type and Compose tmpfs quoting. Final results follow these corrections. A diagnostic initially compared raw CRLF migration bytes; the defined normalized-text checksum subsequently matched without modifying a migration.

## Dependency compatibility

Actual Windows Python **3.14.2** isolated installation/imports and production guards passed. Full HTTP/PostgreSQL tests run on actual Linux **3.14.2**, digest-pinned Python image `sha256:1a3c6dbfd2173971abba880c3cc2ec4643690901f6ad6742d0827bae6cefc925`. Core pins: FastAPI 0.168.1, Uvicorn 0.57.0, Authlib 1.9.11, HTTPX 0.29.0, joserfc 1.8.0, psycopg/binary 3.3.10, cryptography 51.0.1; pytest 9.2.0 is test-only. Existing application dependencies were not upgraded.

Authlib warns that its legacy httpx compatibility fallback will eventually be removed in favor of httpx2. This tested HTTPX integration works; future upgrades require retesting. pip-audit reported no known issues on this execution, not absence of all vulnerabilities or an OS/image audit. Locks pin versions, not wheel hashes; supply-chain/container hardening remains M6. Library references consulted: [Authlib](https://docs.authlib.org/en/stable/oauth2/client/http/index.html), [Psycopg support](https://www.psycopg.org/). Runtime execution, not the old pip dry-run, establishes local compatibility.

## Resources and frozen integrity

Before installs: C ~4.84 GiB, D ~257.6 GiB; Docker 12 CPUs/~7.9 GB; current Docker CustomWslDistroDir is D:/DockerDesktopWSL. During tests: gateway ~61.6 MiB/512 MiB, Keycloak ~536.7 MiB/1.5 GiB, PostgreSQL ~75.9 MiB/1 GiB, test container ~217.6 MiB/512 MiB. After regression C had 3,343,687,680 bytes and D 275,926,257,664 bytes free. Auth venv, audit caches and images are on D. Test containers use --rm; only the three healthy services remain. These are snapshots, not load acceptance.

- ZIP SHA-256: `68C2C43DDA1644FDE55E4AA8FB9EF6D47B15AEF4025EA44EBB3FBAFEECF43387`.
- PDF SHA-256: `ED6A87D0A4353FEBA6ED5FD3E1602CB28ADB76AFCBF312A057CCA4932C2B4981`.
- `git diff c640431 -- apps/cathlab_demo` empty: frozen contract/package/fixtures, improved mock, existing UI and geometric prototype unchanged.
- Complete tracked/nonignored source scan: 391 files, zero generated-secret matches; no tracked secrets. Final diff review includes only intended M1 remediation, M2 gateway/infra and documentation; git diff --check passed.

## Startup, verification and shutdown - PowerShell 7

From `D:/Projects/cine_1` with Docker Desktop running. Preserve existing M1 secrets/volume. Never use down -v or Force rotation for ordinary startup.

```powershell
$docker = "$env:LOCALAPPDATA\Programs\DockerDesktop\resources\bin\docker.exe"
$compose = @('-f','infra/auth/compose.yaml','-f','infra/auth/compose.gateway.yaml')
# Only for fresh M2 setup, after M1 secrets exist; refuses overwrite:
# .venv/Scripts/python.exe infra/auth/scripts/init-gateway-secrets.py
& $docker compose @compose config --quiet
& $docker compose @compose up -d postgres keycloak
& $docker compose @compose build gateway gateway-test
Get-Content infra/auth/postgres/test-database.sql | & $docker exec -i cine-auth-postgres psql -U postgres -d postgres -v ON_ERROR_STOP=1
& $docker compose @compose run --rm --no-deps migrate
& $docker compose @compose up -d --no-deps gateway
& $docker compose @compose ps
# Private readiness, not exposed through the published gateway:
& $docker exec cine-auth-gateway python -c "import urllib.request; print(urllib.request.urlopen('http://127.0.0.1:9001/ops/health').status)"
& $docker compose @compose run --rm --no-deps gateway-test
node infra/auth/scripts/verify-gateway.mjs --restart
# Stop M2 only, retaining M1 and persistent state:
& $docker compose @compose stop gateway
# Or stop whole stack, preserving named volumes:
& $docker compose @compose down
```

Check $LASTEXITCODE after each command; stop on failure. For fresh M1 infrastructure, first follow infra/auth/README.md. Never regenerate existing M2 files: the sealing key is needed across restarts. On other hosts use docker in PATH with the same overlay; do not publish PostgreSQL to bypass networking.

## Manual review

Open [gateway](http://127.0.0.1:8443/), choose Sign in and use local ignored synthetic operator.one credentials. Inspect `/api/v1/me`: exactly user_id/display_name/roles. Check opaque Secure/HttpOnly session cookie, path, SameSite, no Domain and empty local/session storage. Restart the gateway and reload /me. The supplied live probe safely covers CSRF/logout/replay/SSO. To manually log out from the gateway-origin browser console, this expression returns only status:

```javascript
await (async () => {
  const {csrf_token} = await (await fetch('/bootstrap')).json();
  return (await fetch('/auth/logout', {method:'POST',
    headers:{'Content-Type':'application/json','X-CSRF-Token':csrf_token},body:'{}'})).status;
})();
```

/me then returns 401. Clinical /api/v1/health is not proxied in M2. The unchanged synthetic workspace runs separately on 8766 when explicitly started and is not secured by this gateway yet. Use the isolated suite for deterministic expiry/outages instead of interrupting shared services.

## Limits and M3 readiness

Core is ready for the next milestone after approval; M3 has not started. CI-31/backend assertion and clinical case ownership, CI-32 periodic revalidation/back-channel logout, full proxy/byte fidelity/direct-access denial, frontend recovery and production IdP/TLS/HA/backup/rotation/audit/operational ownership remain unresolved. Existing local sessions do not contact the IdP on each /me; provider outage does not invalidate them before future revalidation exists. Local expiry/revocation/logout are authoritative now.

Only the tested RS256 issuer-origin endpoint profile is supported. Other algorithms, endpoint origins and institutional logout/auth requirements need review/tests. Chromium loopback HTTP is local evidence, not HTTPS or cross-browser acceptance. No live MFA/acr/amr enforcement, rate/size limits, load/multi-instance stress, cleanup scheduler, key-rotation recovery or OS/container audit is claimed. Test DB shares synthetic M1 roles. A newer login start conservatively supersedes an older pending login in the same browser binding cookie; independent sessions use separate contexts. No gap is compensated with private mock data or invented clinical behavior.
