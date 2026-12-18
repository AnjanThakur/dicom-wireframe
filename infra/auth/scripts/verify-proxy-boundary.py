"""Run via stdin inside the gateway container. Prints no credentials/assertions."""
import hashlib
import os
import sys
import time
import httpx
import psycopg
from psycopg.rows import dict_row
from apps.auth_gateway.assertions import Signer

try:
    origin=os.environ['CLINICAL_UPSTREAM_ORIGIN']
    with httpx.Client(trust_env=False,follow_redirects=False) as client:
        for headers in ({},{'X-Cine-Assertion':'forged','X-User-ID':'admin','X-Roles':'admin'}):
            response=client.get(origin+'/api/v1/health',headers=headers)
            assert response.status_code==503
        print('PASS private upstream rejects missing and forged service identity')
        now=time.time()
        with psycopg.connect(os.environ['GATEWAY_DATABASE_URL'],row_factory=dict_row) as db:
            row=db.execute('SELECT * FROM gateway.sessions WHERE revoked_at IS NULL AND idle_expires_at>%s AND absolute_expires_at>%s ORDER BY created_at DESC LIMIT 1',(now,now)).fetchone()
        assert row
        request=client.build_request('GET',origin+'/api/v1/health')
        headers=[(k.decode('latin-1'),v.decode('latin-1')) for k,v in request.headers.raw]
        token=Signer(os.environ['CLINICAL_ASSERTION_KEY_FILE']).mint(row,'GET','/api/v1/health',hashlib.sha256(b'').hexdigest(),headers)
        request.headers['X-Cine-Assertion']=token
        assert client.send(request).status_code==200
        print('PASS private upstream accepts dedicated assertion for an active authenticated session')
        assert client.send(request).status_code==503
        print('PASS private upstream rejects replay of that assertion')
except Exception:
    print('FAIL synthetic trust boundary verification (sensitive details suppressed)',file=sys.stderr)
    sys.exit(1)
