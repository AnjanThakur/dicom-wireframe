"""One-time synthetic M3 key setup; preserve existing M1/M2 secrets and data."""
import json
import os
import sqlite3
from pathlib import Path
import subprocess
from joserfc.jwk import RSAKey

root=Path(__file__).resolve().parents[1]
secret=root/'secrets'
if os.name=='nt':
    subprocess.run(['pwsh','-NoProfile','-File',str(root/'scripts/protect-secrets.ps1')],check=True)
else: os.umask(0o077)
paths=[secret/name for name in ('proxy.env','gateway-assertion-private.pem','gateway-assertion-public.json')]
if any(p.exists() for p in paths) or (root/'synthetic-state/trust.sqlite3').exists():
    raise SystemExit('M3 files already exist. No key rotation or overwrite performed.')
key=RSAKey.generate_key(2048); key.ensure_kid()
with paths[1].open('xb') as file: file.write(key.as_pem(private=True))
with paths[2].open('x',encoding='utf-8') as file: json.dump(key.as_dict(private=False),file)
with paths[0].open('x',encoding='utf-8',newline='\n') as file:
    file.write('CLINICAL_UPSTREAM_ORIGIN=http://synthetic-clinical:8090\n'
               'CLINICAL_SYNTHETIC_UPSTREAM=true\n'
               'CLINICAL_ASSERTION_KEY_FILE=/run/cine/assertion.pem\n'
               'CLINICAL_SPOOL_DIRECTORY=/spool\n')
for name in ('spool','synthetic-state'):
    path=root/name
    if path.is_symlink(): raise RuntimeError('Refusing reparse point')
    path.mkdir(exist_ok=True)
with sqlite3.connect(str(root/'synthetic-state/trust.sqlite3')) as db:
    db.execute('CREATE TABLE replay(jti TEXT PRIMARY KEY,expires REAL NOT NULL)')
    db.execute('CREATE TABLE cases(id TEXT PRIMARY KEY,owner TEXT NOT NULL,series TEXT NOT NULL,job TEXT NOT NULL)')
if os.name=='nt':
    subprocess.run(['pwsh','-NoProfile','-File',str(root/'scripts/protect-secrets.ps1')],check=True)
print('Created ignored dedicated synthetic assertion keys and environment. No values printed.')
