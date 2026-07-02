/**
 * Property-based test for Auth_Service refresh token rotation (single-use invariant).
 *
 * Property 7: Refresh Token Rotation (Single-Use Invariant)
 * For any valid refresh token, presenting it once must yield a new access token
 * and new refresh token. Presenting the same original refresh token a second time
 * must be rejected, even if the new tokens are still valid.
 *
 * // Feature: scotland-vehicle-marketplace, Property 7: Refresh Token Rotation (Single-Use Invariant)
 *
 * Validates: Requirements 2.4
 */

import * as fc from 'fast-check';
import request from 'supertest';
import { app } from '../app';

// ── Mock ioredis ──────────────────────────────────────────────────────────────
jest.mock('ioredis');

// ── Mock pg pool ──────────────────────────────────────────────────────────────
const mockQuery = jest.fn();
jest.mock('../db', () => ({
  pool: {
    query: (...args: unknown[]) => mockQuery(...args),
  },
}));

// ── RSA keypair for JWT signing ───────────────────────────────────────────────
import crypto from 'crypto';

const { privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
process.env['JWT_PRIVATE_KEY'] = privateKey;

// ── Constants ─────────────────────────────────────────────────────────────────

const USER_ID = 'prop7-user-uuid-aaaa-bbbb-cccccccccccc';
const TOKEN_ROW_ID = 'prop7-token-uuid-1111-2222-333333333333';

/** Future expiry date used in mock rows */
const FUTURE_EXPIRY = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

/**
 * Sets up mocks for the FIRST (valid) refresh call.
 * DB returns: token row (not revoked, not expired) + user row + revoke UPDATE + INSERT new token
 */
function setupFirstCallMocks() {
  mockQuery
    // 1. SELECT refresh_tokens WHERE token_hash = $1 — found, valid
    .mockResolvedValueOnce({
      rowCount: 1,
      rows: [{
        id: TOKEN_ROW_ID,
        user_id: USER_ID,
        expires_at: FUTURE_EXPIRY,
        revoked_at: null,
      }],
    })
    // 2. SELECT users WHERE id = $1
    .mockResolvedValueOnce({
      rowCount: 1,
      rows: [{ id: USER_ID, account_type: 'general', email_verified: true }],
    })
    // 3. UPDATE refresh_tokens SET revoked_at (revoke old token)
    .mockResolvedValueOnce({ rowCount: 1, rows: [] })
    // 4. INSERT refresh_tokens (new token row)
    .mockResolvedValueOnce({ rowCount: 1, rows: [] });
}

/**
 * Sets up mocks for the SECOND (rejected) call with the same original token.
 * DB returns: token row with revoked_at set (service revoked it on first use).
 */
function setupSecondCallMocks() {
  mockQuery
    // SELECT refresh_tokens — found but revoked_at is set
    .mockResolvedValueOnce({
      rowCount: 1,
      rows: [{
        id: TOKEN_ROW_ID,
        user_id: USER_ID,
        expires_at: FUTURE_EXPIRY,
        revoked_at: new Date(), // revoked by the first call
      }],
    });
}

beforeEach(() => {
  jest.clearAllMocks();
});

// =============================================================================
// Property 7: Refresh Token Rotation (Single-Use Invariant)
// Validates: Requirements 2.4
// =============================================================================

describe('Property 7: Refresh Token Rotation (Single-Use Invariant)', () => {
  /**
   * For any valid refresh token (random 64-char hex):
   *  - First call → 200 with new access token + new refresh token
   *  - Second call with the SAME original token → 401 INVALID_REFRESH_TOKEN
   *
   * **Validates: Requirements 2.4**
   */
  it(
    'accepts the first use of any refresh token and rejects a second use of the same token',
    async () => {
      await fc.assert(
        fc.asyncProperty(
          // Generate random 64-char hex strings as raw refresh tokens
          fc.hexaString({ minLength: 64, maxLength: 64 }),
          async (rawToken) => {
            jest.clearAllMocks();

            // ── First call: valid token ──────────────────────────────────────
            setupFirstCallMocks();

            const firstRes = await request(app)
              .post('/auth/refresh')
              .send({ refreshToken: rawToken });

            // First presentation must succeed
            expect(firstRes.status).toBe(200);
            expect(typeof firstRes.body.accessToken).toBe('string');
            expect(typeof firstRes.body.refreshToken).toBe('string');
            // The returned refresh token must be different (rotation)
            expect(firstRes.body.refreshToken).not.toBe(rawToken);

            // ── Second call: same original token (now revoked) ───────────────
            setupSecondCallMocks();

            const secondRes = await request(app)
              .post('/auth/refresh')
              .send({ refreshToken: rawToken });

            // Second presentation of the same token must be rejected
            expect(secondRes.status).toBe(401);
            expect(secondRes.body.error).toBe('INVALID_REFRESH_TOKEN');
          },
        ),
        { numRuns: 100 },
      );
    },
    60_000,
  );
});
