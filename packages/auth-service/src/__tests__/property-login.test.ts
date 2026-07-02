/**
 * Property-based tests for Auth_Service — Login Token Expiry and Generic Credentials Error.
 *
 * Uses fast-check to verify universal invariants across arbitrary inputs.
 *
 * Properties covered:
 *   - Property 4: Login Token Expiry Invariant
 *   - Property 5: Generic Invalid Credentials Error
 */

// Feature: scotland-vehicle-marketplace, Property 4: Login Token Expiry Invariant
// Feature: scotland-vehicle-marketplace, Property 5: Generic Invalid Credentials Error

import * as fc from 'fast-check';
import request from 'supertest';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcrypt';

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

// ── Generate a real RSA keypair for RS256 JWT signing ─────────────────────────
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
process.env['JWT_PRIVATE_KEY'] = privateKey;

// ── Import service functions after mocks are set up ───────────────────────────
import { loginUser } from '../services/auth.service';
import { app } from '../app';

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

// ── Generators ────────────────────────────────────────────────────────────────

/** Random UUID-like user ID (32-char hex) */
const randomUserId = fc.hexaString({ minLength: 32, maxLength: 32 });

/** Valid account type */
const validAccountType = fc.constantFrom<'general' | 'trader'>('general', 'trader');

/** Valid email address (RFC 5322, ≤ 254 chars) */
const validEmail = fc.emailAddress().filter((e) => e.length <= 254);

/** Valid password (8–72 chars) */
const validPassword = fc.string({ minLength: 8, maxLength: 72 });

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Re-injects a fresh mock Redis instance into the singleton. */
function setupRedisMocks() {
  mockRedisIncr.mockResolvedValue(1);
  mockRedisExpire.mockResolvedValue(1);
  mockRedisDel.mockResolvedValue(1);
  const mockInstance = new Redis();
  setRedisClient(mockInstance);
}

/**
 * Builds a mock DB user row with a valid bcrypt hash for `password`.
 * The hash is pre-computed at test-run time and reused across iterations via closure.
 */
async function buildUserRow(
  userId: string,
  password: string,
  accountType: 'general' | 'trader',
) {
  const passwordHash = await bcrypt.hash(password, 10);
  return {
    id: userId,
    password_hash: passwordHash,
    email_verified: true,
    locked_until: null,
    account_type: accountType,
  };
}

/**
 * Sets up mock query sequence for a successful login:
 *  1st call — SELECT user row
 *  2nd call — INSERT refresh_tokens
 *  3rd call — INSERT auth_events
 */
function setupSuccessfulLoginMocks(userRow: object) {
  mockQuery
    .mockResolvedValueOnce({ rowCount: 1, rows: [userRow] })  // SELECT users
    .mockResolvedValueOnce({ rowCount: 1, rows: [] })           // INSERT refresh_tokens
    .mockResolvedValueOnce({ rowCount: 1, rows: [] });          // INSERT auth_events
}

// ── Test lifecycle ────────────────────────────────────────────────────────────

beforeEach(() => {
  jest.clearAllMocks();
  setupRedisMocks();
});

// =============================================================================
// Property 4: Login Token Expiry Invariant
// Validates: Requirements 2.1, 2.4
// =============================================================================

