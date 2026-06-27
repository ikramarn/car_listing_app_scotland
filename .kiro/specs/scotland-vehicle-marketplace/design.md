# Design Document: Scotland Vehicle Marketplace

## Overview

Scotland Vehicle Marketplace is a cross-platform vehicle-for-sale platform covering iOS, Android, and web clients. It targets private sellers and professional traders operating within Scotland, UK. The platform differentiates two account types — General Users (capped at one active listing) and Traders (unlimited listings) — and leverages the DVLA Vehicle Enquiry API to auto-populate verified vehicle data from registration numbers, increasing buyer trust and reducing seller data-entry errors.

The backend is a set of microservices deployed on a Kubernetes cluster, fronted by a single API Gateway. All client traffic arrives at the API Gateway, which enforces authentication, HTTPS, and routing before forwarding to the relevant service. The four core backend services are Auth_Service, Listing_Service, Media_Service, and Chat_Service.

### Key Goals

- Provide a fast, trustworthy search-and-browse experience for buyers in Scotland
- Enforce DVLA-backed data integrity on vehicle listings
- Differentiate General User and Trader account tiers with automatic enforcement
- Deliver real-time chat with push notifications between buyers and sellers
- Comply with UK GDPR for all personal data

---

## Architecture

### High-Level Architecture

```mermaid
graph TD
    iOS["iOS App (React Native)"]
    Android["Android App (React Native)"]
    Web["Web App (React)"]

    GW["API Gateway\n(NGINX / Kong)"]

    AUTH["Auth_Service\n(Node.js / Go)"]
    LIST["Listing_Service\n(Node.js / Go)"]
    MEDIA["Media_Service\n(Node.js / Go)"]
    CHAT["Chat_Service\n(Node.js / Go)"]

    DVLA["DVLA Vehicle\nEnquiry API"]
    PUSH["Push Notification\nProvider (FCM / APNs)"]

    DB_AUTH[("auth_db\nPostgreSQL")]
    DB_LIST[("listing_db\nPostgreSQL")]
    DB_CHAT[("chat_db\nPostgreSQL")]
    OBJECT["Object Storage\n(S3-compatible)"]
    CACHE["Redis Cache"]
    CDN["CDN (CloudFront /\nCloudflare)"]

    iOS -->|HTTPS| GW
    Android -->|HTTPS| GW
    Web -->|HTTPS| GW

    GW -->|/auth/*| AUTH
    GW -->|/listings/*| LIST
    GW -->|/media/*| MEDIA
    GW -->|/chat/*| CHAT

    LIST -->|Registration lookup| DVLA
    CHAT -->|Push notifications| PUSH

    AUTH --- DB_AUTH
    LIST --- DB_LIST
    LIST --- CACHE
    CHAT --- DB_CHAT
    MEDIA --- OBJECT
    OBJECT --- CDN
```

### Deployment Architecture

All services run as Kubernetes Deployments within a single cluster. Each service is independently scalable via a Horizontal Pod Autoscaler (HPA):

- Scale-up trigger: CPU utilisation > 70 %
- Scale-down trigger: CPU utilisation < 30 %
- Min replicas: 1, Max replicas: 10 per service

Services communicate internally via Kubernetes ClusterIP Services. Only the API Gateway is exposed externally via a LoadBalancer Service or Ingress controller with TLS termination.

### Service Boundaries

| Service | Responsibility |
|---|---|
| API_Gateway | TLS termination, JWT validation, routing, rate limiting |
| Auth_Service | Registration, login, JWT issuance, email verification, session management |
| Listing_Service | Listing CRUD, DVLA lookup, search, likes/saves, account-type enforcement |
| Media_Service | Photo upload, validation, thumbnail generation, CDN-backed serving |
| Chat_Service | Chat threads, messages, push notification dispatch |

---

## Components and Interfaces

### API Gateway

The API Gateway is the sole ingress point. Responsibilities:

- **TLS enforcement**: 301 redirect HTTP → HTTPS; terminate TLS
- **JWT validation**: Verify signature and expiry on all protected routes before forwarding; return `401` on missing/expired/invalid tokens
- **Routing**: Path-prefix-based routing to backend services

| Path Prefix | Backend |
|---|---|
| `/auth/*` | Auth_Service |
| `/listings/*` | Listing_Service |
| `/media/*` | Media_Service |
| `/chat/*` | Chat_Service |

- **Public endpoints** (no JWT required): `POST /auth/register`, `POST /auth/login`, `GET /auth/verify-email`, `GET /listings`
- **Error responses**: `404` for unmatched paths; `503` if backend pod unavailable within 30 s

