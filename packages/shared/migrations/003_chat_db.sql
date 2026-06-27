-- Migration: 003_chat_db.sql
-- Database: chat_db (Chat_Service)
-- Creates all tables and indexes required by Chat_Service.

CREATE TABLE chat_threads (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    listing_id  UUID        NOT NULL,
    buyer_id    UUID        NOT NULL,
    status      VARCHAR(10) NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (listing_id, buyer_id)
);
CREATE INDEX idx_chat_threads_buyer   ON chat_threads(buyer_id, updated_at DESC);
CREATE INDEX idx_chat_threads_listing ON chat_threads(listing_id);

CREATE TABLE messages (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    thread_id   UUID         NOT NULL REFERENCES chat_threads(id),
    sender_id   UUID         NOT NULL,
    body        VARCHAR(2000) NOT NULL,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_messages_thread ON messages(thread_id, created_at ASC);

CREATE TABLE device_tokens (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID         NOT NULL,
    token       VARCHAR(500) NOT NULL,
    platform    VARCHAR(10)  NOT NULL CHECK (platform IN ('ios','android','web')),
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, token)
);
