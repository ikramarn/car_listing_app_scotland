import crypto from 'crypto';
import { pool } from '../db';
import { getRedisClient } from '../redis';
import { ApiError } from '../errors/ApiError';
import {
  validateAskingPrice,
  validateContactPhone,
  validateCondition,
  validateDescription,
} from '../validators/listing.validators';
import { validateScottishPostcode } from '../validators/postcode.validator';
import { validateUKRegistration } from '../validators/registration.validator';
import { handlePriceUpdate } from './price-drop.service';
import type { CreateListingDto } from '@svm/shared';

// ─────────────────────────────────────────────────────────────────────────────
// Shared types
// ─────────────────────────────────────────────────────────────────────────────

export interface ListingRow {
  id: string;
  user_id: string;
  registration_number: string | null;
  make: string | null;
  model: string | null;
  year: number | null;
  fuel_type: string | null;
  engine_size_cc: number | null;
  colour: string | null;
  mot_expiry: string | null;
  tax_status: string | null;
  dvla_verified: boolean;
  condition: string;
  asking_price: string;
  contact_phone: string;
  postcode: string;
  description: string | null;
  status: string;
  view_count: number;
  created_at: string;
  updated_at: string;
  // Joined photo data (may be array or null)
  photos?: PhotoRow[];
}

export interface PhotoRow {
  id: string;
  cdn_url: string;
  thumb_url: string;
  position: number;
}

export interface UpdateListingDto {
  description?: string;
  asking_price?: number;
  condition?: string;
  contact_phone?: string;
}

export interface CreateListingResult {
  listingId: string;
}

/**
 * Creates a new vehicle listing.
 *
 * Steps:
 *  1. If accountType === 'general': count active listings for userId; reject if ≥ 1
 *  2. Validate registration number (optional, but must be valid format if provided)
 *  3. Validate asking_price, contact_phone, condition, postcode, description
 *  4. Insert listing row with status = 'active'
 *  5. Return { listingId }
 *
 * Requirements: 3.1, 3.4, 3.5, 3.7, 3.8, 11.3, 11.4
 */
