# Independent M1 audit — 2026-12-15

Reviewed commits fb46de1..c640431 and live configuration, not only the prior report. Baseline clean on dicom-2, five local commits ahead of origin; no push.

## Findings and remediation

- High (local secret access): Windows generator inherited Authenticated Users Modify and Users Read permissions. Added protect-secrets.ps1; generation restricts the directory before writing. Applied to existing secrets without rotating or resetting the database. Observed only current user, SYSTEM and Administrators FullControl afterward. Past exposure cannot be ruled out; rotate before shared/non-synthetic use.
- Medium (least privilege): runtime inherited TEMP on cine_auth from PUBLIC. Revoke added to initialization and applied to existing database. has_database_privilege(cine_gateway,cine_auth,TEMP) now false. No data reset.

## Independent evidence

Compose config --quiet exit 0. Running pinned PostgreSQL 18.7 and Keycloak 26.8.2 digests match compose. Healthy services; PostgreSQL unpublished on internal network, Keycloak only 127.0.0.1:8080; management unpublished. Named database volume persists. Roles are NOSUPERUSER/NOCREATEDB/NOCREATEROLE/NOREPLICATION/NOBYPASSRLS. Gateway lacks schema CREATE and other database CONNECT. Initial gateway schema has zero tables.

Reran node infra/auth/scripts/verify-oidc.mjs: 18 PASS lines, process exit 0. Actual browser authorization code + S256, issuer/JWKS, realm/users/roles, confidential client, exact redirects, rejected password/implicit/no-PKCE flows, signature/audience/nonce, introspection, SSO, logout/revocation, brute-force reset verified. This probe is infrastructure evidence, not M2 gateway evidence.

Secrets ignored; templates contain placeholders. Conditional TOTP is configured but not enrolled: no MFA claim. Development HTTP/sslRequired none, local bootstrap admin, operational key rotation, HA, backups, production TLS and institutional identity remain future requirements, not production acceptance. Existing improved mock, frozen contract and UI are unchanged by remediation.

Resources before M2: C approximately 4.84 GiB free, D 257.6 GiB; Docker 12 CPUs/7.9 GB, Keycloak approximately 527 MiB and PostgreSQL 52 MiB. Docker data relocated to D. No M1 blockers remain for isolated synthetic M2 development.

Repeat-invocation verification exposed PowerShell Set-Acl audit privilege dependence. Switched to a fresh DACL-only descriptor through FileSystemAclExtensions.SetAccessControl; two consecutive invocations exit 0, preserving the three intended principals.
