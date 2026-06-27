/**
 * Property-based tests for Auth_Service — Email Verification State Transition.
 *
 * Uses fast-check to verify universal invariants across arbitrary inputs.
 *
 * Properties covered:
 *   - Property 3: Email Verification State Transition
 *
 * Sub-property 3a: For any registered account and its associated unexpired,
 *   unused verification token, calling verifyEmail() must trigger an UPDATE
 *   on the users table to set email_verified = TRUE.
 *
 * Sub-property 3b: For any registered account whose email is not yet verified,
 *   a login attempt must be rejected with EMAIL_NOT_VERIFIED (403), regardless
 *   of password correctness.
 *
 * Validates: Requirements 1.6, 1.7
 */

// Feature: scotland-vehicle-marketplace, Property 3: Email Verification State Transition

import * as fc from 'fast-check';
import crypto from 'crypto';

// ── Mock ioredis ──────────────────────────────────────────────────────────────
// Must be declared before any module that imports ioredis is loaded.
jest.mock('ioredis');

// ── Mock pg pool ──────────────────────────────────────────────────────────────
const mockQuery = jest.fn();
jest.mock('../db', () => ({
  pool: {
    query: (...args: unknown[]) => mockQuery(...args),
  },
}));

// ── Mock email service ────────────────────────────────────────────────────────
jest.mock('../email/email.service', () => ({
  sendVerificationEmail: jest.fn().mockResolvedValue(undefined),
}));

