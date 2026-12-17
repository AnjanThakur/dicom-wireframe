"""Real HTTP proxy/assertion/authorization tests; no clinical algorithms."""
import concurrent.futures
from contextlib import contextmanager
from dataclasses import replace
import gzip
import hashlib
import json
import logging
import os
from pathlib import Path
import re
import socket
import ssl
import threading
import zlib
import time
import zipfile
import httpx
import pytest
from joserfc import jwt
from joserfc.jwk import RSAKey
from apps.auth_gateway.assertions import Signer, AUDIENCE, ISSUER, TYPE, headers_digest
from apps.auth_gateway.security import opaque
from apps.auth_gateway.route_policy import ROUTES
from .conftest import Server
from .synthetic_upstream import SyntheticUpstream


@pytest.fixture
def p(h,tmp_path):
    key=RSAKey.generate_key(2048); key.ensure_kid()
    private=tmp_path/'assertion.pem'; private.write_bytes(key.as_pem(private=True))
    root=Path('/frozen') if Path('/frozen').exists() else Path(__file__).resolve().parents[2]/'cathlab_demo/cine_package'
    backend=SyntheticUpstream(key.as_dict(private=False),tmp_path/'state.sqlite3',root/'fixtures/oracle_spline_single')
    server=Server(backend.app)
    h.settings=replace(h.settings,upstream_origin=server.origin,synthetic_upstream=True,
                       assertion_key_file=str(private),spool_directory=str(tmp_path))
    h.restart()
    assert h.login().status_code==303
    h.backend,h.upstream,h.assertion_key,h.fixture_root,h.tmp=backend,server,key,root,tmp_path
    try: yield h
    finally: server.stop()


def create(p,client=None):
    client=client or p.client
    r=client.post('/api/v1/cases',headers=p.headers(client),json={'label':'Synthetic'})
    assert r.status_code==201
    return r.json()


def test_m4_supplied_extraction_job_obeys_frozen_outcome_and_series_binding(p):
    case=create(p)
    assert case['derived_status']=='extraction_complete'
    job=case['jobs'][0]
    assert job['type']=='stage_a' and job['status']=='Complete'
    assert job['outcome']=={'status':'success','reason_codes':[],
                           'has_curve':False,'has_residual':False,'has_envelope':False}
    assert 'series_id' not in job
    extraction=p.client.get(f"/api/v1/cases/{case['case_id']}/extraction").json()
    assert extraction['series_id']==case['series'][0]['series_id']
    assert extraction['analysis_version']==case['analysis_version']


def test_m4_supplied_frames_use_requested_index_and_reject_out_of_range(p):
    case=create(p); series=case['series'][0]
    path=f"/api/v1/cases/{case['case_id']}/series/{series['series_id']}/frames/"
    for index in (0,16,86):
        r=p.client.get(path+str(index))
        assert r.status_code==200
        assert r.content==(p.fixture_root/f'fixtures/oracle_spline_single/frames/frame_{index:04d}.png').read_bytes()
    assert p.client.get(path+'87').status_code==404


@contextmanager
def another(p,subject='operator-B',roles=None):
    p.fake.subject=subject; p.fake.roles=roles or ['operator']
    client=p.new_client()
    assert p.login(client).status_code==303
    try: yield client
    finally: client.close()


def reset_proxy(p,**settings):
    p.settings=replace(p.settings,**settings); p.restart()


def wait_clean(p):
    for _ in range(100):
        if p.gateway.server.config.app.state.clinical_proxy.active==0 and p.backend.active_streams==0: break
        time.sleep(.02)
    assert p.gateway.server.config.app.state.clinical_proxy.active==0
    assert p.backend.active_streams==0
    assert not list(p.tmp.glob('tmp*'))


