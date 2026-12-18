# Authentication and authorization threat model

Status: **M1 local infrastructure evidence — 2026-12-15.** Companion to [AUTH_ARCHITECTURE.md](AUTH_ARCHITECTURE.md); M1 acceptance evidence is [AUTH_M1_ACCEPTANCE.md](AUTH_M1_ACCEPTANCE.md). This is a development threat model, not a production security certification, clinical risk assessment or institutional policy. M1 implements only the local PostgreSQL/Keycloak foundation; gateway, session, CSRF, proxy, authorization and production controls remain future work.

## 1. Assets

| Asset | Why it matters | Primary owner |
|---|---|---|
| Case images, series, geometry, extraction, results and reports | Clinical content; integrity and confidentiality are required. | Clinical backend |
| Operator identity, roles and case ownership | Determines who may see or change a case. | IdP + backend |
| Session identifiers, CSRF tokens, OIDC codes/tokens and client keys | Directly usable to impersonate an operator or a service. | Gateway |
| Audit/auth events and request logs | Detection, accountability and incident response. | Gateway/operations |
| Availability of sign-in and clinical workflow | An outage must not become anonymous access or data loss. | Operations |
| Frozen contract, fixtures and synthetic data | Regression and acceptance integrity. | Project owner |

Synthetic data only in development and tests. No identifiable patient data is introduced by this work.

## 2. Actors and trust assumptions

| Actor | Trust level | Notes |
|---|---|---|
| Unauthenticated network client | Untrusted | May attempt login CSRF, open redirects, token theft, brute force. |
| Authenticated operator | Authenticated but not trusted for authorization claims | Must only access owned cases; roles come from validated identity. |
| Malicious/compromised browser | Untrusted | May steal non-HttpOnly data, replay requests, alter DOM/JS, tamper with query strings. |
| Compromised gateway | High impact | Can assert identity; keys, least privilege, audit and network policy limit blast radius. |
| Clinical backend | Trusted for clinical meaning, not for browser identity | Verifies gateway assertion; owns case ownership. |
| IdP | Trusted after protocol validation | Can disable/revoke accounts; its outage must fail closed. |
| Network attacker | Untrusted | TLS, signed assertions/mTLS and no ambient loopback trust. |
| Insider/operator of infrastructure | Privileged | Separate DB roles, secret management, audit and least privilege. |

## 3. Trust boundaries

- **TB1 Browser ↔ gateway:** internet-facing in production. Session cookie, CSRF/origin checks, TLS, CSP and cache controls.
- **TB2 Gateway ↔ IdP:** protocol boundary. Discovery/issuer pinning, JWKS, state/nonce/PKCE, token validation, no token passthrough to the browser.
- **TB3 Gateway ↔ clinical backend:** private network but explicitly authenticated. mTLS and/or signed request-bound assertion. A loopback bind or Docker network membership is not authentication.
- **TB4 Gateway ↔ session DB:** private service boundary. Least-privilege role, TLS, fail-closed queries.
- **TB5 Backend ↔ clinical DB:** backend-owned; gateway has no credentials.
- **TB6 Operations ↔ `/ops/health`:** private ops path, not a public clinical API exemption.

## 4. Threat catalogue

Likelihood/impact are engineering priorities, not clinical risk scores.

