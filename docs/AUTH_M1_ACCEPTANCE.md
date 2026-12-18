# M1 local authentication infrastructure acceptance

Status: **accepted for local, synthetic-only development — 2026-12-15.**

M1 establishes a local PostgreSQL and Keycloak foundation for the authentication
work described in [AUTH_ARCHITECTURE.md](AUTH_ARCHITECTURE.md). It does **not**
implement the gateway, OIDC callback/session handling, the opaque `session`
cookie, CSRF, frontend authentication, the clinical proxy, gateway-to-backend
identity assertion, clinical case authorization, production TLS or a production
deployment. Those remain M2–M7.

Repository: branch `dicom-2`, based on M0 checkpoint
`7f795b1c01b05bb89f5c4e76b7642bb865e50c4f`. M1 is a local checkpoint; nothing
was pushed. The implemented scope is infrastructure only, as authorized; the
earlier plan's gateway skeleton and gateway-owned session proof moved to M2.

## 1. Implemented scope

| Item | Result |
|---|---|
| Docker Compose stack | `infra/auth/compose.yaml`, two services, two private networks, one named PostgreSQL volume. |
| Keycloak | `quay.io/keycloak/keycloak:26.8.2` at digest `sha256:8671e6d0c04be1cbad611282a4f01180c548af08a2b028686b00245e90c24406`. |
| PostgreSQL | `postgres:18.7` at digest `sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328`. |
| Realm/client/users | Reproducible `cathlab` realm, confidential `cathlab-gateway` client, `operator`/`admin` roles and three synthetic users. |
| Database isolation | `keycloak`, `cine_auth` and `cine_clinical` databases with separate owner/login roles; empty `gateway` schema with DML-only runtime access. |
| Secret handling | Generation scripts write ignored local files; placeholder-only examples are tracked; no secret values are committed or printed. |
| Acceptance probe | `infra/auth/scripts/verify-oidc.mjs` performs a real-browser IdP flow and the negative checks listed below. |

Not included: gateway login/callback, session tables, cookie/CSRF, 15-minute
idle/8-hour absolute enforcement, multiple-session revocation, revalidation or
back-channel logout, `/me`, authenticated bootstrap, proxy/byte-fidelity,
direct-backend denial, production TLS/HA/audit/operations.

## 2. Environment and images

| Check | Observed |
|---|---|
| Docker server | `29.10.1`, API `1.57`, Docker Desktop, Linux containers, `overlayfs`. |
| Docker Compose | `v5.8.1`. |
| Docker resources | 12 CPUs; 7,940,620,288 bytes (~7.9 GB) memory. |
| Disk | D: ~257.6 GB free; C: ~4.9 GB free. Docker data is on D:. |
| Target ports before start | `8080`, `8443`, `5432`, `8765`, `8766`, `9000` free. |
| Keycloak image | 750,148,632 bytes; resolved digest matches the pinned digest. |
| PostgreSQL image | 669,597,069 bytes; resolved digest matches the pinned digest. |

The Keycloak and PostgreSQL tags are pinned by both version and digest. No
floating `latest` tag is used.

## 3. Topology and exposure

```text
host loopback 127.0.0.1:8080
        |
        v
  cine-auth-keycloak  (auth_edge + auth_backend)
        |  private JDBC, SCRAM-SHA-256
        v
  cine-auth-postgres  (auth_backend only, internal network, no host port)
```

| Service | Networks | Published port | Management exposure |
|---|---|---|---|
| Keycloak | `auth_edge`, `auth_backend` | `127.0.0.1:8080 -> 8080/tcp` only | `9000` is not published; readiness read from inside the container. |
| PostgreSQL | `auth_backend` only | none | `5432` is not published. |

`docker port` reported only `8080/tcp -> 127.0.0.1:8080`; `docker port
cine-auth-postgres` was empty. Host listeners showed `8080` on `127.0.0.1`;
`8443`, `5432`, `8765`, `8766` and `9000` were free. The `auth_edge` network
contained only Keycloak; `auth_backend` contained Keycloak and PostgreSQL.
Both containers use `no-new-privileges:true`. Keycloak runs as uid `1000`
(image default); the PostgreSQL server processes run as the `postgres` user.

This is development HTTP. Keycloak has `sslRequired=none`; loopback binding is
not authentication and is not a production TLS boundary.

## 4. Startup and readiness

| Command | Result |
|---|---|
| `docker compose -f infra/auth/compose.yaml config --quiet` | exit `0`; resolved configuration was not printed because it contains secret values. |
| `docker compose -f infra/auth/compose.yaml up -d` | exit `0`; PostgreSQL healthy before Keycloak start. |
| `docker compose -f infra/auth/compose.yaml ps` | Keycloak and PostgreSQL `Up (healthy)`. |
| Keycloak health log | five consecutive healthcheck exits `0`; `FailingStreak: 0`. |
| PostgreSQL health log | `accepting connections`. |

