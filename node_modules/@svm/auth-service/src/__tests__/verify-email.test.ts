/**
 * Unit tests for GET /auth/verify-email and POST /auth/resend-verification
 *
 * Strategy:
 *  - Mock the pg pool (db.ts) — no real DB connection required
 *  - Mock email.service.ts    — no SMTP required
 *  - Exercise via the Express app using supertest
 *
 * Requirements covered: 1.6, 1.7, 1.8
 */

import request from 'supertest';
import crypto from 'crypto';
import { app } from '../app';

// ── Mock pg pool ──────────────────────────────────────────────────────────────
const mockQuery = jest.fn();
jest.mock('../db', () => ({
  pool: {
    query: (...args: unknown[]) => mockQuery(...args),
  },
}));

// ── Mock email service ────────────────────────────────────────────────────────
const mockSendVerificationEmail = jest.fn();
jest.mock('../email/email.service', () => ({
  sendVerificationEmail: (...args: unknown[]) => mockSendVerificationEmail(...args),
}));

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Generate a fresh 32-byte hex token and its SHA-256 hash */
function makeToken() {
  const raw = crypto.randomBytes(32).toString('hex'); // 64-char hex
  const hash = crypto.createHash('sha256').update(raw).digest('hex');
  return { raw, hash };
}

/** A future expiry date — always valid */
const FUTURE = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

/** A past expiry date — always expired */
const PAST = new Date(Date.now() - 1000).toISOString();

const MOCK_USER_ID = 'user-uuid-1234';
const MOCK_TOKEN_ID = 'token-uuid-5678';

