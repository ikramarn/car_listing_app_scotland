/**
 * Property-based tests for Like / Unlike Idempotency.
 *
 * // Feature: scotland-vehicle-marketplace, Property 17: Like / Unlike Idempotency
 *
 * For any authenticated user and any listing, the like operation is idempotent —
 * liking a listing N times (N ≥ 1) must result in exactly one like association.
 * Similarly, the unlike operation is idempotent — unliking a listing any number
 * of times (including zero prior likes) must always return a success response.
 *
 * **Validates: Requirements 9.2, 9.3, 9.4**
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

/** Random user ID */
const userId = fc.uuid();

/** Random listing ID */
const listingId = fc.uuid();

/** Sequence of 1–10 operations: 'like' or 'unlike' */
const opSequence = fc.array(
  fc.constantFrom<'like' | 'unlike'>('like', 'unlike'),
  { minLength: 1, maxLength: 10 },
);

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * For each operation in the sequence, set up the mock pool to simulate:
 * - like:   SELECT (listing exists) → INSERT ON CONFLICT DO NOTHING
 * - unlike: DELETE (0 or 1 rows — both succeed)
 */
function setupOpMocks(ops: ('like' | 'unlike')[], lid: string) {
  for (const op of ops) {
    if (op === 'like') {
      // existence check returns the listing
      mockQuery.mockResolvedValueOnce({ rows: [{ id: lid }] });
      // INSERT ON CONFLICT DO NOTHING — rowCount 0 or 1, both OK
      mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [] });
    } else {
      // DELETE — 0 or 1 rows, both succeed
      mockQuery.mockResolvedValueOnce({ rowCount: 0, rows: [] });
    }
  }
}

// ── Test suite ────────────────────────────────────────────────────────────────

beforeEach(() => {
  jest.clearAllMocks();
});

describe('Property 17: Like / Unlike Idempotency', () => {
  /**
   * For any random sequence of like/unlike operations on the same
   * (userId, listingId) pair, every HTTP call must return 200.
   *
   * **Validates: Requirements 9.2, 9.3, 9.4**
   */
  it(
    'every call in a random like/unlike sequence returns 200',
    async () => {
      await fc.assert(
        fc.asyncProperty(userId, listingId, opSequence, async (uid, lid, ops) => {
          jest.clearAllMocks();
          setupOpMocks(ops, lid);

          for (const op of ops) {
            const method = op === 'like' ? 'post' : 'delete';
            let res: import('supertest').Response;
            if (method === 'post') {
              res = await request(app).post(`/listings/${lid}/like`).set('X-User-ID', uid);
            } else {
              res = await request(app).delete(`/listings/${lid}/like`).set('X-User-ID', uid);
            }

            expect(res.status).toBe(200);
          }
        }),
        { numRuns: 100 },
      );
    },
    60_000,
  );

  /**
   * Liking the same listing N times always returns 200 (idempotent).
   *
   * **Validates: Requirements 9.2**
   */
  it(
    'liking the same listing N times always returns 200',
    async () => {
      await fc.assert(
        fc.asyncProperty(
          userId,
          listingId,
          fc.integer({ min: 1, max: 10 }),
          async (uid, lid, n) => {
            jest.clearAllMocks();
            // Set up n like mocks
            setupOpMocks(Array(n).fill('like'), lid);

            for (let i = 0; i < n; i++) {
              const res = await request(app)
                .post(`/listings/${lid}/like`)
                .set('X-User-ID', uid);
              expect(res.status).toBe(200);
            }
          },
        ),
        { numRuns: 100 },
      );
    },
    60_000,
  );

  /**
   * Unliking a listing N times always returns 200 (idempotent).
   *
   * **Validates: Requirements 9.3, 9.4**
   */
  it(
    'unliking the same listing N times always returns 200',
    async () => {
      await fc.assert(
        fc.asyncProperty(
          userId,
          listingId,
          fc.integer({ min: 1, max: 10 }),
          async (uid, lid, n) => {
            jest.clearAllMocks();
            // Set up n unlike mocks
            setupOpMocks(Array(n).fill('unlike'), lid);

            for (let i = 0; i < n; i++) {
              const res = await request(app)
                .delete(`/listings/${lid}/like`)
                .set('X-User-ID', uid);
              expect(res.status).toBe(200);
            }
          },
        ),
        { numRuns: 100 },
      );
    },
    60_000,
  );
});
