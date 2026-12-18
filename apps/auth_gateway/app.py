"""Gateway identity, session lifecycle, and the authenticated clinical boundary."""
import asyncio
import json
import logging
import secrets
import time
from urllib.parse import parse_qsl
from cryptography.fernet import Fernet
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, RedirectResponse, Response
from authlib.integrations.base_client import OAuthError
from joserfc.errors import JoseError
from .config import Settings
from .security import opaque, digest, valid_opaque, return_target
from .store import Store
from .oidc import OIDC, InvalidIdentity, ProviderUnavailable
from .proxy import ClinicalProxy, ClinicalProxyMiddleware
from .workstation import install, WORKSTATION_CSP

log = logging.getLogger("cine.auth")
# Libraries must not emit URLs, callback parameters, tokens or provider bodies.
for name in ("httpx", "httpx2", "httpcore", "authlib", "uvicorn.access"):
    logging.getLogger(name).disabled = True
    logging.getLogger(name).setLevel(logging.CRITICAL)
    logging.getLogger(name).propagate = False


class Denied(Exception):
    def __init__(self, status=400):
        self.status = status


class SessionExpired(Exception):
    pass


def create_app(settings=None, *, clock=time.time):
    s = settings or Settings.from_environment()
    store, oidc, cipher = Store(s.database_url), OIDC(s), Fernet(s.sealing_key.encode())
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

    def seal(data):
        return cipher.encrypt(json.dumps(data, separators=(",",":")).encode()).decode()

    def open_seal(data):
        return json.loads(cipher.decrypt(data.encode()))

    def audit(event, request_id, status, **fields):
        # Only controlled events, random server request IDs and HTTP statuses.
        log.info(json.dumps({"time":int(time.time()),"event":event,"request_id":request_id,"status":status, **fields}))

    def error(status):
        if status == 401:
            data = {"error":{"code":"AUTH.SESSION_EXPIRED","message":"Your session has expired. Please sign in again."}}
        elif status == 503:
            data = {"error":{"code":"SYSTEM.WORKSTATION_UNAVAILABLE","message":"The workstation is temporarily unavailable. Please try again."}}
        else:
            # Outside the clinical API: no invented reason code (CI-35).
            data = {"detail":"Request rejected."}
        return JSONResponse(data, status_code=status)

    @app.middleware("http")
    async def boundary(request, call_next):
        request_id = secrets.token_hex(12)
        request.state.request_id = request_id
        try:
            host = request.headers.get("host")
            local_notification = (s.development and host == "gateway:8443"
                                  and request.method == "POST" and request.url.path == "/auth/backchannel-logout")
            if host != s.public_origin.split("://",1)[1] and not local_notification:
                response = error(400)
            else:
                response = await call_next(request)
        except Exception:
            # No exception repr/trace or request URL: upstream exceptions can contain secrets.
            audit("infrastructure_failure", request_id, 503)
            response = error(503)
        response.headers["Cache-Control"] = "no-store"
        response.headers["Pragma"] = "no-cache"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Content-Security-Policy"] = WORKSTATION_CSP
        if not s.development:
            response.headers["Strict-Transport-Security"] = "max-age=31536000"
        response.headers["X-Request-ID"] = request_id
        route = request.scope.get("route")
        method = request.method if request.method in {"GET","POST","PUT","PATCH","DELETE","HEAD","OPTIONS"} else "OTHER"
        audit("request_complete", request_id, response.status_code,
              method=method, route=getattr(route,"path","unmatched"))
        return response

    @app.exception_handler(Denied)
    async def denied(request, exc):
        audit("authentication_or_csrf_denied", request.state.request_id, exc.status)
        return error(exc.status)

    @app.exception_handler(SessionExpired)
    async def expired(request, exc):
        return error(401)

    async def session(request, *, revalidate=True):
        sid = request.cookies.get("session", "")
        if not valid_opaque(sid):
            raise SessionExpired()
        row = await store.get(digest(sid), clock())
        if not row:
            raise SessionExpired()
        if revalidate and clock() - row["revalidated_at"] >= s.revalidation_seconds:
            # Bound provider work across concurrent requests with an advisory lock shared by replicas.
            try:
                row = await refresh_session(row["id_hash"])
            except Exception:
                audit("provider_revalidation_unavailable", request.state.request_id, 503)
                raise ProviderUnavailable() from None
            if not row:
                audit("provider_session_revoked", request.state.request_id, 401)
                raise SessionExpired()
        return row

    async def refresh_session(id_hash):
        async with store.refresh_lock(id_hash) as conn:
            now = clock()
            row = await store.active_row(conn, id_hash, now)
            if not row or now - row["revalidated_at"] < s.revalidation_seconds:
                return row
            try:
                encrypted = row["refresh_encrypted"]
                roles, credential = await oidc.refresh(open_seal(encrypted) if encrypted else None, row, now)
            except (JoseError, InvalidIdentity, KeyError, TypeError, ValueError):
                await store.revoke_row(conn, id_hash, clock(), "provider_revalidation")
                return None
            return await store.refreshed(conn, id_hash, roles, seal(credential), clock())

    def csrf(request, row, *, require_json=True):
        value = request.headers.get("X-CSRF-Token", "")
        if (request.headers.get("origin") != s.public_origin
            or request.headers.get("sec-fetch-site", "same-origin") != "same-origin"
            or (require_json and request.headers.get("content-type", "").split(";",1)[0].lower() != "application/json")
            or not valid_opaque(value) or not secrets.compare_digest(digest(value), row["csrf_hash"])):
            raise Denied(403)

    install(app, s, session, csrf)

    @app.get("/auth/login")
    async def login(request: Request):
        if any(len(request.query_params.getlist(k)) != 1 for k in request.query_params):
            raise Denied()
        try:
            target = return_target(request.query_params.get("return_to", "/"))
        except (ValueError, UnicodeError):
            raise Denied()
        state, nonce, verifier, binding = opaque(), opaque(), opaque(), opaque()
        now = clock()
        url = await oidc.authorization_url(state, nonce, verifier)
        await store.begin(digest(state), digest(binding), seal({"nonce":nonce,"verifier":verifier,"target":target}), now+s.transaction_seconds, now)
        response = RedirectResponse(url, status_code=303)
        response.set_cookie("login_binding", binding, max_age=s.transaction_seconds, path="/auth", secure=True, httponly=True, samesite="lax")
        audit("login_started", request.state.request_id, 303)
        return response

    @app.get("/auth/callback")
    async def callback(request: Request):
        params = request.query_params
        binding, state = request.cookies.get("login_binding", ""), params.get("state", "")
        if any(len(params.getlist(k)) != 1 for k in params) or not valid_opaque(state) or not valid_opaque(binding):
            raise Denied()
        payload = await store.consume(digest(state), digest(binding), clock())
        if not payload:
            raise Denied()
        if "error" in params or not params.get("code") or len(params["code"]) > 4096:
            raise Denied()
        transaction = open_seal(payload)
        try:
            identity = await oidc.exchange(params["code"], transaction, clock())
        except OAuthError as exc:
            if exc.error in {"invalid_grant", "access_denied", "invalid_request"}:
                raise Denied()
            raise ProviderUnavailable()
        except (JoseError, InvalidIdentity, KeyError, TypeError, ValueError):
            raise Denied()
        now, sid, token = clock(), opaque(), opaque()
        # Re-entering through provider SSO must not extend an older authentication
        # beyond the absolute limit. Retain provider auth_time separately as well.
        absolute = min(now+s.absolute_seconds, identity["auth_time"]+s.absolute_seconds)
        if absolute <= now:
            raise Denied()
        id_token, refresh = identity.pop("id_token"), identity.pop("refresh_token", None)
        if refresh is not None and (not isinstance(refresh, str) or not 0 < len(refresh) <= 16384):
            raise Denied()
        row = {**identity, "id_hash":digest(sid), "created_at":now, "last_seen_at":now,
               "idle_expires_at":min(now+s.idle_seconds,absolute),"absolute_expires_at":absolute,
               "revalidated_at":now,"csrf_hash":digest(token),"csrf_encrypted":seal(token),
               "id_token_encrypted":seal(id_token), "refresh_encrypted":seal(refresh) if refresh else None}
        old = request.cookies.get("session", "")
        if not await store.create(row, digest(old) if valid_opaque(old) else None):
            raise Denied()
        response = RedirectResponse(transaction["target"], status_code=303)
        response.set_cookie("session", sid, max_age=max(1,int(absolute-now)), path="/", secure=True, httponly=True, samesite="lax")
        response.delete_cookie("login_binding", path="/auth", secure=True, httponly=True, samesite="lax")
        audit("login_succeeded", request.state.request_id, 303)
        return response

    @app.get("/api/v1/me")
    async def me(request: Request):
        row = await session(request)
        return {key:row[key] for key in ("user_id","display_name","roles")}

    @app.get("/bootstrap")
    async def bootstrap(request: Request):
        row = await session(request)
        return {"auth_mode":"oidc", "sign_in_url":"/auth/login", "csrf_token":open_seal(row["csrf_encrypted"])}

    @app.post("/auth/activity")
    async def activity(request: Request):
        row = await session(request)
        csrf(request,row)
        if not await store.activity(row["id_hash"], clock(), s.idle_seconds):
            raise SessionExpired()
        return {"status":"ok"}

    @app.post("/auth/logout")
    async def logout(request: Request):
        row = await session(request, revalidate=False)
        csrf(request,row)
        await store.revoke(row["id_hash"], clock())
        audit("session_revoked", request.state.request_id, 200)
        try:
            success = await oidc.logout(open_seal(row["id_token_encrypted"]))
        except Exception:
            success = False
        if not success:
            audit("provider_logout_unavailable", request.state.request_id, 503)
        response = JSONResponse({"status":"signed_out"})
        response.delete_cookie("session", path="/", secure=True, httponly=True, samesite="lax")
        return response

    @app.post("/auth/backchannel-logout")
    async def backchannel_logout(request: Request):
        if request.headers.get("content-type", "").split(";", 1)[0].strip().lower() != "application/x-www-form-urlencoded":
            raise Denied()
        body = bytearray()
        try:
            async with asyncio.timeout(4):
                async for chunk in request.stream():
                    if len(body) + len(chunk) > 32768:
                        raise Denied()
                    body.extend(chunk)
            fields = parse_qsl(body.decode("ascii"), strict_parsing=True, max_num_fields=1)
            if len(fields) != 1 or fields[0][0] != "logout_token" or not fields[0][1]:
                raise Denied()
            jti, subject, provider_sid, issued = await oidc.validate_logout_token(fields[0][1], clock())
        except (JoseError, InvalidIdentity, KeyError, TypeError, ValueError):
            raise Denied() from None
        count = await store.revoke_provider(s.issuer, digest(jti), subject, provider_sid, issued, clock())
        audit("provider_logout", request.state.request_id, 200, revoked_sessions=count)
        return Response(status_code=200)

    engine=ClinicalProxy(s,session,csrf,SessionExpired,Denied)
    app.state.clinical_proxy=engine
    app.add_middleware(ClinicalProxyMiddleware,engine=engine)
    return app
