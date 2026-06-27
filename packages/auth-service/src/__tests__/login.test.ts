/**
 * Unit tests for POST /auth/login
 *
 * Strategy:
 *  - Mock pg pool (db.ts) — no real database
 *  - Mock ioredis via jest.mock('ioredis') — no real Redis
 *  - Mock jsonwebtoken sign — deterministic tokens
 *  - Exercise loginUser() via the Express app (supertest)
 *
 * Requirements: 2.1, 2.2, 1.7
 */

import request from 'supertest';
import crypto from 'crypto';
import { app } from '../app';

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

// ── Provide a real RSA keypair for JWT signing in tests ────────────────────────
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

// Expose the private key via env var so loadPrivateKey() in auth.service picks it up
process.env['JWT_PRIVATE_KEY'] = privateKey;

// Export the public key for token verification assertions
export { publicKey };

// ── Import Redis mock helpers after jest.mock('ioredis') ──────────────────────
// ioredis is auto-mocked; we need to control its instance methods.
import Redis from 'ioredis';

const mockRedisIncr = jest.fn();
const mockRedisExpire = jest.fn();
const mockRedisDel = jest.fn();

// ioredis default export is a class; mock its prototype methods
(Redis as unknown as { prototype: Record<string, jest.Mock> }).prototype.incr = mockRedisIncr;
(Redis as unknown as { prototype: Record<string, jest.Mock> }).prototype.expire = mockRedisExpire;
(Redis as unknown as { prototype: Record<string, jest.Mock> }).prototype.del = mockRedisDel;
(Redis as unknown as { prototype: Record<string, jest.Mock> }).prototype.on = jest.fn();

// ── Import the redis singleton AFTER mocking, to reset it between tests ───────
import { setRedisClient } from '../redis';

// ── Helpers ───────────────────────────────────────────────────────────────────

const USER_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

/** A valid bcrypt hash of "CorrectPass1" (pre-computed, cost 10) */
// We use bcrypt.hash at runtime to avoid hard-coded hashes breaking across bcrypt versions.
import bcrypt from 'bcrypt';

let HASHED_PASSWORD: string;

beforeAll(async () => {
  HASHED_PASSWORD = await bcrypt.hash('CorrectPass1', 10);
});

/**
 * Default verified, unlocked user row returned by pool.query.
 */
function userRow(overrides: Partial<{
  id: string;
  password_hash: string;
  email_verified: boolean;
  locked_until: Date | null;
  account_type: string;
}> = {}) {
  return {
    id: USER_ID,
    password_hash: HASHED_PASSWORD,
    email_verified: true,
    locked_until: null,
    account_type: 'general',
    ...overrides,
  };
}

/**
 * Sets up mock query sequence for a successful login:
 *  1st call — SELECT user row
 *  2nd call — INSERT refresh_tokens
 *  3rd call — INSERT auth_events
 */
function setupLoginMocks(user = userRow()) {
  mockQuery
    .mockResolvedValueOnce({ rowCount: 1, rows: [user] })   // SELECT users
    .mockResolvedValueOnce({ rowCount: 1, rows: [] })        // INSERT refresh_tokens
    .mockResolvedValueOnce({ rowCount: 1, rows: [] });       // INSERT auth_events
}

/**
 * Sets up a fresh mock Redis instance on the singleton before each test.
 */
function setupRedisMocks() {
  mockRedisIncr.mockResolvedValue(1);
  mockRedisExpire.mockResolvedValue(1);
  mockRedisDel.mockResolvedValue(1);

  // Re-inject a fresh mock instance into the singleton so each test starts clean
  const mockInstance = new Redis();
  setRedisClient(mockInstance);
}

beforeEach(() => {
  jest.clearAllMocks();
  setupRedisMocks();
});

// ── Test suite ────────────────────────────────────────────────────────────────

