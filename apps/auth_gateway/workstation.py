"""Public empty workstation shell and explicitly allowlisted static resources.

Clinical data remains behind the authenticated proxy. This module does not import
the standalone server, geometric prototype or shared clinical mock.
"""
from pathlib import Path
from fastapi.responses import FileResponse, JSONResponse
from apps.cathlab_demo.assets import REVIEW_FILES

WEB = Path(__file__).resolve().parents[1] / 'cathlab_demo' / 'web'
WORKSTATION_CSP = (
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
    "img-src 'self' blob: data:; connect-src 'self'; font-src 'self' data:; "
    "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
)


def install(app, settings):
    @app.get('/')
    def workspace():
        return FileResponse(WEB / 'cine.html')

    @app.get('/assets/{filename}')
    def asset(filename: str):
        if filename == 'plotly.js':
            return FileResponse(WEB / 'vendor' / 'plotly.min.js', media_type='text/javascript')
        if filename not in REVIEW_FILES:
            return JSONResponse({'detail': 'Asset not found.'}, status_code=404)
        return FileResponse(WEB / filename, media_type=REVIEW_FILES[filename])

    @app.get('/demo-config')
    def config():
        # Public mode information only. Identity and CSRF require /me + /bootstrap.
        return {'auth_mode': 'oidc', 'sign_in_url': '/auth/login', 'synthetic_mock': False,
                'synthetic_upstream': settings.synthetic_upstream,
                'read_only': True,
                'capability_notice': 'Synthetic artifact review only. Upload, selection, analysis, '
                'landing evaluation and simulation submissions are unavailable. Acquisition-bound '
                'physiology and reports remain withheld pending verified backend ownership (CI-08).'}
