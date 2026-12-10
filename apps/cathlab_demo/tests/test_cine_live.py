"""Verify that live mode cannot serve fixture results or scenario controls."""

import asyncio
import json
import unittest

from apps.cathlab_demo.cine import create_app, validate_sign_in


async def request(app, path, method="GET"):
    payload = []
    pending = True

    async def receive():
        nonlocal pending
        if pending:
            pending = False
            return {"type": "http.request", "body": b"", "more_body": False}
        await asyncio.Future()

    async def send(message):
        payload.append(message)

    await app({
        "type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": method,
        "scheme": "http", "path": path, "root_path": "", "query_string": b"",
        "headers": [(b"host", b"127.0.0.1:8766")], "server": ("127.0.0.1", 8766),
        "client": ("127.0.0.1", 12345),
    }, receive, send)
    status = next(message["status"] for message in payload if message["type"] == "http.response.start")
    content = b"".join(message.get("body", b"") for message in payload if message["type"] == "http.response.body")
    return status, json.loads(content) if content else None


class CineLiveTests(unittest.TestCase):
    def test_live_only_serves_the_configuration_and_routing_error(self):
        app = create_app(live=True, sign_in_url="/sign-in")
        status, config = asyncio.run(request(app, "/demo-config"))
        self.assertEqual(status, 200)
        self.assertEqual(config, {"synthetic_mock": False, "sign_in_url": "/sign-in"})
        status, result = asyncio.run(request(app, "/api/v1/cases/case-0001/results"))
        self.assertEqual(status, 503)
        self.assertIn("gateway", result["error"]["message"])
        status, _ = asyncio.run(request(app, "/__mock__/mode/happy", "POST"))
        self.assertEqual(status, 404)

    def test_fixture_mode_keeps_mock_identity_without_live_sign_in(self):
        app = create_app(sign_in_url="/sign-in")
        status, config = asyncio.run(request(app, "/demo-config"))
        self.assertEqual(status, 200)
        self.assertEqual(config, {"synthetic_mock": True, "sign_in_url": None})
        status, identity = asyncio.run(request(app, "/api/v1/me"))
        self.assertEqual(status, 200)
        self.assertEqual(identity["display_name"], "Mock Operator")

    def test_sign_in_accepts_gateway_path_or_https(self):
        self.assertEqual(validate_sign_in("/sso/login"), "/sso/login")
        self.assertEqual(validate_sign_in("https://id.example.org/login"), "https://id.example.org/login")
        for invalid in ("//id.example.org/login", "javascript:alert(1)", "/\\id.example.org", "http://id.example.org"):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                validate_sign_in(invalid)
