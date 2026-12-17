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
            await conn.execute("DELETE FROM gateway.provider_logout_events WHERE received_at < %s", (now - 86400,))
            await conn.execute("INSERT INTO gateway.login_transactions (state_hash,binding_hash,payload,expires_at) VALUES (%s,%s,%s,%s)",
                               (state_hash, binding_hash, payload, expires))

    async def consume(self, state_hash, binding_hash, now):
        async with self.connection() as conn:
            cursor = await conn.execute("DELETE FROM gateway.login_transactions WHERE state_hash=%s AND binding_hash=%s RETURNING payload,expires_at", (state_hash,binding_hash))
            row = await cursor.fetchone()
        return row["payload"] if row and row["expires_at"] > now else None

    async def create(self, row, old_hash):
        async with self.connection() as conn:
            # Serialize callback creation with provider logout to close the in-flight login race.
            await self.provider_lock(conn, row["issuer"])
            target = await conn.execute(
                """SELECT 1 FROM gateway.provider_logout_events
                   WHERE issuer=%s AND (subject IS NULL OR subject=%s)
                     AND (provider_sid=%s OR (provider_sid IS NULL AND issued_at >= %s))
                   LIMIT 1""", (row["issuer"], row["subject"], row["provider_sid"], row["auth_time"]))
            if await target.fetchone():
                return False
            if old_hash:
                await self.revoke_row(conn, old_hash, row["created_at"], "rotated")
            columns = list(row)
            await conn.execute("INSERT INTO gateway.sessions (" + ",".join(columns) + ") VALUES (" + ",".join(["%s"] * len(columns)) + ")", tuple(row.values()))
        return True

    async def get(self, id_hash, now):
        async with self.connection() as conn:
            return await self.active_row(conn, id_hash, now)

    @staticmethod
    async def active_row(conn, id_hash, now):
        cursor = await conn.execute(
            """SELECT * FROM gateway.sessions WHERE id_hash=%s AND revoked_at IS NULL
               AND idle_expires_at > %s AND absolute_expires_at > %s""", (id_hash, now, now))
        return await cursor.fetchone()

    @asynccontextmanager
    async def refresh_lock(self, id_hash):
        async with self.connection() as conn:
            # Do not hold a session row lock while calling the provider. Logout can still revoke it.
            await conn.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", (id_hash,))
            yield conn

    async def refreshed(self, conn, id_hash, roles, refresh_encrypted, now):
        cursor = await conn.execute(
            """UPDATE gateway.sessions SET roles=%s, refresh_encrypted=%s, revalidated_at=%s
               WHERE id_hash=%s AND revoked_at IS NULL AND idle_expires_at > %s
                 AND absolute_expires_at > %s RETURNING *""",
            (roles, refresh_encrypted, now, id_hash, now, now))
        return await cursor.fetchone()

    @staticmethod
    async def provider_lock(conn, issuer):
        await conn.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 1))", (issuer,))

    async def revoke_provider(self, issuer, token_hash, subject, provider_sid, issued, now):
        async with self.connection() as conn:
            await self.provider_lock(conn, issuer)
            inserted = await conn.execute(
                """INSERT INTO gateway.provider_logout_events
                   (issuer,token_hash,subject,provider_sid,issued_at,received_at) VALUES (%s,%s,%s,%s,%s,%s)
                   ON CONFLICT DO NOTHING RETURNING token_hash""",
                (issuer, token_hash, subject, provider_sid, issued, now))
            if not await inserted.fetchone():
                return 0
            cursor = await conn.execute(
                """UPDATE gateway.sessions SET revoked_at=%s,revoke_reason='provider_logout',refresh_encrypted=NULL
                   WHERE issuer=%s AND revoked_at IS NULL AND (%s::text IS NULL OR subject=%s)
                     AND (provider_sid=%s OR (%s::text IS NULL AND auth_time<=%s))""",
                (now, issuer, subject, subject, provider_sid, provider_sid, issued))
            return cursor.rowcount

    async def activity(self, id_hash, now, idle):
        async with self.connection() as conn:
            c = await conn.execute("UPDATE gateway.sessions SET last_seen_at=%s,idle_expires_at=LEAST(%s,absolute_expires_at) WHERE id_hash=%s AND revoked_at IS NULL AND idle_expires_at>%s AND absolute_expires_at>%s RETURNING id_hash", (now,now+idle,id_hash,now,now))
            return await c.fetchone() is not None

    async def revoke(self, id_hash, now):
        async with self.connection() as conn:
            await self.revoke_row(conn, id_hash, now, "logout")

    @staticmethod
    async def revoke_row(conn, id_hash, now, reason):
        await conn.execute(
            """UPDATE gateway.sessions SET revoked_at=%s,revoke_reason=%s,refresh_encrypted=NULL
               WHERE id_hash=%s AND revoked_at IS NULL""", (now, reason, id_hash))
