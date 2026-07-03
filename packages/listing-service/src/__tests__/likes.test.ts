/**
 * Unit tests for like/unlike endpoints and GET /listings/saved
 *
 * Strategy:
 *  - Mock the pg pool so no real database connection is needed
 *  - Exercise controllers via the Express app using supertest
 *  - Cover: like, double-like (idempotent), unlike, unlike non-liked (idempotent),
 *    like non-existent listing → 404, get saved listings paginated
 *
 * Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7
 */

import request from 'supertest';
import { app } from '../app';

// ── Mock pg pool ──────────────────────────────────────────────────────────────
const mockQuery = jest.fn();
jest.mock('../db', () => ({
  pool: {
    query: (...args: unknown[]) => mockQuery(...args),
  },
}));

// ── Mock Redis (not used by likes, but redis module is imported by the service) ──
jest.mock('../redis', () => ({
  getRedisClient: () => ({
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue('OK'),
  }),
}));

// ── Constants ─────────────────────────────────────────────────────────────────

const USER_HEADERS = { 'X-User-ID': 'user-uuid-abc' };
const LISTING_ID = 'listing-uuid-123';

// ── Mock helpers ──────────────────────────────────────────────────────────────

/** Like: listing exists → INSERT succeeds */
function setupLikeSuccess() {
  mockQuery
    .mockResolvedValueOnce({ rows: [{ id: LISTING_ID }] }) // SELECT (existence check)
    .mockResolvedValueOnce({ rowCount: 1, rows: [] }); // INSERT ON CONFLICT DO NOTHING
}

/** Like: listing exists, already liked → INSERT returns 0 rows (DO NOTHING) */
function setupLikeIdempotent() {
  mockQuery
    .mockResolvedValueOnce({ rows: [{ id: LISTING_ID }] }) // SELECT (existence check)
    .mockResolvedValueOnce({ rowCount: 0, rows: [] }); // INSERT — conflict, DO NOTHING
}

/** Like: listing does NOT exist */
function setupLikeNotFound() {
  mockQuery.mockResolvedValueOnce({ rows: [] }); // SELECT returns nothing
}

/** Unlike: DELETE */
function setupUnlike() {
  mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [] }); // DELETE (1 row)
}

/** Unlike when not liked: DELETE returns 0 rows */
function setupUnlikeNotLiked() {
  mockQuery.mockResolvedValueOnce({ rowCount: 0, rows: [] }); // DELETE (0 rows)
}

const savedRow = {
  id: LISTING_ID,
  make: 'Toyota',
  model: 'Yaris',
  year: 2019,
  asking_price: '7500.00',
  thumb_url: 'https://cdn.example.com/yaris-thumb.jpg',
  postcode: 'G1 1AA',
  dvla_verified: false,
  status: 'active',
  created_at: '2024-01-10T12:00:00.000Z',
  saved_at: '2024-02-01T08:00:00.000Z',
};

/** GET /listings/saved: returns one page of saved listings */
function setupGetSavedListings(rows = [savedRow], count = rows.length) {
  mockQuery
    .mockResolvedValueOnce({ rows: [{ total: String(count) }] }) // COUNT
    .mockResolvedValueOnce({ rows }); // data
}

// ── Setup ─────────────────────────────────────────────────────────────────────

beforeEach(() => {
  jest.clearAllMocks();
});

// =============================================================================
// POST /listings/:id/like
// =============================================================================

