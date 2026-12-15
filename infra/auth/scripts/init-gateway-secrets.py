"""One-time M2 local environments. Never rotate existing files implicitly.
Run with Python from repo root; Windows requires PowerShell 7 (pwsh).
"""
import base64
import os
from pathlib import Path
import subprocess
from urllib.parse import quote

root = Path(__file__).resolve().parents[1]
secret_dir = root / "secrets"
if os.name == "nt":
    subprocess.run(["pwsh", "-NoProfile", "-File", str(root / "scripts/protect-secrets.ps1")], check=True)
else:
    os.umask(0o077)
    secret_dir.chmod(0o700)

names = ("gateway.env", "migrator.env", "test.env")
if any((secret_dir/name).exists() for name in names):
    raise SystemExit("M2 environments already exist. Preserve keys/passwords; deliberate rotation requires a separate procedure.")

def read(name):
    return dict(line.split("=",1) for line in (secret_dir/name).read_text().splitlines() if line and not line.startswith("#"))

pg, kc = read("postgres.env"), read("keycloak.env")
def dsn(user, password, database):
    return f"postgresql://{user}:{quote(password,safe='')}@postgres:5432/{database}?sslmode=disable"

environments = {
    "gateway.env":{
        "GATEWAY_ENVIRONMENT":"development", "GATEWAY_PUBLIC_ORIGIN":"http://127.0.0.1:8443",
        "OIDC_ISSUER":"http://127.0.0.1:8080/realms/cathlab", "OIDC_INTERNAL_ORIGIN":"http://keycloak:8080",
        "OIDC_CLIENT_ID":"cathlab-gateway", "OIDC_CLIENT_SECRET":kc["CATHLAB_GATEWAY_CLIENT_SECRET"],
        "GATEWAY_DATABASE_URL":dsn("cine_gateway",pg["CINE_GATEWAY_PASSWORD"],"cine_auth"),
        "GATEWAY_SEALING_KEY":base64.urlsafe_b64encode(os.urandom(32)).decode()},
    "migrator.env":{"GATEWAY_MIGRATOR_URL":dsn("cine_auth_migrator",pg["CINE_AUTH_MIGRATOR_PASSWORD"],"cine_auth")},
    "test.env":{"TEST_DATABASE_URL":dsn("cine_gateway",pg["CINE_GATEWAY_PASSWORD"],"cine_auth_m2_test"),
                "TEST_MIGRATOR_URL":dsn("cine_auth_migrator",pg["CINE_AUTH_MIGRATOR_PASSWORD"],"cine_auth_m2_test")}
}
for name, values in environments.items():
    with (secret_dir/name).open("x",encoding="utf-8",newline="\n") as file:
        file.write("".join(f"{k}={v}\n" for k,v in values.items()))
if os.name == "nt":
    subprocess.run(["pwsh", "-NoProfile", "-File", str(root / "scripts/protect-secrets.ps1")], check=True)
print("Created ignored least-privilege M2 environments. No values printed.")