Startup finding: the first PostgreSQL 18 start rejected the legacy
`/var/lib/postgresql/data` mount because PostgreSQL 18 expects the volume at
`/var/lib/postgresql` and keeps version-specific data below it. The failed
volume was empty; the mount was corrected in `compose.yaml`, the stack was
recreated, and PostgreSQL then became healthy. No data was lost.

Readiness was read from the private management port, not `8080`:

```powershell
docker exec cine-auth-keycloak bash -c "exec 3<>/dev/tcp/127.0.0.1/9000; printf 'GET /health/ready HTTP/1.0\r\n\r\n' >&3; cat <&3"
```

Observed: `HTTP/1.0 200 OK`, JSON `{"status":"UP", ...}` with `Graceful
Shutdown` and `Keycloak Initialized` both `UP`. The Compose healthcheck uses
the same private `9000` path.

OIDC discovery at
`http://127.0.0.1:8080/realms/cathlab/.well-known/openid-configuration`
returned:

- issuer: `http://127.0.0.1:8080/realms/cathlab` (exact);
- authorization, token, JWKS, introspection, userinfo and end-session
  endpoints under that issuer;
- `code_challenge_methods_supported` includes `S256`;
- the gateway client audience is `cathlab-gateway`.

## 5. Realm, roles, users and client

| Setting | Observed |
|---|---|
| Realm | `cathlab`, enabled. |
| Registration | disabled (`registrationAllowed: false`); no registration control on the sign-in page. |
| Brute force | enabled; `failureFactor: 5`, `minimumQuickLoginWaitSeconds: 60`, `maxFailureWaitSeconds: 900`. |
| Password policy | `length(14) and notUsername and passwordHistory(5)`. |
| TOTP | `totp`, 6 digits, 30-second period; conditional 2FA flow `Browser - Conditional 2FA` is `CONDITIONAL`, OTP form is an `ALTERNATIVE` execution. |
| Token/session values | access token 300 s; SSO idle 1800 s; SSO maximum 28,800 s; refresh-token revocation enabled. |
| Roles | `operator` and `admin` realm roles. |
| Users | `operator.one` → `operator`; `operator.two` → `operator`; `admin.demo` → `admin`. All enabled and email-verified synthetic accounts. |
| Gateway client | confidential (`publicClient: false`, secret present). |
| Flows | standard Authorization Code enabled; implicit, direct password and service-account flows disabled. |
| Redirect URI | exactly `http://127.0.0.1:8443/auth/callback`. |
| Post-logout URI | exactly `http://127.0.0.1:8443/`. |
| PKCE | `pkce.code.challenge.method: S256`. |
| Audience mapper | `cathlab-gateway-audience` adds `cathlab-gateway` to access/introspection tokens. |
| Bootstrap admin | `kc-bootstrap-admin` is local-IdP administration only; it has no CathLab realm role. |

TOTP is **configurable but not enforced** for any synthetic user in M1. No
user was enrolled and no MFA sign-in was exercised. This is a configuration
check, not an `acr`/`amr` policy proof.

## 6. Live OIDC/session probe

`node infra/auth/scripts/verify-oidc.mjs` exited `0` and reported:

```text
PASS OIDC discovery issuer and endpoints
PASS realm JWKS available
PASS realm, users, roles, client, PKCE and conditional-TOTP configuration
PASS direct password grant is rejected (unauthorized_client)
PASS implicit flow is rejected
PASS unregistered redirect URI is rejected
PASS authorization request without PKCE is rejected
PASS registration is disabled on the sign-in page
PASS authorization code returned with matching state
PASS token signatures, issuer, audience, nonce and operator role
PASS access token introspection and role claims
PASS introspection rejects an invalid client secret
PASS SSO session persists across an independent authorization request
PASS logout returned to the registered post-logout URI
PASS logout invalidated the server-side session
PASS post-logout prompt=none requires a new sign-in
PASS brute-force protection locked operator.two after repeated failures
PASS brute-force reset restored synthetic operator sign-in
OIDC verification passed.
```

The probe uses a real headless Chromium, a temporary loopback callback listener
on `8443`, and the ignored local secret file. It never prints credentials,
authorization codes or tokens. It validates token signatures against the realm
JWKS and checks issuer, audience, nonce and the `operator` role.

This is an **IdP probe**, not a gateway. The probe owns its `state`, `nonce` and
PKCE verifier; it does not prove gateway login-transaction cookies, callback
replay handling, session cookies, CSRF, idle expiry or clinical authorization.

