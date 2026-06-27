# Requirements Document

## Introduction

Scotland Vehicle Marketplace is a cross-platform application (iOS, Android, and web) that enables private sellers and professional traders in Scotland, UK to list vehicles for sale, and enables buyers to search, browse, save, and contact sellers. The platform integrates with the DVLA Vehicle Enquiry API to auto-populate verified vehicle data from a registration number, reducing data entry errors and building buyer trust. The backend is deployed on a Kubernetes cluster. Account types differentiate General Users (capped at one active listing) from Traders (unlimited listings).

---

## Glossary

- **System**: The Scotland Vehicle Marketplace platform, encompassing mobile apps, web frontend, and backend API services.
- **User**: Any person who has registered and authenticated with the System using an email address.
- **General_User**: A registered User whose account type is General, permitted to hold at most one active listing at a time.
- **Trader**: A registered User whose account type is Trader, permitted to hold an unlimited number of active listings simultaneously.
- **Listing**: A vehicle-for-sale record created by a User or Trader, containing vehicle details, photos, asking price, contact information, and status.
- **DVLA_Service**: The UK Government's DVLA Vehicle Enquiry API (api.vehicle-enquiry.service.gov.uk), used to retrieve verified vehicle data by registration number.
- **Registration_Number**: A UK vehicle registration plate number (e.g., "AB12 CDE") used to query the DVLA_Service.
- **Photo**: An image file attached to a Listing, uploaded by the seller.
- **Like**: A saved/bookmarked Listing stored against a User's account.
- **Chat_Thread**: A per-Listing message channel scoped to a single Listing, shared between the Listing owner and an interested buyer.
- **Message**: An individual text communication sent within a Chat_Thread.
- **Auth_Service**: The component responsible for user registration, login, token issuance, and session management.
- **Listing_Service**: The component responsible for creating, editing, searching, and managing Listings.
- **Media_Service**: The component responsible for receiving, validating, storing, and serving Photo uploads.
- **Chat_Service**: The component responsible for managing Chat_Threads and Messages.
- **API_Gateway**: The entry point for all client requests, routing traffic to backend services on the Kubernetes cluster.
- **Active_Listing**: A Listing whose status is "active" and is visible in search results.

---

## Requirements

### Requirement 1: User Registration

**User Story:** As a visitor, I want to register an account using my email address, so that I can access the marketplace features.

#### Acceptance Criteria

1. THE Auth_Service SHALL accept a registration request containing a valid email address (RFC 5322 format, maximum 254 characters), a password between 8 and 72 characters inclusive, a display name between 2 and 50 characters inclusive, and an account type selection of either "general" or "trader".
2. WHEN a registration request is received with an email address already associated with an existing account, THE Auth_Service SHALL reject the request and return a descriptive error message indicating the email is already in use.
3. WHEN a registration request is received with a password shorter than 8 characters or longer than 72 characters, THE Auth_Service SHALL reject the request and return a descriptive error message specifying the valid password length range.
4. THE Auth_Service SHALL store all user passwords hashed using a bcrypt or Argon2 algorithm and SHALL NOT store plaintext passwords under any circumstances, including during registration processing, account updates, or any other operation.
5. WHEN a valid registration request is received, THE Auth_Service SHALL send a verification email to the provided address containing a time-limited verification link valid for 24 hours.
6. WHEN a User clicks a verification link that has not expired and has not previously been used, THE Auth_Service SHALL mark the account as email-verified and SHALL allow the User to log in.
7. IF a User attempts to log in before their email is verified, THEN THE Auth_Service SHALL reject the login and return a message instructing the User to verify their email.
8. IF a User clicks a verification link that has expired or has already been used, THEN THE Auth_Service SHALL return an error message indicating the link is invalid and offer the option to resend a new verification email.
9. IF a registration request is received with an account type value other than "general" or "trader", THEN THE Auth_Service SHALL reject the request and return an error message listing the accepted account type values.

---

### Requirement 2: User Authentication

**User Story:** As a registered User, I want to log in with my email and password, so that I can access my account and perform authenticated actions.

#### Acceptance Criteria

