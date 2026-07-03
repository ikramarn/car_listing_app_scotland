/**
 * Unit tests for GET /listings (search endpoint)
 *
 * Strategy:
 *  - Mock the pg pool and ioredis client so no real connections are needed
 *  - Exercise searchListingsController via the Express app using supertest
 *  - Cover: no filters, sort variants, invalid sort, conflicting price/year ranges,
 *    active-only enforcement via mocked DB rows
 *
 * Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7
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

// ── Mock Redis ────────────────────────────────────────────────────────────────
const mockRedisGet = jest.fn().mockResolvedValue(null);
const mockRedisSet = jest.fn().mockResolvedValue('OK');
jest.mock('../redis', () => ({
  getRedisClient: () => ({
    get: (...args: unknown[]) => mockRedisGet(...args),
    set: (...args: unknown[]) => mockRedisSet(...args),
  }),
}));

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Active listing row returned from the mock DB */
const activeRow = {
  id: 'listing-1',
  make: 'Ford',
  model: 'Focus',
  year: 2020,
  asking_price: '5000.00',
  thumb_url: 'https://cdn.example.com/thumb1.jpg',
  postcode: 'EH1 1AA',
  dvla_verified: true,
  created_at: '2024-01-01T00:00:00.000Z',
};

/**
 * Set up the mock so that the first query (COUNT) returns `count` rows
 * and the second query (SELECT) returns the given data rows.
 */
function setupSearchMock(rows: unknown[] = [activeRow], count = rows.length) {
  mockQuery
    .mockResolvedValueOnce({ rows: [{ total: String(count) }] }) // COUNT query
    .mockResolvedValueOnce({ rows }); // data query
}

beforeEach(() => {
  jest.clearAllMocks();
  mockRedisGet.mockResolvedValue(null);
  mockRedisSet.mockResolvedValue('OK');
});

// =============================================================================
// No filters → 200 with paginated results
// =============================================================================

describe('GET /listings — no filters', () => {
  it('returns 200 with paginated result structure', async () => {
    setupSearchMock([activeRow], 1);

    const res = await request(app).get('/listings');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      total: 1,
      page: 1,
      pageSize: 20,
    });
    expect(Array.isArray(res.body.results)).toBe(true);
    expect(res.body.results).toHaveLength(1);
  });

  it('maps DB row fields to camelCase SearchResultItem', async () => {
    setupSearchMock([activeRow], 1);

    const res = await request(app).get('/listings');

    expect(res.status).toBe(200);
    const item = res.body.results[0];
    expect(item).toMatchObject({
      id: 'listing-1',
      make: 'Ford',
      model: 'Focus',
      year: 2020,
      askingPrice: 5000,
      primaryPhotoThumbUrl: 'https://cdn.example.com/thumb1.jpg',
      postcodeArea: 'EH1 1AA',
      dvlaVerified: true,
      createdAt: '2024-01-01T00:00:00.000Z',
    });
  });

  it('returns empty results when DB returns no rows', async () => {
    setupSearchMock([], 0);

    const res = await request(app).get('/listings');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 0, results: [] });
  });
});

// =============================================================================
// Sort parameter
// =============================================================================

describe('GET /listings — sort parameter', () => {
  it('returns 200 for sort=price_asc', async () => {
    setupSearchMock([activeRow], 1);

    const res = await request(app).get('/listings?sort=price_asc');

    expect(res.status).toBe(200);
  });

  it('returns 200 for sort=price_desc', async () => {
    setupSearchMock([activeRow], 1);

    const res = await request(app).get('/listings?sort=price_desc');

    expect(res.status).toBe(200);
  });

  it('returns 200 for sort=date_desc', async () => {
    setupSearchMock([activeRow], 1);

    const res = await request(app).get('/listings?sort=date_desc');

    expect(res.status).toBe(200);
  });

  it('returns 422 INVALID_SORT_VALUE for an unrecognised sort value', async () => {
    const res = await request(app).get('/listings?sort=newest');

    expect(res.status).toBe(422);
    expect(res.body.error).toBe('INVALID_SORT_VALUE');
  });

  it('returns 422 INVALID_SORT_VALUE for sort=PRICE_ASC (wrong case)', async () => {
    const res = await request(app).get('/listings?sort=PRICE_ASC');

    expect(res.status).toBe(422);
    expect(res.body.error).toBe('INVALID_SORT_VALUE');
  });
});

// =============================================================================
// Filter range validation
// =============================================================================

describe('GET /listings — filter range validation', () => {
  it('returns 422 INVALID_FILTER_RANGE when min_price > max_price', async () => {
    const res = await request(app).get('/listings?min_price=10000&max_price=5000');

    expect(res.status).toBe(422);
    expect(res.body.error).toBe('INVALID_FILTER_RANGE');
  });

  it('returns 422 INVALID_FILTER_RANGE when min_year > max_year', async () => {
    const res = await request(app).get('/listings?min_year=2022&max_year=2018');

    expect(res.status).toBe(422);
    expect(res.body.error).toBe('INVALID_FILTER_RANGE');
  });

  it('returns 200 when min_price === max_price (exact price match is valid)', async () => {
    setupSearchMock([activeRow], 1);

    const res = await request(app).get('/listings?min_price=5000&max_price=5000');

    expect(res.status).toBe(200);
  });

  it('returns 200 when min_year === max_year (exact year match is valid)', async () => {
    setupSearchMock([activeRow], 1);

    const res = await request(app).get('/listings?min_year=2020&max_year=2020');

    expect(res.status).toBe(200);
  });
});

// =============================================================================
// Active-only enforcement
// =============================================================================

describe('GET /listings — active-only results', () => {
  it('returns only active rows as-returned by the DB mock (SQL enforces status filter)', async () => {
    // The service always adds `status = 'active'` to the WHERE clause.
    // We verify the DB was queried with that constraint by checking the
    // SQL string passed to pool.query.
    setupSearchMock([activeRow], 1);

    await request(app).get('/listings');

    // First mockQuery call is the COUNT query
    const [[countSql]] = mockQuery.mock.calls as [[string, unknown[]]];
    expect(countSql).toContain("status = 'active'");
  });

  it('SQL for the data query also includes status = active', async () => {
    setupSearchMock([activeRow], 1);

    await request(app).get('/listings');

    // Second mockQuery call is the data SELECT
    const [[, ], [dataSql]] = mockQuery.mock.calls as [[string, unknown[]], [string, unknown[]]];
    expect(dataSql).toContain("status = 'active'");
  });
});

// =============================================================================
// Caching behaviour
// =============================================================================

describe('GET /listings — Redis cache', () => {
  it('skips DB queries when a cached result exists', async () => {
    const cachedResult = {
      results: [{ id: 'cached-1', askingPrice: 1000, postcodeArea: 'AB1 1AA', dvlaVerified: false, createdAt: '2024-01-01T00:00:00.000Z' }],
      total: 1,
      page: 1,
      pageSize: 20,
    };
    mockRedisGet.mockResolvedValueOnce(JSON.stringify(cachedResult));

    const res = await request(app).get('/listings');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 1 });
    // DB should not have been called
    expect(mockQuery).not.toHaveBeenCalled();
  });
});