## 7. Database isolation and least privilege

| Database | Owner/migration role | Runtime access |
|---|---|---|
| `keycloak` | `keycloak` | Keycloak only. |
| `cine_auth` | `cine_auth_migrator` | `cine_gateway` has `USAGE` on `gateway` and DML on tables/sequences created by the migrator; no DDL. |
| `cine_clinical` | `cine_clinical_owner` | No gateway credentials or grants. |

All four login roles are `NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION
NOBYPASSRLS`. Password hashes are `SCRAM-SHA-256`.

Live checks:

| Test | Result |
|---|---|
| `cine_gateway` → `cine_auth` | allowed; `current_schema()` = `gateway`; `search_path` = `gateway, pg_catalog`. |
| `cine_gateway` → `keycloak` | denied: no `CONNECT` privilege. |
| `cine_gateway` → `cine_clinical` | denied: no `CONNECT` privilege. |
| `cine_gateway` → `postgres` | denied: no `CONNECT` privilege. |
| `keycloak` → `cine_auth` | denied: no `CONNECT` privilege. |
| `cine_gateway` DDL in `gateway` | denied: `permission denied for schema gateway`. |
| `cine_gateway` DML on a migrator-created table | SELECT/INSERT/UPDATE/DELETE succeeded; the probe table was dropped by the migrator afterward. |

The `gateway` schema is owned by `cine_auth_migrator`; `cine_gateway` has only
`USAGE`. `information_schema` showed **zero** gateway user tables and zero
clinical tables. No session tables exist in M1; session schema belongs to M2.

PostgreSQL reported `password_encryption=scram-sha-256`, `log_statement=none`
and `ssl=off`. The image default `pg_hba.conf` permits `trust` on the local
socket and container loopback; connections from other containers use
SCRAM-SHA-256. The container has no host port, so this local trust is confined
to the isolated development container. TLS is not enabled locally.

## 8. Persistence and resources

Ordinary shutdown and restart used `down` and `up -d` **without** `-v`:

```powershell
docker compose -f infra/auth/compose.yaml down
docker compose -f infra/auth/compose.yaml up -d
```

The named volume `cine-auth-postgres-data` survived. Keycloak logged:

```text
Realm 'cathlab' already exists. Import skipped
```

All three synthetic users and the gateway audience mapper were still present;
the full OIDC probe passed again. This is ordinary persistence, not a
destructive reset.

`docker stats --no-stream` observed:

| Container | CPU | Memory / limit | Memory % |
|---|---:|---|---:|
| `cine-auth-keycloak` | 0.25% | 616.9 MiB / 1.5 GiB | 40.17% |
| `cine-auth-postgres` | 0.19% | 74.83 MiB / 1 GiB | 7.31% |

The PostgreSQL volume held about 88.5 MB at that point. Combined service
limits are 2.5 GiB against ~7.9 GiB Docker memory, leaving headroom for the
browser/test stack. These are observations, not production sizing guarantees.

## 9. Secret handling and log redaction

- `init-secrets.ps1`/`init-secrets.sh` generate 32-byte random values into
  `infra/auth/secrets/postgres.env` and `infra/auth/secrets/keycloak.env`.
  They print only the paths.
- `.gitignore` contains `infra/auth/secrets/`; `git check-ignore -v` confirmed
  both files are ignored.
- Tracked examples and the realm JSON contain placeholders
  (`${CATHLAB_*}`), not real values. No `.env` file is tracked.
- A scan loaded all 11 generated secret names and searched 175 tracked text
  files, 9 untracked non-ignored text files, and the full logs of both
  containers. Result: **0 hits**. The scan printed only counts and secret
  names, never values.
- PostgreSQL `log_statement=none`; role passwords are stored as SCRAM hashes,
  not plaintext.
- The local secret files still exist on this workstation. They are not
  committed and must not be included in screenshots, logs or acceptance
  evidence.

## 10. Regression and frozen-resource integrity

| Check | Result |
|---|---|
| Node tests | **44 passed**, exit `0` (`node --test` across `apps/cathlab_demo/tests/*.test.mjs`). |
| Python tests | **13 passed**, exit `0` (`unittest discover` with `test_cine_*.py`). |
| Browser suite | **140 passed**, exit `0`, default one worker. |
| Original ZIP SHA-256 | `68C2C43DDA1644FDE55E4AA8FB9EF6D47B15AEF4025EA44EBB3FBAFEECF43387`. |
| Original PDF SHA-256 | `ED6A87D0A4353FEBA6ED5FD3E1602CB28ADB76AFCBF312A057CCA4932C2B4981`. |
| Frozen package diff | empty (`git diff --exit-code -- apps/cathlab_demo/cine_package`, exit `0`). |
| Package static validation | `validate_static()` returned **0 errors**; invoked without `main()`, so no report was written into the package. |
| `git diff --check` | exit `0`. |