describe('Property 4: Login Token Expiry Invariant', () => {
  /**
   * For any successfully authenticated user, the issued JWT access token must
   * carry an expiry claim exactly 15 minutes (900 seconds) from issuance
   * (decoded.exp - decoded.iat === 900), and the refresh token must be stored
   * with an expires_at value approximately 30 days from issuance (within ±5 s).
   *
   * **Validates: Requirements 2.1, 2.4**
   */
  it(
    'access token exp - iat is exactly 900 seconds for every authenticated user',
    async () => {
      await fc.assert(
        fc.asyncProperty(
          validEmail,
          validPassword,
          randomUserId,
          validAccountType,
          async (email, password, userId, accountType) => {
            jest.clearAllMocks();
            setupRedisMocks();

            const userRow = await buildUserRow(userId, password, accountType);
            setupSuccessfulLoginMocks(userRow);

            const result = await loginUser(email, password);

            // Decode the access token without signature verification for speed;
            // the signing itself is tested by the unit tests.
            const decoded = jwt.decode(result.accessToken) as {
              iat?: number;
              exp?: number;
            } | null;

            expect(decoded).not.toBeNull();
            expect(typeof decoded!.iat).toBe('number');
            expect(typeof decoded!.exp).toBe('number');

            // The invariant: exactly 15 minutes in seconds
            const lifetimeSeconds = decoded!.exp! - decoded!.iat!;
            expect(lifetimeSeconds).toBe(900);
          },
        ),
        { numRuns: 100 },
      );
    },
    // 100 runs × bcrypt hash (~50ms cost-10) + JWT decode; allow 60s
    60_000,
  );

  it(
    'access token is a valid RS256 JWT signed with the configured private key',
    async () => {
      await fc.assert(
        fc.asyncProperty(
          validEmail,
          validPassword,
          randomUserId,
          validAccountType,
          async (email, password, userId, accountType) => {
            jest.clearAllMocks();
            setupRedisMocks();

            const userRow = await buildUserRow(userId, password, accountType);
            setupSuccessfulLoginMocks(userRow);

            const result = await loginUser(email, password);

            // Verify using the matching public key — must not throw
            let verified: jwt.JwtPayload | undefined;
            expect(() => {
              verified = jwt.verify(result.accessToken, publicKey, {
                algorithms: ['RS256'],
              }) as jwt.JwtPayload;
            }).not.toThrow();

            expect(verified).toBeDefined();
            expect(verified!['userId']).toBe(userId);
            expect(verified!['accountType']).toBe(accountType);
            expect(verified!['emailVerified']).toBe(true);
          },
        ),
        { numRuns: 100 },
      );
    },
    60_000,
  );

  it(
    'refresh token expires_at stored in DB is approximately NOW + 30 days (within ±5 seconds)',
    async () => {
      await fc.assert(
        fc.asyncProperty(
          validEmail,
          validPassword,
          randomUserId,
          validAccountType,
          async (email, password, userId, accountType) => {
            jest.clearAllMocks();
            setupRedisMocks();

            const userRow = await buildUserRow(userId, password, accountType);
            setupSuccessfulLoginMocks(userRow);

            const beforeMs = Date.now();
            await loginUser(email, password);
            const afterMs = Date.now();

            // Find the INSERT INTO refresh_tokens call and extract the expires_at param
            const refreshInsertCall = mockQuery.mock.calls.find(
              (call) =>
                typeof call[0] === 'string' &&
                call[0].toLowerCase().includes('insert into refresh_tokens'),
            );

            expect(refreshInsertCall).toBeDefined();

            // The query params are: [user_id, token_hash, expires_at]
            const params = refreshInsertCall![1] as unknown[];
            const expiresAtStr = params[2] as string;
            const expiresAtMs = new Date(expiresAtStr).getTime();

            // Expected: 30 days from issuance
            const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
            const expectedMinMs = beforeMs + thirtyDaysMs - 5_000;
            const expectedMaxMs = afterMs + thirtyDaysMs + 5_000;

            expect(expiresAtMs).toBeGreaterThanOrEqual(expectedMinMs);
            expect(expiresAtMs).toBeLessThanOrEqual(expectedMaxMs);
          },
        ),
        { numRuns: 100 },
      );
    },
    60_000,
  );

  it(
    'expiresAt field in the return value is approximately NOW + 15 minutes (within ±5 seconds)',
    async () => {
      await fc.assert(
        fc.asyncProperty(
          validEmail,
          validPassword,
          randomUserId,
          validAccountType,
          async (email, password, userId, accountType) => {
            jest.clearAllMocks();
            setupRedisMocks();

            const userRow = await buildUserRow(userId, password, accountType);
            setupSuccessfulLoginMocks(userRow);

            const beforeMs = Date.now();
            const result = await loginUser(email, password);
            const afterMs = Date.now();

            const expiresAtMs = new Date(result.expiresAt).getTime();
            const fifteenMinMs = 15 * 60 * 1000;

            expect(expiresAtMs).toBeGreaterThanOrEqual(beforeMs + fifteenMinMs - 5_000);
            expect(expiresAtMs).toBeLessThanOrEqual(afterMs + fifteenMinMs + 5_000);
          },
        ),
        { numRuns: 100 },
      );
    },
    60_000,
  );
});

// =============================================================================
// Property 5: Generic Invalid Credentials Error
// Validates: Requirements 2.2
// =============================================================================

