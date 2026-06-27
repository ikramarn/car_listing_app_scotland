-- Migration: 002_listing_db.sql
-- Database: listing_db (Listing_Service + Media_Service photos)
-- Creates all tables and indexes required by Listing_Service and Media_Service.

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
