"""Run explicitly as the migrator, never automatically with runtime credentials."""
import hashlib
import os
from pathlib import Path
import psycopg


def migrate(dsn):
    with psycopg.connect(dsn, connect_timeout=5) as conn:
        conn.execute("SELECT pg_advisory_xact_lock(702242)")
        conn.execute("CREATE TABLE IF NOT EXISTS gateway.schema_migrations (version text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())")
        conn.execute("REVOKE ALL ON gateway.schema_migrations FROM cine_gateway")
        conn.execute("GRANT SELECT ON gateway.schema_migrations TO cine_gateway")
        for path in sorted((Path(__file__).parent / "migrations").glob("*.sql")):
            sql = path.read_text()
            checksum = hashlib.sha256(sql.encode()).hexdigest()
            row = conn.execute("SELECT checksum FROM gateway.schema_migrations WHERE version=%s", (path.name,)).fetchone()
            if row:
                if row[0] != checksum:
                    raise RuntimeError("Migration checksum mismatch")
                continue
            conn.execute(sql)
            conn.execute("INSERT INTO gateway.schema_migrations(version,checksum) VALUES (%s,%s)", (path.name,checksum))
    print("Gateway migrations verified/applied.")


if __name__ == "__main__":
    migrate(os.environ["GATEWAY_MIGRATOR_URL"])
