/**
 * Property-based test for Auth_Service account lockout threshold.
 *
 * Property 6: Account Lockout Threshold
 * For any user account, after exactly 5 consecutive failed login attempts
 * within a 10-minute window, the account must be locked and further login
 * attempts must return the lockout error message for 15 minutes. The lockout
 * must NOT trigger at 4 or fewer failures within the same window.
 *
 * // Feature: scotland-vehicle-marketplace, Property 6: Account Lockout Threshold
 *
 * Validates: Requirements 2.3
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

// ── Set up RSA key for JWT signing ────────────────────────────────────────────
import crypto from 'crypto';
const { privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
process.env['JWT_PRIVATE_KEY'] = privateKey;

// ── Import Redis mock helpers after jest.mock('ioredis') ──────────────────────
import Redis from 'ioredis';
import bcrypt from 'bcrypt';
import { setRedisClient } from '../redis';

const mockRedisIncr = jest.fn();
const mockRedisExpire = jest.fn();
const mockRedisDel = jest.fn();

(Redis as unknown as { prototype: Record<string, jest.Mock> }).prototype.incr = mockRedisIncr;
(Redis as unknown as { prototype: Record<string, jest.Mock> }).prototype.expire = mockRedisExpire;
(Redis as unknown as { prototype: Record<string, jest.Mock> }).prototype.del = mockRedisDel;
(Redis as unknown as { prototype: Record<string, jest.Mock> }).prototype.on = jest.fn();

const USER_ID = 'lockout-test-uuid-1111-2222-333333333333';

/** Pre-hashed password so bcrypt.compare always fails against this hash with 'WrongPassword' */
let DIFFERENT_HASH: string;

beforeAll(async () => {
  // Hash a known password that is different from what we'll submit
  DIFFERENT_HASH = await bcrypt.hash('CorrectPassXYZ', 10);
});

beforeEach(() => {
  jest.clearAllMocks();
  // Fresh Redis mock instance
  const mockInstance = new Redis();
  setRedisClient(mockInstance);

  mockRedisExpire.mockResolvedValue(1);
  mockRedisDel.mockResolvedValue(1);
});

// =============================================================================
// Property 6: Account Lockout Threshold
// Validates: Requirements 2.3
// =============================================================================

describe('Property 6: Account Lockout Threshold', () => {
  /**
   * For any N in [1..10]:
   *  - If N < 5  → response must be 401 INVALID_CREDENTIALS (not locked)
   *  - If N >= 5 → response must be 423 ACCOUNT_LOCKED and DB UPDATE must be called
   *
   * **Validates: Requirements 2.3**
   */
  it(
    'locks the account at exactly 5 failures but not at 4 or fewer',
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: 1, max: 10 }),
          async (N) => {
            jest.clearAllMocks();

            // Fresh Redis mock instance for each iteration
            const mockInstance = new Redis();
            setRedisClient(mockInstance);
            mockRedisExpire.mockResolvedValue(1);
            mockRedisDel.mockResolvedValue(1);

            // Redis incr returns N — simulating N accumulated failed attempts
            mockRedisIncr.mockResolvedValue(N);

            // DB: SELECT returns a valid, unlocked, verified user with a different password hash
            // so bcrypt.compare will always return false (wrong password → triggers lockout path)
            mockQuery
              .mockResolvedValueOnce({
                rowCount: 1,
                rows: [
                  {
                    id: USER_ID,
                    password_hash: DIFFERENT_HASH,
                    email_verified: true,
                    locked_until: null,
                    account_type: 'general',
                  },
                ],
              })
              // If N >= 5: UPDATE users SET locked_until (consumed only when locking)
              .mockResolvedValue({ rowCount: 1, rows: [] });

            const res = await request(app)
              .post('/auth/login')
              .send({ email: 'testuser@example.com', password: 'WrongPassword' });

            if (N < 5) {
              // Lockout must NOT trigger
              expect(res.status).toBe(401);
              expect(res.body.error).toBe('INVALID_CREDENTIALS');

              // DB UPDATE SET locked_until must NOT have been called
              const updateCall = mockQuery.mock.calls.find((c) => {
                const sql = (c[0] as string).toLowerCase();
                return sql.includes('update') && sql.includes('locked_until');
              });
              expect(updateCall).toBeUndefined();
            } else {
              // N >= 5 — lockout MUST trigger
              expect(res.status).toBe(423);
              expect(res.body.error).toBe('ACCOUNT_LOCKED');

              // DB UPDATE SET locked_until MUST have been called
              const updateCall = mockQuery.mock.calls.find((c) => {
                const sql = (c[0] as string).toLowerCase();
                return sql.includes('update') && sql.includes('locked_until');
              });
              expect(updateCall).toBeDefined();
            }
          },
        ),
        { numRuns: 100 },
      );
    },
    60_000,
  );
});