describe('POST /listings/:id/like', () => {
  it('returns 200 when liking a listing that exists', async () => {
    setupLikeSuccess();

    const res = await request(app)
      .post(`/listings/${LISTING_ID}/like`)
      .set(USER_HEADERS);

    expect(res.status).toBe(200);
  });

  it('returns 200 when liking a listing already liked (idempotent)', async () => {
    setupLikeIdempotent();

    const res = await request(app)
      .post(`/listings/${LISTING_ID}/like`)
      .set(USER_HEADERS);

    expect(res.status).toBe(200);
  });

  it('returns 404 LISTING_NOT_FOUND when listing does not exist', async () => {
    setupLikeNotFound();

    const res = await request(app)
      .post(`/listings/${LISTING_ID}/like`)
      .set(USER_HEADERS);

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('LISTING_NOT_FOUND');
  });

  it('returns 401 when X-User-ID header is absent', async () => {
    const res = await request(app)
      .post(`/listings/${LISTING_ID}/like`);

    expect(res.status).toBe(401);
  });
});

// =============================================================================
// DELETE /listings/:id/like
// =============================================================================

describe('DELETE /listings/:id/like', () => {
  it('returns 200 when unliking a previously liked listing', async () => {
    setupUnlike();

    const res = await request(app)
      .delete(`/listings/${LISTING_ID}/like`)
      .set(USER_HEADERS);

    expect(res.status).toBe(200);
  });

  it('returns 200 when unliking a listing that was never liked (idempotent)', async () => {
    setupUnlikeNotLiked();

    const res = await request(app)
      .delete(`/listings/${LISTING_ID}/like`)
      .set(USER_HEADERS);

    expect(res.status).toBe(200);
  });

  it('returns 401 when X-User-ID header is absent', async () => {
    const res = await request(app)
      .delete(`/listings/${LISTING_ID}/like`);

    expect(res.status).toBe(401);
  });
});

// =============================================================================
// GET /listings/saved
// =============================================================================

describe('GET /listings/saved', () => {
  it('returns 200 with paginated saved listings', async () => {
    setupGetSavedListings([savedRow], 1);

    const res = await request(app)
      .get('/listings/saved')
      .set(USER_HEADERS);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 1, page: 1, pageSize: 20 });
    expect(Array.isArray(res.body.results)).toBe(true);
    expect(res.body.results).toHaveLength(1);
  });

  it('maps DB row to camelCase SavedListingItem', async () => {
    setupGetSavedListings([savedRow], 1);

    const res = await request(app)
      .get('/listings/saved')
      .set(USER_HEADERS);

    const item = res.body.results[0];
    expect(item).toMatchObject({
      id: LISTING_ID,
      make: 'Toyota',
      model: 'Yaris',
      year: 2019,
      askingPrice: 7500,
      primaryPhotoThumbUrl: 'https://cdn.example.com/yaris-thumb.jpg',
      postcodeArea: 'G1 1AA',
      dvlaVerified: false,
      status: 'active',
      createdAt: '2024-01-10T12:00:00.000Z',
      savedAt: '2024-02-01T08:00:00.000Z',
    });
  });

  it('includes status field for sold listings', async () => {
    const soldRow = { ...savedRow, status: 'sold' };
    setupGetSavedListings([soldRow], 1);

    const res = await request(app)
      .get('/listings/saved')
      .set(USER_HEADERS);

    expect(res.body.results[0].status).toBe('sold');
  });

  it('includes status field for deleted listings', async () => {
    const deletedRow = { ...savedRow, status: 'deleted' };
    setupGetSavedListings([deletedRow], 1);

    const res = await request(app)
      .get('/listings/saved')
      .set(USER_HEADERS);

    expect(res.body.results[0].status).toBe('deleted');
  });

  it('returns 200 with empty results when user has no saved listings', async () => {
    setupGetSavedListings([], 0);

    const res = await request(app)
      .get('/listings/saved')
      .set(USER_HEADERS);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 0, results: [] });
  });

  it('returns 401 when X-User-ID header is absent', async () => {
    const res = await request(app).get('/listings/saved');

    expect(res.status).toBe(401);
  });

  it('respects page query parameter', async () => {
    setupGetSavedListings([], 50);

    const res = await request(app)
      .get('/listings/saved?page=3')
      .set(USER_HEADERS);

    expect(res.status).toBe(200);
    expect(res.body.page).toBe(3);
  });
});
