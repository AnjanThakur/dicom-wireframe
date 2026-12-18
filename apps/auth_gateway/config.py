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
    revalidation_seconds: int = 300
    upstream_origin: str = ""
    synthetic_upstream: bool = False
    practice_archive: bool = False
    assertion_key_file: str = ""
    spool_directory: str = "/tmp"
    proxy_deadline: float = 12
    proxy_max_requests: int = 8
    proxy_max_uploads: int = 2
    proxy_json_limit: int = 1024*1024
    proxy_upload_limit: int = 500_000_000+1024*1024
    proxy_response_limit: int = 128*1024*1024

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
        if self.synthetic_upstream and not self.development:
            raise ValueError("Synthetic upstream is forbidden in production")
        if self.practice_archive and not (self.development and self.synthetic_upstream and self.upstream_origin):
            raise ValueError("Practice storage requires the local synthetic upstream")
        if self.upstream_origin:
            if not self.development or not self.synthetic_upstream:
                raise ValueError("Only the explicitly synthetic development trust profile is implemented")
            if origin(self.upstream_origin) != self.upstream_origin:
                raise ValueError("Invalid upstream origin")
            p=urlsplit(self.upstream_origin)
            if p.hostname not in {"127.0.0.1","localhost","::1","synthetic-clinical"} or p.port == 0:
                raise ValueError("Unapproved synthetic upstream host")
            if not self.assertion_key_file:
                raise ValueError("Dedicated assertion signing key required")
        if not (0 < self.proxy_deadline <= 12 and 1 <= self.proxy_max_uploads <= self.proxy_max_requests <= 16
                and 0 < self.proxy_json_limit <= 4*1024*1024 and 0 < self.proxy_upload_limit <= 501_048_576
                and 0 < self.proxy_response_limit <= 256*1024*1024):
            raise ValueError("Invalid bounded proxy configuration")
        Fernet(self.sealing_key.encode())
        if not self.development and conninfo_to_dict(self.database_url).get("sslmode") != "verify-full":
            raise ValueError("Production database requires verify-full TLS")
        if not (0 < self.idle_seconds <= self.absolute_seconds <= 28800 and 0 < self.transaction_seconds <= 600):
            raise ValueError("Invalid lifetime configuration")
        if not 5 <= self.revalidation_seconds <= 300:
            raise ValueError("Invalid provider revalidation interval")

    @classmethod
    def from_environment(cls):
        return cls(
            proxy_deadline=float(os.environ.get("CLINICAL_DEADLINE_SECONDS", "12")),
            proxy_max_requests=int(os.environ.get("CLINICAL_MAX_REQUESTS", "8")),
            proxy_max_uploads=int(os.environ.get("CLINICAL_MAX_UPLOADS", "2")),
            proxy_json_limit=int(os.environ.get("CLINICAL_JSON_LIMIT", "1048576")),
            proxy_upload_limit=int(os.environ.get("CLINICAL_UPLOAD_LIMIT", "501048576")),
            proxy_response_limit=int(os.environ.get("CLINICAL_RESPONSE_LIMIT", "134217728")),
            upstream_origin=os.environ.get("CLINICAL_UPSTREAM_ORIGIN", ""),
            synthetic_upstream=os.environ.get("CLINICAL_SYNTHETIC_UPSTREAM", "false")=="true",
            practice_archive=os.environ.get("PRACTICE_ARCHIVE", "false")=="true",
            assertion_key_file=os.environ.get("CLINICAL_ASSERTION_KEY_FILE", ""),
            spool_directory=os.environ.get("CLINICAL_SPOOL_DIRECTORY", "/tmp"),
            public_origin=os.environ["GATEWAY_PUBLIC_ORIGIN"], issuer=os.environ["OIDC_ISSUER"],
            client_id=os.environ["OIDC_CLIENT_ID"], client_secret=os.environ["OIDC_CLIENT_SECRET"],
            database_url=os.environ["GATEWAY_DATABASE_URL"], sealing_key=os.environ["GATEWAY_SEALING_KEY"],
            development=os.environ.get("GATEWAY_ENVIRONMENT", "production") == "development",
            internal_origin=os.environ.get("OIDC_INTERNAL_ORIGIN", ""),
            role_claim=os.environ.get("OIDC_ROLE_CLAIM", "realm_access.roles"),
            role_token=os.environ.get("OIDC_ROLE_TOKEN", "access_token"),
            idle_seconds=int(os.environ.get("GATEWAY_IDLE_SECONDS", "900")),
            absolute_seconds=int(os.environ.get("GATEWAY_ABSOLUTE_SECONDS", "28800")),
            revalidation_seconds=int(os.environ.get("GATEWAY_REVALIDATION_SECONDS", "300")),
        )