// ── Provide a real RSA keypair for JWT signing in tests ───────────────────────
const { privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
process.env['JWT_PRIVATE_KEY'] = privateKey;

// ── Import service functions after mocks are set up ───────────────────────────
import { verifyEmail, loginUser } from '../services/auth.service';

// ── Import Redis mock helpers ─────────────────────────────────────────────────
import Redis from 'ioredis';
import { setRedisClient } from '../redis';

const mockRedisIncr = jest.fn();
const mockRedisExpire = jest.fn();
const mockRedisDel = jest.fn();

(Redis as unknown as { prototype: Record<string, jest.Mock> }).prototype.incr = mockRedisIncr;
(Redis as unknown as { prototype: Record<string, jest.Mock> }).prototype.expire = mockRedisExpire;
(Redis as unknown as { prototype: Record<string, jest.Mock> }).prototype.del = mockRedisDel;
(Redis as unknown as { prototype: Record<string, jest.Mock> }).prototype.on = jest.fn();

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Re-injects a fresh mock Redis instance into the singleton before each test.
 */
function setupRedisMocks() {
  mockRedisIncr.mockResolvedValue(1);
  mockRedisExpire.mockResolvedValue(1);
  mockRedisDel.mockResolvedValue(1);
  const mockInstance = new Redis();
  setRedisClient(mockInstance);
}

/**
 * Computes the SHA-256 hash of a raw token string, exactly as the service does.
 */
function sha256(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

// ── fast-check Generators ────────────────────────────────────────────────────

/**
 * Random user ID (UUID-like 32-char hex, e.g. "a1b2c3d4e5f6...").
 * Matches the shape used by gen_random_uuid() in the DB.
 */
const randomUserId = fc.hexaString({ minLength: 32, maxLength: 32 });

/**
 * Random verification token (64-char hex, matching crypto.randomBytes(32).toString('hex')).
 */
const randomHexToken = fc.hexaString({ minLength: 64, maxLength: 64 });

/**
 * Valid email address (RFC 5322, ≤ 254 chars).
 */
const validEmail = fc.emailAddress().filter((e) => e.length <= 254);

/**
 * Valid password (8–72 chars).
 */
const validPassword = fc.string({ minLength: 8, maxLength: 72 });

// ── Test lifecycle ────────────────────────────────────────────────────────────

beforeEach(() => {
  jest.clearAllMocks();
  setupRedisMocks();
});

// =============================================================================
// Property 3: Email Verification State Transition
// Validates: Requirements 1.6, 1.7
// =============================================================================

describe('Property 3: Email Verification State Transition', () => {
  // ---------------------------------------------------------------------------
  // Sub-property 3a — verifyEmail() transitions email_verified false → true
  // ---------------------------------------------------------------------------

  /**
   * For any registered account and its associated unexpired, unused verification
   * token, calling verifyEmail() must attempt to UPDATE users SET email_verified
   * = TRUE for the correct user_id.
   *
   * **Validates: Requirements 1.6, 1.7**
   */
  describe('3a: verifyEmail() triggers state transition for valid token', () => {
    it(
      'always calls UPDATE users with the correct user_id when preconditions are met',
      async () => {
        await fc.assert(
          fc.asyncProperty(
            randomUserId,
            randomHexToken,
            fc.hexaString({ minLength: 32, maxLength: 32 }), // token row id
            async (userId, rawToken, tokenId) => {
              jest.clearAllMocks();

              const futureExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

              // The service hashes the raw token with SHA-256 before querying the DB.
              // We don't need to pre-compute; the mock just returns a row regardless
              // of which hash is looked up — simulating "token found in DB".
              mockQuery
                // 1st call: SELECT from email_verification_tokens — token found, not expired, not used
                .mockResolvedValueOnce({
                  rowCount: 1,
                  rows: [
                    {
                      id: tokenId,
                      user_id: userId,
                      expires_at: futureExpiry,
                      used_at: null,
                    },
                  ],
                })
                // 2nd call: UPDATE email_verification_tokens SET used_at = NOW()
                .mockResolvedValueOnce({ rowCount: 1, rows: [] })
                // 3rd call: UPDATE users SET email_verified = TRUE
                .mockResolvedValueOnce({ rowCount: 1, rows: [] });

              // Act — should resolve without error
              await verifyEmail(rawToken, 'test-correlation-id');

              // Find the UPDATE users call
              const updateUsersCall = mockQuery.mock.calls.find(
                (call) =>
                  typeof call[0] === 'string' &&
                  call[0].toLowerCase().includes('update users'),
              );

              // The UPDATE users query must have been called
              expect(updateUsersCall).toBeDefined();

              // The UPDATE must target the correct user_id
              const params = updateUsersCall![1] as unknown[];
              expect(params).toContain(userId);
            },
          ),
          { numRuns: 100 },
        );
      },
      30_000,
    );

    it(
      'calls UPDATE email_verification_tokens (marks used) before UPDATE users',
      async () => {
        await fc.assert(
          fc.asyncProperty(
            randomUserId,
            randomHexToken,
            fc.hexaString({ minLength: 32, maxLength: 32 }),
            async (userId, rawToken, tokenId) => {
              jest.clearAllMocks();

              const futureExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

              mockQuery
                .mockResolvedValueOnce({
                  rowCount: 1,
                  rows: [{ id: tokenId, user_id: userId, expires_at: futureExpiry, used_at: null }],
                })
                .mockResolvedValueOnce({ rowCount: 1, rows: [] }) // UPDATE token
                .mockResolvedValueOnce({ rowCount: 1, rows: [] }); // UPDATE user

              await verifyEmail(rawToken, 'correlation-id');

              // Verify order: token marked used (call index 1) before user verified (call index 2)
              const tokenUpdateIdx = mockQuery.mock.calls.findIndex(
                (call) =>
                  typeof call[0] === 'string' &&
                  call[0].toLowerCase().includes('update email_verification_tokens'),
              );
              const userUpdateIdx = mockQuery.mock.calls.findIndex(
                (call) =>
                  typeof call[0] === 'string' &&
                  call[0].toLowerCase().includes('update users'),
              );

              expect(tokenUpdateIdx).toBeGreaterThanOrEqual(0);
              expect(userUpdateIdx).toBeGreaterThanOrEqual(0);
              // Token must be marked used before the user is verified
              expect(tokenUpdateIdx).toBeLessThan(userUpdateIdx);
            },
          ),
          { numRuns: 100 },
        );
      },
      30_000,
    );

    it(
      'never triggers UPDATE users when the token is expired',
      async () => {
        await fc.assert(
          fc.asyncProperty(
            randomUserId,
            randomHexToken,
            fc.hexaString({ minLength: 32, maxLength: 32 }),
            async (userId, rawToken, tokenId) => {
              jest.clearAllMocks();

              const pastExpiry = new Date(Date.now() - 1000).toISOString();

              mockQuery.mockResolvedValueOnce({
                rowCount: 1,
                rows: [{ id: tokenId, user_id: userId, expires_at: pastExpiry, used_at: null }],
              });

              // verifyEmail should throw for expired tokens
              await expect(verifyEmail(rawToken, 'correlation-id')).rejects.toThrow();

              // UPDATE users must NOT have been called
              const updateUsersCall = mockQuery.mock.calls.find(
                (call) =>
                  typeof call[0] === 'string' &&
                  call[0].toLowerCase().includes('update users'),
              );
              expect(updateUsersCall).toBeUndefined();
            },
          ),
          { numRuns: 100 },
        );
      },
      30_000,
    );

    it(
      'never triggers UPDATE users when the token has already been used',
      async () => {
        await fc.assert(
          fc.asyncProperty(
            randomUserId,
            randomHexToken,
            fc.hexaString({ minLength: 32, maxLength: 32 }),
            async (userId, rawToken, tokenId) => {
              jest.clearAllMocks();

              const futureExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
              const usedAt = new Date(Date.now() - 3600_000).toISOString();

              mockQuery.mockResolvedValueOnce({
                rowCount: 1,
                rows: [{ id: tokenId, user_id: userId, expires_at: futureExpiry, used_at: usedAt }],
              });

              // verifyEmail should throw for already-used tokens
              await expect(verifyEmail(rawToken, 'correlation-id')).rejects.toThrow();

              // UPDATE users must NOT have been called
              const updateUsersCall = mockQuery.mock.calls.find(
                (call) =>
                  typeof call[0] === 'string' &&
                  call[0].toLowerCase().includes('update users'),
              );
              expect(updateUsersCall).toBeUndefined();
            },
          ),
          { numRuns: 100 },
        );
      },
      30_000,
    );
  });

  // ---------------------------------------------------------------------------
  // Sub-property 3b — login rejected for unverified accounts
  // ---------------------------------------------------------------------------

  /**
   * For any registered account whose email is not yet verified, a login attempt
   * must be rejected with EMAIL_NOT_VERIFIED (403), regardless of password
   * correctness.
   *
   * **Validates: Requirements 1.7**
   */
  describe('3b: loginUser() always rejects unverified accounts', () => {
    it(
      'always throws EMAIL_NOT_VERIFIED (403) when email_verified is false, for any email+password',
      async () => {
        await fc.assert(
          fc.asyncProperty(
            validEmail,
            validPassword,
            randomUserId,
            async (email, password, userId) => {
              jest.clearAllMocks();
              setupRedisMocks();

              // Mock DB: user exists but email is NOT verified
              // The service performs bcrypt.compare against the stored hash, so we
              // supply a pre-hashed password that won't match — but the service
              // should short-circuit at step 4 (email_verified check) before ever
              // reaching bcrypt comparison.
              mockQuery.mockResolvedValueOnce({
                rowCount: 1,
                rows: [
                  {
                    id: userId,
                    password_hash: '$2b$10$invalidhashforproptest.....................................',
                    email_verified: false,
                    locked_until: null,
                    account_type: 'general',
                  },
                ],
              });

              let thrownError: unknown;
              try {
                await loginUser(email, password);
              } catch (err) {
                thrownError = err;
              }

              // Must always throw
              expect(thrownError).toBeDefined();

              // Must throw with the EMAIL_NOT_VERIFIED error code and 403 status
              const err = thrownError as { statusCode?: number; errorCode?: string };
              expect(err.statusCode).toBe(403);
              expect(err.errorCode).toBe('EMAIL_NOT_VERIFIED');
            },
          ),
          { numRuns: 100 },
        );
      },
      30_000,
    );

    it(
      'always throws EMAIL_NOT_VERIFIED before performing bcrypt comparison when email is unverified',
      async () => {
        await fc.assert(
          fc.asyncProperty(
            validEmail,
            validPassword,
            randomUserId,
            async (email, password, userId) => {
              jest.clearAllMocks();
              setupRedisMocks();

              // Even if we supply a completely invalid hash, the service should
              // never reach the bcrypt comparison step for an unverified account
              mockQuery.mockResolvedValueOnce({
                rowCount: 1,
                rows: [
                  {
                    id: userId,
                    // Deliberately malformed hash — bcrypt.compare would throw if called
                    password_hash: 'not-a-valid-bcrypt-hash',
                    email_verified: false,
                    locked_until: null,
                    account_type: 'general',
                  },
                ],
              });

              let thrownError: unknown;
              try {
                await loginUser(email, password);
              } catch (err) {
                thrownError = err;
              }

              // Service must throw EMAIL_NOT_VERIFIED, not a bcrypt error
              const err = thrownError as { statusCode?: number; errorCode?: string };
              expect(err.statusCode).toBe(403);
              expect(err.errorCode).toBe('EMAIL_NOT_VERIFIED');

              // Only the SELECT query should have been issued (no token inserts etc.)
              expect(mockQuery).toHaveBeenCalledTimes(1);
            },
          ),
          { numRuns: 100 },
        );
      },
      30_000,
    );

    it(
      'rejection message for unverified email is always the same regardless of password',
      async () => {
        await fc.assert(
          fc.asyncProperty(
            validEmail,
            // Two independently generated passwords for the same email
            validPassword,
            validPassword,
            randomUserId,
            async (email, password1, password2, userId) => {
              jest.clearAllMocks();
              setupRedisMocks();

              const unverifiedUserRow = {
                id: userId,
                password_hash: '$2b$10$invalidhashforproptest.....................................',
                email_verified: false,
                locked_until: null,
                account_type: 'general',
              };

              // First attempt
              mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [unverifiedUserRow] });
              let error1: { statusCode?: number; errorCode?: string; message?: string } = {};
              try {
                await loginUser(email, password1);
              } catch (err) {
                error1 = err as typeof error1;
              }

              jest.clearAllMocks();
              setupRedisMocks();

              // Second attempt with different password
              mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [unverifiedUserRow] });
              let error2: { statusCode?: number; errorCode?: string; message?: string } = {};
              try {
                await loginUser(email, password2);
              } catch (err) {
                error2 = err as typeof error2;
              }

              // The error must be identical regardless of which password was used
              expect(error1.statusCode).toBe(error2.statusCode);
              expect(error1.errorCode).toBe(error2.errorCode);
              expect(error1.message).toBe(error2.message);
            },
          ),
          { numRuns: 100 },
        );
      },
      30_000,
    );
  });

  // ---------------------------------------------------------------------------
  // Combined: verifyEmail + loginUser round-trip (state machine)
  // ---------------------------------------------------------------------------

  /**
   * Additional smoke test: after verifyEmail() succeeds (state transition),
   * the service's login path would no longer reject with EMAIL_NOT_VERIFIED —
   * it would proceed to bcrypt comparison. This confirms the state transition
   * is the gating condition for login access.
   *
   * **Validates: Requirements 1.6, 1.7**
   */
  describe('3 combined: email_verified state gates login access', () => {
    it(
      'loginUser proceeds past email_verified check once email is verified (email_verified = true)',
      async () => {
        await fc.assert(
          fc.asyncProperty(
            validEmail,
            validPassword,
            randomUserId,
            async (email, password, userId) => {
              jest.clearAllMocks();
              setupRedisMocks();

              // Mock DB: user exists and email IS verified
              // Supply an intentionally non-matching hash to confirm we get
              // INVALID_CREDENTIALS (401) rather than EMAIL_NOT_VERIFIED (403).
              mockQuery.mockResolvedValueOnce({
                rowCount: 1,
                rows: [
                  {
                    id: userId,
                    // Any bcrypt hash that won't match `password`
                    password_hash:
                      '$2b$10$AAAAAAAAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
                    email_verified: true,
                    locked_until: null,
                    account_type: 'general',
                  },
                ],
              });

              // Redis incr for failed attempts
              mockRedisIncr.mockResolvedValue(1);

              let thrownError: unknown;
              try {
                await loginUser(email, password);
              } catch (err) {
                thrownError = err;
              }

              const err = thrownError as { statusCode?: number; errorCode?: string };

              // The error must NOT be EMAIL_NOT_VERIFIED — the email check was passed
              // (it will be INVALID_CREDENTIALS because the hash won't match)
              expect(err.errorCode).not.toBe('EMAIL_NOT_VERIFIED');
              // It must be a credential error, not a verification error
              expect(err.statusCode).toBe(401);
              expect(err.errorCode).toBe('INVALID_CREDENTIALS');
            },
          ),
          { numRuns: 100 },
        );
      },
      30_000,
    );
  });
});