| ID | Threat | Impact | Controls | Verification |
|---|---|---|---|---|
| T01 | Session cookie theft via XSS, logs or URL leakage | Account impersonation | `Secure; HttpOnly; SameSite=Lax`; no tokens in URLs/logs/localStorage; CSP; output encoding; rotate/revoke sessions; idle/absolute expiry. | Browser/storage/log inspection; CSP test; cookie attribute test. |
| T02 | CSRF on case/selection/job/simulation/logout mutations | Unauthorized clinical actions | Session-bound synchronizer token; strict `Origin`; `Sec-Fetch-Site`; SameSite; JSON content type; POST-only logout; no GET mutations. | Cross-origin/missing/wrong Origin; missing/wrong token; token from another session; GET logout. |
| T03 | Login CSRF or IdP mix-up | Operator signed into attacker's account; code injection | One-time `state`, `nonce`, PKCE S256, browser-bound state cookie, exact redirect URI, issuer/audience pinning, reject unknown IdP. | Callback with wrong/reused state, wrong nonce, wrong issuer/aud, replayed code. |
| T04 | ID-token forgery/algorithm confusion | Arbitrary identity | JWKS signature validation; allowed algorithms; exact `iss`/`aud`/`azp`; `exp`/`iat`/`nbf`; nonce; reject `none`/embedded JWK/unknown key. | Token mutation tests with a synthetic IdP. |
| T05 | Session fixation | Attacker-chosen session | New 256-bit server-side ID at login; rotate on privilege change; never accept client-supplied IDs; hash at rest. | Login with pre-set cookie; privilege-change rotation. |
| T06 | Stale or escalated roles | Unauthorized case access | Backend ownership is authoritative; roles filtered to `operator`/`admin`; revalidate roles from IdP; no invented admin access; deny if no recognized role. | Disable user/remove role/change role; `/me` and case access checks. |
| T07 | Forged/replayed gateway identity assertion | Cross-tenant access or duplicate mutations | Strip inbound identity headers; signed JWS with `aud`, ≤30 s expiry, `jti`, method/URL/body binding; replay cache; mTLS/network policy; key rotation. | Direct backend call with no/forged/replayed/stale/wrong-audience assertion. |
| T08 | Direct backend access bypassing gateway | Auth bypass | Bind backend to private interface; firewall/network policy; assertion or mTLS required; no ambient loopback trust. | Host and cross-container direct calls; loopback negative test. |
| T09 | Session-store outage | Silent anonymous access or redirect loop | Fail closed with 503 `SYSTEM.WORKSTATION_UNAVAILABLE`; no in-memory fallback that bypasses shared revocation; no 401 redirect loop. | Stop/fail DB; API returns 503 JSON; UI shows infrastructure state. |
| T10 | IdP outage/revalidation gap | Revoked/disabled user keeps access | Revalidate ≤5 min via refresh/introspection; back-channel logout; do not extend sessions while revalidation fails; fail closed. | Disable/revoke/role-change tests; IdP outage test; assert 401/503, never indefinite extension. |
| T11 | UserInfo assumed to prove revocation | Disabled user remains active | UserInfo is not sufficient; use refresh/introspection/back-channel events and prove detection. | Explicit negative test documented as a requirement. |
| T12 | Timeout ambiguity and automatic replay | Duplicate jobs/results or silent state loss | Browser 15 s / gateway 12 s; no auto-replay of mutations; reconcile GET; explicit operator retry; no proxy retry of POST. | Delayed upstream >12 s; one POST only; UI outcome-unknown and reconciled state. |
| T13 | Query-string/token logging | Credential/session leakage | Log path without query; never log cookies, codes, state, nonce, tokens, CSRF, bodies; sanitize exceptions; auth audit excludes secrets. | Capture logs for callback/login/API; assert sensitive values absent. |
| T14 | Proxy corruption of clinical bytes | Wrong image/report, lost plotting arrays | Raw streaming; preserve status/headers/encoding/length/disposition; no decompress/recompress; preserve multipart boundary; no JSON re-serialization. | Gzip/br PNG and report byte comparison; multipart upload; Content-Length/Disposition tests. |
| T15 | Open redirect / unsafe return path | Phishing/token theft | Allowlist same-origin absolute paths; reject scheme-relative/external/control characters; exact IdP redirect URI; allowlisted post-logout URI. | Return-path fuzz cases; callback and logout tests. |
| T16 | Logout does not revoke server state | Shared workstation access | POST-only logout; revoke row; clear cookie; optional IdP end-session; all sessions revocable; no back-button protected content after logout. | Logout then replay old cookie; second tab; IdP unavailable local logout. |
| T17 | Shared-cache leakage | Case data exposed to another user | `Cache-Control: no-store` on auth/bootstrap/me/clinical responses; no shared proxy caching of authenticated content; avoid service-worker caches. | Header tests; proxy/cache behavior review. |
| T18 | Error-message/token leakage | Information disclosure | Contract messages passed through; gateway errors generic and token-free; stack traces server-side; no IdP token dumps. | Error-path inspection and log capture. |
| T19 | Brute force/large-body DoS | Availability | IdP lockout/rate limits; gateway rate/size limits; upload/report stream limits; connect/read timeouts; no unbounded buffering. | Oversize upload/headers; repeated login failures; timeout behavior. |
| T20 | Dependency/supply-chain mismatch | Runtime failure or vulnerable component | Isolated install, lock/audit, `pip check`, full regression, CVE review; dry-run alone is not compatibility evidence. | M1/M2 install and test report. |
| T21 | Admin role overreach | Unauthorized cross-case access | `admin` is only a role name; backend must explicitly authorize any broader capability; no admin console; no automatic all-case access. | Admin account cannot list/read another operator's cases unless a backend rule explicitly permits it. |
| T22 | Fixture/mock mistaken for auth evidence | False assurance | Preserve mock as contract fixture; separate authorization-aware upstream; direct-access and real session tests required. | Test inventory review; browser/integration evidence in M3/M5/M6. |

