# Implementation Plan: Scotland Vehicle Marketplace

## Overview

Implement a cross-platform vehicle marketplace backend using TypeScript (Node.js) microservices deployed on Kubernetes. The four core services — Auth_Service, Listing_Service, Media_Service, and Chat_Service — are fronted by an API Gateway (NGINX/Kong). All services share a PostgreSQL database per service, a Redis cache, and object storage for photos. Property-based tests use [fast-check](https://github.com/dubzzz/fast-check) with a minimum of 100 iterations each.

---

## Tasks

- [x] 1. Monorepo scaffolding, shared types, and database migrations
  - Initialise a TypeScript monorepo (e.g. npm workspaces or Turborepo) with packages: `auth-service`, `listing-service`, `media-service`, `chat-service`, `shared`
  - Define shared TypeScript interfaces and DTOs in `shared`: `User`, `Listing`, `Photo`, `ChatThread`, `Message`, `JwtPayload`, `ApiError`
  - Write SQL migration files (`001_auth_db.sql`, `002_listing_db.sql`, `003_chat_db.sql`) matching the exact DDL in the design document, including all indexes
  - Configure Jest and fast-check in each service package
  - _Requirements: 1.1, 2.1, 3.1, 13.1_

- [x] 2. Auth_Service — registration, email verification, and password storage
  - [x] 2.1 Implement registration endpoint `POST /auth/register`
    - Validate email (RFC 5322, ≤ 254 chars), password (8–72 chars), display_name (2–50 chars), account_type ("general" | "trader"); reject with `VALIDATION_ERROR` on any failure
    - Hash password with bcrypt (cost ≥ 12) or Argon2; persist user row with `email_verified = false`
    - On duplicate email return 409 `EMAIL_IN_USE`
    - Generate a 256-bit random verification token, store hashed in `email_verification_tokens` with 24-hour expiry, send verification email
    - Record `register` event in `auth_events`
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.9_

  - [x]* 2.2 Write property test for registration validation completeness (Property 1)
    - **Property 1: Registration Validation Completeness**
    - **Validates: Requirements 1.1, 1.3, 1.9**
    - Use fast-check to generate arbitrary email/password/display_name/account_type combinations; assert accept iff all constraints simultaneously satisfied
    - Tag: `// Feature: scotland-vehicle-marketplace, Property 1: Registration Validation Completeness`

  - [x]* 2.3 Write property test for duplicate email rejection (Property 2)
    - **Property 2: Duplicate Email Rejection**
    - **Validates: Requirements 1.2**
    - Generate random valid emails; register once, assert second registration is always rejected
    - Tag: `// Feature: scotland-vehicle-marketplace, Property 2: Duplicate Email Rejection`

  - [x] 2.4 Implement email verification endpoint `GET /auth/verify-email`
    - Look up token hash; if unexpired and unused, set `email_verified = true`, stamp `used_at`
    - Return 400 `INVALID_VERIFICATION_LINK` for expired or already-used tokens
    - Implement `POST /auth/resend-verification` to issue a fresh token
    - _Requirements: 1.6, 1.7, 1.8_

  - [x]* 2.5 Write property test for email verification state transition (Property 3)
    - **Property 3: Email Verification State Transition**
    - **Validates: Requirements 1.6, 1.7**
    - Generate random user + token pairs; assert verify transitions `email_verified` false → true; assert pre-verify login is rejected
    - Tag: `// Feature: scotland-vehicle-marketplace, Property 3: Email Verification State Transition`

- [x] 3. Auth_Service — login, JWT issuance, lockout, and token refresh
  - [x] 3.1 Implement login endpoint `POST /auth/login`
    - Verify email exists and is verified; compare password hash with bcrypt/Argon2
    - Issue RS256 JWT (15-min expiry) carrying `user_id`, `account_type`, `email_verified`
    - Issue opaque 256-bit refresh token stored hashed in `refresh_tokens` (30-day expiry)
    - Return 401 `INVALID_CREDENTIALS` with identical body for wrong email or wrong password
    - Record `login_ok` / `login_fail` events
    - _Requirements: 2.1, 2.2, 1.7_

  - [x]* 3.2 Write property test for login token expiry invariant (Property 4)
    - **Property 4: Login Token Expiry Invariant**
    - **Validates: Requirements 2.1, 2.4**
    - Generate random valid accounts; assert every issued JWT carries expiry = issuance + 15 min; refresh token = issuance + 30 days
    - Tag: `// Feature: scotland-vehicle-marketplace, Property 4: Login Token Expiry Invariant`

  - [x]* 3.3 Write property test for generic invalid credentials error (Property 5)
    - **Property 5: Generic Invalid Credentials Error**
    - **Validates: Requirements 2.2**
    - Generate wrong emails and correct-email-wrong-passwords; assert response body is byte-for-byte identical in both cases
    - Tag: `// Feature: scotland-vehicle-marketplace, Property 5: Generic Invalid Credentials Error`

  - [x] 3.4 Implement account lockout logic using Redis
    - Increment `failed_login:{user_id}` counter (TTL 10 min) in Redis on each failed attempt
    - After exactly 5 failures, set `locked_until = NOW() + 15 min` and return 423 `ACCOUNT_LOCKED`
    - On successful login, clear the counter
    - _Requirements: 2.3, 2.6_

  - [x]* 3.5 Write property test for account lockout threshold (Property 6)
    - **Property 6: Account Lockout Threshold**
    - **Validates: Requirements 2.3**
    - Generate random accounts with N failed attempts (N from 1–10); assert lock triggers at exactly 5, not at 4 or fewer
    - Tag: `// Feature: scotland-vehicle-marketplace, Property 6: Account Lockout Threshold`

  - [x] 3.6 Implement token refresh `POST /auth/refresh` and logout `POST /auth/logout`
    - Refresh: verify token hash not revoked; issue new access + refresh token pair; revoke old refresh token immediately (rotation)
    - Logout: stamp `revoked_at` on the refresh token row
    - _Requirements: 2.4, 2.5_

  - [x]* 3.7 Write property test for refresh token single-use invariant (Property 7)
    - **Property 7: Refresh Token Rotation (Single-Use Invariant)**
    - **Validates: Requirements 2.4**
    - Generate valid sessions; present same refresh token twice; assert second call returns 401 `INVALID_REFRESH_TOKEN`
    - Tag: `// Feature: scotland-vehicle-marketplace, Property 7: Refresh Token Rotation (Single-Use Invariant)`

- [x] 4. Checkpoint — Auth_Service
  - Ensure all Auth_Service unit and property tests pass, ask the user if questions arise.

- [x] 5. API Gateway configuration
  - [x] 5.1 Write NGINX/Kong configuration for path-prefix routing (`/auth/*`, `/listings/*`, `/media/*`, `/chat/*`)
    - Public endpoints (no JWT): `POST /auth/register`, `POST /auth/login`, `GET /auth/verify-email`, `GET /listings`
    - All other routes: validate RS256 JWT signature and expiry; return 401 on failure
    - HTTP → 301 HTTPS redirect; 404 for unmatched paths; 503 with 30-second upstream timeout
    - Attach `X-Correlation-ID` header on every inbound request and forward to all upstream services
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.6_

  - [x] 5.2 Write Kubernetes manifests for all four services
    - `Deployment`, `Service` (ClusterIP), and `HorizontalPodAutoscaler` per service (CPU scale-up 70%, scale-down 30%, min 1, max 10)
    - `Ingress` / `LoadBalancer` for API Gateway with TLS termination
    - _Requirements: 13.5_

- [x] 6. Listing_Service — core listing CRUD and business rules
  - [x] 6.1 Implement `POST /listings` — listing creation
    - Validate mandatory fields: registration_number, asking_price (0.01–999,999,999.99), contact_phone (10–11 digits, optional +44 prefix), condition ("excellent" | "good" | "fair" | "poor"), postcode (Scottish prefix check)
    - Read `account_type` from JWT claims; query active listing count for General_Users; reject with 403 `LISTING_LIMIT_REACHED` if count ≥ 1
    - Create listing with `status = 'active'`; return new listing id
    - _Requirements: 3.1, 3.4, 3.5, 3.7, 3.8, 11.3, 11.4_

  - [x]* 6.2 Write property test for General_User active listing cap (Property 8)
    - **Property 8: General User Active Listing Cap**
    - **Validates: Requirements 3.4, 11.4**
    - Generate random General_User accounts that already hold exactly 1 active listing; assert any further creation attempt is always rejected regardless of listing content
    - Tag: `// Feature: scotland-vehicle-marketplace, Property 8: General User Active Listing Cap`

  - [x] 6.3 Implement Scottish postcode validation function
    - Accept leading prefix AB, DD, DG, EH, FK, HS, IV, KA, KW, KY, ML, PA, PH, TD, ZE, or G immediately followed by a digit; reject all others with 422 `NON_SCOTTISH_POSTCODE`
    - _Requirements: 12.1, 12.2_

  - [x]* 6.4 Write property test for Scottish postcode enforcement (Property 18)
    - **Property 18: Scottish Postcode Enforcement**
    - **Validates: Requirements 12.1, 12.2**
    - Generate: valid Scottish postcodes, valid non-Scottish postcodes, and random strings; assert accept/reject matches prefix rule exactly
    - Tag: `// Feature: scotland-vehicle-marketplace, Property 18: Scottish Postcode Enforcement`

  - [x] 6.5 Implement `GET /listings/:id`, `PATCH /listings/:id`, `DELETE /listings/:id`, `POST /listings/:id/sold`
    - Detail view: return full payload for active listing; 404 for non-active unless requester is owner; increment view counter per unique session key (excluding owner's requests)
    - Edit: validate editable fields; reject if listing status is sold/deleted (409 `LISTING_NOT_EDITABLE`); 403 if not owner
    - Delete: soft-delete (`status = 'deleted'`); 403 if not owner
    - Sold: set `status = 'sold'`; 403 if not owner
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 8.1, 8.2, 8.3, 8.5, 8.6, 8.7, 8.8, 8.9_

- [x] 7. Listing_Service — DVLA integration
  - [x] 7.1 Implement UK registration number validation function
    - Current format: 2 letters, 2 digits, optional space, 3 letters (case-insensitive)
    - Legacy formats: 1–3 letters followed by 1–4 digits
    - Reject non-matching strings with 422 `INVALID_REGISTRATION_NUMBER` without calling DVLA
    - _Requirements: 4.1, 4.2_

  - [x]* 7.2 Write property test for UK registration number format validation (Property 9)
    - **Property 9: UK Registration Number Format Validation**
    - **Validates: Requirements 4.1, 4.2**
    - Generate: strings matching current format, strings matching legacy formats, arbitrary noise strings; assert DVLA is called iff string matches a valid format
    - Tag: `// Feature: scotland-vehicle-marketplace, Property 9: UK Registration Number Format Validation`

  - [x] 7.3 Implement `GET /listings/dvla/:reg` — DVLA lookup with caching
    - Call `https://driver-vehicle-licensing.api.gov.uk/vehicle-enquiry/v1/vehicles` with 5-second timeout
    - On success (including partial), cache response in Redis under `dvla:{reg_number}` (TTL 1 hour); return mapped vehicle fields; mark `dvla_verified = true`
    - On 404 from DVLA return 404 `VEHICLE_NOT_FOUND`
    - On timeout or any error return 504 `DVLA_TIMEOUT`; allow manual entry fallback
    - _Requirements: 4.1, 4.3, 4.4, 4.5, 4.6, 4.7_

- [x] 8. Listing_Service — search, filters, and saves
  - [x] 8.1 Implement `GET /listings` search endpoint
    - Accept optional filters: make, model, min_price, max_price, min_year, max_year, fuel_type, condition, location (postcode prefix), sort ("price_asc" | "price_desc" | "date_desc"), page (default 1)
    - Return only `status = 'active'` listings; paginate at 20 per page with total count
    - Reject conflicting ranges (min_price > max_price or min_year > max_year) with empty result + 422 `INVALID_FILTER_RANGE`
    - Reject unrecognised sort values with 422 `INVALID_SORT_VALUE`
    - Cache search results in Redis under `listing_search:{hash}` (TTL 30 s)
    - Default sort: `date_desc`
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.6, 6.7_

  - [x]* 8.2 Write property test for search active-only invariant (Property 14)
    - **Property 14: Search Results Active-Only Invariant**
    - **Validates: Requirements 6.2**
    - Seed DB with mixed-status listings; generate arbitrary filter combinations; assert every result has `status = 'active'`
    - Tag: `// Feature: scotland-vehicle-marketplace, Property 14: Search Results Active-Only Invariant`

  - [x]* 8.3 Write property test for search filter correctness (Property 15)
    - **Property 15: Search Filter Correctness**
    - **Validates: Requirements 6.3, 6.4**
    - Generate arbitrary filter params and seeded listing data; assert every returned listing satisfies all supplied filters; assert empty result when min > max
    - Tag: `// Feature: scotland-vehicle-marketplace, Property 15: Search Filter Correctness`

  - [x]* 8.4 Write property test for search result field completeness (Property 16)
    - **Property 16: Search Result Field Completeness**
    - **Validates: Requirements 6.5**
    - Generate arbitrary search requests; assert every result item includes all required fields: id, make, model, year, asking_price, primary thumbnail URL, postcode area, dvla_verified, created_at
    - Tag: `// Feature: scotland-vehicle-marketplace, Property 16: Search Result Field Completeness`

  - [x] 8.5 Implement like/unlike endpoints and saved listings
    - `POST /listings/:id/like`: upsert like association; return success even if already liked (idempotent)
    - `DELETE /listings/:id/like`: delete association; return success even if not liked (idempotent)
    - `GET /listings/saved`: return user's liked listings ordered by save date, paginated at 20; include `status` field for sold/deleted items
    - Return 404 if listing id does not exist on like request
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7_

  - [x]* 8.6 Write property test for like/unlike idempotency (Property 17)
    - **Property 17: Like / Unlike Idempotency**
    - **Validates: Requirements 9.2, 9.3, 9.4**
    - Generate random sequences of N like/unlike calls; assert final state is idempotent and always returns success
    - Tag: `// Feature: scotland-vehicle-marketplace, Property 17: Like / Unlike Idempotency`

- [x] 9. Checkpoint — Listing_Service
  - Ensure all Listing_Service unit and property tests pass, ask the user if questions arise.

- [x] 10. Media_Service — photo upload, validation, and thumbnail generation
  - [x] 10.1 Implement magic-byte file format validation
    - Read leading bytes to detect JPEG (`FF D8 FF`), PNG (`89 50 4E 47 0D 0A 1A 0A`), WebP (`52 49 46 46 … 57 45 42 50`); ignore file name/extension
    - Reject with 415 `UNSUPPORTED_MEDIA_TYPE` if unrecognised
    - Reject with 413 `FILE_TOO_LARGE` if size > 10 MB
    - _Requirements: 5.2, 5.3, 5.4_

  - [x]* 10.2 Write property test for photo format validation by magic bytes (Property 11)
    - **Property 11: Photo Format Validation by Magic Bytes**
    - **Validates: Requirements 5.2**
    - Generate binary blobs with correct JPEG/PNG/WebP magic bytes (any extension), and blobs with invalid/absent magic bytes; assert accept/reject is determined solely by magic bytes
    - Tag: `// Feature: scotland-vehicle-marketplace, Property 11: Photo Format Validation by Magic Bytes`

  - [x] 10.3 Implement `POST /media/listings/:id/photos` — batch upload pipeline
    - Enforce 1–20 photo count constraint; reject upload if it would exceed 20 or (post-delete) fall below 1; return 422 `PHOTO_LIMIT_EXCEEDED` with current count
    - For each valid file: store original in S3-compatible object storage; generate 400×300 JPEG thumbnail via Sharp; write photo row to `listing_db`; return CDN-backed URL
    - Process each file independently; return 207 Multi-Status with per-file success/error for mixed batches
    - _Requirements: 5.1, 5.5, 5.6, 5.9_

  - [x]* 10.4 Write property test for photo count invariant (Property 10)
    - **Property 10: Photo Count Invariant**
    - **Validates: Requirements 5.1, 8.4**
    - Generate random sequences of valid upload and delete operations; assert photo count for any listing always stays in [1, 20]; assert operations that would violate bounds are rejected
    - Tag: `// Feature: scotland-vehicle-marketplace, Property 10: Photo Count Invariant`

  - [x]* 10.5 Write property test for thumbnail dimension invariant (Property 12)
    - **Property 12: Thumbnail Dimension Invariant**
    - **Validates: Requirements 5.5**
    - Generate images of varying dimensions (1×1 to 10000×10000) in all accepted formats; assert generated thumbnail is exactly 400×300 px
    - Tag: `// Feature: scotland-vehicle-marketplace, Property 12: Thumbnail Dimension Invariant`

  - [x]* 10.6 Write property test for batch upload independence (Property 13)
    - **Property 13: Batch Upload Independence**
    - **Validates: Requirements 5.9**
    - Generate batches of mixed valid/invalid files; assert the set of accepted files equals the set that would be individually accepted one at a time
    - Tag: `// Feature: scotland-vehicle-marketplace, Property 13: Batch Upload Independence`

  - [x] 10.7 Implement `DELETE /media/photos/:photoId` — photo deletion
    - Mark photo as deleted; schedule physical removal from object storage within 60 seconds (async job or TTL-based cleanup); CDN URL must stop resolving after deletion window
    - _Requirements: 5.7_

- [x] 11. Chat_Service — threads, messages, and push notifications
  - [x] 11.1 Implement `POST /chat/threads` — create thread or send first message
    - Upsert Chat_Thread on `(listing_id, buyer_id)` unique key; prevent thread creation if requester is the listing owner
    - Persist message; return thread id and message id
    - _Requirements: 10.1, 10.3_

  - [x]* 11.2 Write property test for unique chat thread per (Listing, Buyer) pair (Property 19)
    - **Property 19: Unique Chat Thread per (Listing, Buyer) Pair**
    - **Validates: Requirements 10.3**
    - Generate multiple initial messages from the same buyer to the same listing; assert exactly one thread exists and all messages are appended to it
    - Tag: `// Feature: scotland-vehicle-marketplace, Property 19: Unique Chat Thread per (Listing, Buyer) Pair`

  - [x] 11.3 Implement `POST /chat/threads/:threadId/messages` — send subsequent message
    - Validate message body (≤ 2000 chars); append to thread; reject with 409 `THREAD_CLOSED` if thread status is "closed"; reject with 403 `FORBIDDEN` if requester is not a participant
    - _Requirements: 10.2, 10.8, 10.9_

  - [x] 11.4 Implement `GET /chat/threads` and `GET /chat/threads/:threadId/messages`
    - Threads list: return all threads for the authenticated user ordered by most recent message timestamp DESC, paginated at 20
    - Messages: return messages in chronological order, paginated at 50; return 403 if requester is not a participant
    - _Requirements: 10.5, 10.6, 10.7_

  - [x] 11.5 Implement WebSocket handler and push notification dispatch
    - Real-time delivery via WebSocket at `/chat/ws` for connected clients
    - For offline participants: dispatch push notification (FCM / APNs) asynchronously within 10 seconds; include sender display name and message preview (≤ 100 chars)
    - Silently discard push notification failures; never surface to sender
    - Register/store device tokens in `device_tokens` table
    - _Requirements: 10.4, 15.1, 15.3, 15.4_

  - [x] 11.6 Implement thread closure on listing deletion
    - Subscribe to listing delete events (or add a synchronous call from Listing_Service); set all Chat_Threads for the listing to `status = 'closed'`
    - _Requirements: 10.8_

- [x] 12. Notifications — price-drop push notifications
  - [x] 12.1 Implement price-drop detection and notification dispatch
    - On listing price update, write a row to `listing_price_history`; compare new price to last `notified_at` price; if drop ≥ 5%, dispatch push notification to all users who liked that listing with listing title and new asking price; stamp `notified_at`
    - Suppress notifications for users with push notifications disabled
    - _Requirements: 15.2, 15.3, 15.4_

- [x] 13. Account type management and admin update endpoint
  - [x] 13.1 Implement admin endpoint to update account type from "general" to "trader"
    - Apply new account type within 5 seconds; if permission sync fails, retain "trader" on user record, apply "general" permissions until next login
    - Include active listing count and maximum permitted count in `GET /auth/me` response for General_Users
    - _Requirements: 11.1, 11.2, 11.3, 11.5, 11.6_

- [x] 14. UK GDPR and data protection features
  - [x] 14.1 Implement privacy consent recording at registration
    - Present privacy notice before registration form submission; require affirmative opt-in (unchecked checkbox); persist `privacy_consents` row with UTC timestamp and policy version
    - Store all personal data in UK/EEA data store
    - _Requirements: 16.1, 16.3, 16.4_

  - [x] 14.2 Implement data deletion / anonymisation endpoint
    - On user deletion request, delete or anonymise all PII (name, email, phone) across auth_db, listing_db, chat_db, object storage within 30 days
    - _Requirements: 16.2_

- [x] 15. Cross-platform client scaffolding
  - [x] 15.1 Bootstrap React Native (iOS + Android) application
    - iOS ≥ 16, Android API level ≥ 29; hook up API client pointing at API Gateway; implement offline indicator when connection is degraded
    - _Requirements: 14.1, 14.2, 14.6_

  - [x] 15.2 Bootstrap React web application
    - Compatible with last 2 major versions of Chrome, Safari, Firefox, Edge; hook up API client; implement offline indicator
    - _Requirements: 14.3, 14.6_

  - [x] 15.3 Implement cross-platform data sync
    - On reconnection after offline period, re-fetch listings, saved items, and chat threads from server; reflect changes within 10 seconds; display stale-data indicator during offline periods
    - _Requirements: 14.4, 14.5, 14.6_

- [x] 16. Final checkpoint — full test suite
  - Ensure all unit tests, property-based tests, and integration tests pass across all services, ask the user if questions arise.

---

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP, but all 19 properties should be covered before production release
- Property tests use [fast-check](https://github.com/dubzzz/fast-check) with a minimum of 100 iterations per run
- Each property test must include the tag comment: `// Feature: scotland-vehicle-marketplace, Property {N}: {property_text}`
- All prices are displayed in British Pounds Sterling (GBP, £) per Requirement 12.4
- The DVLA fallback path (manual entry) must always remain accessible when the DVLA API is unavailable
- Push notification failures are silently discarded — never propagated to senders
- Correlation IDs (`X-Correlation-ID`) are attached at the API Gateway and forwarded to all downstream services for distributed tracing

---

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2.1", "5.1", "5.2"] },
    { "id": 2, "tasks": ["2.2", "2.3", "2.4"] },
    { "id": 3, "tasks": ["2.5", "3.1"] },
    { "id": 4, "tasks": ["3.2", "3.3", "3.4"] },
    { "id": 5, "tasks": ["3.5", "3.6"] },
    { "id": 6, "tasks": ["3.7", "6.1", "7.1"] },
    { "id": 7, "tasks": ["6.2", "6.3", "7.2", "7.3"] },
    { "id": 8, "tasks": ["6.4", "6.5"] },
    { "id": 9, "tasks": ["8.1", "10.1", "11.1"] },
    { "id": 10, "tasks": ["8.2", "8.3", "8.4", "8.5", "10.2", "10.3", "11.2"] },
    { "id": 11, "tasks": ["8.6", "10.4", "10.5", "10.6", "10.7", "11.3", "11.4"] },
    { "id": 12, "tasks": ["11.5", "11.6", "12.1", "13.1"] },
    { "id": 13, "tasks": ["14.1", "14.2", "15.1", "15.2"] },
    { "id": 14, "tasks": ["15.3"] }
  ]
}
```
