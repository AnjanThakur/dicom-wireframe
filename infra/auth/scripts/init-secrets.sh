#!/usr/bin/env bash
set -Eeuo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
secrets_directory="${root}/secrets"
postgres_path="${secrets_directory}/postgres.env"
keycloak_path="${secrets_directory}/keycloak.env"

if ! command -v openssl >/dev/null 2>&1; then
  echo "openssl is required to generate local development secrets." >&2
  exit 1
fi

if [ -e "${postgres_path}" ] || [ -e "${keycloak_path}" ]; then
  echo "Secret files already exist. Remove them locally only if rotating credentials;" >&2
  echo "an existing PostgreSQL volume will then need an explicit destructive reset." >&2
  exit 1
fi

umask 077
mkdir -p "${secrets_directory}"

new_secret() {
  openssl rand -base64 48 | tr -d '\n=' | tr '+/' '-_'
}

postgres_superuser="$(new_secret)"
keycloak_db="$(new_secret)"
auth_migrator="$(new_secret)"
gateway_runtime="$(new_secret)"
clinical_owner="$(new_secret)"
bootstrap_admin="$(new_secret)"
gateway_client="$(new_secret)"
operator_one="$(new_secret)"
operator_two="$(new_secret)"
admin_user="$(new_secret)"

cat >"${postgres_path}" <<EOF
POSTGRES_PASSWORD=${postgres_superuser}
KEYCLOAK_DB_PASSWORD=${keycloak_db}
CINE_AUTH_MIGRATOR_PASSWORD=${auth_migrator}
CINE_GATEWAY_PASSWORD=${gateway_runtime}
CINE_CLINICAL_OWNER_PASSWORD=${clinical_owner}
EOF

cat >"${keycloak_path}" <<EOF
KC_DB_PASSWORD=${keycloak_db}
KC_BOOTSTRAP_ADMIN_PASSWORD=${bootstrap_admin}
CATHLAB_GATEWAY_CLIENT_SECRET=${gateway_client}
CATHLAB_OPERATOR1_PASSWORD=${operator_one}
CATHLAB_OPERATOR2_PASSWORD=${operator_two}
CATHLAB_ADMIN_PASSWORD=${admin_user}
EOF

chmod 600 "${postgres_path}" "${keycloak_path}"

echo "Created ignored local secret files:"
echo "  ${postgres_path}"
echo "  ${keycloak_path}"
echo "No secret values were printed. Do not commit these files."
