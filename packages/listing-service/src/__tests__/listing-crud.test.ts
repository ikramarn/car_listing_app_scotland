/**
 * Unit tests for GET /listings/:id, PATCH /listings/:id,
 * DELETE /listings/:id, and POST /listings/:id/sold
 *
 * Strategy:
 *  - Mock the pg pool (db.ts) so no real database connection is needed
 *  - Exercise controllers via the Express app using supertest
 *
 * Requirements: 7.1, 7.2, 7.3, 7.4, 8.1, 8.2, 8.3, 8.5, 8.6, 8.7, 8.8, 8.9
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

// ── Test helpers ──────────────────────────────────────────────────────────────

const OWNER_ID = 'owner-user-id';
const OTHER_ID = 'other-user-id';
const LISTING_ID = 'listing-uuid-001';

function makeListing(overrides: Record<string, unknown> = {}) {
  return {
    id: LISTING_ID,
    user_id: OWNER_ID,
    registration_number: 'AB12 CDE',
    make: 'Ford',
    model: 'Focus',
    year: 2020,
    fuel_type: 'Petrol',
    engine_size_cc: 1600,
    colour: 'Blue',
    mot_expiry: '2025-01-01',
    tax_status: 'Taxed',
    dvla_verified: true,
    condition: 'good',
    asking_price: '5000.00',
    contact_phone: '07123456789',
    postcode: 'EH1 1AA',
    description: 'Nice car',
    status: 'active',
    view_count: 0,
    created_at: '2024-01-01T00:00:00.000Z',
    updated_at: '2024-01-01T00:00:00.000Z',
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
});

// =============================================================================
// GET /listings/:id
// =============================================================================

describe('GET /listings/:id', () => {
  it('returns 200 with full payload for an active listing (unauthenticated)', async () => {
    const listing = makeListing();
    mockQuery
      .mockResolvedValueOnce({ rows: [listing] })       // SELECT listing
      .mockResolvedValueOnce({ rows: [] })               // INSERT listing_views (new session)
      .mockResolvedValueOnce({ rows: [] })               // UPDATE view_count
      .mockResolvedValueOnce({ rows: [{ view_count: 1 }] }) // SELECT updated listing
      .mockResolvedValueOnce({ rows: [] });              // SELECT photos

    const res = await request(app)
      .get(`/listings/${LISTING_ID}`)
      .set('X-Session-Key', 'session-abc');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: LISTING_ID, status: 'active' });
  });

  it('returns 200 for non-active listing when requester is owner', async () => {
    const listing = makeListing({ status: 'sold' });
    mockQuery
      .mockResolvedValueOnce({ rows: [listing] })   // SELECT listing
      .mockResolvedValueOnce({ rows: [] });          // SELECT photos

    const res = await request(app)
      .get(`/listings/${LISTING_ID}`)
      .set('X-User-ID', OWNER_ID);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'sold' });
  });

  it('returns 404 for non-active listing when requester is NOT owner', async () => {
    const listing = makeListing({ status: 'sold' });
    mockQuery.mockResolvedValueOnce({ rows: [listing] });

    const res = await request(app)
      .get(`/listings/${LISTING_ID}`)
      .set('X-User-ID', OTHER_ID);

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('LISTING_NOT_FOUND');
  });

  it('returns 404 for non-active listing when unauthenticated', async () => {
    const listing = makeListing({ status: 'deleted' });
    mockQuery.mockResolvedValueOnce({ rows: [listing] });

    const res = await request(app).get(`/listings/${LISTING_ID}`);

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('LISTING_NOT_FOUND');
  });

  it('returns 404 when listing does not exist', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    const res = await request(app).get('/listings/nonexistent-id');

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('LISTING_NOT_FOUND');
  });

  it('does NOT increment view counter for the owner', async () => {
    const listing = makeListing();
    mockQuery
      .mockResolvedValueOnce({ rows: [listing] })  // SELECT listing
      .mockResolvedValueOnce({ rows: [] });          // SELECT photos

    await request(app)
      .get(`/listings/${LISTING_ID}`)
      .set('X-User-ID', OWNER_ID)
      .set('X-Session-Key', 'some-session');

    // Only 2 queries should have run — no INSERT into listing_views
    expect(mockQuery).toHaveBeenCalledTimes(2);
  });

  it('increments view counter for a non-owner with a session key', async () => {
    const listing = makeListing();
    mockQuery
      .mockResolvedValueOnce({ rows: [listing] })       // SELECT listing
      .mockResolvedValueOnce({ rows: [] })               // INSERT listing_views
      .mockResolvedValueOnce({ rows: [] })               // UPDATE view_count
      .mockResolvedValueOnce({ rows: [{ view_count: 1 }] }) // SELECT refreshed
      .mockResolvedValueOnce({ rows: [] });              // SELECT photos

    await request(app)
      .get(`/listings/${LISTING_ID}`)
      .set('X-User-ID', OTHER_ID)
      .set('X-Session-Key', 'visitor-session');

    expect(mockQuery).toHaveBeenCalledTimes(5);
  });

  it('returns photos array in response', async () => {
    const listing = makeListing();
    const photo = { id: 'photo-1', cdn_url: 'https://cdn/photo.jpg', thumb_url: 'https://cdn/thumb.jpg', position: 0 };
    mockQuery
      .mockResolvedValueOnce({ rows: [listing] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ view_count: 0 }] })
      .mockResolvedValueOnce({ rows: [photo] });

    const res = await request(app)
      .get(`/listings/${LISTING_ID}`)
      .set('X-Session-Key', 'sess-123');

    expect(res.status).toBe(200);
    expect(res.body.photos).toHaveLength(1);
    expect(res.body.photos[0]).toMatchObject({ cdn_url: 'https://cdn/photo.jpg' });
  });
});

// =============================================================================
// PATCH /listings/:id
// =============================================================================

describe('PATCH /listings/:id', () => {
  it('returns 200 with updated listing for owner patching an active listing', async () => {
    const listing = makeListing();
    const updated = makeListing({ asking_price: '6000.00' });
    mockQuery
      .mockResolvedValueOnce({ rows: [listing] })    // SELECT listing
      .mockResolvedValueOnce({ rows: [updated] });   // UPDATE RETURNING

    const res = await request(app)
      .patch(`/listings/${LISTING_ID}`)
      .set('X-User-ID', OWNER_ID)
      .send({ asking_price: 6000 });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ asking_price: '6000.00' });
  });

  it('returns 403 FORBIDDEN when non-owner tries to edit', async () => {
    const listing = makeListing();
    mockQuery.mockResolvedValueOnce({ rows: [listing] });

    const res = await request(app)
      .patch(`/listings/${LISTING_ID}`)
      .set('X-User-ID', OTHER_ID)
      .send({ asking_price: 3000 });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('FORBIDDEN');
  });

  it('returns 409 LISTING_NOT_EDITABLE for sold listing', async () => {
    const listing = makeListing({ status: 'sold' });
    mockQuery.mockResolvedValueOnce({ rows: [listing] });

    const res = await request(app)
      .patch(`/listings/${LISTING_ID}`)
      .set('X-User-ID', OWNER_ID)
      .send({ asking_price: 3000 });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('LISTING_NOT_EDITABLE');
  });

  it('returns 409 LISTING_NOT_EDITABLE for deleted listing', async () => {
    const listing = makeListing({ status: 'deleted' });
    mockQuery.mockResolvedValueOnce({ rows: [listing] });

    const res = await request(app)
      .patch(`/listings/${LISTING_ID}`)
      .set('X-User-ID', OWNER_ID)
      .send({ description: 'New desc' });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('LISTING_NOT_EDITABLE');
  });

  it('returns 422 for description exceeding 2000 characters', async () => {
    const listing = makeListing();
    mockQuery.mockResolvedValueOnce({ rows: [listing] });

    const res = await request(app)
      .patch(`/listings/${LISTING_ID}`)
      .set('X-User-ID', OWNER_ID)
      .send({ description: 'x'.repeat(2001) });

    expect(res.status).toBe(422);
    expect(res.body.field).toBe('description');
  });

  it('returns 422 for asking_price below 0.01', async () => {
    const listing = makeListing();
    mockQuery.mockResolvedValueOnce({ rows: [listing] });

    const res = await request(app)
      .patch(`/listings/${LISTING_ID}`)
      .set('X-User-ID', OWNER_ID)
      .send({ asking_price: 0 });

    expect(res.status).toBe(422);
    expect(res.body.field).toBe('asking_price');
  });

  it('returns 422 for invalid condition', async () => {
    const listing = makeListing();
    mockQuery.mockResolvedValueOnce({ rows: [listing] });

    const res = await request(app)
      .patch(`/listings/${LISTING_ID}`)
      .set('X-User-ID', OWNER_ID)
      .send({ condition: 'mint' });

    expect(res.status).toBe(422);
    expect(res.body.field).toBe('condition');
  });

  it('returns 422 for invalid contact_phone', async () => {
    const listing = makeListing();
    mockQuery.mockResolvedValueOnce({ rows: [listing] });

    const res = await request(app)
      .patch(`/listings/${LISTING_ID}`)
      .set('X-User-ID', OWNER_ID)
      .send({ contact_phone: '123' });

    expect(res.status).toBe(422);
    expect(res.body.field).toBe('contact_phone');
  });

  it('returns 404 for non-existent listing', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .patch('/listings/nonexistent-id')
      .set('X-User-ID', OWNER_ID)
      .send({ asking_price: 1000 });

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('LISTING_NOT_FOUND');
  });

  it('returns 401 when X-User-ID header is missing', async () => {
    const res = await request(app)
      .patch(`/listings/${LISTING_ID}`)
      .send({ asking_price: 1000 });

    expect(res.status).toBe(401);
  });
});

// =============================================================================
// DELETE /listings/:id
// =============================================================================

describe('DELETE /listings/:id', () => {
  it('returns 200 { message: "Listing deleted" } for owner', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ user_id: OWNER_ID }] })  // SELECT user_id
      .mockResolvedValueOnce({ rows: [] });                        // UPDATE

    const res = await request(app)
      .delete(`/listings/${LISTING_ID}`)
      .set('X-User-ID', OWNER_ID);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: 'Listing deleted' });
  });

  it('returns 403 FORBIDDEN for non-owner', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ user_id: OWNER_ID }] });

    const res = await request(app)
      .delete(`/listings/${LISTING_ID}`)
      .set('X-User-ID', OTHER_ID);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('FORBIDDEN');
  });

  it('returns 404 for non-existent listing', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .delete('/listings/nonexistent-id')
      .set('X-User-ID', OWNER_ID);

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('LISTING_NOT_FOUND');
  });

  it('returns 401 when X-User-ID is missing', async () => {
    const res = await request(app).delete(`/listings/${LISTING_ID}`);
    expect(res.status).toBe(401);
  });
});

// =============================================================================
// POST /listings/:id/sold
// =============================================================================

describe('POST /listings/:id/sold', () => {
  it('returns 200 { message: "Listing marked as sold" } for owner', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ user_id: OWNER_ID }] })  // SELECT user_id
      .mockResolvedValueOnce({ rows: [] });                        // UPDATE

    const res = await request(app)
      .post(`/listings/${LISTING_ID}/sold`)
      .set('X-User-ID', OWNER_ID);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: 'Listing marked as sold' });
  });

  it('returns 403 FORBIDDEN for non-owner', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ user_id: OWNER_ID }] });

    const res = await request(app)
      .post(`/listings/${LISTING_ID}/sold`)
      .set('X-User-ID', OTHER_ID);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('FORBIDDEN');
  });

  it('returns 404 for non-existent listing', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .post('/listings/nonexistent-id/sold')
      .set('X-User-ID', OWNER_ID);

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('LISTING_NOT_FOUND');
  });

  it('returns 401 when X-User-ID is missing', async () => {
    const res = await request(app).post(`/listings/${LISTING_ID}/sold`);
    expect(res.status).toBe(401);
  });
});