## 5. Abuse-case walkthroughs

### 5.1 Unauthenticated API call

1. Attacker requests `/api/v1/cases`.
2. Gateway finds no valid session.
3. Gateway returns JSON 401 `AUTH.SESSION_EXPIRED`; no clinical payload, no 302.
4. Browser client preserves the case URL and initiates sign-in only for an operator action that needs it. No anonymous backend call is made.

### 5.2 Cross-site mutation

1. A malicious page posts to `/api/v1/cases/A/vessel-selection` with the operator's cookie.
2. Gateway requires `Origin` equal to the configured origin and a valid session-bound `X-CSRF-Token`.
3. Missing/mismatched values return 403 before the backend is called; no state change.
4. The event is logged without the token or body.

### 5.3 Direct backend access

1. A local process or another container connects directly to the backend port.
2. Network policy either refuses the connection or the backend requires a valid mTLS identity/signed assertion.
3. A request with a browser cookie but no gateway assertion is rejected with 401/403/503; it is never treated as authenticated.
4. The same test is repeated over loopback to prove loopback is not an auth boundary.

### 5.4 Disabled operator

1. Operator is signed in with a valid session.
2. Administrator disables the account or removes the `operator` role at the IdP.
3. At the next revalidation (≤5 min) or back-channel logout, refresh/introspection reports inactive/changed roles.
4. Gateway revokes or updates the session; the next API request returns 401 (disabled/revoked) or reflects the reduced role. No stale session continues indefinitely.

### 5.5 Timed-out selection submission

1. Browser posts a vessel selection; the backend takes longer than the gateway's 12 s budget.
2. Gateway returns 503 before the browser's 15 s abort. The browser has one POST only.
3. UI marks the mutation outcome unknown and reconciles via case detail/analysis version/job state.
4. If the server accepted it, the UI adopts server truth; if not, the operator explicitly retries. No automatic POST replay.

### 5.6 IdP/session-store outage

1. PostgreSQL or the IdP becomes unavailable.
2. Gateway cannot verify/extend identity.
3. Authenticated API requests return 503 `SYSTEM.WORKSTATION_UNAVAILABLE`; no anonymous fallback and no redirect loop.
4. Existing protected views are cleared or marked unavailable; recovery occurs only after the dependency is healthy.

## 6. Security test matrix (minimum for future milestones)

