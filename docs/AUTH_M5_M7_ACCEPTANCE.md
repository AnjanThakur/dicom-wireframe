# Authentication lifecycle, security verification and workstation acceptance

## M5 identity lifecycle

The gateway refreshes due sessions through Keycloak. Fresh signed claims replace the previous roles, while session activity and absolute lifetime remain independent. PostgreSQL serializes credential rotation. An invalid grant, missing workstation role, expiration or signed provider logout revokes matching sessions. A temporary provider outage returns unavailable when the session is due for revalidation. The gateway also records signed logout IDs to prevent replay from revoking a newly established session.

Actual loopback Keycloak 26.8.2 and PostgreSQL 18.7 verification used two dedicated synthetic operator accounts. The live script completed these five checks.

| Check | Observed outcome |
| --- | --- |
| Separate operators | Sign-in through Keycloak and the gateway produced different identities in independent browser contexts. |
| Role changes and refresh | An added role appeared after refresh and disappeared after removal, with the operator role still available. Subsequent refreshes worked with rotation enabled. |
| Operator isolation | The second operator could neither list nor open the synthetic case created by the first. |
| Back-channel logout | Provider sign-out removed two sessions for the first operator. The second operator retained access. The database recorded two provider notifications and two sessions revoked by provider logout. |
| Account disablement | The disabled user lost access after provider revalidation. The second operator retained access. The test reverted the enabled state. |

Stopping the actual local Keycloak returned 503 both at gateway sign-in and at revalidation of a previously signed-in session. After restart on the same data directory, the existing session revalidated successfully and a new sign-in opened the previously stored synthetic study.

## M6 security and workstation checks

- The standalone Chromium regression run passed 140 scenarios. Focused browser checks also verified the new Studies and comparison views, including two acquisitions under a single case, frame changes, and fixed-height dialogs at 1280×720.
- All 58 workstation JavaScript tests and 13 standalone Python tests passed.
- The full gateway API run passed 201 of 206 tests. Five fixture assertions failed on the native Windows run. The fixture now uses the same clock as the test gateway and allows the native transport to reach the point where each deliberate delay starts. All five failures passed on rerun. That 13-test rerun also passed lifecycle, database recovery, and the overall request deadline check. Coverage of all 206 cases is the combined result of the full run and targeted rerun.
- Both npm's advisory scan and `pip-audit` on the pinned gateway runtime requirements reported zero known package findings in their databases at execution time.
- A separate audit of the standalone demo's installed dependencies reported 42 advisories for Pillow 12.3.0 and 14 for Starlette 0.41.3. The standalone demo and the gateway have separate dependency sets. The vendored Plotly.js 3.7.0 had no package results in OSV at the time of the check.
- The full authenticated Chromium run passed 30 of 31 cases. The prior-operator extraction case failed while switching operators. The test now waits for the old request to start and allows the new case to load on Windows. Both the extraction and case-list operator-switch cases then passed on rerun. Together the runs covered all 31 cases, including CSRF, case ownership, stale responses, logout, Back, cross-tab cleanup and browser-storage boundaries.

Trivy 0.77.0 scanned the project's public image references for Linux amd64 on 2026-12-16. The Python-tag result reported the same digest as the gateway Dockerfile. Counts represent scanner package and advisory entries. Deployable images require a fresh scan and review of fixes and applicability.

| Image | Critical | High | Total |
| --- | ---: | ---: | ---: |
| Keycloak 26.8.2 | 0 | 2 | 68 |
| PostgreSQL 18.7 | 2 | 111 | 543 |
| Python 3.14.2 slim gateway base | 6 | 123 | 550 |

The finished gateway image build, published-image remediation, institution-approved staging load, multi-node failover and complete browser platform validation remain release dependencies. The resulting development stack is suitable for synthetic workflow review. [Trivy image scanning](https://trivy.dev/docs/latest/target/container_image/).

## M7 handoff

The [auth and studies handoff](AUTH_HANDOFF.md) covers installation, migration ordering, account creation, role assignment, revocation, secret rotation, local verification and the open deployment dependencies. The workstation uses the intended side-by-side layout and existing case and acquisition APIs. The measured and simulated panels use the same synthetic frame and the chart reports the width change in pixels. Actual patient identity, DICOM retention, clinical review, operator authorization for shared patients and post-stent inputs require the approved backend and institutional infrastructure listed in that handoff.
