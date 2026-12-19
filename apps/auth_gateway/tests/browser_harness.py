"""M4 isolated TCP fixture controlled only by parent-process stdin, never HTTP.

Publish loopback 8770/8771 for gateway/fake IdP. Only cine_auth_m2_test is used.
No product hooks, browser interception, real credentials or production lifetimes.
"""
import asyncio
from base64 import b64encode
from io import BytesIO
import json
import os
import sys
import tempfile
import time
from pathlib import Path
import psycopg
from cryptography.fernet import Fernet
from joserfc.jwk import RSAKey
from apps.auth_gateway.app import create_app
from apps.auth_gateway.config import Settings
from apps.auth_gateway.security import digest
from .conftest import Server, FakeOIDC, database
from .synthetic_upstream import SyntheticUpstream


def practice_dicom(shift=8, branch=False):
    import numpy as np
    from PIL import Image, ImageDraw
    from pydicom.dataset import FileDataset, FileMetaDataset
    from pydicom.uid import ExplicitVRLittleEndian, XRayAngiographicImageStorage
    from apps.cathlab_demo.assets import PRACTICE_FRAME

    with Image.open(PRACTICE_FRAME) as image:
        frame = image.convert("L")
    if branch:
        ImageDraw.Draw(frame).line([(319, 202), (334, 215), (350, 231), (371, 250), (395, 267), (420, 282)],
                                   fill=24, width=12, joint="curve")
    pixels = np.asarray(frame)
    meta = FileMetaDataset()
    meta.TransferSyntaxUID = ExplicitVRLittleEndian
    meta.MediaStorageSOPClassUID = XRayAngiographicImageStorage
    meta.MediaStorageSOPInstanceUID = "2.25.871664103083909969133874700"
    record = FileDataset(None, {}, file_meta=meta, preamble=b"\0" * 128)
    record.Rows, record.Columns = pixels.shape
    record.NumberOfFrames = 2
    record.CineRate = 15
    if shift == 8:
        record.PixelSpacing = ["0.23", "0.28"]
        record.PixelSpacingCalibrationType = "GEOMETRY"
    record.PresentationIntentType = "FOR PRESENTATION" if shift == 24 else "FOR PROCESSING"
    record.PositionerPrimaryAngle = str(shift)
    record.PositionerSecondaryAngle = "0"
    record.SamplesPerPixel = 1
    record.PhotometricInterpretation = "MONOCHROME2"
    record.BitsAllocated = record.BitsStored = 8
    record.HighBit, record.PixelRepresentation = 7, 0
    record.PixelData = np.stack([pixels, np.roll(pixels, shift, axis=1)]).tobytes()
    stream = BytesIO()
    record.save_as(stream, enforce_file_format=True)
    return stream.getvalue()


