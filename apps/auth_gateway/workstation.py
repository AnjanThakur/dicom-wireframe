"""Public empty workstation shell and explicitly allowlisted static resources.

Clinical data remains behind the authenticated proxy. This module does not import
the standalone server, geometric prototype or shared clinical mock.
"""
import asyncio
import json
from pathlib import Path
from fastapi import Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, JSONResponse, Response
from starlette.requests import ClientDisconnect
from apps.cathlab_demo.assets import PRACTICE_FILES, PRACTICE_FRAME, REVIEW_FILES

WEB = Path(__file__).resolve().parents[1] / 'cathlab_demo' / 'web'
WORKSTATION_CSP = (
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
    "img-src 'self' blob: data:; connect-src 'self'; font-src 'self' data:; "
    "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
)


def install(app, settings, require_session, check_csrf):
    practice_enabled = settings.development and settings.synthetic_upstream
    assets = REVIEW_FILES | PRACTICE_FILES if practice_enabled else REVIEW_FILES

    @app.get('/')
    def workspace():
        return FileResponse(WEB / 'cine.html')

    @app.get('/assets/{filename}')
    def asset(filename: str):
        if filename == 'plotly.js':
            return FileResponse(WEB / 'vendor' / 'plotly.min.js', media_type='text/javascript')
        if filename not in assets:
            return JSONResponse({'detail': 'Asset not found.'}, status_code=404)
        return FileResponse(WEB / filename, media_type=assets[filename])

    if practice_enabled:
        from apps.cathlab_demo.dicom_frames import MAX_BYTES, acquisition_metadata, image_dimensions, render_png

        def render_frame(data, index):
            dimensions = image_dimensions(data)
            return render_png(data, index, dimensions), dimensions[2], acquisition_metadata(data, dimensions[2])

        def import_error(status, message):
            return JSONResponse({"error": {"code": "PRACTICE.DICOM", "message": message}}, status_code=status)

        @app.get('/practice/frame.png')
        async def practice_frame(request: Request):
            await require_session(request)
            return FileResponse(PRACTICE_FRAME, media_type='image/png')

        @app.post('/practice/dicom/{index}')
        async def import_frame(request: Request, index: int):
            row = await require_session(request)
            check_csrf(request, row, require_json=False)
            if request.headers.get("content-type") != "application/dicom":
                return import_error(415, "Choose a DICOM file.")
            data = bytearray()
            try:
                async with asyncio.timeout(15):
                    async for chunk in request.stream():
                        if len(data) + len(chunk) > MAX_BYTES:
                            return import_error(413, "Choose a DICOM file up to 32 MiB.")
                        data.extend(chunk)
            except (TimeoutError, ClientDisconnect):
                return import_error(408, "The file did not finish loading. Try again.")
            try:
                png, count, review = await run_in_threadpool(render_frame, data, index)
            except ValueError as error:
                return import_error(422, str(error))
            return Response(png, media_type="image/png", headers={
                "X-Frame-Count": str(count), "X-DICOM-Review": json.dumps(review),
            })

    @app.get('/demo-config')
    def config():
        # Public mode information only. Identity and CSRF require /me + /bootstrap.
        return {'auth_mode': 'oidc', 'sign_in_url': '/auth/login', 'synthetic_mock': False,
                'synthetic_upstream': settings.synthetic_upstream,
                'practice_enabled': practice_enabled,
                'practice_archive': settings.practice_archive,
                'read_only': True,
                'capability_notice': 'Synthetic artifact review only. Upload, selection, analysis, '
                'landing evaluation and simulation submissions are unavailable. '
                'Physiology and report review are unavailable for these sample acquisitions.'}