Existing behavior was preserved: `cine.py` still serves fixture `/demo-config`
with `sign_in_url: null`; live mode still returns the documented
`SYSTEM.WORKSTATION_UNAVAILABLE` 503; fixture/live Python tests pass. The
separate port-8765 geometric prototype was not modified or reused. The browser
suite used loopback port `8766` and the existing synthetic fixtures.

## 11. AUTH requirement disposition

| Requirement | M1 disposition |
|---|---|
| AUTH-01 (OIDC Code + PKCE/state/nonce/issuer/audience) | **Partial.** The M1 IdP probe verified Code + PKCE S256, matching state/nonce, token signature/issuer/audience and exact redirect URI. Gateway transaction cookie, callback replay and negative gateway tests remain M2. |
| AUTH-02 (opaque server-side cookie) | Not implemented; M2. |
| AUTH-03 (15-min idle / 8-h absolute) | Not implemented; M2. Keycloak SSO values are 30 min/8 h and are not gateway enforcement. Polling/playback/auto-refresh must not extend idle timeout. |
| AUTH-04 (multiple sessions, POST logout revocation) | **Partial.** IdP SSO persistence, RP-initiated logout and post-logout token invalidation verified. Gateway sessions, POST-only logout and multi-session revocation remain M2/M6. |
| AUTH-05 (CSRF/origin) | Not implemented; M2/M6. |
| AUTH-06 (`/me`) | Not implemented; M2. |
| AUTH-07 (backend case ownership) | Not implemented; M5. |
| AUTH-08 (gateway-to-backend assertion) | Not implemented; M3/M5. |
| AUTH-09 (direct backend denial) | Not implemented; M5. M1 proves only database isolation and private container networking. |
| AUTH-10 (revalidation/revocation/back-channel) | Not implemented; M3/M5. |
| AUTH-11 (fail-closed 503) | Not implemented; M2/M6. |
| AUTH-12 (no clinical API exemptions) | Not implemented; M3. |
| AUTH-13 (bootstrap) | Fixture `/demo-config` preserved; authenticated gateway bootstrap and gateway-login URL pending M2/M4. |
| AUTH-14 (JSON 401/403, no API redirects) | Not implemented; M3/M4. |
| AUTH-15 (timeout/no auto-replay) | Design only; no gateway. The eventual 12 s vs 15 s budget and no-auto-replay rule remain in `AUTH_ARCHITECTURE.md` §9. |
| AUTH-16 (proxy byte fidelity) | Not implemented; M3/M6. |
| AUTH-17 (log redaction) | No gateway log exists. M1's secret/log scan is supporting evidence only; full logging tests remain M6. |
| AUTH-18 (registration/MFA/dependency audit) | **Partial.** Registration disabled, conditional TOTP configured, brute-force policy verified. No MFA enrollment, `acr`/`amr` policy or dependency audit; M2/M6. |

No AUTH row is fully accepted by M1. The partial rows are infrastructure/IdP
evidence, not gateway or clinical-authorization evidence.

## 12. Limitations and next gates

- M1 does **not** provide gateway login/callback, sessions, cookies, CSRF,
  `/me`, bootstrap, proxy or clinical authorization.
- Keycloak runs `start-dev` with HTTP on loopback. It is not production
  hardened, highly available, backed up or TLS-protected locally.
- PostgreSQL uses local-container `trust` rules for socket/loopback and SCRAM
  for cross-container TCP. TLS is off locally.
- TOTP is configured but not enrolled or enforced.
- `cine.py`'s sign-in URL validator accepts an absolute HTTPS URL and cannot
  distinguish a gateway login URL from an IdP authorization URL by syntax.
  M2/M4 must enforce the gateway origin; do not configure the Keycloak
  authorization endpoint directly.
- Polling, playback and automatic refresh must not refresh `last_seen_at`.
  M2 must implement and test that rule; M1 has no session store.
- A gateway-generated CSRF/origin failure must not be reported as
  `AUTHZ.NOT_OWNER` or another clinical ownership result. The exact
  contract-compatible gateway code remains open in CI-35.
- Production IdP/tenant, TLS/CA, backend trust, session-store HA/backups,
  secret/key rotation, audit retention, operational ownership and clinical
  deployment approval remain unresolved.


Independent M1 audit/remediation (2026-12-15): see [AUTH_M1_AUDIT.md](AUTH_M1_AUDIT.md). Windows secret ACL and runtime TEMP defects corrected; real IdP probe 18 PASS, exit 0.