def signed_request(p,path='/api/v1/health',method='GET',body=b'',claims_change=None,key=None,headers_change=None):
    row=p.rows()[0]
    with httpx.Client(trust_env=False) as client:
        req=client.build_request(method,p.upstream.origin+path,content=body)
        headers=[(k.decode('latin-1'),v.decode('latin-1')) for k,v in req.headers.raw]
        token=Signer(p.settings.assertion_key_file).mint(row,method,path,hashlib.sha256(body).hexdigest(),headers)
        if claims_change or key:
            c=jwt.decode(token,p.assertion_key,algorithms=['RS256']).claims
            c.update(claims_change or {})
            sign_key=key or p.assertion_key
            sign_key.ensure_kid()
            token=jwt.encode({'alg':'RS256','typ':TYPE,'kid':sign_key.kid},c,sign_key,algorithms=['RS256'])
        req.headers['X-Cine-Assertion']=token
        if headers_change: req.headers.update(headers_change)
        return client.send(req)


def test_policy_matches_original_frozen_contract(p):
    text=(p.fixture_root/'api/openapi.yaml').read_text(encoding='utf-8')
    expected=set(); path=None
    for line in text.splitlines():
        m=re.match(r'^  (/[^:]*):$',line)
        if m: path=m[1]
        m=re.match(r'^    (get|post|delete|put|patch|head|options):$',line)
        if m and path!='/me': expected.add((path,m[1].upper()))
    assert {(r.path,m) for r in ROUTES for m in r.methods}==expected


@pytest.mark.parametrize('state',['missing','expired','revoked'])
def test_session_rejected_before_upstream(p,state):
    if state=='missing': p.client.cookies.clear()
    elif state=='expired': p.now+=901
    else: p.client.post('/auth/logout',headers=p.headers(),json={})
    assert p.client.get('/api/v1/health').status_code==401
    assert p.backend.calls==0


def test_valid_identity_and_polling_do_not_touch_idle(p):
    before=p.rows()[0]['last_seen_at']
    p.now=before+300
    assert p.client.get('/api/v1/health').status_code==200
    assert p.client.get('/api/v1/reason-codes').status_code==200
    assert p.backend.receipts[-1]['subject']==p.client.get('/api/v1/me').json()['user_id']
    assert p.rows()[0]['last_seen_at']==before
    assert p.backend.calls==2
    p.now=before+400
    create(p)
    assert p.rows()[0]['last_seen_at']==before


@pytest.mark.parametrize('kind',['missing','wrong','cross_session','cross_origin','missing_origin','cross_site'])
def test_clinical_csrf_rejections_do_not_contact_upstream(p,kind):
    headers=p.headers()
    if kind=='missing': headers.pop('X-CSRF-Token')
    if kind=='wrong': headers['X-CSRF-Token']=opaque()
    if kind=='cross_session':
        with another(p) as other: headers['X-CSRF-Token']=p.headers(other)['X-CSRF-Token']
    if kind=='cross_origin': headers['origin']='https://evil.invalid'
    if kind=='missing_origin': headers.pop('origin')
    if kind=='cross_site': headers['sec-fetch-site']='cross-site'
    r=p.client.post('/api/v1/cases',headers=headers,json={'label':'Synthetic'})
    assert r.status_code==403 and r.content==b''
    assert p.backend.calls==0


def test_header_spoofing_stripped_and_assertion_identity_is_authoritative(p):
    headers={'Authorization':'Bearer UNTRUSTED','X-User-ID':'operator-B','X-Roles':'admin',
             'X-Cine-Assertion':'UNTRUSTED','X-Forwarded-For':'192.0.2.1','Forwarded':'host=evil.invalid',
             'Connection':'X-User-ID,X-Cine-Assertion'}
    assert p.client.get('/api/v1/health',headers=headers).status_code==200
    receipt=p.backend.receipts[-1]
    for name in ('authorization','cookie','x-user-id','x-roles','x-forwarded-for','forwarded','connection'):
        assert name not in receipt['headers']
    assert receipt['roles']==['operator'] and receipt['headers']['x-cine-assertion']!='UNTRUSTED'


def test_direct_upstream_requires_signed_identity(p):
    with httpx.Client(trust_env=False) as direct:
        for headers in ({},{'X-User-ID':'operator-A','X-Roles':'admin'},{'X-Cine-Assertion':'forged'}):
            assert direct.get(p.upstream.origin+'/api/v1/health',headers=headers).status_code==503
    assert p.backend.accepted==0


