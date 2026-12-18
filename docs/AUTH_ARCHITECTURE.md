# Authentication and authorization architecture

Status: **M1 local infrastructure accepted — 2026-12-15.** M0 is the design record in checkpoint `7f795b1c01b05bb89f5c4e76b7642bb865e50c4f`; M1 adds the local, synthetic-only PostgreSQL and Keycloak stack documented in [AUTH_M1_ACCEPTANCE.md](AUTH_M1_ACCEPTANCE.md). It does **not** implement the gateway, OIDC callback/session handling, frontend authentication, clinical authorization, production TLS or a production deployment. This document records development direction and does not approve production policy or change the frozen contract. The companion threat analysis is [AUTH_THREAT_MODEL.md](AUTH_THREAT_MODEL.md). Milestones are in [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

The approved decisions below are engineering choices for future development, not institutional production policy. Production identity provider, TLS, audit retention, operational ownership and real-backend identity propagation remain unresolved (see §13 and §15).

## 1. Scope and non-claims

In scope for the future auth work:

- Browser sign-in through an OIDC provider, server-side sessions and logout.
- A separate gateway/BFF that authenticates the operator, owns `/api/v1/me` and proxies the frozen clinical API.
- Case ownership enforcement remains in the clinical backend. The gateway does not become the clinical authorization authority.
- Session-derived identity assertion from gateway to backend, with replay and direct-access protections.
- Existing `operator` and `admin` role names only.

Out of scope unless separately approved:

- Public registration, self-service account creation, admin console or invented admin capabilities.
- Contract changes to `/api/v1`, the `session` cookie name, `/me` schema or reason registry.
- Clinical calculations, new clinical states, treatment advice or new physiology readouts.
- Production Identity Provider selection, production TLS/CA, regulatory validation or clinical deployment.
- Using the M0 dry-run dependency resolution as proof of runtime compatibility.

## 2. Approved development decisions

| ID | Development decision | Consequence |
|---|---|---|
| AUTH-D01 | A separate FastAPI gateway/BFF sits in front of the clinical backend. | Auth, sessions, CSRF, bootstrap config, rate limits and proxy behavior have one owner. The clinical backend remains authoritative for case ownership and clinical meaning. |
| AUTH-D02 | OIDC is provider-agnostic. Keycloak `26.8.2` is the **local M1 development IdP** and remains replaceable. | Discovery, issuer, client credentials, claim mapping and endpoints are configuration, not hard-coded Keycloak behavior. Production IdP availability and policy are still unconfirmed. |
| AUTH-D03 | PostgreSQL is used for the session store and auth data, with isolated databases and least-privilege accounts. | M1 creates the databases, roles and empty `gateway` schema. Gateway, clinical backend, Keycloak and migration jobs do not share a database role; gateway cannot read clinical tables. Session tables are M2. |
| AUTH-D04 | `/api/v1/me` is gateway-owned in authenticated mode and keeps the frozen `{user_id, display_name, roles}` schema. | No added fields, no client-supplied identity, no backend-specific response shape. |
| AUTH-D05 | Existing roles are `operator` and `admin`; no new admin privilege is invented. | Role names are filtered/validated. `admin` does not automatically see other operators' cases or gain an admin UI. Any future admin capability requires explicit owner/backend approval. |
| AUTH-D06 | Idle timeout is 15 minutes and absolute timeout is 8 hours, configurable. | Both are server-enforced; the cookie is a session cookie. Config changes require a reviewed deployment change, not a client override. |
| AUTH-D07 | Multiple sessions per operator are allowed and are individually revocable. | Sessions are rows with independent IDs, expiry and revocation state; no sticky single-session assumption. |
| AUTH-D08 | MFA is enforced by the IdP. | Gateway may require an approved `acr`/`amr` policy but does not implement MFA. MFA success is never inferred locally. |
| AUTH-D09 | No public registration. | Self-service registration is disabled at the IdP; accounts are provisioned through an approved operational process. |
| AUTH-D10 | The gateway owns bootstrap configuration in authenticated mode. | `sign_in_url`, auth mode and CSRF bootstrap data come from the gateway, not from the clinical backend or URL parameters. |
| AUTH-D11 | No unauthenticated clinical API exemptions, including `/health` and `/reason-codes`. | Every `/api/v1/*` route requires a valid session. Operational probes live outside `/api/v1`, on an ops-only listener/path. |
| AUTH-D12 | Mutations require a session-bound CSRF token and a strict same-origin check. | `SameSite` is defense in depth, not the only control. POST-only logout follows the same rule. |
| AUTH-D13 | Logout is POST-only. | GET logout returns 405 and performs no state change. Local logout is authoritative even if IdP end-session is unavailable. |
| AUTH-D14 | Identity/session-store failure is fail-closed. | Return 503 `SYSTEM.WORKSTATION_UNAVAILABLE`, not 401, to avoid redirect loops and silent anonymous fallback. |
| AUTH-D15 | Auth routes are outside the frozen `/api/v1` namespace. | No contract change is required for `/auth/*`, `/bootstrap` or `/ops/*`. |
| AUTH-D16 | The browser may navigate to the IdP origin for sign-in; application assets and API remain same-origin. | A top-level OIDC redirect is allowed. `connect-src` and ordinary asset/API requests remain `'self'`; no cross-origin API calls or wildcard CORS. |
| AUTH-D17 | The contract-fixed cookie name is `session`. | `__Host-` cannot be used unless the contract owner renames the cookie in a versioned change. Set `Secure; HttpOnly; Path=/; SameSite=Lax`, with no `Domain`. |
| AUTH-D18 | Identity from gateway to backend is a short-lived, audience-bound, request-bound assertion (or an approved mTLS equivalent). | The backend rejects missing/expired/replayed assertions and never trusts browser-supplied identity headers. |
| AUTH-D19 | Session roles are refreshed by IdP revalidation; revocation must be detectable. | UserInfo alone is not sufficient. Tests must prove disabling, role removal and revocation are detected within the configured interval/next request. |
| AUTH-D20 | No automatic replay of timed-out mutations. | A timed-out mutation is outcome-unknown; the UI reconciles with GET state and requires an explicit operator action before any retry. |

## 3. Target topology and trust boundaries

```text
Browser (same-origin workstation)
  |  HTTPS, session cookie, CSRF header
  v
FastAPI gateway / BFF  ──────────────►  OIDC IdP
  |  auth/session DB (PostgreSQL)         (Keycloak local dev IdP)
  |  bootstrap, /me, /auth/*, /ops/health
  |
  |  private network + mTLS and/or signed assertion
  v
Clinical backend  ───────────────────►  clinical DB (separate role/database)
  (authoritative case ownership,
   clinical state and calculations)
```

| Boundary | Trust assumption | Required control |
|---|---|---|
| Browser ↔ gateway | Untrusted network and browser | TLS, HttpOnly session cookie, CSRF/origin checks, CSP, no tokens in URLs, no shared caches. |
| Gateway ↔ IdP | IdP is trusted only after protocol validation | Discovery/issuer pinning, JWKS signature validation, exact redirect URI, state/nonce/PKCE, token audience/expiry checks. |
| Gateway ↔ clinical backend | Private network, but not ambiently trusted | Network policy **and** a verified identity assertion or mTLS. Loopback binding alone is not an auth boundary. |
| Gateway ↔ session DB | Private service network | Least-privilege DB role, TLS, encrypted secrets, fail-closed queries, no cross-database access. |
| Operator ↔ operator | Same tenant, different case ownership | Backend filters cases by asserted `sub`; 403 does not reveal whether another operator's case exists. |
| Operations ↔ `/ops/health` | Ops-only | Bind to a private interface, restrict by network policy, return no clinical data. It is not a public clinical API exemption. |

The current `cine.py` same-origin check covers only the frontend listener. It does not authenticate a gateway, does not protect a backend port and must not be treated as the auth boundary.

## 4. Public interface and frozen-contract behavior

### 4.1 Route ownership

| Route | Owner | Auth behavior |
|---|---|---|
| `/api/v1/*` | Clinical backend, proxied by gateway | Valid session required. No exemptions. API responses are JSON 401/403, never a 302 redirect. |
| `/api/v1/me` | Gateway | Generated from the validated session; exact frozen schema. |
| `/api/v1/health`, `/api/v1/reason-codes` | Clinical backend, proxied | Authenticated like every other clinical route. |
| `/auth/login`, `/auth/callback`, `/auth/logout`, `/auth/backchannel-logout` | Gateway | Outside the clinical API. Callback is a top-level browser navigation. Logout is POST-only. |
| `/bootstrap` | Gateway | Same-origin, `no-store` JSON for auth mode, sign-in URL and CSRF bootstrap data. |
| `/ops/health` | Gateway/ops | Outside `/api/v1`; private/ops-only; no clinical data. |
| `/` and static assets | Gateway or frontend serving layer | HTML navigation may redirect to the IdP; assets stay same-origin. |

Proposed paths are implementation choices, not frozen contract additions. M1 did not add gateway routes; M2 may adjust the paths with owner approval, but they must remain outside `/api/v1`.

### 4.2 Status and error behavior

- API 401: JSON `ErrorEnvelope` with the contract-documented `AUTH.SESSION_EXPIRED` code where appropriate. The client uses `redirect: 'error'` and must never receive an API 302.
- HTML navigation without a session: 302/303 to the IdP, preserving an allowlisted same-origin case URL for return.
- 403: the backend's `AUTHZ.NOT_OWNER` message is passed through verbatim. The gateway does not replace it with generic "forbidden" copy.
- 503: infrastructure failure, including session-store/IdP outage and upstream timeout. Use `SYSTEM.WORKSTATION_UNAVAILABLE`; do not phrase it as a clinical data error.
- 405: GET `/auth/logout`.
- `AUTH.FORBIDDEN` is **not** used. The frozen UI API contract documents `AUTH.SESSION_EXPIRED` (401) and `AUTHZ.NOT_OWNER` (403); the reason registry contains no auth codes. Any additional auth code requires owner/registry clarification.

### 4.3 `/me` and roles

The frozen response is:

```json
{"user_id": "...", "display_name": "...", "roles": ["operator"]}
```

- `user_id` is the stable IdP subject mapping, not an email address or display name.
- `display_name` is safe presentation text only.
- `roles` contains only recognized values from the contract enum. Unknown IdP roles are dropped.
- A valid identity with no recognized role is denied; the gateway does not add `operator` by default.
- No extra fields (session expiry, permissions, admin flags, tokens) are added to `/me`.

## 5. Sign-in, session and logout lifecycle

### 5.1 Authorization Code flow with PKCE

1. Sign-in starts at the **gateway login endpoint** (for example `/auth/login`), not directly at the IdP. The gateway creates a one-time login transaction: random `state`, `nonce`, PKCE verifier/challenge, allowlisted return path and expiry (10 minutes). Bootstrap's `sign_in_url` points here.
2. Only after creating that transaction does the gateway redirect the browser to the IdP authorization endpoint with `response_type=code`, `client_id`, exact `redirect_uri`, `scope=openid profile`, `state`, `nonce`, `code_challenge` and `code_challenge_method=S256`.
3. The transaction is bound to the browser with a short-lived `HttpOnly; Secure; SameSite=Lax` state cookie scoped to the auth path. It is single-use and deleted on callback.
4. The callback validates the state cookie/transaction, consumes it, checks expiry and exchanges the code server-side. The client authenticates with `private_key_jwt` where supported; a client secret is acceptable only in the isolated local development stack.
5. The ID token is validated before any session is created: signature via JWKS, exact issuer, audience/authorized party, `exp`/`iat`/`nbf` with bounded clock skew, `nonce`, and subject presence. `alg: none`, unknown keys and algorithm substitution are rejected.
6. `return_to` must be a same-origin absolute path. Scheme-relative URLs, external hosts, control characters and encoded bypasses are rejected. The IdP redirect URI is exact-match configured; no wildcard.
7. A new server-side session is created and the old session cookie, if any, is discarded. The browser receives only the opaque `session` cookie.

### 5.2 Session record

The session store keeps at least:

- `id_hash` (SHA-256 of a 256-bit random session ID; the raw ID is never stored),
- `user_id`, `display_name`, `roles`, IdP `sub`/`sid`,
- `auth_time`, `created_at`, `last_seen_at`,
- `idle_expires_at`, `absolute_expires_at`,
- `csrf_hash`, encrypted refresh token (if used),
- `revalidated_at`, `revoked_at`, `revoke_reason`,
- non-authoritative request context hashes (user agent/IP) for diagnostics only.

The session ID is rotated at login and on privilege/auth-context change. Session lookup is constant-time over the hashed ID. Multiple sessions are separate rows. Expired/revoked rows are not accepted and are cleaned up asynchronously.

### 5.3 Cookie and CSRF

- Cookie: `session=<opaque>`; `Secure; HttpOnly; Path=/; SameSite=Lax`; no `Domain`; no token in URL or local storage.
- The contract-fixed name prevents `__Host-`. A future contract version may rename it; do not silently change it now.
- CSRF token: 256-bit random, generated with the session, stored as a hash, returned by authenticated `/bootstrap` (or an equivalent same-origin bootstrap response) and sent as `X-CSRF-Token` on every mutation. It is never placed in a URL or logged.
- The server compares the token in constant time and requires the session-bound value to match.
- `Origin` must exactly match the configured public origin for cookie-authenticated mutations. A missing or `null` origin is rejected. `Sec-Fetch-Site`, when present, must be `same-origin`. `SameSite=Lax` is additional defense, not a replacement.
- JSON mutations require the expected content type; simple form posts are not accepted as a CSRF bypass.
- Session-bound CSRF tokens rotate with the session. A token from another session is invalid even if the browser has both cookies.

### 5.4 Timeouts and revocation

- Idle timeout: 15 minutes since the last operator-initiated action, with `last_seen_at` write coalescing (for example, at most once per minute).
- Polling, playback/frame fetches, automatic refresh, prefetch and background retries **must not extend** the idle timeout. Only an explicit operator action (navigation, selection, job submission, logout or another deliberate clinical interaction) refreshes `last_seen_at`. A page left open on auto-refresh must still expire.
- Absolute timeout: 8 hours since authentication, regardless of activity.
- Both are server-enforced and configurable. Client-side timers are advisory only.
- IdP revalidation runs at least once every 5 minutes (configurable) and on demand for sensitive actions. It uses refresh-token exchange plus token validation, or introspection when refresh is unavailable. **UserInfo is not sufficient proof of revocation or role change.**
- When revalidation reports a disabled account, failed refresh, `active: false`, subject mismatch or an unacceptable auth context, the session is revoked and the next API request gets 401.
- Back-channel logout is accepted at `/auth/backchannel-logout`; the logout token is validated (issuer, audience, event, `sid`/`sub`, `jti`, expiry) and matching sessions are revoked. Front-channel logout is optional and not the sole mechanism.
- If the IdP cannot be reached during revalidation, the session is not extended and authenticated requests fail closed with 503 until revalidation succeeds. The gateway does not silently continue on stale identity.
- Logout: POST only, CSRF/origin checked. Revoke the current session row, clear the cookie, then attempt RP-initiated IdP logout with an allowlisted post-logout URI. Local logout succeeds even if the IdP is unavailable. Multiple sessions can be revoked through an approved operational endpoint/process; no admin UI is implied.

## 6. Identity assertion from gateway to backend

The public contract has no backend identity header. The gateway and backend therefore need a private, explicit trust mechanism; the browser must never be able to set it.

Recommended default:

- Gateway signs a short-lived JWS assertion with a dedicated key (or uses mTLS with a private CA where the deployment already has that infrastructure).
- Claims include: `iss=cine-gateway`, `sub=<user_id>`, `aud=cine-clinical-api`, `iat`, `exp` (at most 30 seconds), `jti`, `htm` (method), `htu` (canonical path and query), `body_sha256` (for JSON bodies), `roles`, and `auth_time`.
- The backend verifies the signature, exact audience, issuer, expiry/clock skew, method/URL/body digest, and a one-time `jti` replay cache for the assertion lifetime. It rejects a mismatch before processing the clinical request.
- For streamed multipart uploads, binding uses mTLS plus a one-time assertion and exact content length; if a body digest is required, the gateway spools within the configured upload limit rather than buffering unbounded data.
- Gateway strips all inbound `X-Cine-*`/identity headers and cookies before forwarding, then sets its own assertion. The backend ignores any browser-supplied identity.
- Network policy permits backend connections only from the gateway (and approved ops/jobs). Binding to loopback is not sufficient: a local process or another container must still fail without a valid assertion/mTLS identity.
- Assertion verification failure is a gateway/backend infrastructure failure (503/502), not a user 401 that could cause a redirect loop.
- Case ownership remains a backend decision using the asserted subject. The gateway does not add case IDs to the assertion or bypass backend checks.

Key rotation, clock synchronization, replay-cache storage (shared across gateway instances if assertions can reach multiple backends) and mTLS certificate lifecycle are M2/M3 design outputs.

## 7. Bootstrap configuration

In authenticated mode the gateway serves same-origin, `Cache-Control: no-store` bootstrap data containing only what the page needs:

- auth mode (`oidc`),
- `sign_in_url` from trusted gateway configuration,
- CSRF bootstrap token for the current session,
- safe display/app configuration.

Rules:

- The sign-in URL must point to the **gateway login endpoint**, either a same-origin absolute path (for example `/auth/login`) or an absolute HTTPS URL on the configured gateway origin. It must **not** be the IdP authorization endpoint; the gateway must establish state/nonce/PKCE before redirecting to the IdP. It is never accepted from the clinical backend, a query parameter or operator input.
- The current `cine.py` validator accepts a same-origin path or an absolute HTTPS URL. Deployment validation must use the gateway origin and reject an IdP authorization URL; the M1 stack does not change this source validator.
- No tokens, session IDs, client secrets or backend credentials are returned.
- In fixture/synthetic mode, bootstrap may report `synthetic_mock: true` and `sign_in_url: null`; auth cannot be exercised in that mode. The current fixture intentionally does this.
- The existing `/demo-config` endpoint is preserved in M1. Authenticated mode must be supplied by the gateway bootstrap or explicitly adapted in M2/M4; it is not silently replaced by the local Keycloak URL.
- `/bootstrap` is not a clinical API and does not expose case data.
- The login page may use bootstrap/IdP availability to show infrastructure status; authenticated clinical status remains behind `/api/v1`.

## 8. Failure handling

| Condition | Gateway response | Client/UI behavior |
|---|---|---|
| No session on `/api/v1/*` | 401 JSON `AUTH.SESSION_EXPIRED` | Preserve case URL; send the operator to sign-in. No API redirect. |
| No session on HTML navigation | 302/303 to IdP with allowlisted return path | Top-level navigation to the IdP origin. |
| Idle/absolute expiry | 401; revoke/delete session | Clear protected views and show sign-in recovery. |
| Session store unavailable | 503 JSON `SYSTEM.WORKSTATION_UNAVAILABLE` | Infrastructure banner; do not loop to sign-in. |
| IdP unavailable at login | 503 | Infrastructure status; no anonymous clinical access. |
| IdP unavailable at revalidation | 503; do not extend session | Fail closed until revalidation succeeds. |
| Backend/assertion verification failure | 503/502, no anonymous fallback | Infrastructure message; no redirect loop. |
| Backend 403 | Pass through `AUTHZ.NOT_OWNER` and message | Hide the inaccessible case; preserve exact copy. |
| CSRF/origin failure | 403, no state change, non-clinical error | Reject the action; log the event without tokens. This is a gateway authorization failure, **not** clinical case ownership and must not use `AUTHZ.NOT_OWNER`; the exact contract-compatible code remains open in CI-35. |
| Malformed/replayed callback | Safe error page; no session | No token details in the page or logs. |
| GET logout | 405 | No state change. |
| Request too large | 413 early or streamed limit | Show contract remediation; do not buffer unbounded input. |
| Upstream timeout | 503 within the gateway budget | Mark mutation outcome unknown; reconcile via GET. |
| Unknown auth error | Fail closed | No fallback to unauthenticated clinical access. |

Fail-closed means no request proceeds on unverified identity. It does not mean returning 401 for every outage; 503 is used when the identity/session subsystem is unavailable so the browser does not enter an infinite sign-in redirect.

Gateway-generated authorization/CSRF failures are **not clinical case-ownership failures**. Do not return `AUTHZ.NOT_OWNER` merely because a session, origin check or CSRF check failed, and do not invent `AUTH.FORBIDDEN` or another unapproved code/field. Use only a contract-documented HTTP-level envelope; the CSRF/gateway error code remains an owner decision in CI-35. Backend-originated `AUTHZ.NOT_OWNER` keeps its clinical meaning and message.

## 9. Timeout and outcome budget

The client currently aborts requests after 15 seconds (`web/api-client.mjs`). A proposed 20-second gateway upstream timeout is rejected: the browser would abort first, leaving the operator with an unknown outcome and no gateway response. The end-to-end budgets are:

| Request class | Browser budget | Gateway upstream budget | Notes |
|---|---:|---:|---|
| Normal JSON GET/POST | 15 s | 12 s total (2 s connect, 10 s read) | Leaves ~3 s for response delivery/render. |
| Landing-zone POST | 15 s | 5 s | Contract says synchronous and fast (<2 s typical). |
| Job polling GET | 15 s | 12 s | Poll cadence already has bounded backoff. |
| Frame image GET | 15 s | 12 s | Cached frames avoid repeated latency. |
| Upload POST | 60 s | 50 s streamed | Early 413 on declared oversize; count while streaming. |
| Report GET | 60 s | 50 s streamed | Raw bytes, no buffering/re-serialization. |
| IdP token/introspection | not browser-visible | 5 s connect / 10 s total | Failure is fail-closed, not retried indefinitely. |
| Session DB query | not browser-visible | 2 s statement / 5 s acquire | Failure is 503. |

Rules:

- The gateway returns its own 503 before the browser budget expires. The browser must never be the first to give up on a request the gateway may still be processing.
- Mutations are **never automatically replayed** after a timeout, network error, 5xx or ambiguous disconnect. The operator sees an outcome-unknown state; the client reconciles with case detail, analysis version, job status or resource GETs.
- A user-initiated explicit retry is allowed only after reconciliation establishes that the prior mutation did not take effect, or after the UI clearly presents the ambiguity. Deduplication and operation tokens remain in force.
- Safe GETs may be retried with bounded backoff; clinical POSTs and logout are not retried automatically.
- The gateway must not retry a non-idempotent upstream request. If the backend later supplies an approved idempotency mechanism, it must be versioned in the contract, not invented by the proxy.

## 10. Proxy, compression and byte fidelity

The gateway is a transparent byte path for clinical payloads, not a re-serializer.

- Stream upstream responses (`aiter_raw`) and preserve status, reason phrase where practical, `Content-Type`, `Content-Length` (when exact), `Content-Disposition`, `ETag`, `Last-Modified`, `Cache-Control` and `Content-Encoding`.
- Do not decompress and re-compress gzip/br/deflate bodies. If the HTTP client can auto-decompress, disable that path or use raw streaming so the browser receives the upstream bytes and encoding header.
- PNG frames and JSON reports must be byte-identical to the backend artifact after proxy transit. The report's plotting arrays remain intact; no field is stripped or rounded.
- Multipart uploads preserve the original boundary and `Content-Type`. The proxy does not parse and rebuild multipart bodies. It enforces the configured size limit while streaming and returns 413 without unbounded buffering.
- Do not set a `Content-Length` that disagrees with the streamed bytes. For chunked responses, preserve chunked semantics or let the server layer choose a correct length.
- Strip hop-by-hop headers (`Connection`, `Keep-Alive`, `TE`, `Trailer`, `Transfer-Encoding`, `Upgrade`, `Proxy-*`) and backend `Set-Cookie`; the gateway owns the only browser session cookie.
- Pass backend 4xx/5xx bodies and messages through where they are contract responses. Gateway-generated errors use the same `ErrorEnvelope` shape and contract-documented codes.
- Do not JSON-parse clinical payloads for logging, authorization or rewriting. `/me` and bootstrap are generated locally; all other `/api/v1/*` bodies are opaque bytes.
- Enforce header/body limits and timeouts; stream large reports and images rather than loading them into gateway memory.

## 11. Data stores and least privilege

| Store | Owner | Access |
|---|---|---|
| `cine_auth` | Gateway | Sessions, login transactions, CSRF hashes, encrypted refresh tokens, auth audit events. Gateway role has DML only on its schema; migrations use a separate role. |
| `cine_clinical` | Clinical backend | Cases, series, jobs, results and clinical audit. Gateway has no credentials or grants. |
| Keycloak database | IdP | Keycloak role only; no gateway/backend access. |

- Use separate database roles and databases, not separate schemas in one shared role.
- Network access is restricted to the owning service; PostgreSQL TLS is required outside an isolated local development stack.
- Session-store queries fail closed. A DB outage never falls back to an in-memory authenticated state that other gateway instances cannot see.
- Session rows are cleaned up after expiry/revocation according to a documented retention period. Multiple gateway instances share the same store; no sticky-session requirement.
- Secrets (DB passwords, client keys, encryption keys) come from the deployment secret store, not source, images, query strings or browser bootstrap data.
- Backups/restores, encryption at rest, high availability, key rotation and audit retention are production decisions (§15).

## 12. Logging, audit and privacy

- Access logs record method, path **without query string**, status, duration, request ID and a non-reversible user identifier where needed. Query strings are not logged globally; this prevents `code`, `state`, `nonce`, `session`, `token` and callback parameters from leaking.
- Never log cookies, `Authorization`, `Set-Cookie`, CSRF tokens, OIDC codes/tokens, PKCE verifiers, request bodies or full IdP error payloads.
- Auth audit events: login start/success/failure, callback validation failure, logout, session revocation, revalidation failure, CSRF/origin denial, authorization denial and IdP/session-store outage. Include timestamp, event, request ID and a safe subject identifier; exclude tokens and clinical payloads.
- Error/exception messages are sanitized before logging. Stack traces stay server-side.
- Audit retention, access control, tamper resistance and whether auth audit is part of a regulated record are production decisions. Do not claim clinical audit compliance from this design.
- The current browser/server logs and test artifacts must remain synthetic. No identifiable patient data is introduced.

## 13. Existing frontend integration points

| Current location | Current behavior | Required M4 change |
|---|---|---|
| `web/cine.js` initialize | Fetches `/me` and discards it. | Use validated identity for display/bootstrap; handle 401. |
| `web/cine.js` `authenticationRequired`/`recover` | Redirects on 401 in some paths. | Preserve case URL; handle health polling and background failures; avoid redirect loops on 503. |
| `web/cine.js` health polling | `backgroundFailure` does not call auth recovery on 401. | Treat authenticated `/api/v1/health` 401 like other protected views; show infra state separately. |
| `web/api-client.mjs` | `credentials: 'same-origin'`, `redirect: 'error'`, 15 s timeout. | Keep API redirects as JSON 401/403; add CSRF header for mutations; preserve no-auto-replay. |
| `apps/cathlab_demo/cine.py` | `/demo-config` returns `sign_in_url` and `synthetic_mock`; fixture forces `sign_in_url=None`; same-origin check covers the frontend listener only. | Preserve or explicitly adapt `/demo-config`; authenticated bootstrap comes from the gateway and `sign_in_url` must enter the gateway login endpoint before the IdP. Do not treat the listener check as auth. |
| `cine_package/api/openapi.yaml` | Cookie `session`; `/me` schema; 401/403 responses; no auth endpoints. | Proxy/gateway supplies auth outside `/api/v1`; no contract edit. |

## 14. Testing strategy

- **Unit:** state/nonce/PKCE validation, token claims, cookie/CSRF checks, idle/absolute expiry, role filtering, assertion canonicalization/replay, timeout mapping.
- **Integration:** gateway + PostgreSQL + a real/synthetic OIDC provider; login, callback, revalidation, revocation, back-channel logout, session-store outage, IdP outage.
- **Browser:** Playwright navigates to the IdP origin for sign-in, returns to the case URL, uses same-origin API/assets, handles 401/403/503, and confirms no protected view remains after logout/expiry.
- **Authorization-aware upstream:** a separate test service enforces the identity assertion and case ownership. The preserved `cine_package/mock_server` remains a contract fixture with no real auth/ownership checks and is not used as authorization evidence.
- **Direct access:** from the host and another container, call the backend port without the gateway/assertion; expect refusal or 401/503 from assertion/mTLS verification. Repeat on loopback to prove loopback is not an auth boundary.
- **Revalidation proof:** disable the user, remove `operator`, revoke a session and trigger back-channel logout; verify 401/403 within the configured interval and next request. Test an IdP outage to verify 503/fail-closed, not indefinite session extension.
- **CSRF/origin:** cross-site POST, missing Origin, wrong Origin, missing/wrong CSRF, GET logout, token from another session. No state change on rejection.
- **Proxy fidelity:** gzip/br upstream, PNG bytes, large report bytes, `Content-Length`, `Content-Disposition`, multipart boundary, streamed/chunked responses, upstream 4xx/5xx passthrough and timeout before the browser budget.
- **Logging:** capture callback/access/auth logs; assert no code/state/nonce/token/cookie/query leakage.
- **Regression:** preserve the current 197-test baseline (140 browser, 44 Node, 13 Python) and all clinical safety assertions.

Unit-only or mock-only evidence cannot close an auth requirement. Browser acceptance is separate from real-backend and production approval.

## 15. Open production decisions and external blockers

1. **IdP availability/product:** Keycloak `26.8.2` is the local M1 development IdP and remains replaceable. Production IdP, tenant, discovery URL, client registration, MFA policy and account lifecycle are unconfirmed.
2. **TLS/hostnames/reverse proxy:** public origins, certificate authority, HSTS, redirect policy and whether a CDN/WAF terminates TLS are undecided.
3. **Backend trust:** mTLS vs signed assertion, key distribution/rotation, replay cache sharing and network-policy ownership require backend/security agreement.
4. **Real-backend identity propagation:** the clinical backend must accept the assertion and enforce case ownership; the current mock does not prove this.
5. **Session-store operations:** HA, backups, encryption keys, retention, cleanup, failover and multi-instance behavior are not provisioned.
6. **Audit retention/access:** retention period, storage, access control and regulatory expectations are unresolved.
7. **Operational ownership:** who runs the IdP, DB, certificates, on-call and incident response is unresolved.
8. **Timeout/job guarantees:** backend operation durations, upload/report sizes, compression behavior and async job boundaries need confirmation. A 20 s gateway timeout is explicitly rejected against the current 15 s client.
9. **Dependency compatibility:** the M0 pip dry-run resolved Authlib 1.9.11, cryptography 51.0.1, psycopg/psycopg-binary 3.3.10, itsdangerous 2.2.0, pydantic-settings 2.16.4, httpx 0.29.0, pytest 9.2.0, pytest-asyncio 1.5.0, respx 0.23.1, freezegun 1.5.5 and pip-audit 2.10.1 on Python 3.14.2, with `pip check` clean. This is **not** proof of runtime compatibility. M2/M6 must install into an isolated environment, run the existing suites, run security audits and record any incompatibility; no upgrades were performed in M0/M1.
10. **Docker/Compose/PostgreSQL:** the local workstation now runs Docker Desktop with Compose, Linux containers and the M1 PostgreSQL/Keycloak stack. Production hosting, persistent storage, backups, TLS and operational ownership are still unresolved; the local Docker environment is not a production platform.

## 16. M1 local infrastructure status

Status: **accepted for local, synthetic development only — 2026-12-15.** The evidence record is [AUTH_M1_ACCEPTANCE.md](AUTH_M1_ACCEPTANCE.md).

Implemented and verified in M1:

- Docker Compose stack with pinned Keycloak `26.8.2` and PostgreSQL `18.7` images and resolved digests.
- PostgreSQL databases, owners and least-privilege roles: `keycloak`, `cine_auth`, `cine_clinical`; empty `gateway` schema owned by `cine_auth_migrator`; DML-only runtime grants for `cine_gateway`; no host port.
- Keycloak `cathlab` development realm, confidential `cathlab-gateway` client, Authorization Code + PKCE S256, exact redirect/post-logout URIs, audience mapper, `operator`/`admin` roles, two synthetic operators and one synthetic administrator, disabled registration, password/brute-force policy and conditional TOTP.
- Private management readiness on port `9000`, exact discovery issuer `http://127.0.0.1:8080/realms/cathlab`, and loopback-only Keycloak exposure on `8080`.
- A real-browser IdP probe covering sign-in, token validation, introspection, SSO persistence, logout, post-logout invalidation, brute-force lockout/reset and negative flow settings.
- Ordinary `down`/`up` persistence on the named volume, with realm import skipped when the realm exists.
- Secret generation into ignored files, placeholder-only examples, and a scan showing no generated secret values in tracked/untracked text files or container logs.

**Scope correction recorded:** M1 is infrastructure only, as authorized. The earlier plan's gateway skeleton and gateway-owned session/cookie proof are deferred to M2. The M1 browser probe proves the IdP flow and the local callback capture, not a gateway session. No gateway, OIDC callback/session handler, cookie/CSRF implementation, clinical proxy, identity assertion, frontend authentication or clinical authorization is present.

Not implemented or not proven: server-side session rows, opaque `session` cookie attributes, idle 15-minute/absolute 8-hour enforcement, multiple-session revocation, revalidation/back-channel logout, gateway fail-closed 503 behavior, `/me`, authenticated bootstrap, direct-backend denial, proxy byte fidelity/timeouts, production TLS/HA/audit/operations. Those remain M2–M7 and production decisions.

The existing clinical baseline remains green: 140 browser, 44 Node and 13 Python checks (197 total). Passing M1 does not authorize M2, a real backend or clinical deployment.

## 17. Local environment and verification checks

Development ports after M1 (bind loopback only unless an approved reverse proxy terminates TLS):

| Port | Purpose | Exposure |
|---:|---|---|
| 8080 | Keycloak HTTP (development only) | `127.0.0.1` only |
| 8443 | Reserved for the future gateway; currently unused | Loopback; not part of M1 |
| 5432 | PostgreSQL | Private `auth_backend` network only; **no host port** |
| 8766 | Existing fixture/test application | Loopback only; already used by browser tests |
| 8765 | Separate geometric prototype | Leave untouched; not part of auth work |
| 9000 | Keycloak management/readiness | Private container interface; **not published** |

Measured local allocation: Docker reported 12 CPUs and 7,940,620,288 bytes (~7.9 GB); D: had ~257.6 GB free and C: ~4.9 GB free. M1 observed Keycloak at ~617 MiB / 1.5 GiB limit and PostgreSQL at ~75 MiB / 1 GiB limit. These are local observations, not production capacity guarantees.

```powershell
# Tool presence and versions
docker version --format '{{.Server.Version}}'
docker compose version
docker info --format '{{.NCPU}} CPUs / {{.MemTotal}} bytes'

# Target ports must be free before compose starts
Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
  Where-Object LocalPort -in 8080,8443,5432,8765,8766,9000 |
  Select-Object LocalAddress,LocalPort,OwningProcess

# Start and inspect the local stack
docker compose -f infra/auth/compose.yaml config --quiet
docker compose -f infra/auth/compose.yaml up -d
docker compose -f infra/auth/compose.yaml ps
docker stats --no-stream

# Readiness must come from the private management port, not 8080
docker exec cine-auth-keycloak bash -c "exec 3<>/dev/tcp/127.0.0.1/9000; printf 'GET /health/ready HTTP/1.0\r\n\r\n' >&3; cat <&3"

# PostgreSQL is private; inspect it from inside the container
docker compose -f infra/auth/compose.yaml exec -T postgres `
  pg_isready -U postgres -d postgres

# OIDC discovery and the synthetic IdP probe
Invoke-RestMethod http://127.0.0.1:8080/realms/cathlab/.well-known/openid-configuration
node infra/auth/scripts/verify-oidc.mjs
```

Expected: Compose config valid; PostgreSQL healthy and `accepting connections`; Keycloak healthy; private readiness returns `HTTP/1.0 200 OK` with `"status": "UP"`; discovery issuer is exactly `http://127.0.0.1:8080/realms/cathlab`; the IdP probe exits `0`. `8443` is intentionally unused until the gateway exists, and there is no M1 `/ops/health` endpoint. If a prerequisite fails, stop; do not work around it with an unauthenticated fallback.


## 18. M2 implemented core - 2026-12-15

Implementation 24d015d and [AUTH_M2_ACCEPTANCE.md](AUTH_M2_ACCEPTANCE.md) supersede earlier not-started status for M2 only. Separate FastAPI modules cover configuration, Authlib/HTTPX OIDC, maintained joserfc signature/claim validation, strict targets, PostgreSQL transactions/sessions and explicit owner migrations. The production design remains normative; later-stage controls are not claimed implemented.

State/binding/session IDs are random and hashed; login payloads, logout ID tokens and recoverable CSRF use Fernet with an ignored deployment key. RS256 issuer-origin discovery/endpoint profile is fail-closed; configurable role source is a validated access JWT or signed ID token. New providers with different algorithms/origins need explicit review/tests. No clinical role privileges are invented.

OIDC max_age requires auth_time; absolute expiry cannot roll forward through old provider SSO. GET /me/bootstrap and deferred clinical routes never touch activity. Only deliberate, session/CSRF-bound POST /auth/activity updates it, capped by absolute expiry; no frontend timer is wired. Local logout commits revocation before provider communication. Periodic revalidation/back-channel logout remain M3/M5.

Ops is a separate unpublished container-loopback listener on 9001. Published 8443 offers auth routes and /me only; clinical proxy/assets/full frontend auth remain deferred. Generic outside-v1 CSRF errors avoid unapproved codes (CI-35). OIDC network budget is 12 seconds (HTTP 4 seconds); DB operations have 3-second connect/statement/lock limits. Full clinical request budgets and proxy fidelity remain M3.

84 real TCP/TLS/PG auth tests, 10 actual Keycloak gateway browser checks, complete 197 baseline and isolated runtime/test audits passed. Current request logs use controlled route templates, never raw URLs/queries. Cleanup is opportunistic on login, not a production retention worker. Local test DB shares synthetic M1 roles. Actual Windows/Linux 3.14.2 evidence replaces the dry-run assumption; Authlib HTTPX fallback deprecation and production/supply-chain hardening remain open.


## 19. M3 local synthetic routing implemented - 2026-12-15

Implementation 9a8ab1b and AUTH_M3_ACCEPTANCE.md supersede the earlier not-started status for M3 only. A pure ASGI proxy owns clinical admission/session/body/upstream/delivery lifetime. route_policy.py enumerates the frozen 24 forwarding method/path pairs; /me is the 25th and remains gateway-owned. All clinical routes including health/reason registry authenticate. Unknown/admin/mock/auth/ops paths are not forwarded. The original shared mock remains separate and byte-identical.

Synthetic assertions use established joserfc RS256 and a dedicated key, stable validated user/roles, exact issuer/audience, 30-second expiry/jti and method/raw URI/body/header binding. A separate static-artifact fixture verifies assertions, persists replay IDs/owner cases in isolated SQLite state and denies cross-owner operator/admin access. Only public key reaches that fixture; no auth-DB credentials. Missing/empty replay state fails deployed startup. A verified-profile acknowledgement blocks accidental unaware-mock routing, not cryptographic peer identity. Production rejects this synthetic/unapproved upstream profile; real backend protocol/TLS/key operations remain CI-31.

The actual client timeout is 15 seconds for upload/report too. M3 therefore uses 12 seconds total from ASGI entry (landing 5), reserving up to 0.5 seconds for a safe failure, with separate inactivity limits. Earlier 50-second proposals are not active; future M4 must coordinate both sides. Spooling is bounded on D, then raw HTTPX streaming preserves bytes/encoding/length semantics. After committed headers a failed stream aborts; a timed-out forwarded mutation is unknown and never replayed. The acceptance report records request/concurrency/payload guards and remaining CI-41 sizing/identifier agreement.

M2 JSON auth CSRF remains intact; clinical multipart uses the same session/hash/Origin/Sec-Fetch checks with route-appropriate media validation. Pending-body expiry/revocation is rechecked before signing. Clinical reads/mutations do not renew inactivity. Generic gateway denials stay bare HTTP pending CI-35; backend envelopes remain untouched. No frontend auth/activity, advanced IdP revalidation or medical calculations were added.

Actual results: 84 M2 + 103 M3 = 187 API tests; 197 existing regressions; 10 M2 live and 11 M3 live checks, all exit 0. No production/clinical readiness is implied. Full route table, resource snapshots, byte evidence, source inventory and startup/shutdown are in AUTH_M3_ACCEPTANCE.md.

## 20. M4 workstation integration — 2026-12-16

The gateway serves the existing empty CathLab HTML and shared explicit asset allowlist. No clinical mock/prototype imports enter the gateway. The existing Plotly bundle is vendored unchanged for reproducible static serving, with embedded license/digest; no new plotting runtime dependency. The gateway CSP permits same-origin scripts, inline styles required by Plotly, blob/data images and same-origin connections, without unsafe-eval, external scripts, frames or objects.

Public `/demo-config` declares OIDC mode, safe `/auth/login`, and read-only synthetic capabilities. `/api/v1/me` then `/bootstrap` must succeed before clinical registry/health/case requests. Identity and CSRF remain closure memory only. `api-client.mjs` retains context/cancellation/dedup/15-second ownership behavior; it centrally injects CSRF into same-origin mutations including FormData without supplying a multipart boundary. No mutation replay is introduced. A current authentication 401 is global even when a frame/case request has become obsolete; prior authentication generations cannot clear or restore later state.

Explicit Sign in enters only the same-origin gateway and preserves only the case selection as a validated return target. Sign out uses CSRF POST; a confirmed local revocation clears clinical state, work, decoded pixels, charts, URLs, drafts and DOM. Unconfirmed logout retains the workspace and explains possible unknown revocation. Successful local logout does not promise IdP SSO termination. Cross-tab BroadcastChannel events contain only session-change event types. Pagehide clears/conceals; BFCache restoration reloads; blur/hidden conceal and focus/visibility restoration revalidate before display. This does not revoke already downloaded files.

Only trusted pointerdown/keydown/input/wheel events invoke `/auth/activity`, at most once per minute and never automatically retried. Polling, images, charts, playback, visibility/focus and background health do not renew idle expiry. Server 900/28800-second policies remain authoritative. No advanced provider role/session revalidation is implemented (CI-32).

The authenticated profile is explicitly read-only supplied-artifact review. CI-08 still prevents trusting arbitrary Stage B acquisition ownership; unsupported uploads/prechecks/selection/analysis/landing/simulation and unverified physiology/report actions remain disabled. Direct report transport is byte-tested independently; this is not full clinical report workflow acceptance. Frozen standalone fixtures and prototype remain separate. See AUTH_M4_ACCEPTANCE.md for actual test status and limitations.
# Identity lifecycle and study review

The gateway revalidates a due session through the confidential OIDC client, verifies the refreshed role-bearing token against the existing identity, and replaces the encrypted refresh credential. An advisory lock serializes refresh for each gateway session across instances. The final persistence operation checks revocation and expiry after the network call. A signed provider logout notification revokes matching sessions, clears their refresh credentials and records the event for replay suppression and late callback rejection. Browser checks remain separate from deliberate idle activity. The default five-minute revalidation interval and the protected recovery behavior are described in the [authentication handoff](AUTH_HANDOFF.md).

Studies are bound to the authenticated operator through the case API. Acquisitions are grouped only by the upstream's case identifiers. Real patient imaging, registration and clinical storage remain staging dependencies. The practice comparison renders a measured and simulated outline on the same synthetic frame.