def main():
    dsn, owner = database.__wrapped__()
    with tempfile.TemporaryDirectory(prefix='m4-') as directory:
        root = Path(directory)
        key = RSAKey.generate_key(2048); key.ensure_kid()
        private = root/'assertion.pem'; private.write_bytes(key.as_pem(private=True))
        fixture_root = Path('/frozen')
        if not fixture_root.exists():
            fixture_root = Path(__file__).resolve().parents[2] / 'cathlab_demo/cine_package'
        save_uploads = os.environ.get("PRACTICE_ARCHIVE") == "true"
        backend = SyntheticUpstream(key.as_dict(private=False), root/'fixture.sqlite3',
                                    fixture_root / 'fixtures/oracle_spline_single', save_uploads=save_uploads)
        faults = {}
        auth_faults = {}
        job_running = [False]
        original_record = backend.record
        def record(row):
            value = original_record(row)
            if job_running[0]:
                value['jobs'][0]['status'] = 'Running'
                value['jobs'][0].pop('outcome', None)
            return value
        backend.record = record
        async def transport(scope, receive, send):
            fault = next((value for path,value in faults.items() if path in scope.get('path','')), None)
            if fault:
                fault['seen'] = fault.get('seen', 0) + 1
                if fault['seen'] <= fault.get('after', 0): fault = None
            if fault:
                await asyncio.sleep(fault.get('delay', 0))
                if fault.get('status'):
                    body = json.dumps({'detail':'Synthetic transport denial.'}).encode()
                    await send({'type':'http.response.start','status':fault['status'],'headers':[
                        (b'content-type',b'application/json'),(b'x-cine-trust-profile',b'synthetic-v1')]})
                    await send({'type':'http.response.body','body':body}); return
            await backend.app(scope,receive,send)
        upstream = Server(transport)
        bind = os.environ.get("CATHLAB_TEST_BIND", "127.0.0.1")
        fake = FakeOIDC(); provider = Server(fake.app, port=8771, host=bind); fake.origin=provider.origin
        clock = [time.time()]
        fake.clock = lambda: clock[0]
        settings = Settings(public_origin='http://127.0.0.1:8770', issuer=fake.issuer,
            client_id='synthetic-client', client_secret='synthetic-client-secret', database_url=dsn,
            sealing_key=Fernet.generate_key().decode(), development=True,
            upstream_origin=upstream.origin, synthetic_upstream=True, assertion_key_file=str(private),
            practice_archive=save_uploads,
            spool_directory=directory, proxy_deadline=4 if os.name == "nt" else 1.2)
        app = create_app(settings, clock=lambda:clock[0])
        async def edge(scope, receive, send):
            fault = auth_faults.get(scope.get('path'))
            if fault:
                await asyncio.sleep(fault.get('delay', 0))
                if fault.get('status'):
                    await send({'type':'http.response.start','status':fault['status'],'headers':[(b'content-type',b'application/json')]})
                    await send({'type':'http.response.body','body':b'{"detail":"Synthetic infrastructure failure."}'}); return
            await app(scope,receive,send)
        gateway = Server(edge, port=8770, host=bind)

        def reset():
            with psycopg.connect(owner) as db:
                db.execute('TRUNCATE gateway.sessions,gateway.login_transactions,gateway.provider_logout_events')
            with backend.connect() as db:
                if save_uploads:
                    db.execute('DELETE FROM practice_patient_studies')
                    db.execute('DELETE FROM practice_patients')
                    db.execute('DELETE FROM practice_workspaces')
                    db.execute('DELETE FROM practice_series')
                    db.execute('DELETE FROM practice_case_archives')
                    db.execute('DELETE FROM practice_cases')
                db.execute('DELETE FROM cases')
                for subject, cid in [('operator-A','case-A'), ('operator-B','case-B')]:
                    identity='oidc:'+digest(json.dumps([fake.issuer,subject],separators=(',',':')))
                    db.execute('INSERT INTO cases VALUES (?,?,?,?)',(cid,identity,'ser-'+cid,'job-'+cid))
            backend.mode='valid'; backend.delay=0; backend.override_body=None; backend.receipts.clear()
            faults.clear(); auth_faults.clear(); job_running[0]=False
            fake.subject='operator-A'; fake.roles=['operator']; fake.mode='valid'; clock[0]=time.time()
            fake.refresh_credentials.clear()

        reset()
        def reply(value): print(json.dumps(value),flush=True)
        reply({'ready':True})
        try:
            for line in sys.stdin:
                try:
                    command=json.loads(line); action=command['action']
                    if action=='reset': reset(); result={'ok':True}
                    elif action=='advance': clock[0]+=command['seconds']; result={'ok':True}
                    elif action=='identity':
                        fake.subject=command['subject']; fake.roles=command.get('roles',['operator']); result={'ok':True}
                    elif action=='provider': fake.mode=command['mode']; result={'ok':True}
                    elif action=='fault': faults[command['path']]=command; result={'ok':True}
                    elif action=='auth_fault': auth_faults[command['path']]=command; result={'ok':True}
                    elif action=='running': job_running[0]=command['value']; result={'ok':True}
                    elif action=='clear_faults': faults.clear(); auth_faults.clear(); backend.mode='valid'; backend.delay=0; result={'ok':True}
                    elif action=='practice_dicom': result={'dicom': b64encode(practice_dicom(command.get('shift', 8), command.get('branch', False))).decode('ascii')}
                    elif action=='delay': backend.delay=command['seconds']; result={'ok':True}
                    elif action=='stream': backend.mode=command['mode']; result={'ok':True}
                    elif action=='stats':
                        with psycopg.connect(owner) as db:
                            rows=db.execute('SELECT last_seen_at,absolute_expires_at,revoked_at FROM gateway.sessions').fetchall()
                        result={'calls':[{'method':r['method'],'target':r['target'],'size':r['size'],'sha256':r['sha256']} for r in backend.receipts],
                                'sessions':[[str(v) for v in row] for row in rows]}
                    elif action=='stop': reply({'ok':True}); break
                    else: raise ValueError('Unsupported command')
                    reply(result)
                except Exception:
                    reply({'error':'Fixture command failed; sensitive details suppressed.'})
        finally:
            gateway.stop(); upstream.stop(); provider.stop()


if __name__=='__main__': main()
