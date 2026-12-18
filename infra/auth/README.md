> M3 current scope: add `compose.m3.yaml` to the base and M2 overlay for the explicitly synthetic, assertion-verifying API upstream. Follow [M3 acceptance/runbook](../../docs/AUTH_M3_ACCEPTANCE.md). Production forwarding and full clinical frontend integration are not enabled. Preserve existing secrets, replay state and named volumes.

> M2 update (2026-12-15): this document describes the preserved M1 base stack. The new optional `compose.gateway.yaml` overlay now uses loopback port 8443. Follow [AUTH_M2_ACCEPTANCE.md](../../docs/AUTH_M2_ACCEPTANCE.md) for exact gateway setup/testing/shutdown; base-stack-only unused-port statements below are historical M1 scope. No clinical proxy or production deployment is provided.

# Local authentication infrastructure (M1)

This directory is the **local, synthetic-only development foundation** for the
approach recorded in [`docs/AUTH_ARCHITECTURE.md`](../../docs/AUTH_ARCHITECTURE.md).
It provides PostgreSQL and a replaceable Keycloak development IdP. It does
**not** provide the gateway, OIDC callback/session handling, a clinical proxy,
frontend authentication, production authorization or a production deployment.
Those remain later milestones.

## Pinned images

| Service | Image | Resolved digest |
|---|---|---|
| Keycloak | `quay.io/keycloak/keycloak:26.8.2` | `sha256:8671e6d0c04be1cbad611282a4f01180c548af08a2b028686b00245e90c24406` |
| PostgreSQL | `postgres:18.7` | `sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328` |

The Compose file references both images by tag and digest. Keycloak
`26.8.2` is the current stable release tested with PostgreSQL 18.

## Prerequisites

- Docker Desktop with Linux containers and Compose v2.
- At least 4 CPUs, 8 GB allocated to Docker and 20 GB free disk. This stack
  requests 3 CPUs and 2.5 GB of memory limits.
- A free loopback port `8080` for Keycloak. Keycloak management port `9000`
  and PostgreSQL port `5432` are **not published** to the host.

## First start (Windows PowerShell)

```powershell
.\infra\auth\scripts\init-secrets.ps1
docker compose -f infra/auth/compose.yaml up -d
docker compose -f infra/auth/compose.yaml ps
```

Linux/macOS:

```bash
./infra/auth/scripts/init-secrets.sh
docker compose -f infra/auth/compose.yaml up -d
docker compose -f infra/auth/compose.yaml ps
```

`init-secrets` creates two ignored files:

- `infra/auth/secrets/postgres.env`
- `infra/auth/secrets/keycloak.env`

No secret values are printed. Never add these files, their contents or a
generated realm export to Git, logs, screenshots or acceptance evidence.

The placeholder-only examples in `env.example/` document the variable names.
They are not read by Compose.

Keycloak is available only at <http://127.0.0.1:8080>. The management port
`9000`, including `/health/*`, is private to the container. Read it with:

```powershell
docker exec cine-auth-keycloak bash -c "exec 3<>/dev/tcp/127.0.0.1/9000; printf 'GET /health/ready HTTP/1.0\r\n\r\n' >&3; cat <&3"
```

A successful response is `HTTP/1.0 200 OK` followed by a JSON body whose
`status` is `UP`. The Compose healthcheck uses the same private management
port; do not substitute `8080/health/ready`.

PostgreSQL is reachable only from the private `auth_backend` network. Inspect
it from inside the container:

```powershell
docker compose -f infra/auth/compose.yaml exec -T postgres pg_isready -U postgres -d postgres
```

## Synthetic development identities

Realm: `cathlab`

| Username | Realm role | Purpose |
|---|---|---|
| `operator.one` | `operator` | Synthetic operator |
| `operator.two` | `operator` | Synthetic second operator |
| `admin.demo` | `admin` | Synthetic administrator |

Passwords are generated into `infra/auth/secrets/keycloak.env` and hashed by
Keycloak during realm import. The bootstrap Keycloak administrator
(`kc-bootstrap-admin`) exists only to administer the local development IdP; it
is not an application user and is not assigned a CathLab realm role.

The OIDC client is `cathlab-gateway`:

- confidential client with a generated secret;
- Authorization Code flow only;
- PKCE `S256` required;
- exact redirect URI `http://127.0.0.1:8443/auth/callback`;
- implicit flow and direct password grants disabled;
- no service account.

