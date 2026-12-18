import concurrent.futures
import json
import logging
import time
from dataclasses import replace
from urllib.parse import parse_qs, urlencode, urlsplit
import httpx
import psycopg
import pytest
from cryptography.fernet import Fernet
from apps.auth_gateway.config import Settings
from apps.auth_gateway.security import digest, opaque, return_target
from .conftest import Server
from apps.auth_gateway.app import create_app


def test_login_pkce_cookie_identity_and_database(h):
    response=h.login()
    assert response.status_code==303
    cookies=response.headers.get_list("set-cookie")
    session_cookie=next(c for c in cookies if c.startswith("session="))
    for attr in ("Secure","HttpOnly","Path=/","SameSite=lax"):
        assert attr.lower() in session_cookie.lower()
    assert "domain=" not in session_cookie.lower()
    assert h.fake.received_verifier
    me=h.client.get("/api/v1/me")
    assert me.status_code==200
    assert set(me.json())=={"user_id","display_name","roles"}
    assert me.json()["roles"]==["operator"]
    assert me.json()["user_id"]=="oidc:"+digest(json.dumps([h.fake.issuer,h.fake.subject],separators=(",",":")))
    raw=h.client.cookies.get("session")
    row=h.rows()[0]
    assert row["id_hash"]==digest(raw)
    assert raw not in str(row)
    for secret in h.fake.sensitive:
        assert secret not in str(row)
    assert "csrf_token" in h.client.get("/bootstrap").json()
    assert me.headers["cache-control"]=="no-store"
    assert me.headers["referrer-policy"]=="no-referrer"


@pytest.mark.parametrize("mode",["signature","issuer","audience","nonce","expired","future_iat","future_nbf",
                                  "missing_sub","empty_sub","azp","multiple_audience","access_subject",
                                  "access_audience","access_expired","access_signature","algorithm","none","unknown_key","at_hash","old_auth_time","missing_auth_time"])
def test_invalid_signed_identity_never_creates_session(h,mode):
    callback=h.begin(); h.fake.mode=mode
    assert h.client.get(callback).status_code==400
    assert h.client.get("/api/v1/me").status_code==401
    assert h.rows()==[]
    assert h.client.get(callback).status_code==400
    assert h.fake.exchanges==1


@pytest.mark.parametrize("roles,expected",[(["unknown"],None),([],None),(["admin","unknown"],["admin"]),(["admin","operator"],["admin","operator"])])
def test_only_explicit_approved_roles(h,roles,expected):
    h.fake.roles=roles
    r=h.login()
    if expected is None:
        assert r.status_code==400 and h.rows()==[]
    else:
        assert r.status_code==303
        assert h.client.get("/api/v1/me").json()["roles"]==expected


@pytest.mark.parametrize("target",["https://evil.invalid/","//evil.invalid/","/\\evil.invalid/","/%2f%2fevil.invalid/",
                                   "/%252f%252fevil.invalid/","/%5cevil.invalid/","/%0d%0aLocation:evil", "/a#fragment","/auth/login", "/%09evil", "relative", "/a/../auth/login", "/%2e/auth/login", "/"+"x"*2048])
def test_unsafe_return_targets_rejected_before_transaction(h,target):
    assert h.client.get("/auth/login",params={"return_to":target}).status_code==400
    assert h.rows("login_transactions")==[]


def test_valid_return_target_round_trip(h):
    callback=h.begin(target="/workspace?case=synthetic")
    assert h.client.get(callback).headers["location"]=="/workspace?case=synthetic"


@pytest.mark.parametrize("mutation",["missing_state","wrong_state","missing_binding","wrong_binding","duplicate_state","expired","provider_error","missing_code"])
def test_transaction_binding_and_expiry(h,mutation):
    callback=h.begin()
    parts=urlsplit(callback); q=parse_qs(parts.query)
    if mutation=="missing_state": del q["state"]
    if mutation=="wrong_state": q["state"]=[opaque()]
    if mutation=="missing_binding": h.client.cookies.delete("login_binding")
    if mutation=="wrong_binding":
        h.client.cookies.delete("login_binding")
        h.client.cookies.set("login_binding",opaque(),domain="127.0.0.1",path="/auth")
    if mutation=="duplicate_state": q["state"].append(opaque())
    if mutation=="expired": h.now+=601
    if mutation=="provider_error": q["error"]=["access_denied"]
    if mutation=="missing_code": del q["code"]
    url=parts._replace(query=urlencode(q,doseq=True)).geturl()
    assert h.client.get(url).status_code==400
    assert not h.rows()
    assert h.fake.exchanges==0


def test_wrong_browser_cannot_consume_transaction(h):
    callback=h.begin()
    with h.new_client() as other:
        assert other.get(callback).status_code==400
    assert len(h.rows("login_transactions"))==1
    assert h.client.get(callback).status_code==303