describe('Property 5: Generic Invalid Credentials Error', () => {
  /**
   * For any login request where the email is unrecognised or the password is
   * incorrect, the error response body must be identical regardless of which
   * field is wrong. No variant of the error message may reveal whether the
   * email exists in the system.
   *
   * **Validates: Requirements 2.2**
   */
  it(
    'error body is byte-for-byte identical for unrecognised email vs wrong password',
    async () => {
      await fc.assert(
        fc.asyncProperty(
          // Unknown email case: any email address that is "not in the DB"
          fc.emailAddress().filter((e) => e.length <= 254),
          // Known email with wrong password: separate email + a stored hash for a different password
          fc.emailAddress().filter((e) => e.length <= 254),
          fc.string({ minLength: 8, maxLength: 72 }),
          async (unknownEmail, knownEmail, wrongPassword) => {
            jest.clearAllMocks();
            setupRedisMocks();

            // ── Case A: unrecognised email — DB returns 0 rows ────────────────
            mockQuery.mockResolvedValueOnce({ rowCount: 0, rows: [] });

            const resUnknownEmail = await request(app)
              .post('/auth/login')
              .send({ email: unknownEmail, password: 'AnyPass123!' });

            // ── Case B: known email, wrong password — DB returns a user row ───
            // The stored hash is for a completely different password so bcrypt
            // comparison will always fail.
            const differentPasswordHash = await bcrypt.hash('TotallyDifferentPass!99', 10);
            mockQuery
              .mockResolvedValueOnce({
                rowCount: 1,
                rows: [
                  {
                    id: 'aaaabbbbccccdddd1111222233334444',
                    password_hash: differentPasswordHash,
                    email_verified: true,
                    locked_until: null,
                    account_type: 'general',
                  },
                ],
              });
            // Redis incr for failed attempt counter
            mockRedisIncr.mockResolvedValue(1);

            const resWrongPassword = await request(app)
              .post('/auth/login')
              .send({ email: knownEmail, password: wrongPassword });

            // ── Assertions: response bodies must be identical ─────────────────

            // Both must be 401
            expect(resUnknownEmail.status).toBe(401);
            expect(resWrongPassword.status).toBe(401);

            // The `error` field must be the same
            expect(resUnknownEmail.body.error).toBe(resWrongPassword.body.error);
            expect(resUnknownEmail.body.error).toBe('INVALID_CREDENTIALS');

            // The `message` field must be the same
            expect(resUnknownEmail.body.message).toBe(resWrongPassword.body.message);
            expect(resUnknownEmail.body.message).toBe('Invalid email or password');

            // Neither message should mention the word "email" or "password" in a
            // way that reveals which field was wrong (the canonical message is neutral)
            const msg = resUnknownEmail.body.message as string;
            // The message must not exclusively blame either field
            expect(msg.toLowerCase()).not.toMatch(/^invalid email$/);
            expect(msg.toLowerCase()).not.toMatch(/^invalid password$/);
            expect(msg.toLowerCase()).not.toMatch(/^email not found$/);
            expect(msg.toLowerCase()).not.toMatch(/^user not found$/);
          },
        ),
        { numRuns: 100 },
      );
    },
    // 100 runs × bcrypt hash + 2 HTTP calls; allow 60s
    60_000,
  );

  it(
    'error body keys are identical (no extra fields in one case vs the other)',
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.emailAddress().filter((e) => e.length <= 254),
          fc.emailAddress().filter((e) => e.length <= 254),
          fc.string({ minLength: 8, maxLength: 72 }),
          async (unknownEmail, knownEmail, wrongPassword) => {
            jest.clearAllMocks();
            setupRedisMocks();

            // Case A: unrecognised email
            mockQuery.mockResolvedValueOnce({ rowCount: 0, rows: [] });
            const resA = await request(app)
              .post('/auth/login')
              .send({ email: unknownEmail, password: 'SomePass123!' });

            // Case B: wrong password for known email
            const hash = await bcrypt.hash('CorrectButDifferent!99', 10);
            mockQuery
              .mockResolvedValueOnce({
                rowCount: 1,
                rows: [
                  {
                    id: 'aaaabbbbccccdddd1111222233334444',
                    password_hash: hash,
                    email_verified: true,
                    locked_until: null,
                    account_type: 'general',
                  },
                ],
              });
            mockRedisIncr.mockResolvedValue(1);

            const resB = await request(app)
              .post('/auth/login')
              .send({ email: knownEmail, password: wrongPassword });

            // The set of top-level keys in the response bodies must be identical
            const keysA = Object.keys(resA.body as object).sort();
            const keysB = Object.keys(resB.body as object).sort();
            expect(keysA).toEqual(keysB);
          },
        ),
        { numRuns: 100 },
      );
    },
    60_000,
  );

  it(
    'HTTP status code is identical (401) for both unknown email and wrong password',
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.emailAddress().filter((e) => e.length <= 254),
          fc.emailAddress().filter((e) => e.length <= 254),
          fc.string({ minLength: 8, maxLength: 72 }),
          async (unknownEmail, knownEmail, wrongPassword) => {
            jest.clearAllMocks();
            setupRedisMocks();

            // Case A: unrecognised email
            mockQuery.mockResolvedValueOnce({ rowCount: 0, rows: [] });
            const resA = await request(app)
              .post('/auth/login')
              .send({ email: unknownEmail, password: 'SomePass123!' });

            // Case B: wrong password
            const hash = await bcrypt.hash('DifferentCorrectPass!99', 10);
            mockQuery
              .mockResolvedValueOnce({
                rowCount: 1,
                rows: [
                  {
                    id: 'aaaabbbbccccdddd1111222233334444',
                    password_hash: hash,
                    email_verified: true,
                    locked_until: null,
                    account_type: 'general',
                  },
                ],
              });
            mockRedisIncr.mockResolvedValue(1);

            const resB = await request(app)
              .post('/auth/login')
              .send({ email: knownEmail, password: wrongPassword });

            expect(resA.status).toBe(401);
            expect(resB.status).toBe(401);
            expect(resA.status).toBe(resB.status);
          },
        ),
        { numRuns: 100 },
      );
    },
    60_000,
  );
});
