"""Real TCP/TLS gateway + real TCP fake IdP + isolated PostgreSQL database.
No ASGI transport, mocked JWT validation, browser interception or product hooks.
"""
import base64
import asyncio
import hashlib
import os
import socket
import ssl
import ipaddress
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit
import httpx
import psycopg
import pytest
import uvicorn
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.fernet import Fernet
from cryptography.x509.oid import NameOID
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, RedirectResponse
from joserfc import jwt
from joserfc.jwk import RSAKey, OctKey
from apps.auth_gateway.app import create_app
from apps.auth_gateway.config import Settings
from apps.auth_gateway.migrate import migrate
from apps.auth_gateway.security import opaque


class Server:
    def __init__(self, app, cert=None, key=None, port=0, host="127.0.0.1"):
        sock = socket.socket()
        sock.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
        sock.bind((host,port)); sock.listen(128)
        self.port = sock.getsockname()[1]
        self.origin = ("https" if cert else "http") + f"://127.0.0.1:{self.port}"
        cfg = uvicorn.Config(app, access_log=False, log_level="critical", proxy_headers=False, log_config=None,
                             loop="asyncio:SelectorEventLoop" if os.name == "nt" else "asyncio",
                             ssl_certfile=str(cert) if cert else None, ssl_keyfile=str(key) if key else None, timeout_graceful_shutdown=2)
        self.server = uvicorn.Server(cfg)
        self.thread = threading.Thread(target=self.server.run,kwargs={"sockets":[sock]},daemon=True)
        self.thread.start()
        for _ in range(100):
            if self.server.started: break
            time.sleep(.02)
        assert self.server.started, "Test HTTP server failed to start"
        self.sock = sock

    def stop(self):
        self.server.should_exit = True
        self.thread.join(8)
        self.sock.close()
        assert not self.thread.is_alive(), "Test HTTP server did not stop"


