"""Serve the Cine Physiology UI in fixture or same-origin live mode."""

import argparse
import os
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from starlette.middleware.trustedhost import TrustedHostMiddleware
import uvicorn

from .__main__ import plotly_bundle


ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
PACKAGE = ROOT / "cine_package"
REVIEW_FILES = {
    "session.mjs": "text/javascript", "api-client.mjs": "text/javascript",
    "extraction-display.mjs": "text/javascript", "result-integrity.mjs": "text/javascript",
    "cine-playback.mjs": "text/javascript", "frame-cache.mjs": "text/javascript",
    "viewer-interaction.mjs": "text/javascript", "viewer-overlay.mjs": "text/javascript",
    "viewport-transform.mjs": "text/javascript",
    "annotation-editing.mjs": "text/javascript", "annotation-pointer.mjs": "text/javascript",
    "linked-selection.mjs": "text/javascript",
    "interval-overlay.mjs": "text/javascript", "interval-interaction.mjs": "text/javascript",
    "viewport-layout.mjs": "text/javascript", "workstation.mjs": "text/javascript", "acquisition-gallery.mjs": "text/javascript",
    "companion-chart.mjs": "text/javascript",
    "workstation.css": "text/css",
    "job-poller.mjs": "text/javascript", "cine.js": "text/javascript", "cine.css": "text/css", "styles.css": "text/css",
}
PRACTICE_FILES = {
    "practice.mjs": "text/javascript", "profile.js": "text/javascript",
}
PRACTICE_FRAME = PACKAGE / "fixtures" / "oracle_spline_single" / "frames" / "frame_0028.png"


def validate_sign_in(value):
    if not value:
        return None
    url = urlsplit(value)
    if url.scheme == "https" and url.hostname and not (url.username or url.password):
        return value
    if value.startswith("/") and not (url.scheme or url.netloc or value.startswith("//") or "\\" in value):
        return value
    raise ValueError("Sign-in must be an absolute path on the gateway or an HTTPS URL.")


def create_app(*, live=False, sign_in_url=None, public_host=None):
    sign_in_url = validate_sign_in(sign_in_url) if live else None
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    assets = REVIEW_FILES if live else REVIEW_FILES | PRACTICE_FILES
    hosts = ["localhost", "127.0.0.1"]
    if public_host:
        if not public_host.replace(".", "").replace("-", "").isalnum():
            raise ValueError("CATHLAB_PUBLIC_HOST must be the exact gateway hostname.")
        hosts.append(public_host)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=hosts)

    @app.middleware("http")
    async def same_origin(request: Request, next_handler):
        if request.method not in {"GET", "HEAD"}:
            origin = request.headers.get("origin")
            if origin and origin != f"{request.url.scheme}://{request.headers.get('host')}":
                return JSONResponse({"error": {"message": "Open CathLab from its configured address."}}, status_code=403)
        response = await next_handler(request)
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        if request.url.path in {"/", "/practice"}:
            response.headers["Content-Security-Policy"] = (
                "default-src 'self'; script-src 'self' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; "
                "img-src 'self' blob: data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'"
            )
        return response

    @app.get("/")
    def workspace():
        return FileResponse(WEB / "cine.html")

    @app.get("/assets/{filename}")
    def asset(filename: str):
        if filename == "plotly.js":
            return Response(plotly_bundle(), media_type="text/javascript")
        if filename not in assets:
            return JSONResponse({"error": {"message": "Asset not found."}}, status_code=404)
        return FileResponse(WEB / filename, media_type=assets[filename])

    @app.get("/contract.yaml")
    def contract():
        return FileResponse(PACKAGE / "api" / "openapi.yaml", media_type="application/yaml")

    @app.get("/demo-config")
    def config():
        return {"sign_in_url": sign_in_url, "synthetic_mock": not live}

    if live:
        @app.get("/api/v1/{path:path}")
        def api_not_routed(path: str):
            return JSONResponse({"error": {
                "code": "SYSTEM.WORKSTATION_UNAVAILABLE",
                "message": "The gateway has not routed the Cine Physiology API to the analysis service.",
            }}, status_code=503)
    else:
        from .cine_package.mock_server.main import app as mock

        @app.get("/practice")
        def practice():
            return workspace()

        @app.get("/practice/frame.png")
        def practice_frame():
            return FileResponse(PRACTICE_FRAME, media_type="image/png")

        app.mount("/", mock)

    return app


def main(default_port=8765):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=default_port)
    parser.add_argument("--live", action="store_true", help="Serve the UI behind the same-origin analysis gateway.")
    args = parser.parse_args()
    try:
        app = create_app(live=args.live, sign_in_url=os.environ.get("CATHLAB_SIGN_IN_URL"),
                         public_host=os.environ.get("CATHLAB_PUBLIC_HOST"))
    except ValueError as error:
        parser.error(str(error))
    uvicorn.run(app, host="127.0.0.1", port=args.port, access_log=False)


if __name__ == "__main__":
    main()