1. WHEN a login request is received with a valid email and correct password for an account that is email-verified and not currently locked, THE Auth_Service SHALL issue a signed JWT access token with a 15-minute expiry and a refresh token with a 30-day expiry.
2. WHEN a login request is received with an unrecognised email or incorrect password, THE Auth_Service SHALL return a generic "invalid credentials" error without distinguishing which field is incorrect.
3. WHEN five consecutive failed login attempts are received for the same account within a 10-minute window, THE Auth_Service SHALL immediately lock the account for 15 minutes, reset the failed-attempt counter to zero, and return an error message indicating the lockout duration.
4. WHEN a valid refresh token is presented to the token refresh endpoint, THE Auth_Service SHALL issue a new access token with a 15-minute expiry and a new refresh token with a 30-day expiry, and SHALL invalidate the previously used refresh token.
5. WHEN a logout request is received with a valid access token, THE Auth_Service SHALL invalidate only the refresh token associated with that session and return a success response.
6. IF the 15-minute lockout period expires and no further failed login attempts have been received, THEN THE Auth_Service SHALL automatically unlock the account and permit login attempts to resume.

---

### Requirement 3: Vehicle Listing Creation

**User Story:** As a User or Trader, I want to create a vehicle listing, so that I can advertise my vehicle for sale on the marketplace.

#### Acceptance Criteria

1. WHEN an authenticated User submits a listing creation request, THE Listing_Service SHALL require the following mandatory fields: Registration_Number, asking price (between £0.01 and £999,999,999.99 GBP), seller contact phone number (10–11 digits, optionally prefixed with +44), and vehicle condition (one of: "excellent", "good", "fair", "poor").
2. WHEN a listing creation request includes a Registration_Number, THE Listing_Service SHALL call the DVLA_Service to retrieve verified vehicle data and SHALL populate the make, model, year of manufacture, fuel type, engine size, colour, and MOT expiry date fields from the response.
3. IF THE DVLA_Service returns an error or is unavailable, THEN THE Listing_Service SHALL allow the User to manually enter make (max 50 characters), model (max 50 characters), and year of manufacture (4-digit year between 1900 and the current year inclusive), and SHALL record that the vehicle data was not DVLA-verified.
4. WHEN an authenticated General_User who already has one Active_Listing submits a listing creation request, THE Listing_Service SHALL reject the request and return an error message informing the User that the General account type is limited to one active listing at a time.
5. WHEN a listing creation request is successfully processed, with all mandatory fields validated, THE Listing_Service SHALL create the Listing with a status of "active" and return the new Listing identifier to the client.
6. THE Listing_Service SHALL accept an optional free-text description field of up to 2,000 characters per Listing.
7. WHEN a listing creation request includes a description exceeding 2,000 characters, THE Listing_Service SHALL reject the request and return an error message specifying the character limit.
8. WHEN a listing creation request is received with an absent or invalid mandatory field (other than those covered in criteria 4 and 7), THE Listing_Service SHALL reject the request and return an error message identifying the specific invalid or missing field.

---

### Requirement 4: DVLA Vehicle Data Lookup

**User Story:** As a seller, I want to enter my vehicle's registration number and have the system fetch the official DVLA details automatically, so that I can create an accurate and trustworthy listing without manual data entry.

#### Acceptance Criteria

1. WHEN a Registration_Number is submitted to the DVLA lookup endpoint, THE Listing_Service SHALL validate that the registration number matches the UK format (2 letters, 2 digits, 3 letters, with optional space; or a legacy format of 1–3 letters followed by 1–4 digits) and, if valid, SHALL forward it to the DVLA_Service and return the retrieved vehicle attributes to the client within 5 seconds.
2. IF the submitted Registration_Number does not match a recognised UK format, THEN THE Listing_Service SHALL reject the request and return an error message stating the expected format without calling the DVLA_Service.
3. WHEN the DVLA_Service returns a successful response, THE Listing_Service SHALL extract and return at minimum: make, model, year of manufacture, fuel type, engine size (cc), colour, tax status, and MOT expiry date.
4. WHEN the DVLA_Service returns a "vehicle not found" response, THE Listing_Service SHALL return an error message instructing the User to enter vehicle details manually.
5. WHEN the DVLA_Service returns a successful response with one or more of the required fields absent, THE Listing_Service SHALL treat the lookup as successful, populate all available fields, omit missing fields from the response, and return the partial data to the client without treating missing fields as an error.
6. IF the DVLA_Service does not respond within 5 seconds, THEN THE Listing_Service SHALL return a timeout error message and SHALL allow the User to proceed with manual entry.
7. WHEN a Listing is created or updated with vehicle data that was successfully retrieved from the DVLA_Service (including partial responses), THE Listing_Service SHALL record a "DVLA Verified" flag on the Listing and return this flag in all Listing responses.