| Area | Minimum evidence | Milestone |
|---|---|---|
| OIDC login/callback | **M1 IdP probe:** PKCE S256, matching state/nonce, exact issuer/audience, exact redirect, disabled implicit/password flows. Gateway state cookie, replay and callback tests remain M2. | M1 partial / M2 |
| Session/cookie | Attributes, rotation, idle/absolute expiry, revocation, multiple sessions, replay old cookie. | M2 |
| CSRF/origin | Cross-site/missing/wrong origin/token; GET logout; token from another session. | M2/M6 |
| Revalidation/revocation | Disable, role removal, session revoke, back-channel logout, IdP outage. | M3/M5 |
| Identity assertion | Audience, expiry, method/URL/body binding, replay cache, key rotation, forged headers. | M3/M5 |
| Direct access | Host, container-to-container and loopback calls without gateway/assertion. | M5 |
| Proxy fidelity | gzip/br, PNG/report bytes, Content-Length, Content-Disposition, multipart, streaming. | M3/M6 |
| Timeout/outcome | Delayed upstream, single POST, no auto-replay, reconciliation. | M3/M6 |
| Logging/privacy | No query strings, codes, state, nonce, tokens, cookies or bodies. | M6 |
| Failure modes | Session-store/IdP/backend outage; 503 not 401; no anonymous fallback. | M5/M6 |
| Regression | Current 197-test baseline plus browser auth acceptance. | Every milestone |

## 7. M1 local infrastructure evidence

M1 verifies the following local, synthetic-only controls. They reduce local development risk but do not satisfy a gateway or production requirement by themselves.

| Control | M1 evidence | Remaining gap |
|---|---|---|
| OIDC discovery/issuer | Exact issuer `http://127.0.0.1:8080/realms/cathlab`; auth/token/JWKS/introspection/end-session endpoints present. | Gateway discovery pinning and callback validation are M2. |
| Authorization Code + PKCE | Real Chromium probe completed code flow with `S256`, matching `state`, matching `nonce`, and validated ID/access token signatures, issuer, audience and operator role. | The probe owns its state/nonce/PKCE, not the gateway's transaction cookie. Negative callback/replay tests are M2. |
| Client restrictions | Confidential client; standard flow enabled; implicit, direct password and service-account flows disabled; exact redirect and post-logout URIs; audience mapper present. | Gateway client authentication, token storage and logout orchestration are M2. |
| Registration/MFA | Registration disabled; conditional TOTP flow present. | No synthetic user is enrolled; `acr`/`amr` enforcement and a live MFA sign-in are M2/M6. |
| Brute force/passwords | Five failures lock `operator.two`; reset restores sign-in; SCRAM-SHA-256 password hashes; length/history/not-username policy. | Gateway rate limits and account-lifecycle operations are not implemented. |
| SSO/logout | SSO session persists across a second authorization request; RP-initiated logout returns to the exact post-logout URI and invalidates the token; post-logout `prompt=none` requires sign-in. | Session cookie/CSRF/POST-only gateway logout and multiple-session revocation are M2/M6. |
| Database isolation | Separate databases/owners; no `CONNECT` for `cine_gateway` to `keycloak`, `cine_clinical` or `postgres`; gateway DDL denied and DML allowed only in the empty `gateway` schema. | Session tables, row-level ownership and gateway/session queries do not exist yet. |
| Secret handling | Generated secrets are ignored; placeholders only in tracked files; 11 secret names scanned against tracked/untracked text and both container logs with zero hits. | Production secret store, rotation, backup and access ownership are unresolved. |
| Exposure | Keycloak only `127.0.0.1:8080`; management `9000` and PostgreSQL `5432` unpublished; private backend network; `no-new-privileges`. | HTTP/TLS, HA, host hardening, firewall/ops network and production certificates are unresolved. |

The M1 probe is **IdP-only** and cannot be cited as gateway login, session, CSRF, clinical authorization or real-backend evidence. The preserved mock remains a contract fixture and has no auth/ownership checks.

## 8. Residual risks and explicit non-goals

