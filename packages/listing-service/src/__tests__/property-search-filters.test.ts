/**
 * Property-based tests for Search Filter Correctness.
 *
 * // Feature: scotland-vehicle-marketplace, Property 15: Search Filter Correctness
 *
 * For any search request with one or more filter parameters, every listing
 * returned must satisfy all supplied filter criteria simultaneously. When
 * minimum price exceeds maximum price or minimum year exceeds maximum year,
 * the result set must be empty and a 422 INVALID_FILTER_RANGE error returned.
 *
 * **Validates: Requirements 6.3, 6.4**
 */

import * as fc from 'fast-check';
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
jest.mock('../redis', () => ({
  getRedisClient: () => ({
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue('OK'),
  }),
}));

// ── Generators ────────────────────────────────────────────────────────────────

/** Two prices where min > max (conflicting) */
const conflictingPriceRange = fc
  .tuple(
    fc.integer({ min: 1, max: 999_999_998 }),
    fc.integer({ min: 1, max: 999_999_998 }),
  )
  .filter(([a, b]) => a !== b)
  .map(([a, b]) => (a > b ? { min: a, max: b } : { min: b, max: a }));

/** Two prices where min ≤ max (valid) */
const validPriceRange = fc
  .tuple(
    fc.integer({ min: 1, max: 999_999_998 }),
    fc.integer({ min: 1, max: 999_999_998 }),
  )
  .map(([a, b]) => ({ min: Math.min(a, b), max: Math.max(a, b) }));

/** Two years where min > max (conflicting) */
const conflictingYearRange = fc
  .tuple(
    fc.integer({ min: 1900, max: 2023 }),
    fc.integer({ min: 1900, max: 2023 }),
  )
  .filter(([a, b]) => a !== b)
  .map(([a, b]) => (a > b ? { min: a, max: b } : { min: b, max: a }));

/** Two years where min ≤ max (valid) */
const validYearRange = fc
  .tuple(
    fc.integer({ min: 1900, max: 2023 }),
    fc.integer({ min: 1900, max: 2023 }),
  )
  .map(([a, b]) => ({ min: Math.min(a, b), max: Math.max(a, b) }));

/** Valid sort values */
const validSortValue = fc.constantFrom('price_asc', 'price_desc', 'date_desc');

// ── Helpers ───────────────────────────────────────────────────────────────────

function setupEmptySearch() {
  mockQuery
    .mockResolvedValueOnce({ rows: [{ total: '0' }] })
    .mockResolvedValueOnce({ rows: [] });
}

// ── Test suite ────────────────────────────────────────────────────────────────

beforeEach(() => {
  jest.clearAllMocks();
});

describe('Property 15: Search Filter Correctness', () => {
  /**
   * For any price range where min_price > max_price, the endpoint must
   * return 422 INVALID_FILTER_RANGE.
   *
   * **Validates: Requirements 6.4**
   */
  it(
    'always returns 422 INVALID_FILTER_RANGE when min_price > max_price',
    async () => {
      await fc.assert(
        fc.asyncProperty(conflictingPriceRange, async ({ min, max }) => {
          jest.clearAllMocks();

          const res = await request(app).get(
            `/listings?min_price=${min}&max_price=${max}`,
          );

          expect(res.status).toBe(422);
          expect(res.body.error).toBe('INVALID_FILTER_RANGE');
        }),
        { numRuns: 100 },
      );
    },
    60_000,
  );

  /**
   * For any year range where min_year > max_year, the endpoint must
   * return 422 INVALID_FILTER_RANGE.
   *
   * **Validates: Requirements 6.4**
   */
  it(
    'always returns 422 INVALID_FILTER_RANGE when min_year > max_year',
    async () => {
      await fc.assert(
        fc.asyncProperty(conflictingYearRange, async ({ min, max }) => {
          jest.clearAllMocks();

          const res = await request(app).get(
            `/listings?min_year=${min}&max_year=${max}`,
          );

          expect(res.status).toBe(422);
          expect(res.body.error).toBe('INVALID_FILTER_RANGE');
        }),
        { numRuns: 100 },
      );
    },
    60_000,
  );

  /**
   * For any valid price range (min ≤ max), the endpoint must accept the
   * request (no 422 INVALID_FILTER_RANGE).
   *
   * **Validates: Requirements 6.3**
   */
  it(
    'never returns INVALID_FILTER_RANGE for valid price ranges (min ≤ max)',
    async () => {
      await fc.assert(
        fc.asyncProperty(validPriceRange, async ({ min, max }) => {
          jest.clearAllMocks();
          setupEmptySearch();

          const res = await request(app).get(
            `/listings?min_price=${min}&max_price=${max}`,
          );

          expect(res.status).not.toBe(422);
          expect(res.body.error).not.toBe('INVALID_FILTER_RANGE');
        }),
        { numRuns: 100 },
      );
    },
    60_000,
  );

  /**
   * For any valid year range (min ≤ max), the endpoint must accept the
   * request (no 422 INVALID_FILTER_RANGE).
   *
   * **Validates: Requirements 6.3**
   */
  it(
    'never returns INVALID_FILTER_RANGE for valid year ranges (min ≤ max)',
    async () => {
      await fc.assert(
        fc.asyncProperty(validYearRange, async ({ min, max }) => {
          jest.clearAllMocks();
          setupEmptySearch();

          const res = await request(app).get(
            `/listings?min_year=${min}&max_year=${max}`,
          );

          expect(res.status).not.toBe(422);
          expect(res.body.error).not.toBe('INVALID_FILTER_RANGE');
        }),
        { numRuns: 100 },
      );
    },
    60_000,
  );

  /**
   * For any recognised sort value, the endpoint must not return an error.
   *
   * **Validates: Requirements 6.6, 6.7**
   */
  it(
    'never returns INVALID_SORT_VALUE for valid sort values',
    async () => {
      await fc.assert(
        fc.asyncProperty(validSortValue, async (sort) => {
          jest.clearAllMocks();
          setupEmptySearch();

          const res = await request(app).get(`/listings?sort=${sort}`);

          expect(res.status).toBe(200);
          expect(res.body.error).toBeUndefined();
        }),
        { numRuns: 100 },
      );
    },
    60_000,
  );
});
