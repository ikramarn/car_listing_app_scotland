/**
 * Property-based tests for General_User active listing cap.
 *
 * // Feature: scotland-vehicle-marketplace, Property 8: General User Active Listing Cap
 *
 * For any General_User account that currently holds exactly 1 active listing,
 * any attempt to create an additional listing must be rejected with 403
 * LISTING_LIMIT_REACHED — regardless of listing content.
 *
 * **Validates: Requirements 3.4, 11.4**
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

// ── Generators ────────────────────────────────────────────────────────────────

/** Random UUID-ish General_User ID */
const generalUserId = fc.uuid();

/** Valid Scottish postcodes to keep other validation from blocking */
const scottishPostcode = fc.constantFrom(
  'AB10 1AA',
  'EH1 1AA',
  'G1 1AA',
  'KA1 1AA',
  'IV1 1AA',
  'ZE1 1AA',
  'PA1 1AA',
  'DD1 1AA',
  'ML1 1AA',
  'PH1 1AA',
  'KW1 1AA',
  'KY1 1AA',
  'TD1 1AA',
  'HS1 1AA',
  'DG1 1AA',
  'FK1 1AA',
);

/** Valid phone numbers (10–11 digits) */
const validPhone = fc.oneof(
  fc.constantFrom('07123456789', '01234567890', '+447123456789'),
  // Generate 10–11 digit strings
  fc.integer({ min: 1_000_000_000, max: 9_999_999_999 }).map((n) => String(n)),
);

/** Valid conditions */
const validCondition = fc.constantFrom<'excellent' | 'good' | 'fair' | 'poor'>(
  'excellent',
  'good',
  'fair',
  'poor',
);

/** Valid asking price — use double (fc.double) to avoid 32-bit float constraint issues */
const validAskingPrice = fc.double({ min: 0.01, max: 999_999_999.99, noNaN: true }).filter(
  (n) => n >= 0.01,
);

/** Random optional description ≤ 2000 chars */
const optionalDescription = fc.option(
  fc.string({ maxLength: 2000 }),
  { nil: undefined },
);

/** A complete valid listing payload */
const validListingPayload = fc.record({
  asking_price: validAskingPrice,
  contact_phone: validPhone,
  condition: validCondition,
  postcode: scottishPostcode,
  description: optionalDescription,
});

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Mocks the DB cap check returning count = '1' (user already has 1 active listing).
 * This is the only query that should be reached — the INSERT should never run.
 */
function setupCapExceededMock() {
  mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [{ count: '1' }] });
}

// ── Test suite ────────────────────────────────────────────────────────────────

beforeEach(() => {
  jest.clearAllMocks();
});

describe('Property 8: General User Active Listing Cap', () => {
  /**
   * For any General_User that currently has 1 active listing, any listing
   * creation request MUST be rejected with 403 LISTING_LIMIT_REACHED —
   * regardless of the listing content.
   *
   * **Validates: Requirements 3.4, 11.4**
   */
  it(
    'always returns 403 LISTING_LIMIT_REACHED when General_User already has 1 active listing',
    async () => {
      await fc.assert(
        fc.asyncProperty(generalUserId, validListingPayload, async (userId, payload) => {
          jest.clearAllMocks();
          // DB returns count = 1 (cap exceeded)
          setupCapExceededMock();

          const res = await request(app)
            .post('/listings')
            .set({
              'X-User-ID': userId,
              'X-Account-Type': 'general',
            })
            .send(payload);

          expect(res.status).toBe(403);
          expect(res.body.error).toBe('LISTING_LIMIT_REACHED');
        }),
        { numRuns: 100 },
      );
    },
    60_000,
  );
});
