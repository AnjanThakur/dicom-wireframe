"""Opaque identifiers, encrypted server-side secrets and strict navigation targets."""
import hashlib
import secrets
import re
import posixpath
from urllib.parse import unquote, urlsplit


def opaque():
    return secrets.token_urlsafe(32)


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def valid_opaque(value):
    return isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9_-]{43}", value) is not None


def return_target(value):
    if len(value) > 2048:
        raise ValueError("Invalid return target")
    # Decode repeatedly to reject nested redirect/control escapes. The original,
    # not a normalized attacker-supplied URL, is saved only after these checks.
    current = value
    for _ in range(8):
        if not current.startswith("/") or current.startswith("//") or "\\" in current or any(ord(c) <= 32 or ord(c) == 127 for c in current):
            raise ValueError("Invalid return target")
        parts = urlsplit(current)
        if parts.scheme or parts.netloc or parts.fragment or posixpath.normpath(parts.path).startswith("/auth"):
            raise ValueError("Invalid return target")
        decoded = unquote(current, errors="strict")
        if decoded == current:
            return value
        current = decoded
    raise ValueError("Invalid return target")