---

### Requirement 5: Photo Uploads for Listings

**User Story:** As a seller, I want to upload multiple photos of my vehicle, so that buyers can see the vehicle's condition and appearance.

#### Acceptance Criteria

1. WHEN an authenticated User who owns a Listing uploads photos, THE Media_Service SHALL reject the upload and return an error message stating the current photo count and the allowed range (1–20) if accepting the new photos would cause the total photo count for that Listing to fall below 1 or exceed 20.
2. THE Media_Service SHALL validate uploaded files by inspecting file content (magic bytes), not file name extension, and SHALL accept only JPEG, PNG, and WebP formats.
3. WHEN an uploaded file exceeds 10 MB in size, THE Media_Service SHALL reject that file and return an error message stating the maximum file size.
4. WHEN an uploaded file fails format validation, THE Media_Service SHALL reject that file and return an error message listing the accepted formats.
5. WHEN a valid image file is received, THE Media_Service SHALL store the original image and generate a compressed JPEG thumbnail of 400×300 pixels for use in search result cards.
6. THE Media_Service SHALL serve all stored images and thumbnails over HTTPS using a content delivery URL.
7. WHEN a Listing owner deletes a photo, THE Media_Service SHALL remove the image and its thumbnail from storage within 60 seconds and the image SHALL no longer be accessible via its content delivery URL after that period.
8. IF a User attempts to set a Listing's status to "active" when fewer than 1 photo is associated with the Listing, THEN THE Listing_Service SHALL reject the activation request and return an error message indicating that at least 1 photo is required.
9. WHEN a batch upload request contains a mix of valid and invalid files, THE Media_Service SHALL accept all valid files, reject only the non-conforming files, and return a response identifying each rejected file and the reason for rejection.

---

### Requirement 6: Vehicle Listing Search and Browse

**User Story:** As a buyer, I want to search and filter vehicle listings, so that I can find vehicles that match my requirements.

#### Acceptance Criteria

1. THE Listing_Service SHALL provide a search endpoint that accepts the following optional parameters: make, model, minimum price (GBP), maximum price (GBP), minimum year, maximum year, fuel type, vehicle condition, location (Scottish postcode area prefix), sort (one of: "price_asc", "price_desc", "date_desc"), and page (positive integer, default 1).
2. WHEN a search request is received, THE Listing_Service SHALL return only Active_Listings in the results.
3. WHEN a search request is received without any filter parameters, THE Listing_Service SHALL return all Active_Listings ordered by creation date descending (equivalent to sort="date_desc"), paginated at 20 results per page, along with the total count of matching results.
4. WHEN a search request is received with filter parameters, THE Listing_Service SHALL return only Active_Listings matching all supplied filter criteria, paginated at 20 results per page, along with the total count of matching results. IF minimum price exceeds maximum price, or minimum year exceeds maximum year, THE Listing_Service SHALL return an empty result set and an error message indicating the conflicting range.
5. WHEN a search response is returned, THE Listing_Service SHALL include for each result: Listing identifier, make, model, year, asking price, primary photo thumbnail URL, seller postcode area, DVLA-verified status, and creation date.
6. WHEN a search request includes a sort parameter, THE Listing_Service SHALL order results by the specified sort value. WHEN no sort parameter is supplied, THE Listing_Service SHALL default to sort="date_desc".
7. IF a search request includes an unrecognised sort value, THEN THE Listing_Service SHALL reject the request and return an error message listing the accepted sort values.

---

### Requirement 7: Listing Detail View

**User Story:** As a buyer, I want to view a full vehicle listing, so that I can assess the vehicle before contacting the seller.

#### Acceptance Criteria

