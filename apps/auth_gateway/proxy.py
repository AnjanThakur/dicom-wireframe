"""Pure ASGI clinical byte proxy: one deadline owns DB, spool, HTTP and delivery."""
import asyncio
import hashlib
import json
import logging
import secrets
import tempfile
import time
from email.message import Message
import httpx
from starlette.requests import Request, ClientDisconnect
from .assertions import Signer, REQUEST_HEADERS, RESPONSE_HEADERS, HOP
from .route_policy import canonical_path, match, query_allowed

log=logging.getLogger("cine.auth")
SECURITY=[(b"cache-control",b"no-store"),(b"pragma",b"no-cache"),(b"referrer-policy",b"no-referrer"),
          (b"x-content-type-options",b"nosniff"),(b"content-security-policy",b"default-src 'none'; frame-ancestors 'none'")]


class Rejected(Exception):
    def __init__(self,status,upload=False): self.status,self.upload=status,upload


class StreamAborted(RuntimeError):
    pass


def error_bytes(status,unknown=False,upload=False):
    if status==401:
        return json.dumps({"error":{"code":"AUTH.SESSION_EXPIRED","message":"Your session has expired. Please sign in again."}}).encode()
    if status==503:
        message=("The request outcome is unknown. Reconcile server state before retrying."
                 if unknown else "The workstation is temporarily unavailable. Please try again.")
        return json.dumps({"error":{"code":"SYSTEM.WORKSTATION_UNAVAILABLE","message":message}}).encode()
    if status==413 and upload:
        return json.dumps({"error":{"code":"UPLOAD.TOO_LARGE","message":"The upload exceeds the 500 MB size limit."}}).encode()
    # CI-35: no approved generic clinical CSRF/authorization code exists.
    # Use bare HTTP rejection, never invent a code/field or claim case non-ownership.
    return b""