Registration is disabled. Password and brute-force policies are enabled. TOTP
is configured as an optional conditional factor; enabling or requiring MFA for
a user is a realm administration action and is not a production policy. No
synthetic user is enrolled for TOTP in M1.

The local Compose stack mounts the `cathlab` login theme and new realms select
it on import. For a realm imported earlier, choose **cathlab** under **Realm
settings → Themes → Login theme** after mounting the theme. The theme extends
Keycloak’s templates and changes presentation only.

## Local verification probe

`scripts/verify-oidc.mjs` is a local acceptance probe, **not gateway or product
authentication code**. With the stack healthy and Playwright's Chromium
installed, run:

```powershell
node infra/auth/scripts/verify-oidc.mjs
```

It:

- reads only the ignored local secret file and never prints credentials, codes
  or tokens;
- uses a real headless Chromium sign-in and a temporary callback listener on
  loopback port `8443` to complete Authorization Code + PKCE S256;
- validates token signatures against the realm JWKS, plus issuer, audience,
  `nonce`, `operator` role and introspection claims;
- proves SSO session persistence, RP-initiated logout, post-logout token
  invalidation and the `prompt=none` re-authentication requirement;
- exercises brute-force lockout and reset for the synthetic `operator.two`
  account;
- confirms realm/client settings and rejects the disabled password and implicit
  flows, an unregistered redirect URI, a missing PKCE challenge and a wrong
  client secret.

It writes no tokens to disk. It is not evidence of gateway login, session
cookies, CSRF, clinical authorization or production readiness.

## Database isolation

The init script creates separate databases and login roles:

| Database | Owner/migration role | Runtime access |
|---|---|---|
| `keycloak` | `keycloak` | Keycloak only |
| `cine_auth` | `cine_auth_migrator` | `cine_gateway` has DML on future objects in the `gateway` schema; no DDL |
| `cine_clinical` | `cine_clinical_owner` | No gateway credentials or grants |

`PUBLIC` connect/create privileges are revoked on these databases (and on the
default `postgres` database). `cine_gateway` has no connect grant on
`keycloak` or `cine_clinical`. No session tables are created in M1; the
gateway/session schema belongs to M2.

## Shutdown and persistence

Ordinary shutdown preserves the database volume:

```powershell
docker compose -f infra/auth/compose.yaml down
```

Do **not** use `docker compose down -v` for ordinary shutdown. The named
volume `cine-auth-postgres-data` holds the Keycloak realm, users and future
gateway session data. Removing it is an explicit destructive reset and also
requires regenerating or reusing the same local secret files.

After `down`, `up -d` starts the same data. Realm import is skipped when the
realm already exists.

## Changing the realm

`--import-realm` imports only when the realm is absent. A change to
`realm/cathlab-realm.json` does not overwrite a running realm. For a local,
destructive reset only:

```powershell
docker compose -f infra/auth/compose.yaml down -v
docker compose -f infra/auth/compose.yaml up -d
```

Otherwise apply changes through the local admin console/API and record them.
Do not export a realm containing secrets into Git.

## Non-claims

- HTTP on loopback is a development convenience, not production TLS.
- Loopback binding is not authentication.
- Keycloak is a replaceable development IdP, not a commitment to an
  institutional provider.
- The local stack does not prove gateway login, session security, clinical
  authorization, real-backend identity propagation or production readiness.
- Keycloak runs with `start-dev` and `sslRequired=none` on loopback HTTP. It is
  not hardened, highly available or suitable for production.
- PostgreSQL uses its image default `trust` rules for local-socket and
  loopback connections **inside the container**; connections from other
  containers use SCRAM-SHA-256. The database has no host port. TLS is
  disabled locally and is required outside an isolated development stack.
- The gateway/session database schema is intentionally empty. Session tables,
  cookie attributes, CSRF tokens and idle/absolute expiry are M2 work.
- TOTP is configured as a conditional factor but is not enrolled or required
  for any synthetic user in M1.
- The checked-in realm JSON is the reproducible import source. Changes made to
  a running realm through the Admin API do not overwrite the import file
  automatically; record them and re-test a fresh-volume import before relying
  on a reset.
- All identities and data are synthetic. Do not add identifiable patient data.
