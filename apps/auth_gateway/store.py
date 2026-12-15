"""PostgreSQL is the only authoritative login/session store. No memory fallback."""
from contextlib import asynccontextmanager
from psycopg import AsyncConnection
from psycopg.rows import dict_row


class Store:
    def __init__(self, dsn):
        self.dsn = dsn

    @asynccontextmanager
    async def connection(self):
        conn = await AsyncConnection.connect(self.dsn, connect_timeout=3, row_factory=dict_row,
                                             options="-c statement_timeout=3000 -c lock_timeout=3000")
        async with conn:
            yield conn

    async def begin(self, state_hash, binding_hash, payload, expires, now):
        async with self.connection() as conn:
            await conn.execute("DELETE FROM gateway.login_transactions WHERE expires_at < %s", (now,))
            await conn.execute("DELETE FROM gateway.sessions WHERE absolute_expires_at < %s", (now - 86400,))
            await conn.execute("INSERT INTO gateway.login_transactions (state_hash,binding_hash,payload,expires_at) VALUES (%s,%s,%s,%s)",
                               (state_hash, binding_hash, payload, expires))

    async def consume(self, state_hash, binding_hash, now):
        async with self.connection() as conn:
            cursor = await conn.execute("DELETE FROM gateway.login_transactions WHERE state_hash=%s AND binding_hash=%s RETURNING payload,expires_at", (state_hash,binding_hash))
            row = await cursor.fetchone()
        return row["payload"] if row and row["expires_at"] > now else None

    async def create(self, row, old_hash):
        async with self.connection() as conn:
            if old_hash:
                await conn.execute("UPDATE gateway.sessions SET revoked_at=%s,revoke_reason='rotated' WHERE id_hash=%s AND revoked_at IS NULL", (row["created_at"], old_hash))
            columns = list(row)
            await conn.execute("INSERT INTO gateway.sessions (" + ",".join(columns) + ") VALUES (" + ",".join(["%s"] * len(columns)) + ")", tuple(row.values()))

    async def get(self, id_hash, now):
        async with self.connection() as conn:
            c = await conn.execute("SELECT * FROM gateway.sessions WHERE id_hash=%s AND revoked_at IS NULL AND idle_expires_at > %s AND absolute_expires_at > %s", (id_hash,now,now))
            return await c.fetchone()

    async def activity(self, id_hash, now, idle):
        async with self.connection() as conn:
            c = await conn.execute("UPDATE gateway.sessions SET last_seen_at=%s,idle_expires_at=LEAST(%s,absolute_expires_at) WHERE id_hash=%s AND revoked_at IS NULL AND idle_expires_at>%s AND absolute_expires_at>%s RETURNING id_hash", (now,now+idle,id_hash,now,now))
            return await c.fetchone() is not None

    async def revoke(self, id_hash, now):
        async with self.connection() as conn:
            await conn.execute("UPDATE gateway.sessions SET revoked_at=%s,revoke_reason='logout' WHERE id_hash=%s AND revoked_at IS NULL", (now,id_hash))