class ClinicalProxy:
    def __init__(self,settings,authenticate,csrf,session_error,denied):
        self.s,self.authenticate,self.csrf=settings,authenticate,csrf
        self.session_error,self.denied=session_error,denied
        self.signer=Signer(settings.assertion_key_file) if settings.upstream_origin else None
        self.active=0
        self.uploads=0

    async def __call__(self,scope,receive,send):
        request=Request(scope,receive=receive)
        method=scope["method"]
        raw=scope.get("raw_path",scope["path"].encode())
        canonical = canonical_path(raw, self.s.practice_archive)
        route=match(scope["path"], self.s.practice_archive) if canonical else None
        upload=bool(route and route.media=="multipart/form-data" and method=="POST")
        request_id=secrets.token_hex(12)
        started=False
        forwarded=False
        status=503
        admitted=False
        outcome="rejected"
        began=time.monotonic()
        budget=min(self.s.proxy_deadline,5) if route and route.path.endswith("/landing-zone") else self.s.proxy_deadline
        expires=began+budget
        deadline=expires-min(.5,budget/10)

        async def emit(message):
            nonlocal started,status
            if message["type"]=="http.response.start":
                started=True; status=message["status"]
                headers=list(message.get("headers",[]))+SECURITY+[(b"x-request-id",request_id.encode())]
                if self.s.synthetic_upstream: headers.append((b"x-cine-environment",b"synthetic"))
                if not self.s.development: headers.append((b"strict-transport-security",b"max-age=31536000"))
                message={**message,"headers":headers}
            await send(message)

        async def reject(code,upload=False):
            body=error_bytes(code,unknown=forwarded and method not in {"GET","HEAD"},upload=upload)
            headers=[(b"content-length",str(len(body)).encode())]
            if body: headers.append((b"content-type",b"application/json"))
            async with asyncio.timeout_at(min(expires,time.monotonic()+.5)):
                await emit({"type":"http.response.start","status":code,"headers":headers})
                await emit({"type":"http.response.body","body":body})

        async def wait_disconnect():
            while True:
                message=await receive()
                if message["type"]=="http.disconnect": return

        try:
            if self.active>=self.s.proxy_max_requests or (upload and self.uploads>=self.s.proxy_max_uploads):
                raise Rejected(503)
            self.active+=1
            if upload: self.uploads+=1
            admitted=True
            async with asyncio.timeout_at(deadline):
                if request.headers.get("host")!=self.s.public_origin.split("://",1)[1]: raise Rejected(400)
                headers=scope.get("headers",[])
                if sum(len(k)+len(v)+4 for k,v in headers)>32768: raise Rejected(431)
                critical={b"host",b"cookie",b"content-length",b"content-type",b"content-encoding",b"origin",b"x-csrf-token",b"sec-fetch-site"}
                for name in critical:
                    if sum(k.lower()==name for k,_ in headers)>1: raise Rejected(400)
                cookie_names=[part.split("=",1)[0].strip() for part in request.headers.get("cookie","").split(";")]
                if cookie_names.count("session")>1: raise Rejected(400)
                initial_row=await self.authenticate(request)
                if not canonical: raise Rejected(400)
                if scope["path"]=="/api/v1/me": raise Rejected(405)
                if not route: raise Rejected(404)
                if method not in route.methods: raise Rejected(405)
                query=scope.get("query_string",b"")
                if not query_allowed(query,route,method): raise Rejected(400)
                if not self.signer: raise Rejected(404)
                if method not in {"GET","HEAD"}:
                    self.csrf(request,initial_row,require_json=False)
                content_type=request.headers.get("content-type","")
                media=content_type.split(";",1)[0].lower()
                if method=="POST" and route.media and media!=route.media: raise Rejected(415)
                if method not in {"GET","HEAD"} and media and media not in {"application/json", "multipart/form-data" if upload else "application/json"}:
                    raise Rejected(415)
                if upload:
                    m=Message(); m['content-type']=content_type
                    boundary=m.get_param("boundary")
                    if not boundary or len(boundary)>70 or any(ord(c)<32 or ord(c)>126 for c in boundary): raise Rejected(400)
                limit=self.s.proxy_upload_limit if upload else self.s.proxy_json_limit
                declared=request.headers.get("content-length")
                if declared is not None and (not declared.isascii() or not declared.isdigit()): raise Rejected(400)
                if declared is not None and int(declared)>limit: raise Rejected(413,upload)
                with tempfile.SpooledTemporaryFile(max_size=65536,dir=self.s.spool_directory,mode="w+b") as body:
                    size=0; digest=hashlib.sha256()
                    async for chunk in request.stream():
                        size+=len(chunk)
                        if size>limit: raise Rejected(413,upload)
                        if method in {"GET","HEAD"} and size: raise Rejected(400)
                        body.write(chunk); digest.update(chunk)
                    if declared is not None and int(declared)!=size: raise Rejected(400)
                    if size and not media: raise Rejected(415)
                    # Re-check expiry/revocation after upload reception, immediately before signing.
                    row=await self.authenticate(request)
                    outbound=[]
                    hop={x.strip().lower() for x in request.headers.get("connection","").split(",")}
                    if hop & REQUEST_HEADERS: raise Rejected(400)
                    for k,v in headers:
                        name=k.decode("latin-1").lower()
                        if name in REQUEST_HEADERS and name not in HOP and name not in hop and name!="content-length":
                            outbound.append((name,v.decode("latin-1")))
                    if not any(k=="accept" for k,_ in outbound): outbound.append(("accept","*/*"))
                    if not any(k=="accept-encoding" for k,_ in outbound): outbound.append(("accept-encoding","identity"))
                    outbound.append(("content-length",str(size)))
                    target=raw+(b"?"+query if query else b"")
                    token=self.signer.mint(row,method,target.decode("ascii"),digest.hexdigest(),outbound)
                    outbound.append(("x-cine-assertion",token))
                    body.seek(0)

                    async def body_chunks():
                        while chunk:=body.read(65536): yield chunk

                    async def exchange():
                        nonlocal forwarded,outcome
                        # Transport retries=0; redirects never followed. TLS verification remains enabled.
                        timeout=httpx.Timeout(connect=2,read=4,write=4,pool=1)
                        async with httpx.AsyncClient(timeout=timeout,trust_env=False,follow_redirects=False,
                                                     transport=httpx.AsyncHTTPTransport(retries=0)) as client:
                            url=httpx.URL(self.s.upstream_origin).copy_with(raw_path=target)
                            req=client.build_request(method,url,headers=outbound,content=body_chunks())
                            req.headers.pop("connection",None)
                            forwarded=True  # conservatively unknown even if connection failure races transmission
                            response=await client.send(req,stream=True)
                            try:
                                # Compatibility acknowledgement prevents accidentally routing
                                # authenticated users to the assertion-unaware bundled mock.
                                # It is not a substitute for cryptographic peer authentication.
                                if response.headers.get("x-cine-trust-profile")!="synthetic-v1": raise Rejected(503)
                                if sum(len(k)+len(v)+4 for k,v in response.headers.raw)>32768: raise Rejected(503)
                                if response.status_code<200: raise Rejected(503)
                                if 300<=response.status_code<400 and response.status_code!=304: raise Rejected(503)
                                conn={x.strip().lower() for x in response.headers.get("connection","").split(",")}
                                if conn & {"content-type","content-length","content-encoding","content-disposition"}: raise Rejected(503)
                                outgoing=[(k.lower(),v) for k,v in response.headers.raw
                                          if k.decode("latin-1").lower() in RESPONSE_HEADERS
                                          and k.decode("latin-1").lower() not in conn|HOP]
                                length=response.headers.get("content-length")
                                if length and (not length.isdigit() or int(length)>self.s.proxy_response_limit): raise Rejected(503)
                                iterator=response.aiter_raw()
                                # Delay downstream headers until first bytes/EOF so an initial stall is still a JSON 503.
                                first=await anext(iterator,b"")
                                total=len(first)
                                if total>self.s.proxy_response_limit: raise Rejected(503)
                                await emit({"type":"http.response.start","status":response.status_code,"headers":outgoing})
                                if first: await emit({"type":"http.response.body","body":first,"more_body":True})
                                async for chunk in iterator:
                                    total+=len(chunk)
                                    if total>self.s.proxy_response_limit: raise Rejected(503)
                                    await emit({"type":"http.response.body","body":chunk,"more_body":True})
                                await emit({"type":"http.response.body","body":b"","more_body":False})
                                outcome="complete"
                            finally:
                                await response.aclose()

                    work=asyncio.create_task(exchange())
                    disconnect=asyncio.create_task(wait_disconnect())
                    try:
                        done,_=await asyncio.wait((work,disconnect),return_when=asyncio.FIRST_COMPLETED)
                        if work in done: await work
                        else:
                            outcome="client_disconnected"
                            work.cancel()
                            await asyncio.gather(work,return_exceptions=True)
                    finally:
                        for task in (work,disconnect):
                            if not task.done(): task.cancel()
                        await asyncio.gather(work,disconnect,return_exceptions=True)
        except self.session_error:
            if not started: await reject(401)
        except self.denied:
            if not started: await reject(403)
        except ClientDisconnect:
            outcome="client_disconnected"
        except Rejected as exc:
            if not started: await reject(exc.status,exc.upload)
            else:
                outcome="stream_aborted"
                raise StreamAborted("Clinical stream aborted.") from None
        except asyncio.CancelledError:
            outcome="cancelled"
            raise
        except Exception:
            if not started:
                outcome="infrastructure_failure"
                await reject(503)
            else:
                outcome="stream_aborted"
                raise StreamAborted("Clinical stream aborted.") from None
        finally:
            if admitted:
                self.active-=1
                if upload: self.uploads-=1
            log.info(json.dumps({"event":"clinical_request","request_id":request_id,"status":status,
                                 "route":route.path if route else "unmatched","method":method if method in {"GET","POST","DELETE","HEAD","PUT","PATCH","OPTIONS"} else "OTHER",
                                 "forwarded":forwarded,"transport_outcome":outcome,
                                 "mutation_outcome_unknown":bool(forwarded and method not in {"GET","HEAD"} and outcome!="complete"),"elapsed_ms":int((time.monotonic()-began)*1000)}))


class ClinicalProxyMiddleware:
    def __init__(self,app,engine): self.app,self.engine=app,engine

    async def __call__(self,scope,receive,send):
        if scope["type"]!="http" or not (scope["path"].startswith("/api/v1")
                or self.engine.s.practice_archive and scope["path"].startswith("/practice/archive/")):
            return await self.app(scope,receive,send)
        raw=scope.get("raw_path",b"")
        if raw==b"/api/v1/me" and scope["method"]=="GET":
            return await self.app(scope,receive,send)
        return await self.engine(scope,receive,send)