def test_concurrent_callback_atomic_single_use(h):
    callback=h.begin()
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        results=list(pool.map(lambda _:h.client.get(callback).status_code,range(2)))
    assert sorted(results)==[303,400]
    assert h.fake.exchanges==1
    assert len(h.rows())==1
    assert h.client.get(callback).status_code==400


def test_fixation_rotation_revokes_old_session(h):
    assert h.login().status_code==303
    old=h.client.cookies.get("session")
    assert h.login().status_code==303
    new=h.client.cookies.get("session")
    assert new!=old
    with h.new_client() as replay:
        replay.cookies.set("session",old,domain="127.0.0.1",path="/")
        assert replay.get("/api/v1/me").status_code==401
    assert h.client.get("/api/v1/me").status_code==200
    assert sum(r["revoked_at"] is not None for r in h.rows())==1


def test_independent_sessions_csrf_and_local_revocation(h):
    assert h.login().status_code==303
    old=h.client.cookies.get("session")
    with h.new_client() as other:
        assert h.login(other).status_code==303
        wrong=h.headers(other)
        assert h.client.post("/auth/logout",headers=wrong,json={}).status_code==403
        assert h.client.post("/auth/logout",headers=h.headers(),json={}).status_code==200
        assert other.get("/api/v1/me").status_code==200
    with h.new_client() as replay:
        replay.cookies.set("session",old,domain="127.0.0.1",path="/")
        assert replay.get("/api/v1/me").status_code==401


@pytest.mark.parametrize("kind",["missing_origin","null_origin","wrong_origin","cross_site","missing_csrf","wrong_csrf","form_content"])
def test_csrf_denial_has_no_mutation(h,kind):
    h.login(); headers=h.headers()
    if kind=="missing_origin": headers.pop("origin")
    if kind=="null_origin": headers["origin"]="null"
    if kind=="wrong_origin": headers["origin"]="https://evil.invalid"
    if kind=="cross_site": headers["sec-fetch-site"]="cross-site"
    if kind=="missing_csrf": headers.pop("X-CSRF-Token")
    if kind=="wrong_csrf": headers["X-CSRF-Token"]=opaque()
    if kind=="form_content": headers["content-type"]="application/x-www-form-urlencoded"
    assert h.client.post("/auth/logout",headers=headers,json={}).status_code==403
    assert h.fake.logout_calls==0
    assert h.client.get("/api/v1/me").status_code==200
    assert h.rows()[0]["revoked_at"] is None


def test_logout_post_only(h):
    h.login()
    assert h.client.get("/auth/logout").status_code==405
    assert h.client.get("/api/v1/me").status_code==200


@pytest.mark.parametrize("kind",["provider_503","provider_stopped"])
def test_local_logout_survives_provider_outage(h,kind):
    h.login(); headers=h.headers(); sid=h.client.cookies.get("session")
    if kind=="provider_503": h.fake.mode="logout_down"
    else: h.provider.stop()
    r=h.client.post("/auth/logout",headers=headers,json={})
    assert r.status_code==200 and h.rows()[0]["revoked_at"] is not None
    assert "Max-Age=0" in r.headers["set-cookie"]
    with h.new_client() as replay:
        replay.cookies.set("session",sid,domain="127.0.0.1",path="/")
        assert replay.get("/api/v1/me").status_code==401


def test_polling_bootstrap_and_get_requests_do_not_extend_idle(h):
    h.login(); row=h.rows()[0]
    for seconds in (300,600,899):
        h.now=row["created_at"]+seconds
        assert h.client.get("/api/v1/me").status_code==200
        assert h.client.get("/bootstrap").status_code==200
    assert h.rows()[0]["last_seen_at"]==row["last_seen_at"]
    h.now=row["created_at"]+900
    r=h.client.get("/api/v1/me")
    assert r.status_code==401 and r.json()["error"]["code"]=="AUTH.SESSION_EXPIRED"


def test_explicit_activity_extends_idle_only_to_absolute_limit(h):
    h.login(); row=h.rows()[0]; headers=h.headers()
    for t in range(800,28800,800):
        h.now=row["created_at"]+t
        assert h.client.post("/auth/activity",headers=headers,json={}).status_code==200
    assert h.rows()[0]["idle_expires_at"]<=row["absolute_expires_at"]
    h.now=row["absolute_expires_at"]
    assert h.client.get("/api/v1/me").status_code==401


def test_gateway_restart_preserves_session_and_csrf(h):
    h.login(); identity=h.client.get("/api/v1/me").json(); headers=h.headers()
    h.restart()
    assert h.client.get("/api/v1/me").json()==identity
    assert h.client.post("/auth/activity",headers=headers,json={}).status_code==200


@pytest.mark.parametrize("mode",["discovery_down","token_down","jwks_down","metadata_issuer","metadata_endpoint","client_rejected","token_slow"])
def test_provider_failure_is_fail_closed_no_session_or_replay(h,mode):
    callback=h.begin(); h.fake.mode=mode
    r=h.client.get(callback)
    assert r.status_code==503
    assert r.json()["error"]["code"]=="SYSTEM.WORKSTATION_UNAVAILABLE"
    assert h.rows()==[]
    h.fake.mode="valid"
    assert h.client.get(callback).status_code==400