describe('POST /auth/login', () => {

  // ── Happy path ──────────────────────────────────────────────────────────────
  describe('valid credentials, verified account', () => {
    it('returns 200 with accessToken, refreshToken, and expiresAt', async () => {
      setupLoginMocks();

      const res = await request(app)
        .post('/auth/login')
        .send({ email: 'alice@example.com', password: 'CorrectPass1' });

      expect(res.status).toBe(200);
      expect(typeof res.body.accessToken).toBe('string');
      expect(res.body.accessToken.length).toBeGreaterThan(0);
      expect(typeof res.body.refreshToken).toBe('string');
      expect(res.body.refreshToken.length).toBe(64); // 32 bytes → 64 hex chars
      expect(typeof res.body.expiresAt).toBe('string');
      // expiresAt should be a valid ISO date approximately 15 min from now
      const expiresAt = new Date(res.body.expiresAt as string);
      const nowMs = Date.now();
      expect(expiresAt.getTime()).toBeGreaterThan(nowMs + 14 * 60 * 1000);
      expect(expiresAt.getTime()).toBeLessThan(nowMs + 16 * 60 * 1000);
    });

    it('access token is a valid RS256 JWT with correct claims', async () => {
      setupLoginMocks();

      const res = await request(app)
        .post('/auth/login')
        .send({ email: 'alice@example.com', password: 'CorrectPass1' });

      expect(res.status).toBe(200);

      // Verify signature and decode claims
      const jwt = require('jsonwebtoken') as typeof import('jsonwebtoken');
      const decoded = jwt.verify(res.body.accessToken as string, publicKey, {
        algorithms: ['RS256'],
      }) as Record<string, unknown>;

      expect(decoded['userId']).toBe(USER_ID);
      expect(decoded['accountType']).toBe('general');
      expect(decoded['emailVerified']).toBe(true);
    });

    it('clears the Redis failed_login counter on success', async () => {
      setupLoginMocks();

      await request(app)
        .post('/auth/login')
        .send({ email: 'alice@example.com', password: 'CorrectPass1' });

      expect(mockRedisDel).toHaveBeenCalledWith(`failed_login:${USER_ID}`);
    });

    it('records a login_ok event in auth_events', async () => {
      setupLoginMocks();

      await request(app)
        .post('/auth/login')
        .send({ email: 'alice@example.com', password: 'CorrectPass1' });

      const lastCall = mockQuery.mock.calls[mockQuery.mock.calls.length - 1];
      const sql = (lastCall[0] as string).toLowerCase();
      expect(sql).toContain('auth_events');
      expect(sql).toContain('login_ok');
    });
  });

  // ── Unrecognised email ──────────────────────────────────────────────────────
  describe('unrecognised email', () => {
    it('returns 401 INVALID_CREDENTIALS', async () => {
      // Simulate no user found
      mockQuery.mockResolvedValueOnce({ rowCount: 0, rows: [] });

      const res = await request(app)
        .post('/auth/login')
        .send({ email: 'nobody@example.com', password: 'AnyPass123' });

      expect(res.status).toBe(401);
      expect(res.body.error).toBe('INVALID_CREDENTIALS');
      expect(res.body.message).toBe('Invalid email or password');
    });
  });

  // ── Wrong password ──────────────────────────────────────────────────────────
  describe('wrong password', () => {
    it('returns 401 INVALID_CREDENTIALS with identical body to unrecognised email', async () => {
      // Provide a valid user but wrong password
      mockQuery.mockResolvedValueOnce({
        rowCount: 1,
        rows: [userRow({ password_hash: HASHED_PASSWORD })],
      });
      mockRedisIncr.mockResolvedValue(1);

      const res = await request(app)
        .post('/auth/login')
        .send({ email: 'alice@example.com', password: 'WrongPassword!' });

      expect(res.status).toBe(401);
      expect(res.body.error).toBe('INVALID_CREDENTIALS');
      expect(res.body.message).toBe('Invalid email or password');
    });

    it('error body is identical for unrecognised email and wrong password (Req 2.2)', async () => {
      // Unknown email
      mockQuery.mockResolvedValueOnce({ rowCount: 0, rows: [] });
      const resUnknown = await request(app)
        .post('/auth/login')
        .send({ email: 'nobody@example.com', password: 'AnyPass123' });

      // Wrong password
      mockQuery.mockResolvedValueOnce({
        rowCount: 1,
        rows: [userRow({ password_hash: HASHED_PASSWORD })],
      });
      mockRedisIncr.mockResolvedValue(1);
      const resWrongPw = await request(app)
        .post('/auth/login')
        .send({ email: 'alice@example.com', password: 'WrongPassword!' });

      // Both should have the same error and message fields
      expect(resUnknown.body.error).toBe(resWrongPw.body.error);
      expect(resUnknown.body.message).toBe(resWrongPw.body.message);
    });
  });

  // ── Unverified email ────────────────────────────────────────────────────────
  describe('unverified email', () => {
    it('returns 403 EMAIL_NOT_VERIFIED', async () => {
      mockQuery.mockResolvedValueOnce({
        rowCount: 1,
        rows: [userRow({ email_verified: false })],
      });

      const res = await request(app)
        .post('/auth/login')
        .send({ email: 'unverified@example.com', password: 'CorrectPass1' });

      expect(res.status).toBe(403);
      expect(res.body.error).toBe('EMAIL_NOT_VERIFIED');
      expect(res.body.message).toBe('Please verify your email before logging in.');
    });
  });

  // ── Locked account ──────────────────────────────────────────────────────────
  describe('locked account', () => {
    it('returns 423 ACCOUNT_LOCKED when locked_until is in the future', async () => {
      const lockUntil = new Date(Date.now() + 10 * 60 * 1000); // 10 min from now
      mockQuery.mockResolvedValueOnce({
        rowCount: 1,
        rows: [userRow({ locked_until: lockUntil })],
      });

      const res = await request(app)
        .post('/auth/login')
        .send({ email: 'locked@example.com', password: 'CorrectPass1' });

      expect(res.status).toBe(423);
      expect(res.body.error).toBe('ACCOUNT_LOCKED');
      expect(typeof res.body.message).toBe('string');
      expect(res.body.message).toContain('locked');
    });

    it('returns 423 ACCOUNT_LOCKED on the 5th failed attempt and locks the account', async () => {
      // First SELECT returns a valid, unlocked user
      mockQuery
        .mockResolvedValueOnce({
          rowCount: 1,
          rows: [userRow({ password_hash: HASHED_PASSWORD })],
        })
        // UPDATE users SET locked_until ...
        .mockResolvedValueOnce({ rowCount: 1, rows: [] });

      // Redis incr returns 5 (threshold)
      mockRedisIncr.mockResolvedValue(5);

      const res = await request(app)
        .post('/auth/login')
        .send({ email: 'alice@example.com', password: 'WrongPassword!' });

      expect(res.status).toBe(423);
      expect(res.body.error).toBe('ACCOUNT_LOCKED');
      // The DB should have been updated to set locked_until
      const updateCall = mockQuery.mock.calls.find((c) =>
        (c[0] as string).toLowerCase().includes('locked_until'),
      );
      expect(updateCall).toBeDefined();
    });
  });

  // ── Missing fields ──────────────────────────────────────────────────────────
  describe('missing fields', () => {
    it('returns 422 VALIDATION_ERROR when email is missing', async () => {
      const res = await request(app)
        .post('/auth/login')
        .send({ password: 'SomePass1' });

      expect(res.status).toBe(422);
      expect(res.body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 422 VALIDATION_ERROR when password is missing', async () => {
      const res = await request(app)
        .post('/auth/login')
        .send({ email: 'alice@example.com' });

      expect(res.status).toBe(422);
      expect(res.body.error).toBe('VALIDATION_ERROR');
    });
  });
});