class FakeOIDC:
    def __init__(self):
        self.app = FastAPI()
        self.origin = ""
        self.mode = "valid"
        self.key = RSAKey.generate_key(2048,parameters={"kid":"synthetic-signing"})
        self.other = RSAKey.generate_key(2048,parameters={"kid":"synthetic-signing"})
        self.codes = {}
        self.refresh_credentials = {}
        self.refreshes = 0
        self.clock = time.time
        self.exchanges = 0
        self.logout_calls = 0
        self.sensitive = []
        self.received_verifier = None
        self.roles = ["operator","unapproved"]
        self.subject = "synthetic-subject"
        self.sid = "synthetic-provider-session"
        self._routes()

    @property
    def issuer(self): return self.origin + "/fake"

    def sign(self, claims, mode=""):
        header = {"alg":"RS256", "kid":"synthetic-signing"}
        key = self.other if mode == "signature" else self.key
        if mode == "unknown_key": header["kid"] = "unknown"
        if mode == "algorithm":
            header = {"alg":"HS256"}
            key = OctKey.generate_key(256)
        if mode == "none":
            import json
            enc=lambda v: base64.urlsafe_b64encode(json.dumps(v).encode()).rstrip(b"=").decode()
            return enc({"alg":"none"})+"."+enc(claims)+"."
        return jwt.encode(header,claims,key,algorithms=[header["alg"]])

    def _routes(self):
        @self.app.get("/fake/.well-known/openid-configuration")
        def metadata():
            if self.mode == "discovery_down": return JSONResponse({},status_code=503)
            data={"issuer":self.issuer,"authorization_endpoint":self.origin+"/authorize",
                  "token_endpoint":self.origin+"/token","jwks_uri":self.origin+"/jwks",
                  "end_session_endpoint":self.origin+"/logout","code_challenge_methods_supported":["S256"]}
            if self.mode == "metadata_issuer": data["issuer"] += "/wrong"
            if self.mode == "metadata_endpoint": data["token_endpoint"] = "http://untrusted.invalid/token"
            return data

        @self.app.get("/jwks")
        def jwks():
            if self.mode == "jwks_down": return JSONResponse({},status_code=503)
            return {"keys":[self.key.as_dict(private=False)]}

        @self.app.get("/authorize")
        def authorize(request: Request):
            p=dict(request.query_params)
            assert p["response_type"] == "code" and p["code_challenge_method"] == "S256"
            assert p["client_id"] == "synthetic-client"
            code=opaque(); self.codes[code]=p
            self.sensitive.extend([code,p["state"],p["nonce"]])
            return RedirectResponse(p["redirect_uri"]+"?"+urlencode({"code":code,"state":p["state"]}),status_code=303)

        @self.app.post("/token")
        async def token(request: Request):
            if self.mode == "token_down": return JSONResponse({},status_code=503)
            if self.mode == "client_rejected": return JSONResponse({"error":"invalid_client"},status_code=401)
            if self.mode == "grant_rejected": return JSONResponse({"error":"invalid_grant"},status_code=400)
            self.exchanges += 1
            if self.mode == "token_slow": await asyncio.sleep(5)
            body=parse_qs((await request.body()).decode())
            expected="Basic "+base64.b64encode(b"synthetic-client:synthetic-client-secret").decode()
            if request.headers.get("authorization") != expected:
                return JSONResponse({"error":"invalid_client"},status_code=401)
            if body.get("grant_type") == ["refresh_token"]:
                if self.mode == "account_disabled":
                    return JSONResponse({"error":"invalid_grant"},status_code=400)
                credentials = self.refresh_credentials.pop(body.get("refresh_token", [""])[0], None)
                if not credentials:
                    return JSONResponse({"error":"invalid_grant"},status_code=400)
                self.refreshes += 1
                subject, sid = credentials
                return self.refreshed_token(subject, sid)
            p=self.codes.pop(body.get("code",[""])[0],None)
            if not p:
                return JSONResponse({"error":"invalid_grant"},status_code=400)
            verifier=body.get("code_verifier",[""])[0]
            challenge=base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
            self.received_verifier=verifier; self.sensitive.append(verifier)
            if challenge != p["code_challenge"] or body.get("redirect_uri",[""])[0] != p["redirect_uri"]:
                return JSONResponse({"error":"invalid_grant"},status_code=400)
            now=int(self.clock())
            c={"iss":self.issuer,"sub":self.subject,"aud":"synthetic-client","iat":now,"exp":now+300,
               "nonce":p["nonce"],"auth_time":now,"name":"Synthetic Operator","sid":self.sid}
            ac={**c,"realm_access":{"roles":self.roles}}
            mode=self.mode
            if mode in {"issuer","audience","nonce"}: c[{"issuer":"iss","audience":"aud","nonce":"nonce"}[mode]]="wrong"
            if mode == "expired": c["exp"]=now-100
            if mode == "future_iat": c["iat"]=now+100
            if mode == "future_nbf": c["nbf"]=now+100
            if mode == "missing_sub": del c["sub"]
            if mode == "missing_auth_time": del c["auth_time"]
            if mode == "empty_sub": c["sub"]=""
            if mode == "old_auth_time": c["auth_time"]=now-28801
            if mode == "azp": c["azp"]="wrong"
            if mode == "multiple_audience": c["aud"]=["synthetic-client","another"]
            if mode == "access_issuer": ac["iss"]="https://wrong-issuer.invalid"
            if mode == "access_subject": ac["sub"]="someone-else"
            if mode == "access_audience": ac["aud"]="wrong"
            if mode == "access_expired": ac["exp"]=now-100
            access=self.sign(ac,"signature" if mode == "access_signature" else "")
            if mode == "at_hash": c["at_hash"]="wrong"
            signed=self.sign(c,mode)
            self.sensitive.extend([access,signed])
            return {"access_token":access,"id_token":signed,"token_type":"Bearer","expires_in":300,
                    "refresh_token":self.next_refresh(self.subject, self.sid)}

        @self.app.post("/logout")
        def logout():
            self.logout_calls+=1
            return JSONResponse({},status_code=503 if self.mode == "logout_down" else 200)

    def next_refresh(self, subject, sid):
        credential = opaque()
        self.refresh_credentials[credential] = (subject, sid)
        self.sensitive.append(credential)
        return credential

    def refreshed_token(self, subject, sid):
        now = int(self.clock())
        claims = {"iss": self.issuer, "sub": subject, "aud": "synthetic-client", "iat": now,
                  "exp": now + 300, "sid": sid, "realm_access": {"roles": self.roles}}
        access = self.sign(claims)
        return {"access_token": access, "id_token": access, "token_type": "Bearer",
                "expires_in": 300, "refresh_token": self.next_refresh(subject, sid)}


