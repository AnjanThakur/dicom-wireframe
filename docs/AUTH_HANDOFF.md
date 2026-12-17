# CathLab authentication and studies handoff

## Architecture and data boundary

The browser exchanges a login redirect with Keycloak through the gateway. The gateway uses Authorization Code with PKCE, a one-use transaction, and a browser-bound cookie. The browser receives an opaque, secure, HTTP-only gateway session cookie. PostgreSQL stores its digest, lifetimes, identity, authorized roles and encrypted token material. The gateway keeps the CSRF token in browser memory through the protected bootstrap response. Clinical requests use a short-lived gateway assertion with method, URL and body binding. Ownership is checked by the upstream for every case and its nested acquisitions, frames, jobs and reports.

The current authenticated deployment profile supports the authorization-aware **synthetic transport**. Its persisted database contains synthetic case ownership and identifiers. The Studies screen uses backend case IDs and their supplied series. It does not infer patient identity from study names, file names or image metadata. Real patient storage, actual DICOM processing, cross-operator clinical collaboration and image registration between acquisitions require an approved clinical backend and data model. Until then, the comparison screen uses the same practice frame for the measured and simulated views. Its measurements are in pixels.

## Set up the local development stack

The repository includes the loopback Compose stack for Keycloak, PostgreSQL, the gateway and the synthetic upstream. For prerequisites and generated secret files, read [Local authentication infrastructure](../infra/auth/README.md). On a new Windows checkout, use the repository's secret generators once.

```powershell
.\infra\auth\scripts\init-secrets.ps1
python -m venv .venv-auth
.\.venv-auth\Scripts\python.exe -m pip install -r apps/auth_gateway/requirements.lock
.\.venv-auth\Scripts\python.exe infra/auth/scripts/init-gateway-secrets.py
.\.venv-auth\Scripts\python.exe infra/auth/scripts/init-proxy-secrets.py
$compose = @('-f', 'infra/auth/compose.yaml', '-f', 'infra/auth/compose.gateway.yaml', '-f', 'infra/auth/compose.m3.yaml')
docker compose @compose up -d --wait postgres keycloak
docker compose @compose build gateway gateway-test
Get-Content infra/auth/postgres/test-database.sql | docker exec -i cine-auth-postgres psql -U postgres -d postgres -v ON_ERROR_STOP=1
docker compose @compose run --rm --no-deps migrate
docker compose @compose up -d --no-deps --wait synthetic-clinical gateway
npm ci
npx playwright install chromium
```