- A compromised gateway or IdP remains high impact; this design limits but does not eliminate that risk.
- Browser malware, a compromised workstation or a malicious operator with valid credentials is not fully mitigated by server-side auth.
- IdP revalidation has an interval; immediate revocation depends on back-channel events or IdP-side session termination. The accepted interval and back-channel support must be confirmed for the chosen IdP.
- Session-store compromise can expose active session hashes/metadata; raw IDs are not stored, but incident response and key rotation are required.
- Clinical correctness, image integrity and reporting validity remain backend/clinical validation concerns; auth does not establish them.
- No production TLS/CA, HSM/KMS, WAF, DLP, SIEM, regulatory retention or institutional policy is approved by this document.
- M1 runs Keycloak with `start-dev`, `sslRequired=none`, loopback HTTP and a local PostgreSQL volume. It is not hardened, highly available, backed up or suitable for production. PostgreSQL uses image-default `trust` for local-socket/loopback connections inside the container; other containers use SCRAM-SHA-256 and no host port is published. TLS is disabled locally.
- TOTP is configured as a conditional factor but no synthetic user is enrolled; MFA is not proven end-to-end in M1.
- Polling, playback and automatic refresh must not keep a session alive. M1 cannot enforce this because no gateway session exists; M2 must define which requests update `last_seen_at`.
- The current bootstrap validator accepts an absolute HTTPS URL and cannot distinguish a gateway login URL from an IdP authorization URL by syntax. Deployment configuration/tests must enforce the gateway origin; this is an M2/M4 gap.
- Gateway-generated CSRF/origin failures are not clinical case-ownership failures and must not reuse `AUTHZ.NOT_OWNER` or invent `AUTH.FORBIDDEN`; the exact contract-compatible code remains open (CI-35).
- The current mock and fixture mode do not implement auth/ownership and cannot be cited as authorization evidence.
- `AUTH.FORBIDDEN` is not a frozen reason-registry code and is not part of this design. Only contract-documented HTTP-level codes may be used unless the owner approves a registry change.


## 9. M2 executed controls and residual scope - 2026-12-15

[AUTH_M2_ACCEPTANCE.md](AUTH_M2_ACCEPTANCE.md), implementation 24d015d, records 84 additional real HTTP/PostgreSQL tests and 10 actual gateway/Keycloak browser checks. Independent M1 permission defects and remediation are in AUTH_M1_AUDIT.md.

| Threat | M2 executed evidence | Residual scope |
|---|---|---|
| Login CSRF/replay/concurrent exchange | Browser binding + atomic expiring transaction, state/nonce/S256, wrong-browser and callback race tests | Same-browser newer login supersedes an older pending login; rate limits M6 |
| Forged/mixed identity | Established signature/issuer/audience/azp/nonce/time/at_hash/auth_time validation, algorithm/key negatives, approved roles only | Other provider profiles/MFA policy and account-lifecycle proof remain external/M5/M6 |
| Fixation/session theft | Rotated 256-bit opaque IDs, hash-only storage, fixed cookie attributes and HttpOnly actual browser proof | Contract prevents __Host-; production TLS/host policy remains open |
| CSRF/cross-origin mutation | Session-bound token, exact Origin/Sec-Fetch-Site/JSON checks and cross-session negatives | Future clinical proxy must preserve these; CI-35 clinical error code open |
| Idle extension/revoked-cookie replay | Polling/GETs do not touch activity; server expiry, absolute cap, independent sessions and immediate local revocation | Frontend action integration and periodic provider revalidation remain M3/M4/M5 |
| Infrastructure loss | Actual DB connection refusal and fake IdP HTTP outages/timeouts fail closed; provider logout failure preserves local logout | Local valid /me sessions do not periodically revalidate yet; shared-service failover/HA not tested |
| Secret/log disclosure | Encrypted server payloads, restricted ignored files, captured-log test, real gateway log scan and staged secret scan | Production key rotation, retention, SIEM and container OS/supply-chain hardening remain open |
| Restart/storage loss | Real container/process restart retains browser session/CSRF; migrations/checksums/least privilege verified | Multi-instance stress, backups, failover and rotation recovery remain unverified |

Clinical case authorization, identity assertions, proxy byte fidelity, direct backend denial and full frontend recovery remain unimplemented. No MFA enrollment, clinical safety/regulatory or production security approval is implied.


## 10. M3 verified synthetic boundary - 2026-12-15

M3 9a8ab1b / AUTH_M3_ACCEPTANCE.md adds 103 genuine HTTP negatives/positives to the retained 84 auth tests; all 197 original regressions also pass. Applicable live checks: 10 M2 and 11 M3, all exit 0.

