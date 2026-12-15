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
from fastapi.responses import JSONResponse, Response, StreamingResponse
from apps.auth_gateway.assertions import ISSUER, AUDIENCE, TYPE, headers_digest
from apps.auth_gateway.route_policy import canonical_path, match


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
    def __init__(self,public_key,state_file,fixture_directory):
        self.key=RSAKey.import_key(public_key)
        self.state_file=str(state_file)
        self.fixtures=Path(fixture_directory)
        self.app=FastAPI(docs_url=None,redoc_url=None,openapi_url=None)
        self.app.add_middleware(VerifiedProfile)
        self.calls=0; self.accepted=0; self.active_streams=0; self.cancelled_streams=0
        self.receipts=[]; self.last_assertion=None
        self.mode="valid"; self.delay=0; self.override_body=None; self.override_status=200; self.override_headers={}
        with self.connect() as db:
            db.execute("CREATE TABLE IF NOT EXISTS replay(jti TEXT PRIMARY KEY,expires REAL NOT NULL)")
            db.execute("CREATE TABLE IF NOT EXISTS cases(id TEXT PRIMARY KEY,owner TEXT NOT NULL,series TEXT NOT NULL,job TEXT NOT NULL)")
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
        series=self.read_json('series_meta.json'); series.update(case_id=row['id'],series_id=row['series'])
        job={'job_id':row['job'],'case_id':row['id'],'type':'stage_a','status':'Complete','analysis_version':1,
             'created_at':'2026-12-09T10:00:00Z','reasons':[], 'outcome':{'status':'success',
                 'reason_codes':[], 'has_curve':False, 'has_residual':False, 'has_envelope':False}}
        return {'case_id':row['id'],'label':'Synthetic transport fixture','derived_status':'extraction_complete',
                'archived':False,'created_at':'2026-12-09T10:00:00Z','analysis_version':1,
                'series':[series],'jobs':[job],'active_notices':[]}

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
        try:
            if not canonical_path(request.scope['raw_path']) or not match(request.url.path): raise TrustRejected()
            claims=self.verify(request)
            digest=hashlib.sha256(); body=bytearray(); count=0
            async with asyncio.timeout(12):
                async for chunk in request.stream():
                    count+=len(chunk)
                    if count>501_048_576: raise TrustRejected()
                    digest.update(chunk)
                    if len(body)+len(chunk)<=1024*1024: body.extend(chunk)
            if digest.hexdigest()!=claims['body_sha256']: raise TrustRejected()
        except Exception:
            return self.error(503,'SYSTEM.WORKSTATION_UNAVAILABLE','Service identity verification failed.')
        request.state.trust_verified=True
        self.accepted+=1
        self.last_assertion=request.headers['x-cine-assertion']
        self.receipts.append({'method':request.method,'target':claims['htu'],'subject':claims['sub'],'roles':claims['roles'],
                              'headers':dict(request.headers),'body':bytes(body),'size':count,'sha256':digest.hexdigest()})
        path=request.url.path
        with self.connect() as db:
            if path=='/api/v1/cases' and request.method=='POST':
                cid='case-'+uuid.uuid4().hex
                db.execute('INSERT INTO cases(id,owner,series,job) VALUES (?,?,?,?)',(cid,claims['sub'],'ser-'+cid[5:],'job-'+cid[5:]))
                row=db.execute('SELECT * FROM cases WHERE id=?',(cid,)).fetchone()
                result=JSONResponse(self.record(row),status_code=201)
            elif path=='/api/v1/cases':
                rows=db.execute('SELECT * FROM cases WHERE owner=?',(claims['sub'],)).fetchall()
                result=JSONResponse({'cases':[self.record(r) for r in rows],'total':len(rows),'limit':50,'offset':0})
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
                if '/series/' in path and len(parts)>6 and parts[6]!=row['series']:
                    return self.error(404,'RESOURCE.NOT_FOUND','Resource not found.')
                if '/frames/' in path:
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
                             state,os.environ['SYNTHETIC_FIXTURE_DIRECTORY']).app


if __name__=='__main__':
    import uvicorn
    uvicorn.run(from_environment(),host='0.0.0.0',port=8090,access_log=False,log_config=None,log_level='critical',proxy_headers=False)