Open [the authenticated workstation](http://127.0.0.1:8443/). The gateway serves a signed-out shell until the browser completes authentication. Use **Studies** to browse an operator's saved cases, select an acquisition and preview a frame. In the standalone synthetic practice, select **Compare images** after simulation to review both outlines with their width profile.

For an existing realm, apply database migration `002_lifecycle.sql` using the migrator service before replacing the gateway runtime. In the existing `cathlab-gateway` client, set the Backchannel Logout URL to `http://gateway:8443/auth/backchannel-logout` and require the session identifier. Keep refresh-token rotation enabled with reuse set to zero. Realm imports preserve existing realms, so update these fields in Keycloak for an existing installation. Gateway sessions issued before this migration require sign-in when their next provider check comes due.

## User and session operations

1. Create a user in the approved realm. Record the account owner through the institution's onboarding process and set the required identity attributes.
2. Assign the `operator` role for clinical work. Assign `admin` only through the approved access process. The gateway reads roles from the mapped, signed token. A realm administrative account is a separate identity from a workstation administrator.
3. During a permissions change, update Keycloak role mappings and verify the restricted function with a synthetic test account. The gateway checks due sessions on protected requests and updates the role set from a verified refreshed token.
4. To revoke a particular device, end its Keycloak session. To revoke an account, disable it and sign out all its provider sessions. A signed back-channel notice ends the matching gateway session rows. The next due refresh rejects disabled or revoked credentials even if notice delivery failed.
5. During an outage, due sessions require a valid provider response. The gateway returns unavailable when it cannot verify a due session. A stale session's original expiry remains in effect. Local sign-out still revokes the gateway session and clears the browser cookie. After recovery, verify sign-in, case scope and provider notification delivery before reopening the service.

The default provider revalidation interval is 300 seconds, with a supported range of 5 to 300 seconds. The browser checks its active session every 30 seconds and when returning to the page. Only deliberate activity renews idle expiry. The gateway serializes refresh per session across workers, rotates the sealed credential, rechecks authorization on refresh, and clears it on revocation. Back-channel processing verifies the issuer, audience, signature, token timing and logout event, correlates subject/session ID, and records the unique event in PostgreSQL. [OIDC Back-Channel Logout](https://openid.net/specs/openid-connect-backchannel-1_0.html), [Keycloak Server Administration Guide](https://www.keycloak.org/docs/latest/server_admin/).

## Secrets and rotation

| Secret | Storage and rotation procedure |
| --- | --- |
| Keycloak client secret | Keep it in the gateway secret store and Keycloak confidential client. Prepare the replacement in both, roll through the controlled maintenance window, verify callback and refresh, then retire the previous value. |
| Gateway session sealing key | Provision a fresh Fernet key from the deployment secret manager. This runtime uses one key. Plan a forced sign-in: drain traffic, revoke gateway sessions and clear pending login transactions through the privileged database maintenance process, deploy the new key on every replica, then verify sign-in. |
| Gateway and migrator database credentials | Maintain separate roles and secret entries. Rotate the credential through the database administration interface, update the corresponding service secret, restart affected services and verify health, least privilege and migration access. |
| Gateway assertion signing key | Coordinate the new public key with the upstream service identity owner and install it before signing with the replacement. The local synthetic setup uses a single key, so coordinate a maintenance window there. |

Restrict ignored local secret files to the operator running development. Keep generated secrets, tokens, connection strings and clinical records out of commits and test evidence. Keep the database and ops listeners private. Existing runbooks describe non-destructive stop and restart. Review session and audit retention, encrypted backup, restore and emergency revocation with the responsible deployment team.

## Verification commands

```powershell
docker compose @compose run --rm --no-deps gateway-test
$env:M5_ISOLATED_REALM = 'cathlab'
node infra/auth/scripts/verify-lifecycle.mjs
node --test (Get-ChildItem apps/cathlab_demo/tests -Filter *.test.mjs).FullName
python -m unittest discover -s apps/cathlab_demo/tests -p 'test_cine_*.py'
npm run test:browser
npx playwright test --config playwright.auth.config.cjs
npm audit
pip-audit --disable-pip --no-deps --strict -r apps/auth_gateway/requirements.lock
```

Run the live lifecycle script only on a dedicated synthetic realm. It uses the two fixture accounts, temporarily changes the first operator's role and enabled state, and clears its provider sessions. The scripts use local loopback destinations. See [requirements traceability](REQUIREMENTS_MATRIX.md) and the [auth architecture](AUTH_ARCHITECTURE.md) for earlier acceptance coverage.

## Local DICOM practice archive

The optional synthetic routing profile supports a local DICOM practice archive. Set `PRACTICE_ARCHIVE=true` when launching the gateway and synthetic backend together. The mounted `synthetic-state/trust.sqlite3` stores case ownership, uploaded DICOM bytes, and saved trace and stent workspaces across restarts. Use already de-identified images and case labels. Keep the archive out of source control and use the approved clinical backend for identifiable patient records.

## Production decisions to close

- Assign owners for the institutional IdP and MFA policy, service-to-service authentication, secret manager, deployment approvals, audit review and on-call response.
- Approve real case and acquisition storage with durable patient identifiers, ownership and authorized sharing rules, encrypted imaging and backups, retention, disposal, and access revocation. Verify these rules on the approved staging backend before accepting real DICOMs.
- Configure public TLS, private network paths, database TLS verification, a trusted Keycloak notification route, and trusted gateway-to-backend identity. Verify deployed endpoints and certificate renewal with the actual institutional configuration.
- Synchronize clocks across the gateway, Keycloak and clinical backend. Review the Keycloak client's allowed role scope and the workstation's scope mapping before onboarding operators.
- Establish traffic limits and alert thresholds, prove database and IdP recovery under expected load and test browser behavior on supported clinical workstations. Review the finished image and its dependencies for vulnerabilities on the deployment architecture and document release dispositions.
- Resolve the open frozen API issues for generic denial envelopes, acquisition ownership and actual post-stent analysis in [Contract issues](CONTRACT_ISSUES.md). Use verified supplied geometry and clinical results when these capabilities are approved.
