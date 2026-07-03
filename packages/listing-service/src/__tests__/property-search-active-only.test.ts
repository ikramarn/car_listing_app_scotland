/**
 * Property-based tests for Search Results Active-Only Invariant.
 *
 * // Feature: scotland-vehicle-marketplace, Property 14: Search Results Active-Only Invariant
 *
 * For any search query with any combination of filter parameters, every listing
 * returned in the results must have status = 'active'. No listing with status
 * 'sold' or 'deleted' may appear in search results, regardless of filter values.
 *
 * **Validates: Requirements 6.2**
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

/** Arbitrary (possibly absent) filter param value */
const optionalString = fc.option(fc.string({ minLength: 1, maxLength: 20 }), { nil: undefined });

/** Valid sort values */
const validSort = fc.constantFrom('price_asc', 'price_desc', 'date_desc', undefined as unknown as string);

/** Valid condition values */
const validCondition = fc.constantFrom('excellent', 'good', 'fair', 'poor', undefined as unknown as string);

/** Valid fuel type samples */
const validFuelType = fc.constantFrom('petrol', 'diesel', 'electric', 'hybrid', undefined as unknown as string);

/** Arbitrary filter combination that should produce no 422 errors */
const validFilterParams = fc.record({
  make: optionalString,
  model: optionalString,
  fuel_type: validFuelType,
  condition: validCondition,
  sort: validSort,
  page: fc.integer({ min: 1, max: 5 }),
}).map((params) => {
  // Remove undefined values so they are not sent as query params
  return Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== undefined),
  );
});

// ── Helpers ───────────────────────────────────────────────────────────────────

const makeRow = (id: string, status: string) => ({
  id,
  make: 'Ford',
  model: 'Focus',
  year: 2020,
  asking_price: '5000.00',
  thumb_url: null,
  postcode: 'EH1 1AA',
  dvla_verified: false,
  status,
  created_at: '2024-01-01T00:00:00.000Z',
});

/**
 * The service builds SQL with `status = 'active'` in the WHERE clause,
 * so the DB will only ever return active rows in a real deployment.
 * Here we verify that:
 * 1. Every DB call from searchListings includes `status = 'active'` in the SQL.
 * 2. When the DB mock returns only active rows, the response contains only active items.
 */
function setupMockWithOnlyActiveRows(activeRows: ReturnType<typeof makeRow>[]) {
  mockQuery
    .mockResolvedValueOnce({ rows: [{ total: String(activeRows.length) }] })
    .mockResolvedValueOnce({ rows: activeRows });
}

// ── Test suite ────────────────────────────────────────────────────────────────

beforeEach(() => {
  jest.clearAllMocks();
});

describe('Property 14: Search Results Active-Only Invariant', () => {
  /**
   * For any combination of valid filter parameters, the SQL query issued by
   * searchListings always includes `status = 'active'` in its WHERE clause,
   * ensuring no sold or deleted listings can be returned.
   *
   * **Validates: Requirements 6.2**
   */
  it(
    "every DB query from searchListings always contains status = 'active' in the WHERE clause",
    async () => {
      await fc.assert(
        fc.asyncProperty(validFilterParams, async (filters) => {
          jest.clearAllMocks();

          // Set up empty result (we only care about the SQL, not the response rows)
          mockQuery
            .mockResolvedValueOnce({ rows: [{ total: '0' }] })
            .mockResolvedValueOnce({ rows: [] });

          const qs = new URLSearchParams(
            Object.entries(filters).map(([k, v]) => [k, String(v)]) as [string, string][],
          ).toString();

          const res = await request(app).get(`/listings${qs ? `?${qs}` : ''}`);

          // Must succeed (no 4xx from invalid params in this generator)
          expect(res.status).toBe(200);

          // Both the COUNT query and the data query must include status = 'active'
          for (const call of mockQuery.mock.calls) {
            const sql: string = call[0] as string;
            expect(sql).toContain("status = 'active'");
          }
        }),
        { numRuns: 100 },
      );
    },
    60_000,
  );

  /**
   * When the DB mock returns only active rows, none of the response items
   * have a non-active status — i.e. the response faithfully reflects what
   * the DB returns.
   *
   * **Validates: Requirements 6.2**
   */
  it(
    'all items in the search response come from active-only DB results',
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.array(fc.uuid(), { minLength: 0, maxLength: 10 }),
          async (ids) => {
            jest.clearAllMocks();

            const activeRows = ids.map((id) => makeRow(id, 'active'));
            setupMockWithOnlyActiveRows(activeRows);

            const res = await request(app).get('/listings');

            expect(res.status).toBe(200);
            for (const item of res.body.results as Array<{ id: string }>) {
              // Every id in results must be one we injected as active
              expect(ids).toContain(item.id);
            }
          },
        ),
        { numRuns: 100 },
      );
    },
    60_000,
  );
});
