CREATE TABLE gateway.login_transactions (
 state_hash text PRIMARY KEY CHECK (length(state_hash)=64), binding_hash text NOT NULL,
 payload text NOT NULL, expires_at double precision NOT NULL
);
CREATE INDEX login_transaction_expiry ON gateway.login_transactions(expires_at);
CREATE TABLE gateway.sessions (
 id_hash text PRIMARY KEY CHECK (length(id_hash)=64), user_id text NOT NULL,
 display_name text NOT NULL, roles text[] NOT NULL,
 issuer text NOT NULL, subject text NOT NULL, provider_sid text,
 auth_time double precision NOT NULL, created_at double precision NOT NULL,
 last_seen_at double precision NOT NULL, idle_expires_at double precision NOT NULL,
 absolute_expires_at double precision NOT NULL, revalidated_at double precision NOT NULL,
 csrf_hash text NOT NULL, csrf_encrypted text NOT NULL, id_token_encrypted text NOT NULL,
 revoked_at double precision, revoke_reason text,
 CHECK (roles <@ ARRAY['operator','admin']::text[] AND cardinality(roles)>0),
 CHECK (idle_expires_at<=absolute_expires_at)
);
CREATE INDEX session_expiry ON gateway.sessions(absolute_expires_at);
CREATE INDEX session_provider ON gateway.sessions(issuer,subject);