### Auth_Service

RESTful HTTP service. Key endpoints:

| Method | Path | Description |
|---|---|---|
| POST | `/auth/register` | Create account; send verification email |
| POST | `/auth/login` | Validate credentials; issue JWT + refresh token |
| GET | `/auth/verify-email` | Confirm email address via token link |
| POST | `/auth/refresh` | Exchange refresh token for new token pair |
| POST | `/auth/logout` | Invalidate refresh token |
| POST | `/auth/resend-verification` | Resend email verification link |

JWT strategy:
- **Access token**: RS256, 15-minute expiry; contains `user_id`, `account_type`, `email_verified`
- **Refresh token**: Opaque random token (256-bit), stored hashed in `auth_db`; 30-day expiry; invalidated on use (rotation)
- **Account lockout**: 5 failed attempts in a 10-minute sliding window → 15-minute lock; implemented in Redis for fast atomic increments

### Listing_Service

RESTful HTTP service with public browse and protected mutation endpoints.

| Method | Path | Description |
|---|---|---|
| GET | `/listings` | Search / browse (public) |
| POST | `/listings` | Create listing |
| GET | `/listings/:id` | Listing detail |
| PATCH | `/listings/:id` | Edit listing |
| DELETE | `/listings/:id` | Soft-delete listing |
| POST | `/listings/:id/sold` | Mark as sold |
| GET | `/listings/dvla/:reg` | DVLA lookup |
| POST | `/listings/:id/like` | Like / save |
| DELETE | `/listings/:id/like` | Unlike |
| GET | `/listings/saved` | User's saved listings |

DVLA integration:
- Calls `https://driver-vehicle-licensing.api.gov.uk/vehicle-enquiry/v1/vehicles`
- 5-second timeout enforced; on timeout or error, surfaces manual-entry fallback
- Marks listing with `dvla_verified = true` on successful (including partial) responses

Account-type enforcement happens within Listing_Service by reading `account_type` from the validated JWT claims and querying the count of `active` listings for General_Users.

### Media_Service

| Method | Path | Description |
|---|---|---|
| POST | `/media/listings/:id/photos` | Upload photos (multipart) |
| DELETE | `/media/photos/:photoId` | Delete a photo |

Processing pipeline:
1. Read magic bytes to determine file type (JPEG `FF D8 FF`, PNG `89 50 4E 47`, WebP `52 49 46 46 … 57 45 42 50`)
2. Reject if size > 10 MB or format unrecognised
3. Store original in object storage; generate 400×300 JPEG thumbnail using Sharp / libvips
4. Record photo metadata in `listing_db` (owned by Listing_Service schema for join queries, but written by Media_Service)
5. Return CDN-backed URL
6. Deletion: mark as deleted, schedule physical removal within 60 s

Batch uploads: process each file independently; return partial success with per-file status.

### Chat_Service

| Method | Path | Description |
|---|---|---|
| POST | `/chat/threads` | Create thread / send first message |
| GET | `/chat/threads` | List user's threads |
| GET | `/chat/threads/:threadId/messages` | Get paginated messages |
| POST | `/chat/threads/:threadId/messages` | Send message |

Real-time delivery via WebSocket (`/chat/ws`) for online clients; push notification (FCM / APNs) for offline participants, dispatched asynchronously within 10 s.

Thread lifecycle: Scoped to `(listing_id, buyer_id)` pair. Marked `closed` when the listing is deleted.

---

## Data Models

### auth_db — Auth_Service

```sql
-- Users
CREATE TABLE users (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email           VARCHAR(254) NOT NULL UNIQUE,
    password_hash   VARCHAR(255) NOT NULL,         -- bcrypt/Argon2
    display_name    VARCHAR(50)  NOT NULL,
    account_type    VARCHAR(10)  NOT NULL CHECK (account_type IN ('general','trader')),
    email_verified  BOOLEAN      NOT NULL DEFAULT FALSE,
    locked_until    TIMESTAMPTZ,
    failed_attempts SMALLINT     NOT NULL DEFAULT 0,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Email Verification Tokens
CREATE TABLE email_verification_tokens (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash  VARCHAR(255) NOT NULL,
    expires_at  TIMESTAMPTZ  NOT NULL,
    used_at     TIMESTAMPTZ,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Refresh Tokens
CREATE TABLE refresh_tokens (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash  VARCHAR(255) NOT NULL,
    expires_at  TIMESTAMPTZ  NOT NULL,
    revoked_at  TIMESTAMPTZ,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Auth Event Log
CREATE TABLE auth_events (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID,                             -- nullable for failed attempts on unknown email
    event_type VARCHAR(30) NOT NULL,             -- 'register','login_ok','login_fail','logout'
    ip_address INET,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Privacy Consent
CREATE TABLE privacy_consents (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    policy_version  VARCHAR(20) NOT NULL,
    accepted_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### listing_db — Listing_Service (and Media_Service photos)

```sql
-- Listings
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
    status              VARCHAR(10)  NOT NULL DEFAULT 'active'
                            CHECK (status IN ('active','sold','deleted')),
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

