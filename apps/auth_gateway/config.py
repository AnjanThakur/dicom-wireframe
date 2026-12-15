"""Explicit deployment configuration; development exceptions are loopback-only."""
import os
from dataclasses import dataclass
from urllib.parse import urlsplit
from cryptography.fernet import Fernet
from psycopg.conninfo import conninfo_to_dict


def origin(value: str) -> str:
    p = urlsplit(value)
    if p.scheme not in {"http", "https"} or not p.hostname or p.username or p.password or p.query or p.fragment or p.path not in {"", "/"}:
        raise ValueError("Invalid origin configuration")
    return value.rstrip("/")


@dataclass(frozen=True)
class Settings:
    public_origin: str
    issuer: str
    client_id: str
    client_secret: str
    database_url: str
    sealing_key: str
    development: bool = False
    internal_origin: str = ""
    role_claim: str = "realm_access.roles"
    role_token: str = "access_token"
    idle_seconds: int = 900
    absolute_seconds: int = 28800
    transaction_seconds: int = 600

    def __post_init__(self):
        if origin(self.public_origin) != self.public_origin:
            raise ValueError("Public origin must be canonical")
        p = urlsplit(self.issuer)
        if not p.hostname or p.username or p.password or p.query or p.fragment or self.issuer.endswith("/"):
            raise ValueError("Invalid issuer")
        for u in (self.public_origin, self.issuer):
            part = urlsplit(u)
            if self.development:
                if part.hostname not in {"127.0.0.1", "localhost", "::1"} or part.scheme not in {"http", "https"}:
                    raise ValueError("Development endpoints must be loopback")
            elif part.scheme != "https":
                raise ValueError("Production requires HTTPS")
        if self.internal_origin:
            origin(self.internal_origin)
            if not self.development:
                raise ValueError("Internal HTTP mapping is development-only")
        if not all((self.client_id, self.client_secret, self.database_url, self.sealing_key)):
            raise ValueError("Missing required configuration")
        if self.role_token not in {"id_token", "access_token"}:
            raise ValueError("Invalid role token source")
        Fernet(self.sealing_key.encode())
        if not self.development and conninfo_to_dict(self.database_url).get("sslmode") != "verify-full":
            raise ValueError("Production database requires verify-full TLS")
        if not (0 < self.idle_seconds <= self.absolute_seconds <= 28800 and 0 < self.transaction_seconds <= 600):
            raise ValueError("Invalid lifetime configuration")

    @classmethod
    def from_environment(cls):
        return cls(
            public_origin=os.environ["GATEWAY_PUBLIC_ORIGIN"], issuer=os.environ["OIDC_ISSUER"],
            client_id=os.environ["OIDC_CLIENT_ID"], client_secret=os.environ["OIDC_CLIENT_SECRET"],
            database_url=os.environ["GATEWAY_DATABASE_URL"], sealing_key=os.environ["GATEWAY_SEALING_KEY"],
            development=os.environ.get("GATEWAY_ENVIRONMENT", "production") == "development",
            internal_origin=os.environ.get("OIDC_INTERNAL_ORIGIN", ""),
            role_claim=os.environ.get("OIDC_ROLE_CLAIM", "realm_access.roles"),
            role_token=os.environ.get("OIDC_ROLE_TOKEN", "access_token"),
            idle_seconds=int(os.environ.get("GATEWAY_IDLE_SECONDS", "900")),
            absolute_seconds=int(os.environ.get("GATEWAY_ABSOLUTE_SECONDS", "28800")),
        )
