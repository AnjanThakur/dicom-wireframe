"""OIDC protocol uses Authlib/HTTPX and maintained JOSE validation (joserfc)."""
import asyncio
import json
import math
from urllib.parse import urlsplit
import httpx
from authlib.integrations.base_client import OAuthError
from authlib.integrations.httpx_client import AsyncOAuth2Client
from authlib.oauth2.claims import JWTClaims
from authlib.oidc.core import CodeIDToken
from joserfc import jwt
from joserfc.jwk import KeySet
from joserfc.jws import JWSRegistry
from .security import digest


LOGOUT_EVENT = "http://schemas.openid.net/event/backchannel-logout"


def identity_string(value):
    return isinstance(value, str) and 0 < len(value) <= 512


def numeric_date(value):
    return type(value) in (int, float) and math.isfinite(value)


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
            keys = await self.keys(metadata)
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
            if not identity_string(claims["sub"]) or ("sid" in claims and not identity_string(claims["sid"])):
                raise InvalidIdentity()
            role_values = claims
            if self.s.role_token == "access_token":
                access = jwt.decode(token["access_token"], key=keys, registry=registry)
                access_claims = JWTClaims(access.claims, access.header, options)
                access_claims.validate(now=now, leeway=30)
                if access_claims["sub"] != claims["sub"] or access_claims.get("azp", self.s.client_id) != self.s.client_id:
                    raise InvalidIdentity()
                role_values = access_claims
            roles = self.roles(role_values)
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
                    "auth_time":auth_time, "id_token":token["id_token"], "refresh_token":token.get("refresh_token")}

    async def keys(self, metadata):
        async with httpx.AsyncClient(timeout=4, follow_redirects=False, trust_env=False) as client:
            response = await client.get(self.transport_url(metadata["jwks_uri"]))
            response.raise_for_status()
            return KeySet.import_key_set(response.json())

    def roles(self, claims):
        for segment in self.s.role_claim.split("."):
            claims = claims.get(segment) if isinstance(claims, dict) else None
        if not isinstance(claims, list):
            raise InvalidIdentity()
        roles = sorted({role for role in claims if isinstance(role, str) and role in {"operator", "admin"}})
        if not roles:
            raise InvalidIdentity()
        return roles

    def validate_binding(self, claims, now):
        if (claims.get("iss") != self.s.issuer or not numeric_date(claims.get("iat"))
                or not numeric_date(claims.get("exp")) or claims["iat"] > now + 30
                or claims["exp"] <= now - 30 or claims["iat"] >= claims["exp"]):
            raise InvalidIdentity()
        audience = claims.get("aud")
        if not (audience == self.s.client_id
                or isinstance(audience, list) and self.s.client_id in audience
                and all(isinstance(value, str) for value in audience)):
            raise InvalidIdentity()
        if ("azp" in claims and claims["azp"] != self.s.client_id
                or isinstance(audience, list) and len(audience) > 1 and claims.get("azp") != self.s.client_id):
            raise InvalidIdentity()
        if "nbf" in claims and (not numeric_date(claims["nbf"]) or claims["nbf"] > now + 30):
            raise InvalidIdentity()

    async def refresh(self, credential, row, now):
        if not credential:
            raise InvalidIdentity()
        async with asyncio.timeout(8):
            metadata = await self.metadata()
            # Discover keys before the rotating grant to minimize work after consuming it.
            keys = await self.keys(metadata)
            try:
                async with self.client() as client:
                    token = await client.refresh_token(self.transport_url(metadata["token_endpoint"]),
                                                       refresh_token=credential)
            except OAuthError as exc:
                if exc.error in {"invalid_grant", "access_denied"}:
                    raise InvalidIdentity() from None
                raise ProviderUnavailable() from None
            registry = JWSRegistry(algorithms=["RS256"], strict_check_header=False)
            encoded = token[self.s.role_token]
            claims = jwt.decode(encoded, key=keys, registry=registry).claims
            self.validate_binding(claims, now)
            if claims.get("sub") != row["subject"] or ("sid" in claims and row["provider_sid"]
                                                       and claims["sid"] != row["provider_sid"]):
                raise InvalidIdentity()
            rotated = token.get("refresh_token") or credential
            if not isinstance(rotated, str) or not 0 < len(rotated) <= 16384:
                raise InvalidIdentity()
            return self.roles(claims), rotated

    async def validate_logout_token(self, token, now):
        async with asyncio.timeout(8):
            keys = await self.keys(await self.metadata())
            signed = jwt.decode(token, key=keys, registry=JWSRegistry(
                algorithms=["RS256"], strict_check_header=False))
        claims = signed.claims
        # Multi-audience Logout Tokens follow the same authorized-party checks as ID Tokens.
        self.validate_binding(claims, now)
        event = claims.get("events")
        sub, sid, jti = (claims.get(key) for key in ("sub", "sid", "jti"))
        if (not isinstance(event, dict) or not isinstance(event.get(LOGOUT_EVENT), dict)
                or "nonce" in claims or not identity_string(jti)
                or ("sub" in claims and not identity_string(sub))
                or ("sid" in claims and not identity_string(sid)) or not (sub or sid)
                or claims["iat"] < now - 300
                or signed.header.get("typ", "JWT") not in {"JWT", "logout+jwt"}):
            raise InvalidIdentity()
        return jti, sub, sid, claims["iat"]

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