-- Photos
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

-- Likes / Saved Listings
CREATE TABLE likes (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID         NOT NULL,
    listing_id  UUID         NOT NULL REFERENCES listings(id),
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, listing_id)
);
CREATE INDEX idx_likes_user ON likes(user_id, created_at DESC);

-- View tracking (per session per listing)
CREATE TABLE listing_views (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    listing_id  UUID        NOT NULL REFERENCES listings(id),
    session_key VARCHAR(64) NOT NULL,             -- hashed session/device token
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (listing_id, session_key)
);

-- Price history (for 5% drop notifications)
CREATE TABLE listing_price_history (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    listing_id   UUID          NOT NULL REFERENCES listings(id),
    asking_price NUMERIC(13,2) NOT NULL,
    notified_at  TIMESTAMPTZ,
    created_at   TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);
```

### chat_db — Chat_Service

```sql
-- Chat Threads
CREATE TABLE chat_threads (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    listing_id  UUID        NOT NULL,
    buyer_id    UUID        NOT NULL,
    status      VARCHAR(10) NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (listing_id, buyer_id)
);
CREATE INDEX idx_chat_threads_buyer  ON chat_threads(buyer_id, updated_at DESC);
CREATE INDEX idx_chat_threads_listing ON chat_threads(listing_id);

