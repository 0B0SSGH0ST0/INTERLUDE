CREATE TABLE IF NOT EXISTS lightchat_direct_rooms (
    room_id TEXT PRIMARY KEY,
    owner_identity TEXT NOT NULL,
    owner_name TEXT NOT NULL,
    owner_token_hash BYTEA NOT NULL,
    peer_identity TEXT,
    peer_name TEXT,
    peer_token_hash BYTEA,
    invite_hash BYTEA NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (room_id LIKE 'dm-%'),
    CHECK ((peer_identity IS NULL) = (peer_token_hash IS NULL))
);
