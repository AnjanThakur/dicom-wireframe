"""Synthetic authorization-aware transport fixture. Never a clinical backend.
No medical calculations, public reset controls, provider credentials or signing key.
SQLite holds synthetic ownership and replay IDs only, on a dedicated local mount.
"""
import asyncio
from contextlib import contextmanager, closing
import gzip
import hashlib
import json
import math
import os
from pathlib import Path
import re
import sqlite3
import time
import uuid
from joserfc import jwt
from joserfc.jwk import RSAKey
from joserfc.jwt import JWTClaimsRegistry
from fastapi import FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse, Response, StreamingResponse
from apps.auth_gateway.assertions import ISSUER, AUDIENCE, TYPE, headers_digest
from apps.auth_gateway.route_policy import PRACTICE_CASE_MANAGEMENT, PRACTICE_QUALITY, PRACTICE_WORKSPACE, canonical_path, match


class TrustRejected(Exception): pass


class VerifiedProfile:
    """Header-only pure ASGI wrapper: never normalize or complete a failed stream."""
    def __init__(self,app): self.app=app

    async def __call__(self,scope,receive,send):
        async def emit(message):
            if message['type']=='http.response.start' and scope.get('state',{}).get('trust_verified'):
                message={**message,'headers':list(message.get('headers',[]))+[(b'x-cine-trust-profile',b'synthetic-v1')]}
            await send(message)
        await self.app(scope,receive,emit)