1. WHEN a request is received for a specific Listing by its identifier and the Listing status is "active", THE Listing_Service SHALL return all Listing fields including: Registration_Number, all photo URLs, full description, asking price, vehicle condition, seller display name, seller account type (general or trader), seller contact phone number, seller postcode, DVLA-verified status, MOT expiry date, view count, and creation date.
2. WHEN a request is received for a Listing with status other than "active" from an unauthenticated requestor or from an authenticated User who does not own the Listing, THE Listing_Service SHALL return a 404 response.
3. IF an authenticated User who owns the Listing requests a Listing with any status, THEN THE Listing_Service SHALL return the full Listing payload regardless of status.
4. WHEN a request is received for an active Listing from a session token not previously recorded for that Listing, THE Listing_Service SHALL increment the view counter for that Listing by 1. The Listing owner's own requests SHALL NOT increment the view counter.

---

### Requirement 8: Listing Management

**User Story:** As a seller, I want to edit or remove my listings, so that I can keep my listings accurate and withdraw sold vehicles.

#### Acceptance Criteria

1. WHEN an authenticated User submits an edit request for a Listing they own and the Listing status is "active", THE Listing_Service SHALL validate and apply changes to all provided editable fields — description (max 2,000 characters), asking price (£0.01–£999,999,999.99), condition, contact phone number (10–11 digits) — and return the updated Listing.
2. WHEN an authenticated User submits an edit request for a Listing they do not own, THE Listing_Service SHALL reject the request with a 403 Forbidden response.
3. WHEN an authenticated User submits an edit request for a Listing they own that has a status of "sold" or "deleted", THE Listing_Service SHALL reject the request with an error message indicating the Listing is no longer editable.
4. WHEN an authenticated User submits a photo change as part of an edit request, THE Listing_Service SHALL delegate the photo update to the Media_Service, which SHALL enforce the 1–20 photo count constraint.
5. WHEN an authenticated User who owns a Listing submits a request to mark it as "sold", THE Listing_Service SHALL set the Listing status to "sold", remove it from Active_Listing search results, and retain the record in the seller's listing history, accessible to the seller.
6. WHEN an authenticated User who does not own a Listing submits a request to mark it as "sold", THE Listing_Service SHALL reject the request with a 403 Forbidden response.
7. WHEN an authenticated User who owns a Listing submits a request to delete it, THE Listing_Service SHALL set the Listing status to "deleted" and remove it from all search results and the seller's public profile.
8. WHEN an authenticated User who does not own a Listing submits a request to delete it, THE Listing_Service SHALL reject the request with a 403 Forbidden response.
9. IF a General_User's only Active_Listing is marked as "sold" or "deleted" such that the User holds 0 Active_Listings, THEN THE Listing_Service SHALL immediately permit that General_User to create a new Active_Listing.

---

### Requirement 9: Likes / Saved Listings

**User Story:** As a buyer, I want to save listings I am interested in, so that I can easily return to them later.

#### Acceptance Criteria

1. WHEN an authenticated User sends a like request for a Listing that exists, THE Listing_Service SHALL associate that Listing with the User's saved listings and return a success response.
2. IF an authenticated User sends a like request for a Listing they have already liked, THEN THE Listing_Service SHALL return a success response without creating a duplicate association.
3. WHEN an authenticated User sends an unlike request for a Listing they have previously liked, THE Listing_Service SHALL remove the association between that Listing and the User's saved listings and return a success response.
4. IF an authenticated User sends an unlike request for a Listing they have not liked, THEN THE Listing_Service SHALL return a success response without modifying any data.
5. WHEN an authenticated User requests their saved listings, THE Listing_Service SHALL return all Listings currently associated with that User's likes, in the order they were saved, paginated at 20 results per page.
6. WHEN a Listing that has been liked is deleted or marked as sold, THE Listing_Service SHALL retain the like association and SHALL include a status field in the saved listings response indicating that the Listing is no longer available.
7. IF an authenticated User sends a like request for a Listing identifier that does not exist, THEN THE Listing_Service SHALL return a 404 error response.

---

### Requirement 10: Per-Listing Chat

**User Story:** As a buyer, I want to send messages to the seller of a specific listing, so that I can ask questions and negotiate.

#### Acceptance Criteria

