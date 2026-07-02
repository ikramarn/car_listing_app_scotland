/**
 * Unit tests for POST /auth/refresh and POST /auth/logout
 *
 * Strategy:
 *  - Mock pg pool (db.ts) — no real database
 *  - Mock ioredis — not used in these flows but imported transitively
 *  - Exercise via the Express app (supertest)
 *
 * Requirements: 2.4, 2.5
 */

import request from 'supertest';
import crypto from 'crypto';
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

// ── Provide a real RSA keypair for JWT signing ────────────────────────────────
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
process.env['JWT_PRIVATE_KEY'] = privateKey;
export { publicKey };

// ── Constants ─────────────────────────────────────────────────────────────────

const USER_ID = 'refresh-test-uuid-1111-2222-333333333333';
const TOKEN_ROW_ID = 'token-row-uuid-aaaa-bbbb-cccccccccccc';

/** A raw 64-char hex refresh token used in tests */
const RAW_REFRESH_TOKEN = 'a'.repeat(64);

/** Pre-computed SHA-256 hash of RAW_REFRESH_TOKEN */
const TOKEN_HASH = crypto.createHash('sha256').update(RAW_REFRESH_TOKEN).digest('hex');

beforeEach(() => {
  jest.clearAllMocks();
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /auth/refresh
// ─────────────────────────────────────────────────────────────────────────────

describe('POST /auth/refresh', () => {

  /**
   * Happy path: valid, non-revoked, non-expired token → 200 with new token pair
   */
  describe('valid refresh token', () => {
    it('returns 200 with new accessToken, refreshToken, and expiresAt', async () => {
      const futureExpiry = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

      mockQuery
        // 1. SELECT refresh_tokens WHERE token_hash = $1
        .mockResolvedValueOnce({
          rowCount: 1,
          rows: [{
            id: TOKEN_ROW_ID,
            user_id: USER_ID,
            expires_at: futureExpiry,
            revoked_at: null,
          }],
        })
        // 2. SELECT users WHERE id = $1
        .mockResolvedValueOnce({
          rowCount: 1,
          rows: [{
            id: USER_ID,
            account_type: 'general',
            email_verified: true,
          }],
        })
        // 3. UPDATE refresh_tokens SET revoked_at (revoke old)
        .mockResolvedValueOnce({ rowCount: 1, rows: [] })
        // 4. INSERT refresh_tokens (new token)
        .mockResolvedValueOnce({ rowCount: 1, rows: [] });

      const res = await request(app)
        .post('/auth/refresh')
        .send({ refreshToken: RAW_REFRESH_TOKEN });

      expect(res.status).toBe(200);
      expect(typeof res.body.accessToken).toBe('string');
      expect(res.body.accessToken.length).toBeGreaterThan(0);
      expect(typeof res.body.refreshToken).toBe('string');
      expect(res.body.refreshToken.length).toBe(64);
      // new token must differ from original
      expect(res.body.refreshToken).not.toBe(RAW_REFRESH_TOKEN);
      expect(typeof res.body.expiresAt).toBe('string');
    });

    it('new access token is a valid RS256 JWT with correct claims', async () => {
      const futureExpiry = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

      mockQuery
        .mockResolvedValueOnce({
          rowCount: 1,
          rows: [{ id: TOKEN_ROW_ID, user_id: USER_ID, expires_at: futureExpiry, revoked_at: null }],
        })
        .mockResolvedValueOnce({
          rowCount: 1,
          rows: [{ id: USER_ID, account_type: 'trader', email_verified: true }],
        })
        .mockResolvedValueOnce({ rowCount: 1, rows: [] })
        .mockResolvedValueOnce({ rowCount: 1, rows: [] });

      const res = await request(app)
        .post('/auth/refresh')
        .send({ refreshToken: RAW_REFRESH_TOKEN });

      expect(res.status).toBe(200);

      const jwt = require('jsonwebtoken') as typeof import('jsonwebtoken');
      const decoded = jwt.verify(res.body.accessToken as string, publicKey, {
        algorithms: ['RS256'],
      }) as Record<string, unknown>;

      expect(decoded['userId']).toBe(USER_ID);
      expect(decoded['accountType']).toBe('trader');
      expect(decoded['emailVerified']).toBe(true);
    });

    it('revokes the old token (UPDATE refresh_tokens SET revoked_at)', async () => {
      const futureExpiry = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

      mockQuery
        .mockResolvedValueOnce({
          rowCount: 1,
          rows: [{ id: TOKEN_ROW_ID, user_id: USER_ID, expires_at: futureExpiry, revoked_at: null }],
        })
        .mockResolvedValueOnce({
          rowCount: 1,
          rows: [{ id: USER_ID, account_type: 'general', email_verified: true }],
        })
        .mockResolvedValueOnce({ rowCount: 1, rows: [] })
        .mockResolvedValueOnce({ rowCount: 1, rows: [] });

      await request(app)
        .post('/auth/refresh')
        .send({ refreshToken: RAW_REFRESH_TOKEN });

      // Find the UPDATE call that revokes the old token
      const revokeCall = mockQuery.mock.calls.find((c) => {
        const sql = (c[0] as string).toLowerCase();
        return sql.includes('update') && sql.includes('revoked_at');
      });
      expect(revokeCall).toBeDefined();
      // Should have been called with the old token row ID
      expect(revokeCall![1]).toContain(TOKEN_ROW_ID);
    });

    it('expiresAt is approximately 15 minutes from now', async () => {
      const futureExpiry = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

      mockQuery
        .mockResolvedValueOnce({
          rowCount: 1,
          rows: [{ id: TOKEN_ROW_ID, user_id: USER_ID, expires_at: futureExpiry, revoked_at: null }],
        })
        .mockResolvedValueOnce({
          rowCount: 1,
          rows: [{ id: USER_ID, account_type: 'general', email_verified: true }],
        })
        .mockResolvedValueOnce({ rowCount: 1, rows: [] })
        .mockResolvedValueOnce({ rowCount: 1, rows: [] });

      const res = await request(app)
        .post('/auth/refresh')
        .send({ refreshToken: RAW_REFRESH_TOKEN });

      expect(res.status).toBe(200);
      const expiresAt = new Date(res.body.expiresAt as string);
      const nowMs = Date.now();
      expect(expiresAt.getTime()).toBeGreaterThan(nowMs + 14 * 60 * 1000);
      expect(expiresAt.getTime()).toBeLessThan(nowMs + 16 * 60 * 1000);
    });
  });

  /**
   * Revoked token → 401 INVALID_REFRESH_TOKEN
   */
  describe('revoked (used) token', () => {
    it('returns 401 INVALID_REFRESH_TOKEN', async () => {
      const futureExpiry = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      const revokedAt = new Date(Date.now() - 60 * 1000); // revoked 1 min ago

      mockQuery.mockResolvedValueOnce({
        rowCount: 1,
        rows: [{
          id: TOKEN_ROW_ID,
          user_id: USER_ID,
          expires_at: futureExpiry,
          revoked_at: revokedAt,
        }],
      });

      const res = await request(app)
        .post('/auth/refresh')
        .send({ refreshToken: RAW_REFRESH_TOKEN });

      expect(res.status).toBe(401);
      expect(res.body.error).toBe('INVALID_REFRESH_TOKEN');
    });
  });

  /**
   * Expired token → 401 INVALID_REFRESH_TOKEN
   */
  describe('expired token', () => {
    it('returns 401 INVALID_REFRESH_TOKEN', async () => {
      const pastExpiry = new Date(Date.now() - 60 * 1000); // expired 1 min ago

      mockQuery.mockResolvedValueOnce({
        rowCount: 1,
        rows: [{
          id: TOKEN_ROW_ID,
          user_id: USER_ID,
          expires_at: pastExpiry,
          revoked_at: null,
        }],
      });

      const res = await request(app)
        .post('/auth/refresh')
        .send({ refreshToken: RAW_REFRESH_TOKEN });

      expect(res.status).toBe(401);
      expect(res.body.error).toBe('INVALID_REFRESH_TOKEN');
    });
  });

  /**
   * Token not found in DB → 401 INVALID_REFRESH_TOKEN
   */
  describe('token not found', () => {
    it('returns 401 INVALID_REFRESH_TOKEN', async () => {
      mockQuery.mockResolvedValueOnce({ rowCount: 0, rows: [] });

      const res = await request(app)
        .post('/auth/refresh')
        .send({ refreshToken: RAW_REFRESH_TOKEN });

      expect(res.status).toBe(401);
      expect(res.body.error).toBe('INVALID_REFRESH_TOKEN');
    });
  });

  /**
   * Missing refreshToken in body → 401
   */
  describe('missing refresh token', () => {
    it('returns 401 when refreshToken is absent', async () => {
      const res = await request(app)
        .post('/auth/refresh')
        .send({});

      expect(res.status).toBe(401);
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /auth/logout
// ─────────────────────────────────────────────────────────────────────────────

describe('POST /auth/logout', () => {

  /**
   * Valid logout → 200 and revokes the token
   */
  describe('valid logout', () => {
    it('returns 200 with logout message', async () => {
      // UPDATE refresh_tokens SET revoked_at
      mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [] });

      const res = await request(app)
        .post('/auth/logout')
        .send({ refreshToken: RAW_REFRESH_TOKEN });

      expect(res.status).toBe(200);
      expect(res.body.message).toBe('Logged out successfully');
    });

    it('calls UPDATE to revoke the correct token hash', async () => {
      mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [] });

      await request(app)
        .post('/auth/logout')
        .send({ refreshToken: RAW_REFRESH_TOKEN });

      expect(mockQuery).toHaveBeenCalledTimes(1);

      const [sql, params] = mockQuery.mock.calls[0] as [string, unknown[]];
      expect(sql.toLowerCase()).toContain('update');
      expect(sql.toLowerCase()).toContain('revoked_at');
      expect(params[0]).toBe(TOKEN_HASH);
    });
  });

  /**
   * Logout returns 200 even when no token is provided (graceful handling)
   */
  describe('missing refresh token', () => {
    it('returns 200 even when refreshToken is absent', async () => {
      const res = await request(app)
        .post('/auth/logout')
        .send({});

      expect(res.status).toBe(200);
      expect(res.body.message).toBe('Logged out successfully');
    });
  });
});
