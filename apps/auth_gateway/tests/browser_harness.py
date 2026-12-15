"""M4 isolated TCP fixture controlled only by parent-process stdin, never HTTP.

Publish loopback 8770/8771 for gateway/fake IdP. Only cine_auth_m2_test is used.
No product hooks, browser interception, real credentials or production lifetimes.
"""
import asyncio
import json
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


def main():
    dsn, owner = database.__wrapped__()
    with tempfile.TemporaryDirectory(prefix='m4-') as directory:
        root = Path(directory)
        key = RSAKey.generate_key(2048); key.ensure_kid()
        private = root/'assertion.pem'; private.write_bytes(key.as_pem(private=True))
        backend = SyntheticUpstream(key.as_dict(private=False), root/'fixture.sqlite3', '/frozen/fixtures/oracle_spline_single')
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
        fake = FakeOIDC(); provider = Server(fake.app, port=8771, host='0.0.0.0'); fake.origin=provider.origin
        clock = [time.time()]
        settings = Settings(public_origin='http://127.0.0.1:8770', issuer=fake.issuer,
            client_id='synthetic-client', client_secret='synthetic-client-secret', database_url=dsn,
            sealing_key=Fernet.generate_key().decode(), development=True,
            upstream_origin=upstream.origin, synthetic_upstream=True, assertion_key_file=str(private),
            spool_directory=directory, proxy_deadline=1.2)
        app = create_app(settings, clock=lambda:clock[0])
        async def edge(scope, receive, send):
            fault = auth_faults.get(scope.get('path'))
            if fault:
                await asyncio.sleep(fault.get('delay', 0))
                if fault.get('status'):
                    await send({'type':'http.response.start','status':fault['status'],'headers':[(b'content-type',b'application/json')]})
                    await send({'type':'http.response.body','body':b'{"detail":"Synthetic infrastructure failure."}'}); return
            await app(scope,receive,send)
        gateway = Server(edge, port=8770, host='0.0.0.0')

        def reset():
            with psycopg.connect(owner) as db:
                db.execute('TRUNCATE gateway.sessions,gateway.login_transactions')
            with backend.connect() as db:
                db.execute('DELETE FROM cases')
                for subject, cid in [('operator-A','case-A'), ('operator-B','case-B')]:
                    identity='oidc:'+digest(json.dumps([fake.issuer,subject],separators=(',',':')))
                    db.execute('INSERT INTO cases VALUES (?,?,?,?)',(cid,identity,'ser-'+cid,'job-'+cid))
            backend.mode='valid'; backend.delay=0; backend.override_body=None; backend.receipts.clear()
            faults.clear(); auth_faults.clear(); job_running[0]=False
            fake.subject='operator-A'; fake.roles=['operator']; fake.mode='valid'; clock[0]=time.time()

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