beforeEach(() => {
  jest.clearAllMocks();
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /auth/verify-email
// ─────────────────────────────────────────────────────────────────────────────

describe('GET /auth/verify-email', () => {
  // ── Happy path ──────────────────────────────────────────────────────────────
  describe('valid, unexpired, unused token', () => {
    it('returns 200 with success message', async () => {
      const { raw } = makeToken();

      // SELECT token row — found, not expired, not used
      mockQuery
        .mockResolvedValueOnce({
          rowCount: 1,
          rows: [
            {
              id: MOCK_TOKEN_ID,
              user_id: MOCK_USER_ID,
              expires_at: FUTURE,
              used_at: null,
            },
          ],
        })
        // UPDATE email_verification_tokens SET used_at
        .mockResolvedValueOnce({ rowCount: 1 })
        // UPDATE users SET email_verified
        .mockResolvedValueOnce({ rowCount: 1 });

      const res = await request(app).get(`/auth/verify-email?token=${raw}`);

      expect(res.status).toBe(200);
      expect(res.body.message).toBe('Email verified successfully. You can now log in.');
    });

    it('updates token used_at and sets user email_verified = true', async () => {
      const { raw } = makeToken();

      mockQuery
        .mockResolvedValueOnce({
          rowCount: 1,
          rows: [{ id: MOCK_TOKEN_ID, user_id: MOCK_USER_ID, expires_at: FUTURE, used_at: null }],
        })
        .mockResolvedValueOnce({ rowCount: 1 })
        .mockResolvedValueOnce({ rowCount: 1 });

      await request(app).get(`/auth/verify-email?token=${raw}`);

      // 2nd query should UPDATE email_verification_tokens
      const updateTokenCall = mockQuery.mock.calls[1];
      expect((updateTokenCall[0] as string).toLowerCase()).toContain(
        'update email_verification_tokens',
      );
      expect(updateTokenCall[1]).toEqual([MOCK_TOKEN_ID]);

      // 3rd query should UPDATE users
      const updateUserCall = mockQuery.mock.calls[2];
      expect((updateUserCall[0] as string).toLowerCase()).toContain('update users');
      expect(updateUserCall[1]).toEqual([MOCK_USER_ID]);
    });
  });

  // ── Missing token ───────────────────────────────────────────────────────────
  describe('missing token query param', () => {
    it('returns 400 INVALID_VERIFICATION_LINK when token is absent', async () => {
      const res = await request(app).get('/auth/verify-email');

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('INVALID_VERIFICATION_LINK');
    });

    it('returns 400 INVALID_VERIFICATION_LINK when token is empty string', async () => {
      const res = await request(app).get('/auth/verify-email?token=');

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('INVALID_VERIFICATION_LINK');
    });
  });

  // ── Token not found ─────────────────────────────────────────────────────────
  describe('token not found in DB', () => {
    it('returns 400 INVALID_VERIFICATION_LINK', async () => {
      const { raw } = makeToken();

      mockQuery.mockResolvedValueOnce({ rowCount: 0, rows: [] });

      const res = await request(app).get(`/auth/verify-email?token=${raw}`);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('INVALID_VERIFICATION_LINK');
      expect(res.body.message).toBe(
        'Verification link is invalid or has already been used',
      );
    });

    it('does not attempt to update any rows when token is not found', async () => {
      const { raw } = makeToken();

      mockQuery.mockResolvedValueOnce({ rowCount: 0, rows: [] });

      await request(app).get(`/auth/verify-email?token=${raw}`);

      // Only the SELECT should have been called
      expect(mockQuery).toHaveBeenCalledTimes(1);
    });
  });

  // ── Token expired ───────────────────────────────────────────────────────────
  describe('expired token', () => {
    it('returns 400 INVALID_VERIFICATION_LINK with expiry message', async () => {
      const { raw } = makeToken();

      mockQuery.mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          { id: MOCK_TOKEN_ID, user_id: MOCK_USER_ID, expires_at: PAST, used_at: null },
        ],
      });

      const res = await request(app).get(`/auth/verify-email?token=${raw}`);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('INVALID_VERIFICATION_LINK');
      expect(res.body.message).toBe(
        'Verification link has expired. Please request a new one.',
      );
    });

    it('does not update token or user when token has expired', async () => {
      const { raw } = makeToken();

      mockQuery.mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ id: MOCK_TOKEN_ID, user_id: MOCK_USER_ID, expires_at: PAST, used_at: null }],
      });

      await request(app).get(`/auth/verify-email?token=${raw}`);

      expect(mockQuery).toHaveBeenCalledTimes(1);
    });
  });

  // ── Token already used ──────────────────────────────────────────────────────
  describe('already-used token', () => {
    it('returns 400 INVALID_VERIFICATION_LINK with already-used message', async () => {
      const { raw } = makeToken();
      const usedAt = new Date(Date.now() - 3600_000).toISOString();

      mockQuery.mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: MOCK_TOKEN_ID,
            user_id: MOCK_USER_ID,
            expires_at: FUTURE,
            used_at: usedAt,
          },
        ],
      });

      const res = await request(app).get(`/auth/verify-email?token=${raw}`);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('INVALID_VERIFICATION_LINK');
      expect(res.body.message).toBe('Verification link has already been used.');
    });

    it('does not update token or user when token is already used', async () => {
      const { raw } = makeToken();
      const usedAt = new Date(Date.now() - 3600_000).toISOString();

      mockQuery.mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ id: MOCK_TOKEN_ID, user_id: MOCK_USER_ID, expires_at: FUTURE, used_at: usedAt }],
      });

      await request(app).get(`/auth/verify-email?token=${raw}`);

      expect(mockQuery).toHaveBeenCalledTimes(1);
    });
  });

  // ── Error response shape ────────────────────────────────────────────────────
  describe('error response format', () => {
    it('includes correlationId in error responses', async () => {
      const res = await request(app)
        .get('/auth/verify-email')
        .set('X-Correlation-ID', 'trace-xyz');

      expect(res.body.correlationId).toBe('trace-xyz');
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /auth/resend-verification
// ─────────────────────────────────────────────────────────────────────────────

describe('POST /auth/resend-verification', () => {
  // ── Always 200 ──────────────────────────────────────────────────────────────
  it('returns 200 when user exists and is unverified', async () => {
    mockQuery
      // SELECT user
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: MOCK_USER_ID,
            display_name: 'Alice',
            email: 'alice@example.com',
            email_verified: false,
          },
        ],
      })
      // INSERT email_verification_tokens
      .mockResolvedValueOnce({ rowCount: 1 });

    mockSendVerificationEmail.mockResolvedValue(undefined);

    const res = await request(app)
      .post('/auth/resend-verification')
      .send({ email: 'alice@example.com' });

    expect(res.status).toBe(200);
  });

  it('returns 200 when email is NOT registered (no enumeration)', async () => {
    mockQuery.mockResolvedValueOnce({ rowCount: 0, rows: [] });

    const res = await request(app)
      .post('/auth/resend-verification')
      .send({ email: 'nobody@example.com' });

    expect(res.status).toBe(200);
    expect(mockSendVerificationEmail).not.toHaveBeenCalled();
  });

  it('returns 200 when user is already verified (no enumeration)', async () => {
    mockQuery.mockResolvedValueOnce({
      rowCount: 1,
      rows: [
        {
          id: MOCK_USER_ID,
          display_name: 'Alice',
          email: 'alice@example.com',
          email_verified: true,
        },
      ],
    });

    const res = await request(app)
      .post('/auth/resend-verification')
      .send({ email: 'alice@example.com' });

    expect(res.status).toBe(200);
    expect(mockSendVerificationEmail).not.toHaveBeenCalled();
  });

  it('returns 200 even when no email body is provided', async () => {
    const res = await request(app).post('/auth/resend-verification').send({});

    expect(res.status).toBe(200);
  });

  // ── Sends email for unverified user ────────────────────────────────────────
  it('calls sendVerificationEmail for unverified user', async () => {
    mockQuery
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: MOCK_USER_ID,
            display_name: 'Bob',
            email: 'bob@example.com',
            email_verified: false,
          },
        ],
      })
      .mockResolvedValueOnce({ rowCount: 1 });

    mockSendVerificationEmail.mockResolvedValue(undefined);

    await request(app)
      .post('/auth/resend-verification')
      .send({ email: 'bob@example.com' });

    expect(mockSendVerificationEmail).toHaveBeenCalledTimes(1);
    const callArg = mockSendVerificationEmail.mock.calls[0][0] as {
      toEmail: string;
      displayName: string;
      rawToken: string;
    };
    expect(callArg.toEmail).toBe('bob@example.com');
    expect(callArg.displayName).toBe('Bob');
    expect(typeof callArg.rawToken).toBe('string');
    expect(callArg.rawToken.length).toBe(64); // 32 bytes → 64 hex chars
  });

  // ── New token inserted ──────────────────────────────────────────────────────
  it('inserts a new token into email_verification_tokens', async () => {
    mockQuery
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: MOCK_USER_ID,
            display_name: 'Carol',
            email: 'carol@example.com',
            email_verified: false,
          },
        ],
      })
      .mockResolvedValueOnce({ rowCount: 1 });

    mockSendVerificationEmail.mockResolvedValue(undefined);

    await request(app)
      .post('/auth/resend-verification')
      .send({ email: 'carol@example.com' });

    const insertCall = mockQuery.mock.calls[1];
    expect((insertCall[0] as string).toLowerCase()).toContain('email_verification_tokens');
  });
});
