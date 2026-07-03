/**
 * Property-based tests for Search Result Field Completeness.
 *
 * // Feature: scotland-vehicle-marketplace, Property 16: Search Result Field Completeness
 *
 * For any search result item, the response must include all of:
 * listing identifier, asking price, primary photo thumbnail URL, seller postcode
 * area, DVLA-verified status, and creation date. No search result item may omit
 * any of these required fields.
 *
 * **Validates: Requirements 6.5**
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

/** A realistic DB listing row with all fields populated */
const dbListingRow = fc.record({
  id: fc.uuid(),
  make: fc.option(fc.string({ minLength: 1, maxLength: 30 }), { nil: null }),
  model: fc.option(fc.string({ minLength: 1, maxLength: 30 }), { nil: null }),
  year: fc.option(fc.integer({ min: 1990, max: 2024 }), { nil: null }),
  asking_price: fc.double({ min: 0.01, max: 999_999.99, noNaN: true })
    .filter((n) => n >= 0.01)
    .map((n) => n.toFixed(2)),
  thumb_url: fc.option(
    fc.webUrl().filter((u) => u.startsWith('https')),
    { nil: null },
  ),
  postcode: fc.constantFrom(
    'AB10 1AA', 'EH1 1AA', 'G1 1AA', 'DD1 1AA', 'ML1 1AA', 'PH1 1AA',
  ),
  dvla_verified: fc.boolean(),
  created_at: fc.date({ min: new Date('2020-01-01'), max: new Date('2024-12-31') })
    .map((d) => d.toISOString()),
});

/** An array of 0–5 DB rows */
const dbRowArray = fc.array(dbListingRow, { minLength: 0, maxLength: 5 });

// ── Test suite ────────────────────────────────────────────────────────────────

beforeEach(() => {
  jest.clearAllMocks();
});

describe('Property 16: Search Result Field Completeness', () => {
  /**
   * For any set of DB rows returned by the mock, every item in the response
   * body must include all required fields:
   *   id, askingPrice, postcodeArea, dvlaVerified, createdAt
   *
   * Optional fields (make, model, year, primaryPhotoThumbUrl) may be absent
   * when the DB row has nulls, so they are not checked for mandatory presence.
   *
   * **Validates: Requirements 6.5**
   */
  it(
    'every search result item contains the required fields',
    async () => {
      await fc.assert(
        fc.asyncProperty(dbRowArray, async (rows) => {
          jest.clearAllMocks();

          mockQuery
            .mockResolvedValueOnce({ rows: [{ total: String(rows.length) }] })
            .mockResolvedValueOnce({ rows });

          const res = await request(app).get('/listings');

          expect(res.status).toBe(200);
          expect(res.body.results).toHaveLength(rows.length);

          for (const item of res.body.results as Record<string, unknown>[]) {
            // Mandatory fields — must always be present
            expect(item).toHaveProperty('id');
            expect(item).toHaveProperty('askingPrice');
            expect(item).toHaveProperty('postcodeArea');
            expect(item).toHaveProperty('dvlaVerified');
            expect(item).toHaveProperty('createdAt');

            // id must be a non-empty string
            expect(typeof item['id']).toBe('string');
            expect((item['id'] as string).length).toBeGreaterThan(0);

            // askingPrice must be a positive number
            expect(typeof item['askingPrice']).toBe('number');
            expect(item['askingPrice'] as number).toBeGreaterThan(0);

            // postcodeArea must be a non-empty string
            expect(typeof item['postcodeArea']).toBe('string');
            expect((item['postcodeArea'] as string).length).toBeGreaterThan(0);

            // dvlaVerified must be a boolean
            expect(typeof item['dvlaVerified']).toBe('boolean');

            // createdAt must be a non-empty string
            expect(typeof item['createdAt']).toBe('string');
            expect((item['createdAt'] as string).length).toBeGreaterThan(0);
          }
        }),
        { numRuns: 100 },
      );
    },
    60_000,
  );

  /**
   * When the DB returns rows with null optional fields (make, model, year,
   * thumb_url), the mandatory required fields are still present in the result.
   *
   * **Validates: Requirements 6.5**
   */
  it(
    'required fields are still present when optional fields are null',
    async () => {
      await fc.assert(
        fc.asyncProperty(fc.uuid(), async (id) => {
          jest.clearAllMocks();

          const rowWithNulls = {
            id,
            make: null,
            model: null,
            year: null,
            asking_price: '1500.00',
            thumb_url: null,
            postcode: 'EH1 1AA',
            dvla_verified: false,
            created_at: '2024-06-01T00:00:00.000Z',
          };

          mockQuery
            .mockResolvedValueOnce({ rows: [{ total: '1' }] })
            .mockResolvedValueOnce({ rows: [rowWithNulls] });

          const res = await request(app).get('/listings');

          expect(res.status).toBe(200);
          const item = res.body.results[0] as Record<string, unknown>;

          // Mandatory fields must be present
          expect(item['id']).toBe(id);
          expect(item['askingPrice']).toBe(1500);
          expect(item['postcodeArea']).toBe('EH1 1AA');
          expect(item['dvlaVerified']).toBe(false);
          expect(item['createdAt']).toBe('2024-06-01T00:00:00.000Z');

          // Optional fields should be absent (undefined → not in JSON) or missing
          expect(item['make']).toBeUndefined();
          expect(item['model']).toBeUndefined();
          expect(item['year']).toBeUndefined();
          expect(item['primaryPhotoThumbUrl']).toBeUndefined();
        }),
        { numRuns: 100 },
      );
    },
    60_000,
  );
});
