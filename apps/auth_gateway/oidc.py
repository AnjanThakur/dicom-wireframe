"""OIDC protocol uses Authlib/HTTPX and maintained JOSE validation (joserfc)."""
import asyncio
import json
import math
from urllib.parse import urlsplit
import httpx
from authlib.integrations.httpx_client import AsyncOAuth2Client
from authlib.oauth2.claims import JWTClaims
from authlib.oidc.core import CodeIDToken
from joserfc import jwt
from joserfc.jwk import KeySet
from joserfc.jws import JWSRegistry
from .security import digest


class InvalidIdentity(Exception):
    pass


class ProviderUnavailable(Exception):
    pass


class OIDC:
    def __init__(self, settings):
        self.s = settings
        p = urlsplit(settings.issuer)
        self.provider_origin = f"{p.scheme}://{p.netloc}"

    def endpoint(self, url):
        p = urlsplit(url)
        if p.username or p.password or p.fragment or p.query or f"{p.scheme}://{p.netloc}" != self.provider_origin:
            raise ProviderUnavailable()
        return url

    def transport_url(self, url):
        self.endpoint(url)
        if self.s.internal_origin:
            return self.s.internal_origin + url[len(self.provider_origin):]
        return url

    async def metadata(self):
        async with httpx.AsyncClient(timeout=4, follow_redirects=False, trust_env=False) as client:
            r = await client.get(self.transport_url(self.s.issuer + "/.well-known/openid-configuration"))
            r.raise_for_status()
            data = r.json()
        if data.get("issuer") != self.s.issuer:
            raise ProviderUnavailable()
        for name in ("authorization_endpoint", "token_endpoint", "jwks_uri"):
            self.endpoint(data[name])
        if "S256" not in data.get("code_challenge_methods_supported", []):
            raise ProviderUnavailable()
        return data

    def client(self):
        return AsyncOAuth2Client(self.s.client_id, self.s.client_secret, scope="openid profile",
                                 redirect_uri=self.s.public_origin + "/auth/callback",
                                 code_challenge_method="S256", timeout=4,
                                 follow_redirects=False, trust_env=False)

    async def authorization_url(self, state, nonce, verifier):
        async with asyncio.timeout(12):
            metadata = await self.metadata()
            async with self.client() as client:
                url, _ = client.create_authorization_url(metadata["authorization_endpoint"], state=state,
                                                         nonce=nonce, code_verifier=verifier, max_age=self.s.absolute_seconds)
        return url

    async def exchange(self, code, transaction, now):
        async with asyncio.timeout(12):
            metadata = await self.metadata()
            async with self.client() as client:
                token = await client.fetch_token(self.transport_url(metadata["token_endpoint"]),
                                                 grant_type="authorization_code", code=code,
                                                 code_verifier=transaction["verifier"])
            async with httpx.AsyncClient(timeout=4, follow_redirects=False, trust_env=False) as client:
                r = await client.get(self.transport_url(metadata["jwks_uri"]))
                r.raise_for_status()
                keys = KeySet.import_key_set(r.json())
            registry = JWSRegistry(algorithms=["RS256"], strict_check_header=False)
            options = {"iss": {"essential": True, "value": self.s.issuer},
                       "aud": {"essential": True, "value": self.s.client_id},
                       "sub": {"essential": True}, "exp": {"essential": True}, "iat": {"essential": True}}
            signed = jwt.decode(token["id_token"], key=keys, registry=registry)
            claims = CodeIDToken(signed.claims, signed.header, options,
                                 {"nonce":transaction["nonce"], "client_id":self.s.client_id,
                                  "access_token":token["access_token"], "max_age":self.s.absolute_seconds})
            claims.validate(now=now, leeway=30)
            # Roles come only from the configured cryptographically validated token.
            # No parsing of unverified access tokens or provider-private metadata.
            if not isinstance(claims["sub"], str) or not claims["sub"]:
                raise InvalidIdentity()
            role_values = claims
            if self.s.role_token == "access_token":
                access = jwt.decode(token["access_token"], key=keys, registry=registry)
                access_claims = JWTClaims(access.claims, access.header, options)
                access_claims.validate(now=now, leeway=30)
                if access_claims["sub"] != claims["sub"] or access_claims.get("azp", self.s.client_id) != self.s.client_id:
                    raise InvalidIdentity()
                role_values = access_claims
            for segment in self.s.role_claim.split("."):
                role_values = role_values.get(segment, {}) if isinstance(role_values, dict) else {}
            if not isinstance(role_values, list):
                raise InvalidIdentity()
            roles = sorted({r for r in role_values if isinstance(r, str) and r in {"operator", "admin"}})
            if not roles:
                raise InvalidIdentity()
            name = claims.get("name") or claims.get("preferred_username") or "Operator"
            if not isinstance(name, str):
                raise InvalidIdentity()
            name = "".join(c for c in name if ord(c) >= 32 and ord(c) != 127)[:160]
            auth_time = claims.get("auth_time", claims["iat"])
            if not isinstance(auth_time, (int,float)) or isinstance(auth_time,bool) or not math.isfinite(auth_time) or auth_time > now + 30:
                raise InvalidIdentity()
            return {"user_id":"oidc:"+digest(json.dumps([self.s.issuer,claims["sub"]],separators=(",",":"))),
                    "display_name":name, "roles":roles, "issuer":self.s.issuer,
                    "subject":claims["sub"], "provider_sid":claims.get("sid"),
                    "auth_time":auth_time, "id_token":token["id_token"]}

    async def logout(self, id_token):
        async with asyncio.timeout(12):
            metadata = await self.metadata()
            endpoint = metadata.get("end_session_endpoint")
            if not endpoint:
                return False
            async with httpx.AsyncClient(timeout=4, follow_redirects=False, trust_env=False) as client:
                response = await client.post(self.transport_url(endpoint), data={
                    "id_token_hint":id_token, "client_id":self.s.client_id,
                    "post_logout_redirect_uri":self.s.public_origin + "/"})
            return 200 <= response.status_code < 400