def test_postgres_connection_outage_fails_closed(h):
    from psycopg.conninfo import conninfo_to_dict, make_conninfo
    h.login()
    original = h.settings
    params=conninfo_to_dict(h.dsn); params["port"]="1"
    h.settings=replace(h.settings,database_url=make_conninfo(**params))
    h.restart()
    r=h.client.get("/api/v1/me")
    assert r.status_code==503 and r.json()["error"]["code"]=="SYSTEM.WORKSTATION_UNAVAILABLE"
    assert h.client.get("/auth/login").status_code==503
    h.settings = original
    h.restart()
    assert h.client.get("/api/v1/me").status_code == 200


def test_auth_audit_logs_do_not_contain_sensitive_values(h,caplog):
    caplog.set_level(logging.INFO,logger="cine.auth")
    callback=h.begin(); assert h.client.get(callback).status_code==303
    sid=h.client.cookies.get("session"); headers=h.headers()
    assert h.client.post("/auth/logout",headers=headers,json={}).status_code==200
    # Include injected query/header values and a rejected replay.
    marker="DO_NOT_LOG_SYNTHETIC_SECRET"
    h.client.get("/auth/callback",params={"code":marker,"state":marker},headers={"Authorization":"Bearer "+marker})
    messages="\n".join(r.getMessage() for r in caplog.records)
    assert messages
    for sensitive in [sid,headers["X-CSRF-Token"],marker,*h.fake.sensitive]:
        assert sensitive not in messages
    assert "login_succeeded" in messages and "session_revoked" in messages


def test_runtime_database_least_privilege(database):
    dsn,_=database
    with psycopg.connect(dsn) as conn:
        assert conn.execute("SELECT has_database_privilege(current_user,current_database(),'TEMP')").fetchone()==(False,)
        assert conn.execute("SELECT has_schema_privilege(current_user,'gateway','CREATE')").fetchone()==(False,)
        assert conn.execute("SELECT has_table_privilege(current_user,'gateway.schema_migrations','UPDATE')").fetchone()==(False,)
        for name in ("keycloak","cine_clinical","cine_auth"):
            if name=="cine_auth": continue  # M1 intentionally grants own runtime DB too.
            assert conn.execute("SELECT has_database_privilege(current_user,%s,'CONNECT')",(name,)).fetchone()==(False,)
    for sql in ("CREATE TEMP TABLE forbidden(x int)","CREATE TABLE gateway.forbidden(x int)","DELETE FROM gateway.schema_migrations"):
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            with psycopg.connect(dsn) as conn: conn.execute(sql)


@pytest.mark.parametrize("field,value",[("public_origin","http://127.0.0.1:8443"),("issuer","http://127.0.0.1:8080/fake"),
                                         ("internal_origin","http://provider:8080"),("database_url","postgresql://u:p@db/auth?sslmode=disable")])
def test_production_rejects_insecure_development_settings(field,value):
    values=dict(public_origin="https://workstation.example",issuer="https://identity.example/oidc",client_id="c",client_secret="s",
                database_url="postgresql://u:p@db/auth?sslmode=verify-full",sealing_key=Fernet.generate_key().decode())
    values[field]=value
    with pytest.raises(ValueError): Settings(**values)


def test_no_clinical_proxy_or_public_ops_listener(h):
    assert h.client.get("/ops/health").status_code==404
    assert h.client.get("/api/v1/health").status_code==401
    h.login()
    assert h.client.get("/api/v1/health").status_code==404


def test_configurable_id_token_role_source(h):
    # Providers with opaque access tokens can map approved roles into their
    # signed ID token. No provider-specific endpoints or unverified claims.
    h.settings=replace(h.settings,role_token="id_token",role_claim="roles")
    h.restart()
    original=h.fake.sign
    def sign(claims,mode=""):
        if "realm_access" not in claims: claims["roles"]=["operator"]
        return original(claims,mode)
    h.fake.sign=sign
    assert h.login().status_code==303
    assert h.client.get("/api/v1/me").json()["roles"]==["operator"]


def test_expired_transaction_cleanup_and_pending_login_restart(h):
    old=h.begin()
    h.now+=601
    assert h.client.get("/auth/login").status_code==303
    assert len(h.rows("login_transactions"))==1
    assert h.client.get(old).status_code==400
    # Return the controlled session clock to actual IdP token time.
    h.now=time.time()
    callback=h.begin()
    h.restart()
    assert h.client.get(callback).status_code==303


def test_rejected_grant_is_consumed_without_retry(h):
    callback=h.begin(); h.fake.mode="grant_rejected"
    assert h.client.get(callback).status_code==400
    h.fake.mode="valid"
    assert h.client.get(callback).status_code==400
    assert h.rows()==[]