1. WHEN an authenticated User who does not own a Listing sends an initial message (maximum 2,000 characters) to that Listing, THE Chat_Service SHALL create a new Chat_Thread scoped to that Listing and that buyer, and SHALL deliver the message within the thread.
2. WHEN an authenticated User sends a subsequent message (maximum 2,000 characters) to an existing Chat_Thread, THE Chat_Service SHALL append the Message to the thread and deliver it to the other participant.
3. THE Chat_Service SHALL maintain a separate Chat_Thread for each unique (Listing, buyer) pair, such that a Trader with multiple Listings has independent Chat_Threads per Listing and per interested buyer.
4. WHEN a Chat_Thread participant sends a message and the other participant has a registered device, THE Chat_Service SHALL attempt to deliver a push notification to the other participant's registered device within 10 seconds. IF the push notification delivery fails, THE Chat_Service SHALL silently discard the notification failure without surfacing an error to the sender, and the Message SHALL remain persisted in the thread.
5. WHEN an authenticated User requests the list of their Chat_Threads, THE Chat_Service SHALL return all Chat_Threads involving that User, ordered by the timestamp of the most recent Message descending, paginated at 20 threads per page.
6. WHEN an authenticated User requests the messages in a Chat_Thread they participate in, THE Chat_Service SHALL return all Messages in chronological order, paginated at 50 messages per page.
7. IF a User who does not participate in a Chat_Thread requests access to it, THEN THE Chat_Service SHALL return a 403 Forbidden response.
8. WHEN a Listing is deleted by its owner, THE Chat_Service SHALL mark all associated Chat_Threads as "closed".
9. IF an authenticated User attempts to send a message to a Chat_Thread that is "closed", THEN THE Chat_Service SHALL reject the message and return an error response indicating the thread is closed.

---

### Requirement 11: Account Type Management

**User Story:** As a platform operator, I want account types to enforce business rules automatically, so that General Users cannot circumvent listing limits.

#### Acceptance Criteria

1. WHEN a new User completes registration, THE Auth_Service SHALL record the User's account type as "general" or "trader" and persist it to the User record.
2. WHEN an authenticated General_User requests their account details, THE Listing_Service SHALL include the count of their current Active_Listings and the maximum permitted count (1) in the response.
3. WHERE a User account type is "trader", THE Listing_Service SHALL permit the creation of Active_Listings without an upper limit.
4. IF a General_User requests to create an Active_Listing and already holds 1 Active_Listing, THEN THE Listing_Service SHALL reject the request and return an error response indicating the listing limit has been reached, without creating the listing.
5. WHEN an administrator updates a User's account type from "general" to "trader", THE Auth_Service SHALL apply the new account type and trader permissions to the User record within 5 seconds of the update request being confirmed.
6. IF the permission update fails while the account type change succeeds, THEN THE Auth_Service SHALL retain the "trader" account type on the User record, apply "general" permissions until the sync is resolved, and apply trader permissions upon the User's next successful login.

---

### Requirement 12: Scotland Geographic Focus

**User Story:** As a buyer, I want the marketplace to focus on Scotland, so that listings are relevant to my location.

#### Acceptance Criteria

1. WHEN a User creates a Listing, THE Listing_Service SHALL require a seller postcode field. THE Listing_Service SHALL accept the value if its leading characters match one of the following Scottish postcode area prefixes — AB, DD, DG, EH, FK, HS, IV, KA, KW, KY, ML, PA, PH, TD, ZE, or G followed immediately by a digit (to distinguish G from non-Scottish GU/GY). Postcode values that match the area prefix rule SHALL be accepted regardless of whether the full postcode format is valid.
2. IF a User submits a Listing with a postcode whose prefix does not match any recognised Scottish postcode area, THEN THE Listing_Service SHALL reject the submission and return an error message indicating that the location must be within Scotland.
3. WHEN a search request includes a location filter, THE Listing_Service SHALL filter results to Listings whose seller postcode falls within the specified Scottish region, where regions are defined as: Highland & Islands (IV, KW, HS, ZE, PA[20–49], KA[27–28]), Grampian (AB), Tayside & Fife (DD, KY, PH[1–16]), Central & Lothian (EH, FK, KY[11–16]), Strathclyde (G, ML, KA[1–26], PA[1–19]), and Southern Scotland (DG, TD).
4. THE System SHALL display all prices in British Pounds Sterling (GBP, £).

---

### Requirement 13: API Gateway and Kubernetes Deployment

**User Story:** As a platform engineer, I want all client traffic routed through a single API gateway on Kubernetes, so that I can manage security, routing, and scaling centrally.