export async function createListing(
  userId: string,
  accountType: string,
  dto: CreateListingDto,
): Promise<CreateListingResult> {
  // ── 1. Enforce General_User active listing cap ─────────────────────────────
  if (accountType === 'general') {
    const countResult = await pool.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM listings WHERE user_id = $1 AND status = 'active'`,
      [userId],
    );
    const activeCount = parseInt(countResult.rows[0]?.count ?? '0', 10);
    if (activeCount >= 1) {
      throw ApiError.listingLimitReached();
    }
  }

  // ── 2. Validate optional registration number ───────────────────────────────
  const regError = validateUKRegistration(dto.registrationNumber);
  if (regError) {
    throw new ApiError(422, 'INVALID_REGISTRATION_NUMBER', regError, 'registration_number');
  }

  // ── 3. Validate mandatory fields ───────────────────────────────────────────
  const priceError = validateAskingPrice(dto.askingPrice);
  if (priceError) throw ApiError.validationError(priceError, 'asking_price');

  const phoneError = validateContactPhone(dto.contactPhone);
  if (phoneError) throw ApiError.validationError(phoneError, 'contact_phone');

  const conditionError = validateCondition(dto.condition);
  if (conditionError) throw ApiError.validationError(conditionError, 'condition');

  const postcodeError = validateScottishPostcode(dto.postcode);
  if (postcodeError) throw ApiError.nonScottishPostcode();

  const descriptionError = validateDescription(dto.description);
  if (descriptionError) throw ApiError.validationError(descriptionError, 'description');

  // ── 4. Insert listing row ──────────────────────────────────────────────────
  const result = await pool.query<{ id: string }>(
    `INSERT INTO listings (
       user_id,
       registration_number,
       make,
       model,
       year,
       fuel_type,
       engine_size_cc,
       colour,
       mot_expiry,
       tax_status,
       dvla_verified,
       condition,
       asking_price,
       contact_phone,
       postcode,
       description,
       status
     ) VALUES (
       $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
       FALSE, $11, $12, $13, $14, $15, 'active'
     )
     RETURNING id`,
    [
      userId,
      dto.registrationNumber ?? null,
      dto.make ?? null,
      dto.model ?? null,
      dto.year ?? null,
      dto.fuelType ?? null,
      dto.engineSizeCc ?? null,
      dto.colour ?? null,
      dto.motExpiry ?? null,
      dto.taxStatus ?? null,
      dto.condition,
      dto.askingPrice,
      dto.contactPhone,
      dto.postcode,
      dto.description ?? null,
    ],
  );

  const listingId = result.rows[0]!.id;

  // ── 5. Return listing ID ───────────────────────────────────────────────────
  return { listingId };
}

// ─────────────────────────────────────────────────────────────────────────────
// getListing
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Retrieves a listing by its id.
 *
 * - Active listings → return to anyone
 * - Non-active + requester is not owner → 404
 * - Owner always gets the full payload regardless of status
 * - Increments view counter per unique session key; skips owner's own views
 *
 * Requirements: 7.1, 7.2, 7.3, 7.4
 */
export async function getListing(
  listingId: string,
  requesterId: string | null,
  sessionKey: string | null,
): Promise<ListingRow> {
  // Fetch listing row
  const listingResult = await pool.query<ListingRow>(
    `SELECT * FROM listings WHERE id = $1`,
    [listingId],
  );

  if (listingResult.rows.length === 0) {
    throw ApiError.listingNotFound();
  }

  const listing = listingResult.rows[0]!;

  // Non-active listing: only owner may view
  if (listing.status !== 'active' && listing.user_id !== requesterId) {
    throw ApiError.listingNotFound();
  }

  // Increment view counter: only for non-owners with a session key
  if (sessionKey && listing.user_id !== requesterId) {
    // ON CONFLICT DO NOTHING implements the "unique session key" dedup
    await pool.query(
      `INSERT INTO listing_views (listing_id, session_key)
       VALUES ($1, $2)
       ON CONFLICT (listing_id, session_key) DO NOTHING`,
      [listingId, sessionKey],
    );

    // Sync the view_count column only if the INSERT actually added a row
    await pool.query(
      `UPDATE listings
       SET view_count = (SELECT COUNT(*) FROM listing_views WHERE listing_id = $1)
       WHERE id = $1`,
      [listingId],
    );

    // Refresh listing to return the updated view_count
    const refreshed = await pool.query<ListingRow>(
      `SELECT * FROM listings WHERE id = $1`,
      [listingId],
    );
    listing.view_count = refreshed.rows[0]!.view_count;
  }

  // Fetch associated photos
  const photosResult = await pool.query<PhotoRow>(
    `SELECT id, cdn_url, thumb_url, position
     FROM photos
     WHERE listing_id = $1 AND deleted_at IS NULL
     ORDER BY position ASC`,
    [listingId],
  );

  return { ...listing, photos: photosResult.rows };
}

// ─────────────────────────────────────────────────────────────────────────────
// updateListing
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Applies a partial update to an existing listing.
 *
 * - Must be owner → else 403
 * - status must be 'active' → else 409 LISTING_NOT_EDITABLE
 * - Validates editable fields: description, asking_price, condition, contact_phone
 *
 * Requirements: 8.1, 8.2, 8.3
 */
export async function updateListing(
  listingId: string,
  requesterId: string,
  dto: UpdateListingDto,
): Promise<ListingRow> {
  const listingResult = await pool.query<ListingRow>(
    `SELECT * FROM listings WHERE id = $1`,
    [listingId],
  );

  if (listingResult.rows.length === 0) {
    throw ApiError.listingNotFound();
  }

  const listing = listingResult.rows[0]!;

  // Ownership check
  if (listing.user_id !== requesterId) {
    throw ApiError.forbidden();
  }

  // Editability check
  if (listing.status === 'sold' || listing.status === 'deleted') {
    throw ApiError.listingNotEditable();
  }

  // Validate provided fields
  if (dto.description !== undefined) {
    const err = validateDescription(dto.description);
    if (err) throw ApiError.validationError(err, 'description');
  }

  if (dto.asking_price !== undefined) {
    const err = validateAskingPrice(dto.asking_price);
    if (err) throw ApiError.validationError(err, 'asking_price');
  }

  if (dto.condition !== undefined) {
    const err = validateCondition(dto.condition);
    if (err) throw ApiError.validationError(err, 'condition');
  }

  if (dto.contact_phone !== undefined) {
    const err = validateContactPhone(dto.contact_phone);
    if (err) throw ApiError.validationError(err, 'contact_phone');
  }

  // Build dynamic SET clause for only provided fields
  const setClauses: string[] = [];
  const values: unknown[] = [];
  let paramIdx = 1;

  if (dto.description !== undefined) {
    setClauses.push(`description = $${paramIdx++}`);
    values.push(dto.description || null);
  }
  if (dto.asking_price !== undefined) {
    setClauses.push(`asking_price = $${paramIdx++}`);
    values.push(dto.asking_price);
  }
  if (dto.condition !== undefined) {
    setClauses.push(`condition = $${paramIdx++}`);
    values.push(dto.condition);
  }
  if (dto.contact_phone !== undefined) {
    setClauses.push(`contact_phone = $${paramIdx++}`);
    values.push(dto.contact_phone);
  }

  if (setClauses.length === 0) {
    // Nothing to update — return current state
    return listing;
  }

  setClauses.push(`updated_at = NOW()`);
  values.push(listingId);

  const updated = await pool.query<ListingRow>(
    `UPDATE listings SET ${setClauses.join(', ')} WHERE id = $${paramIdx} RETURNING *`,
    values,
  );

  // ── Price-drop detection (Requirement 15.2) ────────────────────────────────
  if (dto.asking_price !== undefined) {
    // Fire-and-forget: don't let notification failure block the response
    void handlePriceUpdate(listingId, dto.asking_price).catch(() => {
      // Silent discard — push notification failures are non-fatal
    });
  }

  return updated.rows[0]!;
}

// ─────────────────────────────────────────────────────────────────────────────
// deleteListing
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Soft-deletes a listing by setting its status to 'deleted'.
 *
 * - Must be owner → else 403
 *
 * Requirements: 8.7, 8.8
 */
export async function deleteListing(
  listingId: string,
  requesterId: string,
): Promise<void> {
  const listingResult = await pool.query<{ user_id: string }>(
    `SELECT user_id FROM listings WHERE id = $1`,
    [listingId],
  );

  if (listingResult.rows.length === 0) {
    throw ApiError.listingNotFound();
  }

  if (listingResult.rows[0]!.user_id !== requesterId) {
    throw ApiError.forbidden();
  }

  await pool.query(
    `UPDATE listings SET status = 'deleted', updated_at = NOW() WHERE id = $1`,
    [listingId],
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// markSold
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Sets a listing's status to 'sold'.
 *
 * - Must be owner → else 403
 *
 * Requirements: 8.5, 8.6, 8.9
 */
export async function markSold(
  listingId: string,
  requesterId: string,
): Promise<void> {
  const listingResult = await pool.query<{ user_id: string }>(
    `SELECT user_id FROM listings WHERE id = $1`,
    [listingId],
  );

  if (listingResult.rows.length === 0) {
    throw ApiError.listingNotFound();
  }

  if (listingResult.rows[0]!.user_id !== requesterId) {
    throw ApiError.forbidden();
  }

  await pool.query(
    `UPDATE listings SET status = 'sold', updated_at = NOW() WHERE id = $1`,
    [listingId],
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Search types & helpers
// ─────────────────────────────────────────────────────────────────────────────

export interface SearchParams {
  make?: string;
  model?: string;
  min_price?: number;
  max_price?: number;
  min_year?: number;
  max_year?: number;
  fuel_type?: string;
  condition?: string;
  location?: string; // Scottish postcode prefix
  sort?: 'price_asc' | 'price_desc' | 'date_desc';
  page?: number; // default 1
}

export interface SearchResultItem {
  id: string;
  make?: string;
  model?: string;
  year?: number;
  askingPrice: number;
  primaryPhotoThumbUrl?: string;
  postcodeArea: string;
  dvlaVerified: boolean;
  createdAt: string;
}

export interface SearchResult {
  results: SearchResultItem[];
  total: number;
  page: number;
  pageSize: number;
}

/**
 * Scottish postcode region → prefix list.
 * Used for the location filter.
 *
 * Design doc regions (Requirement 12.3):
 *   Highland & Islands:  IV, KW, HS, ZE, PA (20–49), KA (27–28)
 *   Grampian:            AB
 *   Tayside & Fife:      DD, KY, PH (1–16)
 *   Central & Lothian:   EH, FK, KY (11–16)
 *   Strathclyde:         G, ML, KA (1–26), PA (1–19)
 *   Southern Scotland:   DG, TD
 *
 * For the location filter we map an incoming postcode prefix string to the
 * full set of two-letter area codes for that region, then filter with a
 * LIKE-prefix clause.
 */
const SCOTTISH_REGIONS: Record<string, string[]> = {
  highland: ['IV', 'KW', 'HS', 'ZE', 'PA', 'KA'],
  grampian: ['AB'],
  tayside: ['DD', 'KY', 'PH'],
  central: ['EH', 'FK', 'KY'],
  strathclyde: ['G', 'ML', 'KA', 'PA'],
  southern: ['DG', 'TD'],
};

/**
 * Resolves a location filter string into SQL ILIKE conditions against
 * the `postcode` column.  The incoming value can be:
 *   - A recognised region name (case-insensitive): "highland", "grampian", …
 *   - A Scottish area prefix ("AB", "EH", …)
 */
function buildLocationClauses(
  location: string,
  values: unknown[],
  paramIdx: number,
): { clause: string; newParamIdx: number } {
  const normalised = location.trim().toLowerCase();
  const regionPrefixes = SCOTTISH_REGIONS[normalised];

  if (regionPrefixes && regionPrefixes.length > 0) {
    const parts = regionPrefixes.map((p) => {
      values.push(`${p.toUpperCase()}%`);
      return `postcode ILIKE $${paramIdx++}`;
    });
    return { clause: `(${parts.join(' OR ')})`, newParamIdx: paramIdx };
  }

  // Treat as a raw prefix/area code
  values.push(`${location.trim().toUpperCase()}%`);
  return { clause: `postcode ILIKE $${paramIdx++}`, newParamIdx: paramIdx };
}

// ─────────────────────────────────────────────────────────────────────────────
// searchListings
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Searches active listings with optional filters.
 *
 * Requirements: 6.1–6.7
 */
export async function searchListings(params: SearchParams): Promise<SearchResult> {
  const PAGE_SIZE = 20;

  // ── 1. Validate sort ───────────────────────────────────────────────────────
  const VALID_SORTS = ['price_asc', 'price_desc', 'date_desc'] as const;
  if (params.sort !== undefined && !VALID_SORTS.includes(params.sort as (typeof VALID_SORTS)[number])) {
    throw ApiError.invalidSortValue();
  }

  // ── 2. Reject conflicting ranges ───────────────────────────────────────────
  if (
    params.min_price !== undefined &&
    params.max_price !== undefined &&
    params.min_price > params.max_price
  ) {
    throw ApiError.invalidFilterRange();
  }
  if (
    params.min_year !== undefined &&
    params.max_year !== undefined &&
    params.min_year > params.max_year
  ) {
    throw ApiError.invalidFilterRange();
  }

  // ── 3. Check Redis cache ───────────────────────────────────────────────────
  const cacheKey = `listing_search:${crypto
    .createHash('sha256')
    .update(JSON.stringify(params))
    .digest('hex')}`;

  try {
    const redis = getRedisClient();
    const cached = await redis.get(cacheKey);
    if (cached) {
      return JSON.parse(cached) as SearchResult;
    }
  } catch {
    // Cache miss or Redis unavailable — proceed without cache
  }

  // ── 4. Build dynamic WHERE clause ─────────────────────────────────────────
  const whereParts: string[] = [`status = 'active'`];
  const values: unknown[] = [];
  let paramIdx = 1;

  if (params.make !== undefined) {
    whereParts.push(`make ILIKE $${paramIdx++}`);
    values.push(`%${params.make}%`);
  }
  if (params.model !== undefined) {
    whereParts.push(`model ILIKE $${paramIdx++}`);
    values.push(`%${params.model}%`);
  }
  if (params.min_price !== undefined) {
    whereParts.push(`asking_price >= $${paramIdx++}`);
    values.push(params.min_price);
  }
  if (params.max_price !== undefined) {
    whereParts.push(`asking_price <= $${paramIdx++}`);
    values.push(params.max_price);
  }
  if (params.min_year !== undefined) {
    whereParts.push(`year >= $${paramIdx++}`);
    values.push(params.min_year);
  }
  if (params.max_year !== undefined) {
    whereParts.push(`year <= $${paramIdx++}`);
    values.push(params.max_year);
  }
  if (params.fuel_type !== undefined) {
    whereParts.push(`fuel_type ILIKE $${paramIdx++}`);
    values.push(params.fuel_type);
  }
  if (params.condition !== undefined) {
    whereParts.push(`condition = $${paramIdx++}`);
    values.push(params.condition);
  }
  if (params.location !== undefined) {
    const { clause, newParamIdx } = buildLocationClauses(params.location, values, paramIdx);
    whereParts.push(clause);
    paramIdx = newParamIdx;
  }

  const whereClause = `WHERE ${whereParts.join(' AND ')}`;

  // ── 5. ORDER BY ────────────────────────────────────────────────────────────
  const sort = params.sort ?? 'date_desc';
  const orderBy =
    sort === 'price_asc'
      ? 'ORDER BY asking_price ASC'
      : sort === 'price_desc'
      ? 'ORDER BY asking_price DESC'
      : 'ORDER BY created_at DESC';

  // ── 6. Pagination ──────────────────────────────────────────────────────────
  const page = Math.max(1, params.page ?? 1);
  const offset = (page - 1) * PAGE_SIZE;

  // ── 7. Execute count + data queries ───────────────────────────────────────
  const countResult = await pool.query<{ total: string }>(
    `SELECT COUNT(*) AS total FROM listings ${whereClause}`,
    values,
  );
  const total = parseInt(countResult.rows[0]?.total ?? '0', 10);

  // Fetch the primary (position=0) thumb for each listing via lateral join
  const dataResult = await pool.query<{
    id: string;
    make: string | null;
    model: string | null;
    year: number | null;
    asking_price: string;
    thumb_url: string | null;
    postcode: string;
    dvla_verified: boolean;
    created_at: string;
  }>(
    `SELECT
       l.id,
       l.make,
       l.model,
       l.year,
       l.asking_price,
       p.thumb_url,
       l.postcode,
       l.dvla_verified,
       l.created_at
     FROM listings l
     LEFT JOIN LATERAL (
       SELECT thumb_url
       FROM photos
       WHERE listing_id = l.id AND deleted_at IS NULL
       ORDER BY position ASC
       LIMIT 1
     ) p ON TRUE
     ${whereClause}
     ${orderBy}
     LIMIT ${PAGE_SIZE} OFFSET ${offset}`,
    values,
  );

  const results: SearchResultItem[] = dataResult.rows.map((row) => ({
    id: row.id,
    make: row.make ?? undefined,
    model: row.model ?? undefined,
    year: row.year ?? undefined,
    askingPrice: parseFloat(row.asking_price),
    primaryPhotoThumbUrl: row.thumb_url ?? undefined,
    postcodeArea: row.postcode,
    dvlaVerified: row.dvla_verified,
    createdAt: row.created_at,
  }));

  const searchResult: SearchResult = { results, total, page, pageSize: PAGE_SIZE };

  // ── 8. Store in Redis cache ────────────────────────────────────────────────
  try {
    const redis = getRedisClient();
    await redis.set(cacheKey, JSON.stringify(searchResult), 'EX', 30);
  } catch {
    // Cache write failure is non-fatal
  }

  return searchResult;
}

// ─────────────────────────────────────────────────────────────────────────────
// Likes / saved listings
// ─────────────────────────────────────────────────────────────────────────────

export interface SavedListingItem {
  id: string;
  make?: string;
  model?: string;
  year?: number;
  askingPrice: number;
  primaryPhotoThumbUrl?: string;
  postcodeArea: string;
  dvlaVerified: boolean;
  status: string;
  createdAt: string;
  savedAt: string;
}

export interface SavedListingsResult {
  results: SavedListingItem[];
  total: number;
  page: number;
  pageSize: number;
}

/**
 * Likes a listing for the given user (idempotent).
 *
 * Requirements: 9.1, 9.2, 9.7
 */
export async function likeListing(userId: string, listingId: string): Promise<void> {
  // Check listing exists
  const check = await pool.query<{ id: string }>(
    `SELECT id FROM listings WHERE id = $1`,
    [listingId],
  );
  if (check.rows.length === 0) {
    throw ApiError.listingNotFound();
  }

  // Upsert — ON CONFLICT DO NOTHING gives idempotency
  await pool.query(
    `INSERT INTO likes (user_id, listing_id)
     VALUES ($1, $2)
     ON CONFLICT (user_id, listing_id) DO NOTHING`,
    [userId, listingId],
  );
}

/**
 * Unlikes a listing for the given user (idempotent).
 *
 * Requirements: 9.3, 9.4
 */
export async function unlikeListing(userId: string, listingId: string): Promise<void> {
  // Idempotent — no error if row doesn't exist
  await pool.query(
    `DELETE FROM likes WHERE user_id = $1 AND listing_id = $2`,
    [userId, listingId],
  );
}

/**
 * Returns a user's saved listings, ordered by save date (newest first).
 *
 * Requirements: 9.5, 9.6
 */
export async function getSavedListings(
  userId: string,
  page: number,
): Promise<SavedListingsResult> {
  const PAGE_SIZE = 20;
  const safePage = Math.max(1, page);
  const offset = (safePage - 1) * PAGE_SIZE;

  const countResult = await pool.query<{ total: string }>(
    `SELECT COUNT(*) AS total
     FROM likes lk
     JOIN listings l ON l.id = lk.listing_id
     WHERE lk.user_id = $1`,
    [userId],
  );
  const total = parseInt(countResult.rows[0]?.total ?? '0', 10);

  const dataResult = await pool.query<{
    id: string;
    make: string | null;
    model: string | null;
    year: number | null;
    asking_price: string;
    thumb_url: string | null;
    postcode: string;
    dvla_verified: boolean;
    status: string;
    created_at: string;
    saved_at: string;
  }>(
    `SELECT
       l.id,
       l.make,
       l.model,
       l.year,
       l.asking_price,
       p.thumb_url,
       l.postcode,
       l.dvla_verified,
       l.status,
       l.created_at,
       lk.created_at AS saved_at
     FROM likes lk
     JOIN listings l ON l.id = lk.listing_id
     LEFT JOIN LATERAL (
       SELECT thumb_url
       FROM photos
       WHERE listing_id = l.id AND deleted_at IS NULL
       ORDER BY position ASC
       LIMIT 1
     ) p ON TRUE
     WHERE lk.user_id = $1
     ORDER BY lk.created_at DESC
     LIMIT ${PAGE_SIZE} OFFSET ${offset}`,
    [userId],
  );

  const results: SavedListingItem[] = dataResult.rows.map((row) => ({
    id: row.id,
    make: row.make ?? undefined,
    model: row.model ?? undefined,
    year: row.year ?? undefined,
    askingPrice: parseFloat(row.asking_price),
    primaryPhotoThumbUrl: row.thumb_url ?? undefined,
    postcodeArea: row.postcode,
    dvlaVerified: row.dvla_verified,
    status: row.status,
    createdAt: row.created_at,
    savedAt: row.saved_at,
  }));

  return { results, total, page: safePage, pageSize: PAGE_SIZE };
}
