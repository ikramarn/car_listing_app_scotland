-- Create databases
CREATE DATABASE auth_db;
CREATE DATABASE listing_db;
CREATE DATABASE chat_db;

-- auth_db schema
\c auth_db;

CREATE TABLE users (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email           VARCHAR(254) NOT NULL UNIQUE,
    password_hash   VARCHAR(255) NOT NULL,
    display_name    VARCHAR(50)  NOT NULL,
    account_type    VARCHAR(10)  NOT NULL CHECK (account_type IN ('general','trader')),
    email_verified  BOOLEAN      NOT NULL DEFAULT FALSE,
    locked_until    TIMESTAMPTZ,
    failed_attempts SMALLINT     NOT NULL DEFAULT 0,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE email_verification_tokens (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash  VARCHAR(255) NOT NULL,
    expires_at  TIMESTAMPTZ  NOT NULL,
    used_at     TIMESTAMPTZ,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE refresh_tokens (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash  VARCHAR(255) NOT NULL,
    expires_at  TIMESTAMPTZ  NOT NULL,
    revoked_at  TIMESTAMPTZ,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE auth_events (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID,
    event_type VARCHAR(30) NOT NULL,
    ip_address INET,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE privacy_consents (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    policy_version  VARCHAR(20) NOT NULL,
    accepted_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- listing_db schema
\c listing_db;

CREATE TABLE listings (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID         NOT NULL,
    registration_number VARCHAR(10),
    make                VARCHAR(50),
    model               VARCHAR(50),
    year                SMALLINT,
    fuel_type           VARCHAR(20),
    engine_size_cc      INT,
    colour              VARCHAR(30),
    mot_expiry          DATE,
    tax_status          VARCHAR(20),
    dvla_verified       BOOLEAN      NOT NULL DEFAULT FALSE,
    condition           VARCHAR(10)  NOT NULL CHECK (condition IN ('excellent','good','fair','poor')),
    asking_price        NUMERIC(13,2) NOT NULL CHECK (asking_price >= 0.01 AND asking_price <= 999999999.99),
    contact_phone       VARCHAR(15)  NOT NULL,
    postcode            VARCHAR(10)  NOT NULL,
    description         VARCHAR(2000),
    status              VARCHAR(10)  NOT NULL DEFAULT 'active' CHECK (status IN ('active','sold','deleted')),
    view_count          INT          NOT NULL DEFAULT 0,
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_listings_status        ON listings(status);
CREATE INDEX idx_listings_user_id       ON listings(user_id, status);
CREATE INDEX idx_listings_price         ON listings(asking_price) WHERE status = 'active';
CREATE INDEX idx_listings_year          ON listings(year) WHERE status = 'active';
CREATE INDEX idx_listings_postcode      ON listings(postcode) WHERE status = 'active';
CREATE INDEX idx_listings_created       ON listings(created_at DESC) WHERE status = 'active';

CREATE TABLE photos (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    listing_id   UUID         NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
    storage_key  VARCHAR(500) NOT NULL,
    cdn_url      VARCHAR(1000) NOT NULL,
    thumb_url    VARCHAR(1000) NOT NULL,
    position     SMALLINT     NOT NULL DEFAULT 0,
    deleted_at   TIMESTAMPTZ,
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE likes (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID         NOT NULL,
    listing_id  UUID         NOT NULL REFERENCES listings(id),
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, listing_id)
);
CREATE INDEX idx_likes_user ON likes(user_id, created_at DESC);

CREATE TABLE listing_views (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    listing_id  UUID        NOT NULL REFERENCES listings(id),
    session_key VARCHAR(64) NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (listing_id, session_key)
);

CREATE TABLE listing_price_history (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    listing_id   UUID          NOT NULL REFERENCES listings(id),
    asking_price NUMERIC(13,2) NOT NULL,
    notified_at  TIMESTAMPTZ,
    created_at   TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

-- chat_db schema
\c chat_db;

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
