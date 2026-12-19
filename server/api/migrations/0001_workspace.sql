CREATE TABLE IF NOT EXISTS lightchat_state (
    singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
    state JSONB NOT NULL
);

INSERT INTO lightchat_state (singleton, state)
VALUES (
    TRUE,
    '{"revision":0,"servers":[],"messages":{},"invites":[]}'::jsonb
)
ON CONFLICT (singleton) DO NOTHING;

CREATE TABLE IF NOT EXISTS lightchat_mutations (
    event_id TEXT PRIMARY KEY,
    applied_revision BIGINT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
