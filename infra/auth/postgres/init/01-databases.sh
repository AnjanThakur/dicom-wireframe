#!/usr/bin/env bash
set -Eeuo pipefail

required_vars=(
  KEYCLOAK_DB_PASSWORD
  CINE_AUTH_MIGRATOR_PASSWORD
  CINE_GATEWAY_PASSWORD
  CINE_CLINICAL_OWNER_PASSWORD
)

for var_name in "${required_vars[@]}"; do
  if [ -z "${!var_name:-}" ]; then
    echo "Missing required environment variable: ${var_name}" >&2
    exit 1
  fi
done

# The official PostgreSQL image runs this script once, on an empty data
# directory. Role/database creation is intentionally not exposed to the
# gateway. The gateway runtime role receives DML only on the future
# gateway-owned schema; migrations use a separate owner role.
psql -v ON_ERROR_STOP=1 --username "${POSTGRES_USER}" --dbname postgres <<'EOSQL'
\getenv keycloak_db_password KEYCLOAK_DB_PASSWORD
\getenv cine_auth_migrator_password CINE_AUTH_MIGRATOR_PASSWORD
\getenv cine_gateway_password CINE_GATEWAY_PASSWORD
\getenv cine_clinical_owner_password CINE_CLINICAL_OWNER_PASSWORD

CREATE ROLE keycloak
  LOGIN PASSWORD :'keycloak_db_password'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

CREATE ROLE cine_auth_migrator
  LOGIN PASSWORD :'cine_auth_migrator_password'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

CREATE ROLE cine_gateway
  LOGIN PASSWORD :'cine_gateway_password'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

CREATE ROLE cine_clinical_owner
  LOGIN PASSWORD :'cine_clinical_owner_password'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

CREATE DATABASE keycloak OWNER keycloak;
CREATE DATABASE cine_auth OWNER cine_auth_migrator;
CREATE DATABASE cine_clinical OWNER cine_clinical_owner;

REVOKE CONNECT, CREATE ON DATABASE keycloak FROM PUBLIC;
REVOKE CONNECT, CREATE, TEMPORARY ON DATABASE cine_auth FROM PUBLIC;
REVOKE CONNECT, CREATE ON DATABASE cine_clinical FROM PUBLIC;
REVOKE CONNECT, CREATE ON DATABASE postgres FROM PUBLIC;

GRANT CONNECT ON DATABASE keycloak TO keycloak;
GRANT CONNECT ON DATABASE cine_auth TO cine_auth_migrator;
GRANT CONNECT ON DATABASE cine_auth TO cine_gateway;
GRANT CONNECT ON DATABASE cine_clinical TO cine_clinical_owner;

\connect cine_auth
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
CREATE SCHEMA gateway AUTHORIZATION cine_auth_migrator;
REVOKE ALL ON SCHEMA gateway FROM PUBLIC;
GRANT USAGE ON SCHEMA gateway TO cine_gateway;
ALTER DEFAULT PRIVILEGES FOR ROLE cine_auth_migrator IN SCHEMA gateway
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cine_gateway;
ALTER DEFAULT PRIVILEGES FOR ROLE cine_auth_migrator IN SCHEMA gateway
  GRANT USAGE, SELECT ON SEQUENCES TO cine_gateway;
ALTER ROLE cine_gateway IN DATABASE cine_auth
  SET search_path = gateway, pg_catalog;
ALTER ROLE cine_auth_migrator IN DATABASE cine_auth
  SET search_path = gateway, public, pg_catalog;

\connect cine_clinical
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
CREATE SCHEMA clinical AUTHORIZATION cine_clinical_owner;
REVOKE ALL ON SCHEMA clinical FROM PUBLIC;

\connect keycloak
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
EOSQL