class SyntheticUpstream:
    def __init__(self,public_key,state_file,fixture_directory, *, save_uploads=False):
        self.key=RSAKey.import_key(public_key)
        self.state_file=str(state_file)
        self.fixtures=Path(fixture_directory)
        self.archive = None
        if save_uploads:
            from . import practice_archive
            self.archive = practice_archive
        self.app=FastAPI(docs_url=None,redoc_url=None,openapi_url=None)
        self.app.add_middleware(VerifiedProfile)
        self.calls=0; self.accepted=0; self.active_streams=0; self.cancelled_streams=0
        self.receipts=[]; self.last_assertion=None
        self.mode="valid"; self.delay=0; self.override_body=None; self.override_status=200; self.override_headers={}
        with self.connect() as db:
            db.execute("CREATE TABLE IF NOT EXISTS replay(jti TEXT PRIMARY KEY,expires REAL NOT NULL)")
            db.execute("CREATE TABLE IF NOT EXISTS cases(id TEXT PRIMARY KEY,owner TEXT NOT NULL,series TEXT NOT NULL,job TEXT NOT NULL)")
            if self.archive:
                self.archive.initialize(db)
                from . import patient_store
                patient_store.initialize(db)
        self.app.api_route("/{path:path}",methods=["GET","POST","DELETE","PATCH","PUT","HEAD","OPTIONS"])(self.handle)

    @contextmanager
    def connect(self):
        conn=sqlite3.connect(self.state_file,timeout=.25)
        conn.row_factory=sqlite3.Row
        try:
            with conn: yield conn
        finally: conn.close()

    def verify(self,request):
        token=request.headers.get("x-cine-assertion","")
        if not token or sum(k.lower()==b"x-cine-assertion" for k,_ in request.scope['headers'])!=1: raise TrustRejected()
        signed=jwt.decode(token,self.key,algorithms=["RS256"])
        c=signed.claims; now=time.time()
        JWTClaimsRegistry(now=now,leeway=1,iss={"essential":True,"value":ISSUER},
                          aud={"essential":True,"value":AUDIENCE},sub={"essential":True},
                          exp={"essential":True},iat={"essential":True},nbf={"essential":True},jti={"essential":True}).validate(c)
        if signed.header.get('typ')!=TYPE or c.get('iss')!=ISSUER or c.get('aud')!=AUDIENCE: raise TrustRejected()
        if not isinstance(c.get('sub'),str) or not c['sub']: raise TrustRejected()
        if not isinstance(c.get('jti'),str) or not re.fullmatch(r'[A-Za-z0-9_-]{43}',c['jti']): raise TrustRejected()
        for name in ('iat','exp','auth_time'):
            if not isinstance(c.get(name),(int,float)) or isinstance(c[name],bool) or not math.isfinite(c[name]): raise TrustRejected()
        if not 0<c['exp']-c['iat']<=30 or c['iat']>now+1: raise TrustRejected()
        roles=c.get('roles')
        if not isinstance(roles,list) or not roles or any(r not in {'operator','admin'} for r in roles): raise TrustRejected()
        target=request.scope['raw_path']+(b'?'+request.scope['query_string'] if request.scope['query_string'] else b'')
        if c.get('htm')!=request.method or c.get('htu')!=target.decode('ascii'): raise TrustRejected()
        headers=[(k.decode('latin-1'),v.decode('latin-1')) for k,v in request.scope['headers']]
        if c.get('headers_sha256')!=headers_digest(headers): raise TrustRejected()
        if not isinstance(c.get('body_sha256'),str) or not re.fullmatch(r'[0-9a-f]{64}',c['body_sha256']): raise TrustRejected()
        # Durable, atomic, single-use before reading/processing a potentially large upload.
        with self.connect() as db:
            db.execute('DELETE FROM replay WHERE expires<?',(now-1,))
            try: db.execute('INSERT INTO replay(jti,expires) VALUES (?,?)',(c['jti'],c['exp']))
            except sqlite3.IntegrityError: raise TrustRejected()
        return c

    def read_json(self,name):
        return json.loads((self.fixtures/name).read_text(encoding='utf-8'))

    def record(self,row):
        saved_series = []
        if self.archive:
            with self.connect() as db:
                saved_series = self.archive.series_for(db, row['id'])
                practice_case = db.execute("""
                    SELECT p.*, a.case_id IS NOT NULL AS archived FROM practice_cases p
                    LEFT JOIN practice_case_archives a ON a.case_id=p.case_id WHERE p.case_id=?
                """, (row['id'],)).fetchone()
            if practice_case:
                return {'case_id':row['id'], 'label':practice_case['label'], 'derived_status':'empty',
                        'archived':bool(practice_case['archived']), 'manageable':True, 'created_at':practice_case['created_at'], 'analysis_version':1,
                        'series':saved_series, 'jobs':[], 'active_notices':[]}
        series=self.read_json('series_meta.json'); series.update(case_id=row['id'],series_id=row['series'])
        if self.archive:
            series["synthetic_training"] = True
        job={'job_id':row['job'],'case_id':row['id'],'type':'stage_a','status':'Complete','analysis_version':1,
             'created_at':'2026-12-09T10:00:00Z','reasons':[], 'outcome':{'status':'success',
                 'reason_codes':[], 'has_curve':False, 'has_residual':False, 'has_envelope':False}}
        return {'case_id':row['id'],'label':'Synthetic transport fixture','derived_status':'extraction_complete',
                'archived':False,'created_at':'2026-12-09T10:00:00Z','analysis_version':1,
                'series':[series, *saved_series],'jobs':[job],'active_notices':[]}

    def report(self):
        # Static supplied fixture arrays, unchanged in meaning; no computation.
        return json.dumps({'report_version':'1.0','exported_at':'2026-12-09T10:00:00Z','analysis_version':1,
                           'results':self.read_json('results_happy_s0.json'),'provenance':self.read_json('PROVENANCE.json')},
                          indent=2,ensure_ascii=True).encode()+b'\n'

    @staticmethod
    def error(status,code,message):
        return JSONResponse({'error':{'code':code,'message':message}},status_code=status)

    async def handle(self,request:Request):
        self.calls+=1
        path=request.url.path
        saving = self.archive and request.method == "POST" and re.fullmatch(r"/api/v1/cases/[^/]+/series", path)
        route=match(path, bool(self.archive))
        capture_limit = self.archive.UPLOAD_LIMIT if saving else 1024*1024
        try:
            if not canonical_path(request.scope['raw_path'], bool(self.archive)) or not route: raise TrustRejected()
            claims=self.verify(request)
            digest=hashlib.sha256(); body=bytearray(); count=0
            async with asyncio.timeout(12):
                async for chunk in request.stream():
                    count+=len(chunk)
                    if count>501_048_576: raise TrustRejected()
                    digest.update(chunk)
                    if len(body)+len(chunk)<=capture_limit: body.extend(chunk)
            if digest.hexdigest()!=claims['body_sha256']: raise TrustRejected()
        except Exception:
            return self.error(503,'SYSTEM.WORKSTATION_UNAVAILABLE','Service identity verification failed.')
        request.state.trust_verified=True
        self.accepted+=1
        self.last_assertion=request.headers['x-cine-assertion']
        if not saving and route is not PRACTICE_WORKSPACE:
            self.receipts.append({'method':request.method,'target':claims['htu'],'subject':claims['sub'],'roles':claims['roles'],
                                  'headers':dict(request.headers),'body':bytes(body),'size':count,'sha256':digest.hexdigest()})
        with self.connect() as db:
            if path.startswith('/practice/archive/patients') and self.archive:
                from . import patient_store
                try:
                    payload = json.loads(body) if body else None
                    parts = path.removeprefix('/practice/archive/patients').strip('/').split('/')
                    status, payload = patient_store.handle(db, claims['sub'], request.method,
                                                          [] if parts == [''] else parts, payload)
                    if status == 200 and request.method == 'GET' and len(parts) == 2:
                        rows = db.execute('''SELECT c.* FROM cases c JOIN practice_patient_studies l
                            ON l.case_id=c.id WHERE l.patient_id=? AND c.owner=?''', (parts[0], claims['sub'])).fetchall()
                        records = [self.record(row) for row in rows]
                        if request.query_params.get('include_archived') != 'true':
                            records = [record for record in records if not record['archived']]
                        records.sort(key=lambda record: (record['created_at'], record['case_id']), reverse=True)
                        limit = min(100, max(1, int(request.query_params.get('limit', 50))))
                        offset = max(0, int(request.query_params.get('offset', 0)))
                        payload = {'cases': records[offset:offset+limit], 'total': len(records), 'limit': limit, 'offset': offset}
                except (ValueError, TypeError):
                    status, payload = 422, {'detail': 'Enter a valid patient reference, label or study link.'}
                if status >= 400:
                    payload = {'error': {'code': 'PRACTICE.PATIENT', 'message': payload['detail']}}
                result = JSONResponse(payload, status_code=status)
            elif route is PRACTICE_CASE_MANAGEMENT:
                result = self.manage_practice_case(db, claims['sub'], request, body)
            elif route is PRACTICE_QUALITY:
                result = await run_in_threadpool(self.practice_quality, claims['sub'], request)
            elif route is PRACTICE_WORKSPACE:
                result = self.practice_workspace(db, claims['sub'], request, body, count)
            elif path=='/api/v1/cases' and request.method=='POST':
                if self.archive:
                    try:
                        label = json.loads(body).get("label", "").strip()
                    except (AttributeError, ValueError):
                        label = ""
                    if not 1 <= len(label) <= 100:
                        return self.error(422, "UPLOAD.NOT_DICOM", "Enter a case label of 1–100 characters.")
                    row = self.archive.add_case(db, claims['sub'], label)
                    db.commit()
                else:
                    cid='case-'+uuid.uuid4().hex
                    db.execute('INSERT INTO cases(id,owner,series,job) VALUES (?,?,?,?)',(cid,claims['sub'],'ser-'+cid[5:],'job-'+cid[5:]))
                    row=db.execute('SELECT * FROM cases WHERE id=?',(cid,)).fetchone()
                result=JSONResponse(self.record(row),status_code=201)
            elif path=='/api/v1/cases':
                rows=db.execute('SELECT * FROM cases WHERE owner=?',(claims['sub'],)).fetchall()
                records = [self.record(row) for row in rows]
                if self.archive:
                    if request.query_params.get("include_archived") != "true":
                        records = [record for record in records if not record["archived"]]
                    records.sort(key=lambda record: (record["created_at"], record["case_id"]), reverse=True)
                    try:
                        limit = min(100, max(1, int(request.query_params.get("limit", 50))))
                        offset = max(0, int(request.query_params.get("offset", 0)))
                    except ValueError:
                        return self.error(422, "PRACTICE.INVALID_CASE", "Choose a valid case list page.")
                else:
                    limit, offset = 50, 0
                result = JSONResponse({'cases': records[offset:offset + limit], 'total': len(records),
                                       'limit': limit, 'offset': offset})
            elif path=='/api/v1/health': result=JSONResponse({'status':'ok','api_version':'1.0.0-ui-freeze','registry_version':'0.1.0'})
            elif path=='/api/v1/reason-codes': result=Response((self.fixtures.parent.parent/'api/reason_codes.json').read_bytes(),media_type='application/json')
            else:
                parts=path.split('/')
                if parts[3]=='cases': row=db.execute('SELECT * FROM cases WHERE id=?',(parts[4],)).fetchone()
                elif parts[3]=='jobs': row=db.execute('SELECT * FROM cases WHERE job=?',(parts[4],)).fetchone()
                else: row=None
                if not row: return self.error(404,'RESOURCE.NOT_FOUND','Resource not found.')
                if row['owner']!=claims['sub']: return self.error(403,'AUTHZ.NOT_OWNER','This case belongs to another operator.')
                record=self.record(row)
                if record["archived"] and request.method != "GET":
                    return self.error(409, "PRACTICE.CASE_ARCHIVED", "Restore the case before making changes.")
                if saving:
                    if count > capture_limit:
                        return self.error(413, "UPLOAD.TOO_LARGE", "Choose a DICOM file up to 32 MiB.")
                    try:
                        dicom, frames, upload_hash = await run_in_threadpool(
                            self.archive.read_upload, bytes(body), request.headers.get("content-type", ""))
                    except OverflowError as error:
                        return self.error(413, "UPLOAD.TOO_LARGE", str(error))
                    except ValueError as error:
                        return self.error(422, "UPLOAD.NOT_DICOM", str(error))
                    series = self.archive.add_series(db, row['id'], dicom, frames, upload_hash)
                    result = JSONResponse(series, status_code=201)
                elif self.archive and len(parts) > 6 and parts[5] == "series" and parts[6].startswith(self.archive.SERIES_PREFIX):
                    result = await self.saved_series(db, row['id'], parts, request.method)
                elif self.archive and not row['series']:
                    if request.method == "GET" and path.endswith("/series"):
                        result = JSONResponse({"series": record["series"]})
                    elif request.method == "GET" and path.endswith("/jobs"):
                        result = JSONResponse({"jobs": []})
                    elif request.method == "GET" and len(parts) == 5:
                        result = JSONResponse(record)
                    else:
                        return self.error(404,'RESOURCE.NOT_FOUND','Resource unavailable for this practice case.')
                elif '/series/' in path and len(parts)>6 and parts[6]!=row['series']:
                    return self.error(404,'RESOURCE.NOT_FOUND','Resource not found.')
                elif '/frames/' in path:
                    index=parts[-1]
                    if not index.isdigit() or not 0 <= int(index) < record['series'][0]['n_frames']:
                        return self.error(404,'RESOURCE.NOT_FOUND','Resource not found.')
                    result=Response((self.fixtures/f'frames/frame_{int(index):04d}.png').read_bytes(),media_type='image/png')
                elif path.endswith('/report'):
                    result=Response(self.report(),media_type='application/json',headers={'Content-Disposition':'attachment; filename="synthetic-report.json"'})
                elif path.endswith('/extraction'):
                    data=self.read_json('extraction_display.json'); data['series_id']=row['series']; result=JSONResponse(data)
                elif path.endswith('/results'): result=Response((self.fixtures/'results_happy_s0.json').read_bytes(),media_type='application/json')
                elif path.endswith('/provenance'): result=Response((self.fixtures/'PROVENANCE.json').read_bytes(),media_type='application/json')
                elif path.endswith('/virtual-stents'): result=Response((self.fixtures/'virtual_stent_examples.json').read_bytes(),media_type='application/json')
                elif path.endswith('/landing-zone'): result=Response((self.fixtures/'landing_zone_covers_focal.json').read_bytes(),media_type='application/json')
                elif path.endswith('/series'): result=JSONResponse({'series':record['series']}) if request.method=='GET' else JSONResponse(record['series'][0],status_code=201)
                elif path.endswith('/jobs'): result=JSONResponse({'jobs':record['jobs']}) if request.method=='GET' else JSONResponse(record['jobs'][0],status_code=202)
                elif path.endswith(('/precheck','/virtual-stent')): result=JSONResponse(record['jobs'][0],status_code=202)
                elif '/jobs/' in path: result=JSONResponse(record['jobs'][0])
                elif '/series/' in path: result=JSONResponse(record['series'][0]) if request.method=='GET' else Response(status_code=204)
                else: result=JSONResponse(record)
        if self.delay: await asyncio.sleep(self.delay)
        if self.mode=='redirect': return Response(status_code=307,headers={'Location':'http://internal.invalid/private'})
        if self.override_body is not None:
            result=Response(self.override_body,status_code=self.override_status,headers=self.override_headers)
        if self.mode=='gzip':
            result=Response(gzip.compress(result.body,mtime=0),status_code=result.status_code,
                            headers={**dict(result.headers),'Content-Encoding':'gzip'})
            result.headers['content-length']=str(len(result.body))
        if self.mode in {'stream','stall','broken','drip'}:
            payload=result.body
            async def chunks():
                self.active_streams+=1
                try:
                    yield payload[:32]
                    if self.mode=='stall': await asyncio.sleep(3)
                    else: await asyncio.sleep(.03)
                    if self.mode=='broken': raise RuntimeError('Synthetic stream interruption')
                    for i in range(32,len(payload),1024):
                        yield payload[i:i+1024]; await asyncio.sleep(.05 if self.mode=='drip' else .002)
                except asyncio.CancelledError:
                    self.cancelled_streams+=1; raise
                finally: self.active_streams-=1
            result=StreamingResponse(chunks(),status_code=result.status_code,headers={k:v for k,v in result.headers.items() if k!='content-length'})
        result.headers['X-Synthetic-Only']='true'
        result.headers['Set-Cookie']='session=UNTRUSTED; Path=/'
        return result

    def practice_quality(self, subject, request):
        if request.method != "GET":
            return Response(status_code=405)
        _, _, _, case_id, series_id, _ = request.url.path.split("/")
        with self.connect() as db:
            case = db.execute("SELECT owner FROM cases WHERE id=?", (case_id,)).fetchone()
            if case is None:
                return self.error(404, "RESOURCE.NOT_FOUND", "This case is unavailable.")
            if case["owner"] != subject:
                return self.error(403, "AUTHZ.NOT_OWNER", "This case belongs to another operator.")
            review = self.archive.review_acquisition(db, case_id, series_id)
        if review is None:
            return self.error(404, "RESOURCE.NOT_FOUND", "This angiogram is unavailable.")
        return JSONResponse({"case_id": case_id, "series_id": series_id, **review})

    def manage_practice_case(self, db, subject, request, body):
        case_id = request.url.path.split("/")[3]
        row = db.execute("""
            SELECT c.owner FROM cases c JOIN practice_cases p ON p.case_id=c.id WHERE c.id=?
        """, (case_id,)).fetchone()
        if row is None:
            return self.error(404, "RESOURCE.NOT_FOUND", "This saved case is unavailable.")
        if row["owner"] != subject:
            return self.error(403, "AUTHZ.NOT_OWNER", "This case belongs to another operator.")
        try:
            change = json.loads(body)
            action = change.get("action")
            label = change.get("label", "")
        except (AttributeError, ValueError):
            return self.error(422, "PRACTICE.INVALID_CASE", "Check the case changes.")
        if action == "rename" and isinstance(label, str) and 1 <= len(label.strip()) <= 100:
            db.execute("UPDATE practice_cases SET label=? WHERE case_id=?", (label.strip(), case_id))
        elif action == "archive":
            db.execute("INSERT OR IGNORE INTO practice_case_archives VALUES (?)", (case_id,))
        elif action == "restore":
            db.execute("DELETE FROM practice_case_archives WHERE case_id=?", (case_id,))
        else:
            return self.error(422, "PRACTICE.INVALID_CASE", "Choose a valid case action or name.")
        db.commit()
        updated = db.execute("SELECT * FROM cases WHERE id=?", (case_id,)).fetchone()
        return JSONResponse(self.record(updated))

    def practice_workspace(self, db, subject, request, body, count):
        _, _, _, case_id, series_id, _ = request.url.path.split("/")
        case = db.execute("SELECT owner FROM cases WHERE id=?", (case_id,)).fetchone()
        if case is None:
            return self.error(404, "RESOURCE.NOT_FOUND", "This case is unavailable.")
        if case["owner"] != subject:
            return self.error(403, "AUTHZ.NOT_OWNER", "This case belongs to another operator.")
        if request.method != "GET" and db.execute(
            "SELECT 1 FROM practice_case_archives WHERE case_id=?", (case_id,)
        ).fetchone():
            return self.error(409, "PRACTICE.CASE_ARCHIVED", "Restore the case before saving work.")
        image = db.execute("SELECT metadata FROM practice_series WHERE id=? AND case_id=?", (series_id, case_id)).fetchone()
        if image is None:
            return self.error(404, "RESOURCE.NOT_FOUND", "This angiogram is unavailable.")
        frame_count = json.loads(image["metadata"])["n_frames"]
        if request.method == "GET":
            frame = request.query_params.get("frame")
            if frame is not None and (not frame.isascii() or not frame.isdigit() or len(frame) > 3 or int(frame) >= frame_count):
                return self.error(422, "PRACTICE.INVALID_WORKSPACE", "Choose an available frame.")
            return JSONResponse(self.archive.workspace(db, series_id, None if frame is None else int(frame)))
        if request.method != "POST":
            return Response(status_code=405)
        try:
            document = json.loads(body) if len(body) == count else None
            frame, revision, state = document["frame"], document["revision"], document["state"]
        except (ValueError, TypeError, KeyError):
            return self.error(422, "PRACTICE.INVALID_WORKSPACE", "This trace could not be saved.")
        if (type(frame) is not int or not 0 <= frame < frame_count or type(revision) is not int
                or not 0 <= revision < 2**53 or not self.archive.valid_workspace(state)):
            return self.error(422, "PRACTICE.INVALID_WORKSPACE", "This trace or stent plan could not be saved.")
        source = db.execute("SELECT dicom FROM practice_series WHERE id=? AND case_id=?", (series_id, case_id)).fetchone()
        rows, columns, *_ = self.archive.image_dimensions(source["dicom"])
        if not self.archive.fits_image(state, rows, columns):
            return self.error(422, "PRACTICE.INVALID_WORKSPACE", "Check trace positions and target widths against the image.")
        result = self.archive.save_workspace(db, series_id, frame, revision, state)
        if result is None:
            return self.error(409, "PRACTICE.WORKSPACE_CHANGED", "This frame was changed in another session. Reopen it before saving.")
        return JSONResponse(result)

    async def saved_series(self, db, case_id, parts, method):
        archived = db.execute("SELECT metadata FROM practice_series WHERE id=? AND case_id=?",
                              (parts[6], case_id)).fetchone()
        if archived and method == "GET":
            metadata = json.loads(archived["metadata"])
            if len(parts) == 7:
                return JSONResponse(metadata)
            if len(parts) == 9 and parts[7] == "frames" and parts[8].isdigit():
                index = int(parts[8])
                if index < metadata["n_frames"]:
                    dicom = db.execute("SELECT dicom FROM practice_series WHERE id=? AND case_id=?",
                                       (parts[6], case_id)).fetchone()["dicom"]
                    try:
                        image = await run_in_threadpool(self.archive.png, dicom, index)
                    except ValueError as error:
                        return self.error(422, "UPLOAD.CORRUPT_DICOM", str(error))
                    return Response(image, media_type="image/png")
        return self.error(404, "RESOURCE.NOT_FOUND", "Saved angiogram or frame unavailable.")


def from_environment():
    if os.environ.get('SYNTHETIC_ENVIRONMENT')!='development': raise RuntimeError('Synthetic fixture cannot run in production')
    state=Path(os.environ['SYNTHETIC_STATE_FILE'])
    # Deployment must initialize state explicitly; losing/emptying the replay
    # store must not silently reset replay protection on process restart.
    if not state.is_file(): raise RuntimeError('Synthetic state requires explicit initialization')
    with closing(sqlite3.connect(str(state))) as db:
        db.execute('SELECT jti FROM replay LIMIT 0')
        db.execute('SELECT id FROM cases LIMIT 0')
    return SyntheticUpstream(json.loads(Path(os.environ['SYNTHETIC_ASSERTION_PUBLIC_KEY']).read_text(encoding='utf-8')),
                             state,os.environ['SYNTHETIC_FIXTURE_DIRECTORY'],
                             save_uploads=os.environ.get("PRACTICE_ARCHIVE") == "true").app


if __name__=='__main__':
    import uvicorn
    uvicorn.run(from_environment(),host='0.0.0.0',port=8090,access_log=False,log_config=None,log_level='critical',proxy_headers=False)
