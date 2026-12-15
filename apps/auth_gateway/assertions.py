"""Synthetic v1 service assertion signer; no production backend protocol approval."""
import hashlib
import json
import time
from pathlib import Path
from joserfc import jwt
from joserfc.jwk import RSAKey
from .security import opaque

ISSUER="cine-gateway-synthetic-v1"
AUDIENCE="cine-clinical-api-synthetic-v1"
TYPE="cine-gateway+jwt"
REQUEST_HEADERS=frozenset({"accept","accept-encoding","content-type","content-length","content-encoding",
                         "if-match","if-none-match","if-modified-since","if-unmodified-since","if-range","range"})
RESPONSE_HEADERS=frozenset({"content-type","content-length","content-encoding","content-disposition",
                          "etag","last-modified","vary","accept-ranges","content-range","retry-after"})
HOP=frozenset({"connection","keep-alive","te","trailer","transfer-encoding","upgrade","proxy-authenticate","proxy-authorization"})


def headers_digest(headers):
    pairs=sorted((k.lower(),v) for k,v in headers if k.lower() in REQUEST_HEADERS)
    return hashlib.sha256(json.dumps(pairs,separators=(",",":"),ensure_ascii=True).encode()).hexdigest()


class Signer:
    def __init__(self,path):
        self.key=RSAKey.import_key(Path(path).read_bytes())
        if self.key.is_private is False:
            raise ValueError("Assertion signing key must be private")
        self.key.ensure_kid()

    def mint(self,session,method,target,body_hash,headers):
        now=time.time()
        roles=session["roles"]
        if not roles or any(r not in {"operator","admin"} for r in roles):
            raise ValueError("Unapproved stored roles")
        claims={"iss":ISSUER,"aud":AUDIENCE,"sub":session["user_id"],"roles":roles,
                "iat":now,"nbf":now-1,"exp":now+30,"jti":opaque(),"auth_time":session["auth_time"],
                "htm":method,"htu":target,"body_sha256":body_hash,"headers_sha256":headers_digest(headers)}
        return jwt.encode({"alg":"RS256","typ":TYPE,"kid":self.key.kid},claims,self.key,algorithms=["RS256"])