@pytest.mark.parametrize('kind',['signature','idp_key','expired','audience','issuer','method','path','body','headers','jti_type','roles'])
def test_assertion_failures_rejected(p,kind):
    changes={}; key=None; headers=None
    if kind=='signature': key=RSAKey.generate_key(2048)
    if kind=='idp_key': key=p.fake.key
    if kind=='expired': changes={'iat':time.time()-60,'exp':time.time()-31,'nbf':time.time()-61}
    if kind=='audience': changes={'aud':'wrong'}
    if kind=='issuer': changes={'iss':'wrong'}
    if kind=='method': changes={'htm':'POST'}
    if kind=='path': changes={'htu':'/api/v1/cases'}
    if kind=='body': changes={'body_sha256':'0'*64}
    if kind=='headers': headers={'Accept':'text/plain'}
    if kind=='jti_type': changes={'jti':['wrong']}
    if kind=='roles': changes={'roles':['unapproved']}
    assert signed_request(p,claims_change=changes,key=key,headers_change=headers).status_code==503
    assert p.backend.accepted==0


def test_replay_rejected_across_backend_restart(p):
    with httpx.Client(trust_env=False) as client:
        req=client.build_request('GET',p.upstream.origin+'/api/v1/health')
        headers=[(k.decode(),v.decode()) for k,v in req.headers.raw]
        req.headers['X-Cine-Assertion']=Signer(p.settings.assertion_key_file).mint(p.rows()[0],'GET','/api/v1/health',hashlib.sha256(b'').hexdigest(),headers)
        assert client.send(req).status_code==200
        assert client.send(req).status_code==503
        client.close()
    port=p.upstream.port; p.upstream.stop()
    p.backend=SyntheticUpstream(p.assertion_key.as_dict(private=False),p.tmp/'state.sqlite3',p.fixture_root/'fixtures/oracle_spline_single')
    replacement=Server(p.backend.app,port=port); p.upstream=replacement
    try:
        with httpx.Client(trust_env=False) as client: assert client.send(req).status_code==503
    finally: replacement.stop()


def test_concurrent_assertion_replay_is_atomic(p):
    row=p.rows()[0]
    with httpx.Client(trust_env=False) as client:
        req=client.build_request('GET',p.upstream.origin+'/api/v1/health')
        headers=[(k.decode(),v.decode()) for k,v in req.headers.raw]
        req.headers['X-Cine-Assertion']=Signer(p.settings.assertion_key_file).mint(row,'GET','/api/v1/health',hashlib.sha256(b'').hexdigest(),headers)
        with concurrent.futures.ThreadPoolExecutor(2) as pool: results=list(pool.map(lambda _:client.send(req).status_code,range(2)))
    assert sorted(results)==[200,503]


@pytest.mark.parametrize('resource',['','/series','/series/{series}','/series/{series}/frames/16','/jobs',
                                     '/extraction','/results','/virtual-stents','/provenance','/report','job'])
def test_operator_and_admin_cannot_access_another_owners_resources(p,resource):
    a=create(p)
    for role in ('operator','admin'):
        with another(p,'other-'+role,[role]) as other:
            b=create(p,other)
            path='/api/v1/cases/'+b['case_id']+resource.format(series=b['series'][0]['series_id'])
            if resource=='job': path='/api/v1/jobs/'+b['jobs'][0]['job_id']
            assert p.client.get(path).status_code==403
            # Admin also cannot access A, including each covered resource kind.
            path='/api/v1/cases/'+a['case_id']+resource.format(series=a['series'][0]['series_id'])
            if resource=='job': path='/api/v1/jobs/'+a['jobs'][0]['job_id']
            assert other.get(path).status_code==403
            own=other.get('/api/v1/cases').json()
            assert {c['case_id'] for c in own['cases']}=={b['case_id']}