-- Messages
CREATE TABLE messages (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    thread_id   UUID         NOT NULL REFERENCES chat_threads(id),
    sender_id   UUID         NOT NULL,
    body        VARCHAR(2000) NOT NULL,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_messages_thread ON messages(thread_id, created_at ASC);

-- Device Tokens (for push notifications)
CREATE TABLE device_tokens (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID         NOT NULL,
    token       VARCHAR(500) NOT NULL,
    platform    VARCHAR(10)  NOT NULL CHECK (platform IN ('ios','android','web')),
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, token)
);
```

### Redis Cache

| Key Pattern | TTL | Content |
|---|---|---|
| `lockout:{user_id}` | 15 min | Lock expiry sentinel |
| `failed_login:{user_id}` | 10 min | Failed attempt counter |
| `session:{session_key}` | 15 min | Cached JWT claims for session-dedup |
| `dvla:{reg_number}` | 1 hour | DVLA API response (reduces external calls) |
| `listing_search:{hash}` | 30 s | Paginated search result cache |


---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

---

### Property 1: Registration Validation Completeness

*For any* combination of email string, password string, display name string, and account type value, the registration endpoint must accept the request if and only if: the email conforms to RFC 5322 format and is ≤ 254 characters, the password is between 8 and 72 characters inclusive, the display name is between 2 and 50 characters inclusive, and the account type is exactly `"general"` or `"trader"`. Any request violating one or more of these constraints must be rejected with a descriptive error; any request satisfying all constraints must be accepted (subject to email uniqueness).

**Validates: Requirements 1.1, 1.3, 1.9**

---

### Property 2: Duplicate Email Rejection

*For any* valid email address, if an account with that address has already been successfully registered, a second registration request using the same email must be rejected, regardless of the other fields in the request.

**Validates: Requirements 1.2**

---

### Property 3: Email Verification State Transition

*For any* registered account and its associated unexpired, unused verification token, calling the verify-email endpoint must transition `email_verified` from `false` to `true`, and subsequent login attempts with correct credentials must succeed. Conversely, *for any* registered account whose email is not yet verified, a login attempt must be rejected regardless of the password correctness.

**Validates: Requirements 1.6, 1.7**

---

### Property 4: Login Token Expiry Invariant

*For any* successfully authenticated user, the issued JWT access token must carry an expiry claim exactly 15 minutes from issuance, and the refresh token must expire exactly 30 days from issuance. This invariant must hold for every login and every token refresh.

**Validates: Requirements 2.1, 2.4**

---

### Property 5: Generic Invalid Credentials Error

*For any* login request where the email is unrecognised or the password is incorrect, the error response body must be identical regardless of which field is wrong. No variant of the error message may reveal whether the email exists in the system.

**Validates: Requirements 2.2**

---

### Property 6: Account Lockout Threshold

*For any* user account, after exactly 5 consecutive failed login attempts within a 10-minute window, the account must be locked and further login attempts must return the lockout error message for 15 minutes. The lockout must not trigger at 4 or fewer failures within the same window.

**Validates: Requirements 2.3**

---

### Property 7: Refresh Token Rotation (Single-Use Invariant)

*For any* valid refresh token, presenting it once must yield a new access token and a new refresh token. Presenting the same original refresh token a second time must be rejected, even if the new tokens are still valid. This ensures each refresh token is single-use.

**Validates: Requirements 2.4**

---

### Property 8: General User Active Listing Cap

*For any* General_User account that currently holds exactly 1 active listing, any attempt to create an additional listing must be rejected. This must hold regardless of listing content, price, registration number, or any other listing attribute.

**Validates: Requirements 3.4, 11.4**

---

### Property 9: UK Registration Number Format Validation

*For any* string input submitted to the DVLA lookup endpoint, the request must be forwarded to the DVLA_Service if and only if the string matches the current UK format (2 letters, 2 digits, space?, 3 letters) or a recognised legacy format (1–3 letters followed by 1–4 digits). All other strings must be rejected without calling the external service.

**Validates: Requirements 4.1, 4.2**

---

### Property 10: Photo Count Invariant

*For any* listing, the count of non-deleted photos associated with that listing must remain within the range [1, 20] after any sequence of valid upload and delete operations. Any operation that would cause the count to fall below 1 or exceed 20 must be rejected.

**Validates: Requirements 5.1, 8.4**

---

### Property 11: Photo Format Validation by Magic Bytes

*For any* uploaded file, the accept/reject decision must be determined solely by the file's leading magic bytes (JPEG: `FF D8 FF`; PNG: `89 50 4E 47 0D 0A 1A 0A`; WebP: `52 49 46 46 … 57 45 42 50`), without regard to the file name or extension. A file with valid magic bytes must be accepted; a file with invalid or absent magic bytes must be rejected.

**Validates: Requirements 5.2**

---

### Property 12: Thumbnail Dimension Invariant

*For any* successfully uploaded and processed photo, the generated thumbnail image must have dimensions of exactly 400 pixels wide by 300 pixels tall, regardless of the original image's dimensions, aspect ratio, or format.

**Validates: Requirements 5.5**

---

### Property 13: Batch Upload Independence

*For any* batch upload request containing a mix of valid and invalid files, the set of accepted files must be exactly equal to the set of files that would be individually accepted if submitted one at a time. The validity or invalidity of one file in the batch must not affect the outcome for any other file.

**Validates: Requirements 5.9**

---

### Property 14: Search Results Active-Only Invariant

*For any* search query with any combination of filter parameters, every listing returned in the results must have status = `'active'`. No listing with status `'sold'` or `'deleted'` may appear in search results, regardless of filter values.

**Validates: Requirements 6.2**

---

### Property 15: Search Filter Correctness

*For any* search request with one or more filter parameters (make, model, price range, year range, fuel type, condition, location), every listing returned must satisfy all supplied filter criteria simultaneously. No listing failing any single filter criterion may appear in results. When minimum price exceeds maximum price or minimum year exceeds maximum year, the result set must be empty.

**Validates: Requirements 6.3, 6.4**

---

### Property 16: Search Result Field Completeness

*For any* search result item, the response must include all of: listing identifier, make, model, year, asking price, primary photo thumbnail URL, seller postcode area, DVLA-verified status, and creation date. No search result item may omit any of these required fields.

**Validates: Requirements 6.5**

---

### Property 17: Like / Unlike Idempotency

*For any* authenticated user and any listing, the like operation is idempotent — liking a listing N times (N ≥ 1) must result in exactly one like association, indistinguishable from a single like. Similarly, the unlike operation is idempotent — unliking a listing any number of times (including zero prior likes) must result in no like association and must always return a success response.

**Validates: Requirements 9.2, 9.3, 9.4**

---

### Property 18: Scottish Postcode Enforcement

*For any* postcode string submitted on a listing creation request, the request must be accepted if the leading characters match one of the recognised Scottish postcode area prefixes (AB, DD, DG, EH, FK, HS, IV, KA, KW, KY, ML, PA, PH, TD, ZE, or G immediately followed by a digit). Any postcode string whose leading characters do not match any of these prefixes must be rejected, regardless of whether the full postcode is otherwise syntactically valid.

**Validates: Requirements 12.1, 12.2**

---

### Property 19: Unique Chat Thread per (Listing, Buyer) Pair

*For any* (listing_id, buyer_id) pair, regardless of how many initial messages are sent by the same buyer to the same listing, the system must maintain exactly one Chat_Thread. Subsequent messages from the buyer to the same listing must be appended to the existing thread, not creating a new one.

**Validates: Requirements 10.3**

---

## Error Handling

### Auth_Service Error Responses

| Scenario | HTTP Status | Error Key |
|---|---|---|
| Invalid registration field | 422 | `VALIDATION_ERROR` with field name |
| Email already in use | 409 | `EMAIL_IN_USE` |
| Invalid credentials on login | 401 | `INVALID_CREDENTIALS` |
| Account locked | 423 | `ACCOUNT_LOCKED` with unlock time |
| Email not verified | 403 | `EMAIL_NOT_VERIFIED` |
| Expired/used verification link | 400 | `INVALID_VERIFICATION_LINK` |
| Expired/invalid refresh token | 401 | `INVALID_REFRESH_TOKEN` |

### Listing_Service Error Responses

| Scenario | HTTP Status | Error Key |
|---|---|---|
| Missing/invalid mandatory field | 422 | `VALIDATION_ERROR` with field name |
| General_User listing cap exceeded | 403 | `LISTING_LIMIT_REACHED` |
| Invalid UK reg number format | 422 | `INVALID_REGISTRATION_NUMBER` |
| DVLA timeout / unavailable | 504 | `DVLA_TIMEOUT` |
| DVLA vehicle not found | 404 | `VEHICLE_NOT_FOUND` |
| Non-Scottish postcode | 422 | `NON_SCOTTISH_POSTCODE` |
| Listing not found | 404 | `LISTING_NOT_FOUND` |
| Forbidden (not owner) | 403 | `FORBIDDEN` |
| Editing sold/deleted listing | 409 | `LISTING_NOT_EDITABLE` |
| Conflicting price/year range | 422 | `INVALID_FILTER_RANGE` |
| Invalid sort value | 422 | `INVALID_SORT_VALUE` |

### Media_Service Error Responses

| Scenario | HTTP Status | Error Key |
|---|---|---|
| Unsupported file format | 415 | `UNSUPPORTED_MEDIA_TYPE` with accepted formats |
| File exceeds 10 MB | 413 | `FILE_TOO_LARGE` |
| Photo count limit violation | 422 | `PHOTO_LIMIT_EXCEEDED` with current count |

### Chat_Service Error Responses

| Scenario | HTTP Status | Error Key |
|---|---|---|
| Message body too long (>2000 chars) | 422 | `MESSAGE_TOO_LONG` |
| Thread is closed | 409 | `THREAD_CLOSED` |
| Forbidden (not participant) | 403 | `FORBIDDEN` |

### API Gateway Error Responses

| Scenario | HTTP Status |
|---|---|
| Missing/expired/invalid JWT | 401 |
| Unknown route | 404 |
| Backend unavailable within 30 s | 503 |
| Plain HTTP request | 301 → HTTPS |

### Cross-Cutting Error Handling Principles

1. **Never expose internal errors** to clients; all 5xx responses return a generic message with a correlation ID for log tracing
2. **Idempotency**: POST endpoints for like/unlike return success even if already in the desired state
3. **DVLA resilience**: All DVLA failures (timeout, 4xx, 5xx) fall back gracefully to manual entry — the user is never blocked
4. **Push notification failures** are silently discarded and never propagated to the message sender
5. **Partial batch failures** in Media_Service return 207 Multi-Status with per-file results
6. **Distributed tracing**: Each request is assigned a correlation ID at the API Gateway; it is forwarded via `X-Correlation-ID` header to all downstream services and included in all log entries

---

## Testing Strategy

### Unit Tests

Unit tests focus on pure logic, validation functions, and business rules in isolation. They use mocks for all external dependencies (database, DVLA API, push providers).

Key unit test areas:
- **Auth_Service**: Registration field validation (edge cases at exact boundaries), JWT signing/verification, bcrypt hash verification, lockout counter logic, refresh token rotation
- **Listing_Service**: UK registration number regex (current and legacy formats), Scottish postcode prefix validation, price/year range conflict detection, General_User listing cap enforcement, search filter application logic, price-drop percentage calculation
- **Media_Service**: Magic byte detection for JPEG/PNG/WebP, file size boundary enforcement, batch upload partial-success logic
- **Chat_Service**: Thread uniqueness enforcement (listing_id + buyer_id), message length validation, closed thread rejection

### Property-Based Tests

Property-based testing is applied to the core logic layers. All properties defined in the Correctness Properties section above are implemented as property-based tests.

**Library selection**: [fast-check](https://github.com/dubzzz/fast-check) (TypeScript/JavaScript) or [Hypothesis](https://hypothesis.readthedocs.io/) (Python), depending on service implementation language.

**Configuration**: Each property test must run a minimum of **100 iterations** per test run.

**Tag format**: Each property test must include a comment in the form:
```
// Feature: scotland-vehicle-marketplace, Property {N}: {property_text}
```

**Properties mapped to tests**:

| Property | Test Focus | Generator Strategy |
|---|---|---|
| P1: Registration validation | Auth boundary conditions | Arbitrary strings, lengths at ±1 from each boundary |
| P2: Duplicate email rejection | Idempotent registration | Random valid email strings |
| P3: Email verification state transition | Auth state machine | Random user + token pairs |
| P4: Login token expiry | JWT claims | Random valid user accounts |
| P5: Generic credentials error | Error message uniformity | Random wrong emails and passwords |
| P6: Account lockout threshold | Rate limiter accuracy | Random accounts + N failed attempts |
| P7: Refresh token single-use | Security invariant | Random valid sessions |
| P8: General_User listing cap | Business rule enforcement | Random General_User accounts with 0/1 listings |
| P9: UK reg number format | Pure validation function | String generators for current + legacy formats + noise |
| P10: Photo count invariant | Upload/delete sequences | Random sequences of add/remove operations |
| P11: Magic bytes validation | Pure detection function | Binary blobs with correct/incorrect magic bytes + any extension |
| P12: Thumbnail dimensions | Image processing | Images of varying dimensions (1x1 to 10000x10000), formats |
| P13: Batch upload independence | Batch processing | Random batches of mixed valid/invalid files |
| P14: Search active-only | Search purity | Arbitrary filter combinations; DB seeded with mixed-status listings |
| P15: Search filter correctness | Filter logic | Arbitrary filter parameters + seeded listing data |
| P16: Search field completeness | Response schema | Arbitrary search requests |
| P17: Like/unlike idempotency | State invariant | Random sequences of like/unlike calls |
| P18: Scottish postcode validation | Pure validation function | Strings: valid Scottish, valid non-Scottish, random |
| P19: Unique thread invariant | Thread creation | Random (listing, buyer) pairs with multiple initial messages |

### Integration Tests

Integration tests verify service-to-service wiring and external API behaviour. These run against a test environment with real database instances and mocked external services (DVLA, FCM/APNs).

Key integration test scenarios:
- Full registration → email verification → login flow
- Listing creation with mocked DVLA success response (field population)
- Listing creation with mocked DVLA timeout (fallback to manual entry)
- Photo upload pipeline: upload → thumbnail generation → CDN URL returned
- Chat message delivery: send message → thread created → push notification dispatched
- API Gateway JWT validation: protected endpoint returns 401 without token
- Kubernetes HPA: CPU load simulation verifies scale-up trigger fires at 70 %

### End-to-End Tests

A small suite of E2E tests covers the critical user journeys across all three client platforms:

1. Register → verify email → log in → create listing with DVLA lookup → upload photo → listing appears in search
2. Buyer searches → views listing detail → likes listing → sends chat message → seller receives push notification
3. Seller marks listing as sold → listing disappears from search → buyer's saved listing shows unavailable status
4. General_User creates listing → attempts second listing → receives limit error → marks first as sold → creates new listing successfully

### Performance Tests

- DVLA lookup: p95 response < 5 s under normal load
- Search endpoint: p99 response < 500 ms at 100 concurrent users
- Photo upload + thumbnail generation: p95 < 10 s for a 10 MB image
- Cross-platform sync: state change visible on second platform within 5 s (measured under low-latency conditions)

### Security Tests

- Verify JWT RS256 signature — HS256 "algorithm confusion" attack must be rejected
- Verify SQL injection in search parameters is rejected (parameterised queries)
- Verify IDOR: user A cannot edit, delete, or view non-public listings belonging to user B
- Verify HTTPS enforcement: HTTP requests result in 301, never serve data
- Verify plaintext passwords are never stored in `auth_db`