#### Acceptance Criteria

1. THE API_Gateway SHALL route requests to the appropriate backend service based on the URL path prefix: `/auth/*` to Auth_Service, `/listings/*` to Listing_Service, `/media/*` to Media_Service, and `/chat/*` to Chat_Service.
2. IF a request is received on a protected endpoint without a JWT access token, or with a JWT access token that is expired or has an invalid signature, THEN THE API_Gateway SHALL return a 401 Unauthorized response without forwarding the request to any backend service. Endpoints exempt from this requirement are: POST /auth/register, POST /auth/login, GET /auth/verify-email, and GET /listings (public browse).
3. THE API_Gateway SHALL enforce HTTPS for all inbound connections and SHALL return a 301 redirect to the HTTPS equivalent for any plain HTTP request.
4. WHEN a backend service pod is unavailable, THE API_Gateway SHALL return a 503 Service Unavailable response to the client within 30 seconds.
5. THE System SHALL support horizontal scaling of each backend service independently via Kubernetes Horizontal Pod Autoscaler, scaling up when CPU utilisation exceeds 70% and scaling down when utilisation falls below 30%, with a minimum of 1 replica and a maximum of 10 replicas per service.
6. IF a request is received at a path that does not match any defined route prefix, THEN THE API_Gateway SHALL return a 404 Not Found response.

---

### Requirement 14: Cross-Platform Client Applications

**User Story:** As a user, I want to access the marketplace on my iPhone, Android phone, and desktop browser, so that I can use whichever device is convenient.

#### Acceptance Criteria

1. THE System SHALL provide an iOS application compatible with iOS 16 and later.
2. THE System SHALL provide an Android application compatible with Android 10 (API level 29) and later.
3. THE System SHALL provide a web application accessible from the two most recent major versions of Chrome, Safari, Firefox, and Edge at time of release.
4. WHEN the same User account is used across multiple client platforms and all platforms are online, THE System SHALL reflect the same listings, saved items, and chat threads on all platforms within 5 seconds of a change being made.
5. WHEN a client platform comes back online after being offline, THE System SHALL synchronise that platform's listings, saved items, and chat threads with the server state within 10 seconds of reconnection.
6. WHEN a client platform is operating in an offline or degraded state, THE System SHALL display a visible indicator informing the User that the data shown may be stale.

---

### Requirement 15: Notifications

**User Story:** As a User, I want to receive timely notifications for messages and listing activity, so that I can respond promptly.

#### Acceptance Criteria

1. WHEN a new Message is received in a Chat_Thread, THE Chat_Service SHALL send a push notification to the recipient's registered device containing the sender's display name and a preview of the message (up to 100 characters).
2. WHEN a User's liked Listing has its asking price reduced by 5% or more from the previously notified price, THE Listing_Service SHALL send a push notification to that User containing the Listing title and the new asking price.
3. WHERE a User has disabled push notifications for their account, THE System SHALL suppress push notifications to that User's devices and SHALL NOT surface an error to the notification sender.
4. IF a push notification cannot be delivered because no device token is registered for the recipient, THEN THE System SHALL silently discard the notification without surfacing an error to the sender.

---

### Requirement 16: Data Protection and Privacy

**User Story:** As a User, I want my personal data handled in accordance with UK GDPR, so that my privacy is protected.

#### Acceptance Criteria

1. THE Auth_Service SHALL store all personal data (name, email address, phone numbers) in a data store located within the United Kingdom or European Economic Area.
2. WHEN a User submits a data deletion request, THE System SHALL delete or anonymise all personally identifiable data associated with that User's account within 30 days in all directly controlled data stores (primary databases, caches, object storage). Anonymisation SHALL render data non-re-identifiable from the remaining dataset.
3. WHEN a User begins the registration flow, THE System SHALL present a privacy notice and require the User to perform an affirmative opt-in action (checking an unchecked checkbox) before the registration request can be submitted.
4. THE System SHALL record the timestamp (in UTC) and version of the privacy notice accepted by the User at registration and SHALL store this consent record for the duration of the User's account.
5. THE Auth_Service SHALL log all authentication events (registration, login success, login failure, logout) with a UTC timestamp and SHALL retain these logs for 90 days.
