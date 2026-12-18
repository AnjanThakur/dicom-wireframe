-- Explicit synthetic integration-test database, not loaded into the M1 init directory.
-- Re-runnable; no DROP, role/password rotation or reset of existing M1 data.
SELECT 'CREATE DATABASE cine_auth_m2_test OWNER cine_auth_migrator'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname='cine_auth_m2_test')
\gexec
REVOKE ALL ON DATABASE cine_auth_m2_test FROM PUBLIC;
GRANT CONNECT ON DATABASE cine_auth_m2_test TO cine_gateway;
\connect cine_auth_m2_test
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
CREATE SCHEMA IF NOT EXISTS gateway AUTHORIZATION cine_auth_migrator;
GRANT USAGE ON SCHEMA gateway TO cine_gateway;
ALTER DEFAULT PRIVILEGES FOR ROLE cine_auth_migrator IN SCHEMA gateway
 GRANT SELECT,INSERT,UPDATE,DELETE ON TABLES TO cine_gateway;
