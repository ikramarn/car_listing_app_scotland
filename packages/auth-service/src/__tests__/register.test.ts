/**
 * Unit tests for POST /auth/register
 *
 * Strategy:
 *  - Mock the pg pool (db.ts) so no real database connection is needed
 *  - Mock email.service.ts so no SMTP is required
 *  - Exercise registerUser() directly and via the Express app
 */

import request from 'supertest';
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

const VALID_BODY = {
  email: 'alice@example.com',
  password: 'SecurePass1',
  display_name: 'Alice',
  account_type: 'general',
  privacy_consent: true,
  policy_version: 'v1.0',
};

/**
 * Sets up the default happy-path mock sequence for pool.query:
 *  1st call  → email uniqueness check  → 0 rows (email not taken)
 *  2nd call  → INSERT users            → returns id
 *  3rd call  → INSERT privacy_consents → ok
 *  4th call  → INSERT email_verification_tokens → ok
 *  5th call  → INSERT auth_events      → ok
 */
function setupHappyPathMocks(userId = 'uuid-1234') {
  mockQuery
    // 1. SELECT users WHERE email = $1
    .mockResolvedValueOnce({ rowCount: 0, rows: [] })
    // 2. INSERT INTO users
    .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: userId }] })
    // 3. INSERT INTO privacy_consents
    .mockResolvedValueOnce({ rowCount: 1, rows: [] })
    // 4. INSERT INTO email_verification_tokens
    .mockResolvedValueOnce({ rowCount: 1, rows: [] })
    // 5. INSERT INTO auth_events
    .mockResolvedValueOnce({ rowCount: 1, rows: [] });

  mockSendVerificationEmail.mockResolvedValue(undefined);
}

// ── Test suite ────────────────────────────────────────────────────────────────

beforeEach(() => {
  jest.clearAllMocks();
});

