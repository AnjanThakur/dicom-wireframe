"""Lifecycle regressions against the signed test provider and PostgreSQL."""

from concurrent.futures import ThreadPoolExecutor

from apps.auth_gateway.oidc import LOGOUT_EVENT
from apps.auth_gateway.security import opaque


def go_due(h):
    h.now += h.settings.revalidation_seconds + 1


def logout_claims(h, **target):
    now = int(h.now)
    return {"iss": h.fake.issuer, "aud": h.settings.client_id, "iat": now, "exp": now + 90,
            "jti": opaque(), "events": {LOGOUT_EVENT: {}}, **target}


def notify(h, token):
    return h.client.post("/auth/backchannel-logout", data={"logout_token": token})


def test_role_change_refreshes_session_and_removal_revokes_it(h):
    h.fake.roles = ["operator", "admin"]
    assert h.login().status_code == 303
    original = h.rows()[0]
    assert original["refresh_encrypted"] not in h.fake.sensitive
    assert h.client.get("/api/v1/me").json()["roles"] == ["admin", "operator"]
    h.fake.roles = ["operator"]
    go_due(h)
    assert h.client.get("/api/v1/me").json()["roles"] == ["operator"]
    current = h.rows()[0]
    assert current["refresh_encrypted"] != original["refresh_encrypted"]
    assert current["last_seen_at"] == original["last_seen_at"]
    h.fake.roles = []
    go_due(h)
    assert h.client.get("/api/v1/me").status_code == 401
    assert h.rows()[0]["refresh_encrypted"] is None


def test_disabled_provider_account_expires_gateway_session(h):
    assert h.login().status_code == 303
    h.fake.mode = "account_disabled"
    go_due(h)
    assert h.client.get("/bootstrap").status_code == 401
    assert h.rows()[0]["revoke_reason"] == "provider_revalidation"


def test_due_session_fails_closed_during_outage_and_refreshes_on_recovery(h):
    assert h.login().status_code == 303
    old = h.rows()[0]
    h.fake.mode = "discovery_down"
    go_due(h)
    assert h.client.get("/api/v1/me").status_code == 503
    assert h.rows()[0]["revalidated_at"] == old["revalidated_at"]
    h.fake.mode = "valid"
    assert h.client.get("/api/v1/me").status_code == 200
    assert h.rows()[0]["revalidated_at"] > old["revalidated_at"]


def test_concurrent_requests_rotate_one_credential(h):
    assert h.login().status_code == 303
    go_due(h)
    session_cookie = h.client.cookies.get("session")

    def read_identity(_):
        with h.new_client() as client:
            client.cookies.set("session", session_cookie)
            return client.get("/api/v1/me").status_code

    with ThreadPoolExecutor(max_workers=4) as pool:
        assert list(pool.map(read_identity, range(4))) == [200] * 4
    assert h.fake.refreshes == 1


def test_backchannel_targets_session_and_replayed_notice_is_idempotent(h):
    assert h.login().status_code == 303
    sid = h.fake.sid
    h.fake.sid = "other-provider-session"
    with h.new_client() as other:
        assert h.login(other).status_code == 303
        token = h.fake.sign(logout_claims(h, sub=h.fake.subject, sid=sid))
        assert notify(h, token).status_code == 200
        assert notify(h, token).status_code == 200
        assert h.client.get("/api/v1/me").status_code == 401
        assert other.get("/api/v1/me").status_code == 200
        assert len([row for row in h.rows() if row["revoked_at"] is not None]) == 1


def test_backchannel_requires_signed_event_and_blocks_stale_callback(h):
    callback = h.begin()
    claims = logout_claims(h, sid=h.fake.sid)
    assert notify(h, h.fake.sign({**claims, "events": {}})).status_code == 400
    assert notify(h, h.fake.sign({**claims, "nonce": opaque()})).status_code == 400
    assert notify(h, h.fake.sign(claims, "signature")).status_code == 400
    assert notify(h, h.fake.sign(claims)).status_code == 200
    assert h.client.get(callback).status_code == 400
    assert h.rows() == []