def test_cross_owner_mutations_and_mismatched_acquisition_are_denied(p):
    a=create(p)
    with another(p) as other:
        b=create(p,other)
        for suffix in ('/archive','/landing-zone','/virtual-stent','/jobs','/series/'+b['series'][0]['series_id']+'/vessel-selection'):
            assert p.client.post('/api/v1/cases/'+b['case_id']+suffix,headers=p.headers(),json={}).status_code==403
        assert p.client.post('/api/v1/jobs/'+b['jobs'][0]['job_id']+'/cancel',headers=p.headers(),json={}).status_code==403
        assert p.client.delete('/api/v1/cases/'+b['case_id']+'/series/'+b['series'][0]['series_id'],headers=p.headers()).status_code==403
        assert p.client.get('/api/v1/cases/'+a['case_id']+'/series/'+b['series'][0]['series_id']+'/frames/16').status_code==404


@pytest.mark.parametrize('path,method',[('/api/v1/_mock/reset','POST'),('/api/v1/admin','GET'),('/api/v1/auth/login','GET'),
    ('/api/v1/ops/health','GET'),('/api/v1/cases','PATCH'),('/api/v1/me','POST'),('/api/v1/cases/%2e%2e/health','GET'),
    ('/api/v1/cases/%252fadmin','GET'),('/api/v1//health','GET'),('/api/v1/cases\\admin','GET')])
def test_unregistered_ambiguous_and_unsupported_routes_not_forwarded(p,path,method):
    r=p.client.request(method,path,headers=p.headers(),content=b'{}' if method=='POST' else None)
    assert r.status_code in {400,404,405}
    assert p.backend.calls==0


def test_query_and_json_bytes_preserved(p):
    raw=b'{ "label" : "Synthetic", "accession_number":null }\n'
    assert p.client.post('/api/v1/cases',headers=p.headers(),content=raw).status_code==201
    assert p.backend.receipts[-1]['body']==raw
    query='limit=2&offset=0&include_archived=false'
    assert p.client.get('/api/v1/cases?'+query).status_code==200
    assert p.backend.receipts[-1]['target']=='/api/v1/cases?'+query
    calls=p.backend.calls
    for query in ('limit=1&limit=2','reset=true','%6cimit=1'):
        assert p.client.get('/api/v1/cases?'+query).status_code==400
    assert p.backend.calls==calls