describe('POST /auth/register', () => {
  // ── Happy path ──────────────────────────────────────────────────────────────
  describe('valid input', () => {
    it('returns 201 with a userId on success', async () => {
      setupHappyPathMocks('test-user-id');

      const res = await request(app).post('/auth/register').send(VALID_BODY);

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ userId: 'test-user-id' });
    });

    it('calls sendVerificationEmail with the correct email', async () => {
      setupHappyPathMocks();

      await request(app).post('/auth/register').send(VALID_BODY);

      expect(mockSendVerificationEmail).toHaveBeenCalledTimes(1);
      const callArg = mockSendVerificationEmail.mock.calls[0][0] as {
        toEmail: string;
        displayName: string;
        rawToken: string;
      };
      expect(callArg.toEmail).toBe('alice@example.com');
      expect(callArg.displayName).toBe('Alice');
      expect(typeof callArg.rawToken).toBe('string');
      expect(callArg.rawToken.length).toBe(64); // 32 bytes → 64 hex chars
    });

    it('inserts a register event in auth_events', async () => {
      setupHappyPathMocks();

      await request(app).post('/auth/register').send(VALID_BODY);

      // 5th query call should be the auth_events INSERT
      const eventCall = mockQuery.mock.calls[4];
      const sql = (eventCall[0] as string).toLowerCase();
      expect(sql).toContain('auth_events');
      // 'register' is inlined as a literal in the SQL, not in the params array
      expect(sql).toContain('register');
    });

    it('accepts account_type "trader"', async () => {
      setupHappyPathMocks('trader-user');

      const res = await request(app)
        .post('/auth/register')
        .send({ ...VALID_BODY, account_type: 'trader' });

      expect(res.status).toBe(201);
    });

    it('echoes back the X-Correlation-ID header', async () => {
      setupHappyPathMocks();

      const res = await request(app)
        .post('/auth/register')
        .set('X-Correlation-ID', 'my-trace-id')
        .send(VALID_BODY);

      expect(res.headers['x-correlation-id']).toBe('my-trace-id');
    });
  });

  // ── Duplicate email ─────────────────────────────────────────────────────────
  describe('duplicate email', () => {
    it('returns 409 EMAIL_IN_USE when email already exists', async () => {
      mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'existing-id' }] });

      const res = await request(app).post('/auth/register').send(VALID_BODY);

      expect(res.status).toBe(409);
      expect(res.body.error).toBe('EMAIL_IN_USE');
    });

    it('does not call sendVerificationEmail on duplicate email', async () => {
      mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'existing-id' }] });

      await request(app).post('/auth/register').send(VALID_BODY);

      expect(mockSendVerificationEmail).not.toHaveBeenCalled();
    });
  });

  // ── Email validation ────────────────────────────────────────────────────────
  describe('email validation', () => {
    it('returns 422 VALIDATION_ERROR for missing email', async () => {
      const res = await request(app)
        .post('/auth/register')
        .send({ ...VALID_BODY, email: undefined });

      expect(res.status).toBe(422);
      expect(res.body.error).toBe('VALIDATION_ERROR');
      expect(res.body.field).toBe('email');
    });

    it('returns 422 VALIDATION_ERROR for malformed email', async () => {
      const res = await request(app)
        .post('/auth/register')
        .send({ ...VALID_BODY, email: 'not-an-email' });

      expect(res.status).toBe(422);
      expect(res.body.error).toBe('VALIDATION_ERROR');
      expect(res.body.field).toBe('email');
    });

    it('returns 422 VALIDATION_ERROR for email exceeding 254 characters', async () => {
      const longEmail = `${'a'.repeat(250)}@b.com`; // >254 chars
      const res = await request(app)
        .post('/auth/register')
        .send({ ...VALID_BODY, email: longEmail });

      expect(res.status).toBe(422);
      expect(res.body.field).toBe('email');
    });
  });

  // ── Password validation ─────────────────────────────────────────────────────
  describe('password validation', () => {
    it('returns 422 for missing password', async () => {
      const res = await request(app)
        .post('/auth/register')
        .send({ ...VALID_BODY, password: undefined });

      expect(res.status).toBe(422);
      expect(res.body.field).toBe('password');
    });

    it('returns 422 for password shorter than 8 characters', async () => {
      const res = await request(app)
        .post('/auth/register')
        .send({ ...VALID_BODY, password: 'Short1' }); // 6 chars

      expect(res.status).toBe(422);
      expect(res.body.error).toBe('VALIDATION_ERROR');
      expect(res.body.field).toBe('password');
    });

    it('accepts password of exactly 8 characters', async () => {
      setupHappyPathMocks();

      const res = await request(app)
        .post('/auth/register')
        .send({ ...VALID_BODY, password: 'Abcdefg1' }); // exactly 8

      expect(res.status).toBe(201);
    });

    it('returns 422 for password longer than 72 characters', async () => {
      const res = await request(app)
        .post('/auth/register')
        .send({ ...VALID_BODY, password: 'A'.repeat(73) });

      expect(res.status).toBe(422);
      expect(res.body.error).toBe('VALIDATION_ERROR');
      expect(res.body.field).toBe('password');
    });

    it('accepts password of exactly 72 characters', async () => {
      setupHappyPathMocks();

      const res = await request(app)
        .post('/auth/register')
        .send({ ...VALID_BODY, password: 'A'.repeat(72) });

      expect(res.status).toBe(201);
    });
  });

  // ── display_name validation ─────────────────────────────────────────────────
  describe('display_name validation', () => {
    it('returns 422 for missing display_name', async () => {
      const res = await request(app)
        .post('/auth/register')
        .send({ ...VALID_BODY, display_name: undefined });

      expect(res.status).toBe(422);
      expect(res.body.field).toBe('display_name');
    });

    it('returns 422 for display_name shorter than 2 characters', async () => {
      const res = await request(app)
        .post('/auth/register')
        .send({ ...VALID_BODY, display_name: 'A' }); // 1 char

      expect(res.status).toBe(422);
      expect(res.body.field).toBe('display_name');
    });

    it('accepts display_name of exactly 2 characters', async () => {
      setupHappyPathMocks();

      const res = await request(app)
        .post('/auth/register')
        .send({ ...VALID_BODY, display_name: 'Jo' });

      expect(res.status).toBe(201);
    });

    it('returns 422 for display_name longer than 50 characters', async () => {
      const res = await request(app)
        .post('/auth/register')
        .send({ ...VALID_BODY, display_name: 'A'.repeat(51) });

      expect(res.status).toBe(422);
      expect(res.body.field).toBe('display_name');
    });
  });

  // ── account_type validation ─────────────────────────────────────────────────
  describe('account_type validation', () => {
    it('returns 422 for missing account_type', async () => {
      const res = await request(app)
        .post('/auth/register')
        .send({ ...VALID_BODY, account_type: undefined });

      expect(res.status).toBe(422);
      expect(res.body.field).toBe('account_type');
    });

    it('returns 422 for invalid account_type "premium"', async () => {
      const res = await request(app)
        .post('/auth/register')
        .send({ ...VALID_BODY, account_type: 'premium' });

      expect(res.status).toBe(422);
      expect(res.body.error).toBe('VALIDATION_ERROR');
      expect(res.body.field).toBe('account_type');
    });

    it('returns 422 for account_type "General" (wrong case)', async () => {
      const res = await request(app)
        .post('/auth/register')
        .send({ ...VALID_BODY, account_type: 'General' });

      expect(res.status).toBe(422);
      expect(res.body.field).toBe('account_type');
    });

    it('returns 422 for account_type "TRADER" (upper case)', async () => {
      const res = await request(app)
        .post('/auth/register')
        .send({ ...VALID_BODY, account_type: 'TRADER' });

      expect(res.status).toBe(422);
      expect(res.body.field).toBe('account_type');
    });
  });

  // ── Error response format ───────────────────────────────────────────────────
  describe('error response format', () => {
    it('includes correlationId in error responses', async () => {
      const res = await request(app)
        .post('/auth/register')
        .set('X-Correlation-ID', 'trace-abc')
        .send({ ...VALID_BODY, email: 'bad-email' });

      expect(res.body.correlationId).toBe('trace-abc');
    });

    it('422 response includes the field name that failed', async () => {
      const res = await request(app)
        .post('/auth/register')
        .send({ ...VALID_BODY, password: 'short' });

      expect(res.body).toMatchObject({
        error: 'VALIDATION_ERROR',
        field: 'password',
        message: expect.any(String),
      });
    });
  });
});