@pytest.fixture(scope="session")
def database():
    dsn=os.environ["TEST_DATABASE_URL"]; owner=os.environ["TEST_MIGRATOR_URL"]
    from psycopg.conninfo import conninfo_to_dict
    test_database = conninfo_to_dict(dsn)["dbname"]
    assert test_database in {"cine_auth_m2_test", "cine_auth_m2_test_browser"}, "Refuse non-test database"
    assert conninfo_to_dict(owner)["dbname"] == test_database
    migrate(owner); migrate(owner)
    return dsn,owner


@pytest.fixture(scope="session")
def tls(tmp_path_factory):
    path=tmp_path_factory.mktemp("tls")
    key=rsa.generate_private_key(public_exponent=65537,key_size=2048)
    name=x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,"synthetic-test")])
    cert=(x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
          .serial_number(x509.random_serial_number())
          .add_extension(x509.BasicConstraints(ca=True,path_length=0),critical=True)
          .add_extension(x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]),critical=False)
          .add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()),critical=False)
          .add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(key.public_key()),critical=False)
          .add_extension(x509.KeyUsage(digital_signature=True,content_commitment=False,key_encipherment=True,
                         data_encipherment=False,key_agreement=False,key_cert_sign=True,crl_sign=True,
                         encipher_only=False,decipher_only=False),critical=True)
          .not_valid_before(datetime.now(timezone.utc)-timedelta(minutes=1))
          .not_valid_after(datetime.now(timezone.utc)+timedelta(days=1))
          .sign(key,hashes.SHA256()))
    c,k=path/"cert.pem",path/"key.pem"
    c.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    k.write_bytes(key.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,serialization.NoEncryption()))
    return c,k


class Harness:
    def __init__(self, database, tls):
        self.dsn,self.owner=database; self.tls=tls
        with psycopg.connect(self.owner) as db:
            db.execute("TRUNCATE gateway.sessions,gateway.login_transactions,gateway.provider_logout_events")
        self.fake=FakeOIDC(); self.provider=Server(self.fake.app); self.fake.origin=self.provider.origin
        self.now=time.time()
        self.fake.clock = lambda: self.now
        # Reserve a port before constructing canonical callback origin.
        sock=socket.socket(); sock.bind(("127.0.0.1",0)); port=sock.getsockname()[1]; sock.close()
        self.settings=Settings(public_origin=f"https://127.0.0.1:{port}",issuer=self.fake.issuer,
                               client_id="synthetic-client",client_secret="synthetic-client-secret",
                               database_url=self.dsn,sealing_key=Fernet.generate_key().decode(),development=True)
        self.start(port)
        self.client=self.new_client()

    def start(self, port):
        self.gateway=Server(create_app(self.settings,clock=lambda:self.now),*self.tls,port=port)

    def restart(self):
        port=self.gateway.port
        cookies=self.client.cookies
        self.client.close()
        self.gateway.stop(); self.start(port)
        self.client=self.new_client(); self.client.cookies.update(cookies)

    def new_client(self):
        return httpx.Client(base_url=self.settings.public_origin,verify=ssl.create_default_context(cafile=str(self.tls[0])),follow_redirects=False,trust_env=False,timeout=8)

    def begin(self,client=None,target="/"):
        client=client or self.client
        response=client.get("/auth/login",params={"return_to":target})
        assert response.status_code==303, "Login start failed"
        auth=response.headers["location"]
        with httpx.Client(trust_env=False) as p:
            callback=p.get(auth).headers["location"]
        return callback

    def login(self,client=None):
        client=client or self.client
        return client.get(self.begin(client))

    def headers(self,client=None):
        client=client or self.client
        r=client.get("/bootstrap"); assert r.status_code==200
        return {"origin":self.settings.public_origin,"sec-fetch-site":"same-origin",
                "content-type":"application/json","X-CSRF-Token":r.json()["csrf_token"]}

    def rows(self, table="sessions"):
        assert table in {"sessions","login_transactions"}
        with psycopg.connect(self.owner,row_factory=psycopg.rows.dict_row) as db:
            return db.execute("SELECT * FROM gateway."+table).fetchall()

    def close(self):
        self.client.close(); self.gateway.stop(); self.provider.stop()


@pytest.fixture
def h(database,tls):
    harness=Harness(database,tls)
    try: yield harness
    finally: harness.close()