| Threat | Executed M3 control/evidence | Remaining scope |
|---|---|---|
| Anonymous/revoked identity reaches clinical APIs | Session before contact and after pending body; health/reason registry protected | Advanced provider revalidation is future work |
| Browser identity/header spoofing | Only server session signs; Cookie/Authorization/identity/forwarding/hop headers stripped | Real backend protocol/peer TLS agreement open |
| Forged/reused/misbound service request | Dedicated RS256, issuer/audience/time/jti/method/raw-target/body/header checks; atomic durable/concurrent replay rejection | Synthetic profile only; no production rotation/HA/rollback recovery approval |
| Cross-owner case/resource access | Separate fixture ownership across acquisitions/frames/jobs/artifacts; admin denied too | Original shared mock is not authorization evidence; actual clinical backend remains unverified |
| Wrong upstream silently ignores assertion | Required verified-profile compatibility acknowledgement, unaware-upstream negative | Marker is not cryptographic peer authentication |
| Upload CSRF/oversize/path/SSRF | Exact Origin/token/Sec-Fetch, multipart bytes retained, fixed origin + frozen policy, bounded D spooling/admission | CI-35 generic denial representation; CI-41 identifier/payload bounds |
| Artifact corruption/cookie injection | Raw PNG/report/compressed/conditional/error byte tests, no Set-Cookie/redirect leakage | Backend medical meaning, full-size throughput and load not established |
| Timeout replay/resource leak | Total DB-through-delivery deadline, unknown mutation commits once, failed/disconnected streams close resources and log abort outcome | M4 reconciliation/longer paired budgets and production overload handling |
| Sensitive log disclosure | Captured HTTP and live gateway scans: no secrets, assertions, callbacks, raw query/body or internal URLs | Retention/access/SIEM remain future operational decisions |

M3 has no complete clinical frontend, periodic IdP lifecycle revalidation, actual clinical authorization or deployment acceptance. C space remains constrained; temporary data was kept on D with no unrelated cleanup or system-setting changes.

## M4 frontend boundary — 2026-12-16

| Threat | Implemented mitigation | Evidence / remaining boundary |
|---|---|---|
| Clinical request before identity/bootstrap | Sequential gateway /me + /bootstrap gate; no protected startup background traffic | Actual HTTP browser + Node bootstrap tests |
| Missing CSRF or multipart corruption | Central header from memory; native FormData boundary; same-origin path restriction | Actual gateway JSON/multipart hashes and denial tests |
| Old user response after expiry/navigation/logout | Independent auth generation plus existing case/series/version generation; 401 includes images/prefetch; abort and purge | Delayed extraction/user switch, image/poll/playback tests |
| Cross-tab/history restored protected screen | Event-only BroadcastChannel; synchronous pagehide clearing; BFCache reload; blur/hidden conceal and fresh foreground checks | Cross-tab/Back tests; Chromium local synthetic evidence only |
| Background work extends session | Trusted explicit events only; one-minute throttle; no renewal timer | Server last-seen comparisons; idle/absolute tests |
| Gateway rejection masquerades as clinical ownership | Only explicit backend AUTHZ.NOT_OWNER removes owned case; generic HTTP denial neutral | Bare 403 frame and invalid-CSRF tests; CI-35 contract remains open |
| Infrastructure failure causes login loops or false local logout | Explicit sign-in, no forced redirect; fail-closed startup; retain unsuccessful logout; unknown mutation outcome unreplayed | 503/bootstrap/logout/stream/timeout tests |
| Synthetic backend invents clinical success | Read-only capability notice and disabled unsupported product operations; CI-08 safeguards retained | Capability inventory; transport probes explicitly separate from product workflow |

No production security, real backend authorization, institutional IdP lifecycle revalidation, cross-browser/BFCache universality, prevention of OS screenshots or revocation of downloaded files is claimed. CSP still requires inline styles for existing Plotly; scripts do not permit unsafe-eval. Local HTTP loopback acceptance is not production TLS acceptance.
