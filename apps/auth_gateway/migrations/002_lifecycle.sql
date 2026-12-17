ALTER TABLE gateway.sessions ADD COLUMN refresh_encrypted text;
CREATE INDEX session_provider_sid ON gateway.sessions(issuer, provider_sid) WHERE provider_sid IS NOT NULL;

CREATE TABLE gateway.provider_logout_events (
 issuer text NOT NULL,
 token_hash text NOT NULL CHECK (length(token_hash)=64),
 subject text,
 provider_sid text,
 issued_at double precision NOT NULL,
 received_at double precision NOT NULL,
 PRIMARY KEY (issuer, token_hash),
 CHECK (subject IS NOT NULL OR provider_sid IS NOT NULL)
);
CREATE INDEX provider_logout_expiry ON gateway.provider_logout_events(received_at);
