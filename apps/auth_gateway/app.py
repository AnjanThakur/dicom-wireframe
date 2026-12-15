"""M2 authentication boundary only. No clinical proxy or clinical application assets."""
import json
import logging
import secrets
import time
from cryptography.fernet import Fernet
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, RedirectResponse, HTMLResponse
from authlib.integrations.base_client import OAuthError
from joserfc.errors import JoseError
from .config import Settings
from .security import opaque, digest, valid_opaque, return_target
from .store import Store
from .oidc import OIDC, InvalidIdentity, ProviderUnavailable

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
            if request.headers.get("host") != s.public_origin.split("://",1)[1]:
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
        response.headers["Content-Security-Policy"] = "default-src 'none'; connect-src 'self'; frame-ancestors 'none'; form-action 'self'"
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

    async def session(request):
        sid = request.cookies.get("session", "")
        if not valid_opaque(sid):
            raise SessionExpired()
        row = await store.get(digest(sid), clock())
        if not row:
            raise SessionExpired()
        return row

    def csrf(request, row):
        value = request.headers.get("X-CSRF-Token", "")
        if (request.headers.get("origin") != s.public_origin
            or request.headers.get("sec-fetch-site", "same-origin") != "same-origin"
            or request.headers.get("content-type", "").split(";",1)[0].lower() != "application/json"
            or not valid_opaque(value) or not secrets.compare_digest(digest(value), row["csrf_hash"])):
            raise Denied(403)

    @app.get("/")
    async def index():
        return HTMLResponse('<!doctype html><html lang="en"><title>CathLab authentication</title><h1>CathLab authentication gateway</h1><p>Synthetic M2 verification only. Clinical workspace integration is pending.</p><a href="/auth/login">Sign in</a></html>')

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
        row = {**identity, "id_hash":digest(sid), "created_at":now, "last_seen_at":now,
               "idle_expires_at":min(now+s.idle_seconds,absolute),"absolute_expires_at":absolute,
               "revalidated_at":now,"csrf_hash":digest(token),"csrf_encrypted":seal(token),
               "id_token_encrypted":seal(identity["id_token"])}
        del row["id_token"]
        old = request.cookies.get("session", "")
        await store.create(row, digest(old) if valid_opaque(old) else None)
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
        row = await session(request)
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

    # Explicitly unavailable until M3: never expose clinical data through M2.
    @app.api_route("/api/v1/{path:path}", methods=["GET","POST","PUT","PATCH","DELETE"])
    async def deferred(request: Request, path: str):
        await session(request)
        return JSONResponse({"detail":"Not implemented."}, status_code=404)

    return app