def test_multipart_boundary_binary_bytes_and_large_spool_cleanup(p):
    case=create(p); payload=b'\0\xffDICM'+b'x'*100000
    boundary='SyntheticBoundary123'
    body=(f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="synthetic.dcm"\r\nContent-Type: application/dicom\r\n\r\n'.encode()+payload+f'\r\n--{boundary}--\r\n'.encode())
    headers=p.headers(); headers['content-type']='multipart/form-data; boundary='+boundary
    assert p.client.post('/api/v1/cases/'+case['case_id']+'/series',headers=headers,content=body).status_code==201
    receipt=p.backend.receipts[-1]
    assert receipt['body']==body and receipt['headers']['content-type']==headers['content-type']
    wait_clean(p)


@pytest.mark.parametrize('kind',['png','report','results','gzip','deflate','br','stream','conditional','error'])
def test_status_headers_and_raw_response_fidelity(p,kind):
    case=create(p); base='/api/v1/cases/'+case['case_id']; path=base+'/report'
    expected=p.backend.report(); expected_status=200
    if kind=='png': path=base+'/series/'+case['series'][0]['series_id']+'/frames/16'; expected=(p.backend.fixtures/'frames/frame_0016.png').read_bytes()
    if kind=='results': path=base+'/results'; expected=(p.backend.fixtures/'results_happy_s0.json').read_bytes()
    if kind=='gzip': p.backend.mode='gzip'; expected=gzip.compress(expected,mtime=0)
    if kind=='deflate':
        expected=zlib.compress(expected)
        p.backend.override_body=expected; p.backend.override_headers={'Content-Type':'application/json','Content-Encoding':'deflate'}
    if kind=='br':
        data=Path(__file__).parent/'data'
        assert hashlib.sha256(expected).hexdigest()==(data/'report.sha256').read_text().strip()
        expected=(data/'report.br').read_bytes()
        p.backend.override_body=expected; p.backend.override_headers={'Content-Type':'application/json','Content-Encoding':'br'}
    if kind=='stream': p.backend.mode='stream'
    if kind=='conditional': p.backend.override_status=304; p.backend.override_body=b''; p.backend.override_headers={'ETag':'"synthetic-v1"'}; expected=b''; expected_status=304
    if kind=='error':
        p.backend.override_status=422; expected=b'{ "error": {"code":"VALIDATION.LABEL_REQUIRED", "message":"A case label is required."}}\n'
        p.backend.override_body=expected; p.backend.override_headers={'Content-Type':'application/json'}; expected_status=422
    with p.client.stream('GET',path,headers={'If-None-Match':'"synthetic-v1"'}) as r:
        assert r.status_code==expected_status
        assert b''.join(r.iter_raw())==expected
        assert 'set-cookie' not in r.headers
        assert r.headers['cache-control']=='no-store'
        if kind in {'gzip','deflate','br'}: assert r.headers['content-encoding']==kind
        if 'content-length' in r.headers: assert int(r.headers['content-length'])==len(expected)
        if kind=='report': assert 'synthetic-report.json' in r.headers['content-disposition']
        if kind=='conditional': assert r.headers['etag']=='"synthetic-v1"'
    assert p.backend.receipts[-1]['headers']['if-none-match']=='"synthetic-v1"'
    wait_clean(p)


def test_upstream_redirect_is_not_followed_or_leaked(p):
    p.backend.mode='redirect'
    r=p.client.get('/api/v1/health')
    assert r.status_code==503 and 'location' not in r.headers
    assert b'internal.invalid' not in r.content
    assert p.backend.calls==1


def test_mutation_timeout_is_unknown_and_never_retried(p):
    # Native Windows TCP and PostgreSQL startup needs more room before the injected stall.
    deadline, upstream_delay, bound = (1.6, 2.2, 3) if os.name == "nt" else (.3, .8, 1.5)
    reset_proxy(p,proxy_deadline=deadline)
    p.backend.delay=upstream_delay
    start=time.monotonic()
    r=p.client.post('/api/v1/cases',headers=p.headers(),json={'label':'Synthetic'})
    assert r.status_code==503 and time.monotonic()-start<bound
    assert r.json()['error']['code']=='SYSTEM.WORKSTATION_UNAVAILABLE'
    assert 'unknown' in r.json()['error']['message']
    time.sleep(upstream_delay + .05)
    assert p.backend.calls==1
    p.backend.delay=0
    assert p.client.get('/api/v1/cases').json()['total']==1
    wait_clean(p)


def test_upstream_connection_refused_fails_closed(p):
    reset_proxy(p,upstream_origin='http://127.0.0.1:1')
    assert p.client.get('/api/v1/health').status_code==503
    wait_clean(p)


def test_overall_deadline_includes_session_validation(p,monkeypatch):
    # Real HTTP and real session store; delay its real lookup without bypassing validation.
    import apps.auth_gateway.store as store
    original=store.Store.get
    deadline, lookup_delay, bound = (.6, 1.1, 2.5) if os.name == "nt" else (.15, .3, 1)
    async def delayed(self,*args):
        import asyncio
        await asyncio.sleep(lookup_delay)
        return await original(self,*args)
    monkeypatch.setattr(store.Store,'get',delayed)
    reset_proxy(p,proxy_deadline=deadline)
    start=time.monotonic()
    assert p.client.get('/api/v1/health').status_code==503
    assert time.monotonic()-start<bound
    assert p.backend.calls==0


@pytest.mark.parametrize('mode',['stall','broken','drip'])
def test_failed_stream_closes_resources_without_fabricating_success(p,mode):
    case=create(p); p.backend.mode=mode
    reset_proxy(p,proxy_deadline=1.8 if os.name == "nt" else .2)
    with pytest.raises(httpx.RemoteProtocolError):
        with p.client.stream('GET','/api/v1/cases/'+case['case_id']+'/report') as r:
            assert r.status_code==200
            list(r.iter_raw())
    wait_clean(p)


def test_client_disconnect_releases_upstream_and_capacity(p):
    case=create(p); p.backend.mode='stall'
    with p.client.stream('GET','/api/v1/cases/'+case['case_id']+'/report') as r:
        next(r.iter_raw())
    wait_clean(p)
    assert p.backend.cancelled_streams>=1


@pytest.mark.parametrize('declared',[True,False])
def test_declared_and_streamed_request_size_limits(p,declared):
    reset_proxy(p,proxy_json_limit=128)
    body=b'x'*129
    content=body if declared else iter([body[:64],body[64:]])
    assert p.client.post('/api/v1/cases',headers=p.headers(),content=content).status_code==413
    assert p.backend.calls==0
    wait_clean(p)


def test_upload_limit_preserves_contract_code_and_csrf(p):
    case=create(p); reset_proxy(p,proxy_upload_limit=128)
    headers=p.headers(); headers['content-type']='multipart/form-data; boundary=abc'
    calls=p.backend.calls
    r=p.client.post('/api/v1/cases/'+case['case_id']+'/series',headers=headers,content=b'x'*129)
    assert r.status_code==413 and r.json()['error']['code']=='UPLOAD.TOO_LARGE'
    assert p.backend.calls==calls
    headers.pop('X-CSRF-Token')
    assert p.client.post('/api/v1/cases/'+case['case_id']+'/series',headers=headers,content=b'x').status_code==403


def test_capacity_is_bounded_and_reusable(p):
    reset_proxy(p,proxy_max_requests=1,proxy_max_uploads=1)
    p.backend.delay=.4
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        first=pool.submit(p.client.get,'/api/v1/health')
        for _ in range(100):
            if p.backend.calls: break
            time.sleep(.005)
        assert p.client.get('/api/v1/health').status_code==503
        assert first.result().status_code==200
    assert p.backend.calls==1
    wait_clean(p)


def test_proxy_logs_exclude_assertion_session_csrf_body_and_query(p,caplog):
    caplog.set_level(logging.INFO,logger='cine.auth')
    marker='SYNTHETIC_DO_NOT_LOG'
    headers=p.headers(); headers['Authorization']='Bearer '+marker
    assert p.client.post('/api/v1/cases',headers=headers,json={'label':marker}).status_code==201
    assert p.client.get('/api/v1/cases?limit='+marker).status_code==200
    logs='\n'.join(r.getMessage() for r in caplog.records)
    for value in [marker,p.client.cookies.get('session'),headers['X-CSRF-Token'],p.backend.last_assertion]:
        assert value not in logs
    assert 'clinical_request' in logs


@pytest.mark.parametrize('change',[{'synthetic_upstream':True},{'upstream_origin':'http://127.0.0.1:8090'},
                                    {'upstream_origin':'https://backend.example','synthetic_upstream':False}])
def test_production_cannot_enable_synthetic_or_unapproved_trust(p,change):
    with pytest.raises(ValueError):
        replace(p.settings,development=False,public_origin='https://clinical.example',issuer='https://identity.example/oidc',
                internal_origin='',database_url='postgresql://u:p@db/auth?sslmode=verify-full',**change)


def test_access_roles_must_have_identity_token_issuer(p):
    p.fake.mode='access_issuer'
    with p.new_client() as other:
        assert p.login(other).status_code==400
        assert other.get('/api/v1/health').status_code==401
    assert p.backend.calls==0


def wire_request(p,target,extra=(),body=b''):
    context=ssl.create_default_context(cafile=str(p.tls[0]))
    sock=context.wrap_socket(socket.create_connection(('127.0.0.1',p.gateway.port),timeout=3),server_hostname='127.0.0.1')
    headers=[('Host','127.0.0.1:'+str(p.gateway.port)),('Cookie','session='+p.client.cookies.get('session')),('Connection','close'),*extra]
    sock.sendall(('GET '+target+' HTTP/1.1\r\n'+''.join(k+': '+v+'\r\n' for k,v in headers)+'\r\n').encode()+body)
    result=b''
    while chunk:=sock.recv(65536): result+=chunk
    sock.close()
    return int(result.split(b' ',2)[1])


@pytest.mark.parametrize('target',['/api/v1/cases/../health','/api/v1/cases?limit=%ZZ','/api/v1/cases/%2fadmin', '/api/v1/cases?limit=%00'])
def test_raw_wire_ambiguity_is_rejected_without_forwarding(p,target):
    status=wire_request(p,target)
    # Encoded controls are invalid scalar values and remain backend validation;
    # the URI itself is legal percent encoding, so do not invent a clinical parser.
    if target.endswith('%00'):
        assert status==200
    else:
        assert status==400 and p.backend.calls==0


@pytest.mark.parametrize('mode',['expired','revoked'])
def test_session_rechecked_after_pending_body_before_forward(p,monkeypatch,mode):
    import apps.auth_gateway.store as store
    first_auth=threading.Event(); original=store.Store.get
    async def observed(self,*args):
        row=await original(self,*args)
        first_auth.set()
        return row
    headers=p.headers(); first_auth.clear()
    monkeypatch.setattr(store.Store,'get',observed)
    context=ssl.create_default_context(cafile=str(p.tls[0]))
    sock=context.wrap_socket(socket.create_connection(('127.0.0.1',p.gateway.port),timeout=4),server_hostname='127.0.0.1')
    prefix=('POST /api/v1/cases HTTP/1.1\r\nHost: 127.0.0.1:'+str(p.gateway.port)+
            '\r\nCookie: session='+p.client.cookies.get('session')+'\r\nConnection: close\r\nContent-Length: 2\r\n'+
            ''.join(k+': '+v+'\r\n' for k,v in headers.items())+'\r\n').encode()
    sock.sendall(prefix+b'{')
    assert first_auth.wait(2)
    if mode=='expired': p.now+=901
    else: assert p.client.post('/auth/logout',headers=headers,json={}).status_code==200
    sock.sendall(b'}')
    result=b''
    while chunk:=sock.recv(65536): result+=chunk
    sock.close()
    assert int(result.split(b' ',2)[1])==401
    assert p.backend.calls==0
    wait_clean(p)


@pytest.mark.parametrize('status,code',[(401,'AUTH.SESSION_EXPIRED'),(403,'AUTHZ.NOT_OWNER'),(404,'RESOURCE.NOT_FOUND'),
                                      (409,'STATE.ORDERING_VIOLATION'),(413,'UPLOAD.TOO_LARGE'),(422,'VALIDATION.LABEL_REQUIRED'),
                                      (503,'SYSTEM.WORKSTATION_UNAVAILABLE')])
def test_existing_error_status_and_envelope_bytes_pass_unchanged(p,status,code):
    body=json.dumps({'error':{'code':code,'message':'Synthetic upstream display copy'}},indent=3).encode()+b'\n'
    p.backend.override_body=body; p.backend.override_status=status; p.backend.override_headers={'Content-Type':'application/json'}
    response=p.client.get('/api/v1/health')
    assert response.status_code==status and response.content==body


@pytest.mark.parametrize('kind',['known_length','streamed'])
def test_response_resource_limit_does_not_emit_complete_oversized_artifact(p,kind):
    case=create(p); reset_proxy(p,proxy_response_limit=64)
    p.backend.override_body=b'x'*129
    if kind=='known_length': assert p.client.get('/api/v1/cases/'+case['case_id']+'/report').status_code==503
    else:
        p.backend.mode='stream'
        with pytest.raises(httpx.RemoteProtocolError):
            with p.client.stream('GET','/api/v1/cases/'+case['case_id']+'/report') as r: list(r.iter_raw())
    wait_clean(p)


@pytest.mark.parametrize('headers',[{'content-type':'text/plain'}, {'content-type':'multipart/form-data'},
                                   {'content-type':'multipart/form-data; boundary='}, {'sec-fetch-site':'cross-site'}])
def test_upload_media_and_origin_guards_precede_upstream(p,headers):
    case=create(p); calls=p.backend.calls
    values=p.headers(); values.update(headers)
    response=p.client.post('/api/v1/cases/'+case['case_id']+'/series',headers=values,content=b'Synthetic')
    assert response.status_code in {400,403,415}
    assert p.backend.calls==calls


def test_rejects_untrusted_tls_certificate_without_sending_assertion(p):
    server=Server(p.backend.app,*p.tls)
    try:
        reset_proxy(p,upstream_origin=server.origin)
        assert p.client.get('/api/v1/health').status_code==503
        assert p.backend.calls==0
    finally: server.stop()


def test_response_hop_header_cannot_hide_content_encoding(p):
    p.backend.override_body=b'opaque'
    p.backend.override_headers={'Content-Type':'application/json','Content-Encoding':'gzip','Connection':'Content-Encoding'}
    assert p.client.get('/api/v1/health').status_code==503


def test_header_limits_and_duplicate_session_cookie(p):
    assert wire_request(p,'/api/v1/health',[('X-Oversize','x'*40000)]) in {400,431}
    headers={'Cookie':'session='+p.client.cookies.get('session')+'; session='+opaque()}
    assert p.client.get('/api/v1/health',headers=headers).status_code==400
    assert p.backend.calls==0


def test_every_frozen_route_method_has_a_positive_forwarding_path(p):
    case=create(p)
    for route in ROUTES:
        path='/api/v1'+route.path.format(caseId=case['case_id'],seriesId=case['series'][0]['series_id'],
                                        frameIndex=16,jobId=case['jobs'][0]['job_id'])
        for method in route.methods:
            headers=p.headers()
            if method=='POST' and route.media=='multipart/form-data':
                headers['content-type']='multipart/form-data; boundary=positive'
                body=b'--positive\r\nContent-Disposition: form-data; name="file"; filename="synthetic.dcm"\r\n\r\nDICM\r\n--positive--\r\n'
            else: body=b'{}' if method=='POST' else None
            before=p.backend.accepted
            response=p.client.request(method,path,headers=headers,content=body)
            assert 200<=response.status_code<300
            assert p.backend.accepted==before+1


def test_missing_replay_storage_fails_closed(p):
    old=p.backend.state_file
    p.backend.state_file=str(p.tmp/'missing'/'state.sqlite3')
    try:
        assert p.client.get('/api/v1/health').status_code==503
        assert p.backend.accepted==0
    finally: p.backend.state_file=old


def test_deployed_fixture_refuses_missing_or_empty_replay_store(p,monkeypatch):
    from .synthetic_upstream import from_environment
    monkeypatch.setenv('SYNTHETIC_ENVIRONMENT','development')
    monkeypatch.setenv('SYNTHETIC_STATE_FILE',str(p.tmp/'absent.sqlite3'))
    with pytest.raises(RuntimeError): from_environment()
    empty=p.tmp/'empty.sqlite3'; empty.touch()
    monkeypatch.setenv('SYNTHETIC_STATE_FILE',str(empty))
    import sqlite3
    with pytest.raises(sqlite3.OperationalError): from_environment()


def test_unaware_upstream_cannot_silently_replace_verified_fixture(p):
    from fastapi import FastAPI
    unaware=FastAPI()
    @unaware.get('/api/v1/health')
    def health(): return {'status':'ok'}
    server=Server(unaware)
    try:
        reset_proxy(p,upstream_origin=server.origin)
        assert p.client.get('/api/v1/health').status_code==503
    finally: server.stop()


def test_deployed_fixture_loads_the_actual_public_jwk_file(p,monkeypatch):
    from .synthetic_upstream import from_environment
    public=p.tmp/'public.json'; public.write_text(json.dumps(p.assertion_key.as_dict(private=False)),encoding='utf-8')
    monkeypatch.setenv('SYNTHETIC_ENVIRONMENT','development')
    monkeypatch.setenv('SYNTHETIC_STATE_FILE',p.backend.state_file)
    monkeypatch.setenv('SYNTHETIC_ASSERTION_PUBLIC_KEY',str(public))
    monkeypatch.setenv('SYNTHETIC_FIXTURE_DIRECTORY',str(p.backend.fixtures))
    server=Server(from_environment())
    try:
        with httpx.Client(trust_env=False) as client:
            assert client.get(server.origin+'/api/v1/health').status_code==503
    finally: server.stop()
