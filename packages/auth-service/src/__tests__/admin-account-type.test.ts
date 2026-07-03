/**
 * Unit tests for:
 *  - PATCH /auth/admin/account-type (admin update account type)
 *  - GET /auth/me (authenticated user profile)
 *  - DELETE /auth/account (data deletion / anonymisation)
 *
 * Strategy:
 *  - Mock the pg pool so no real database connection is needed
 *  - Exercise endpoints via the Express app using supertest
 *
 * Requirements: 11.1, 11.2, 11.5, 11.6, 16.2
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

// ── Mock email service (unused but imported transitively) ─────────────────────
jest.mock('../email/email.service', () => ({
  sendVerificationEmail: jest.fn().mockResolvedValue(undefined),
}));

// ── Mock Redis (unused in these tests but required by auth.service imports) ──
jest.mock('../redis', () => ({
  getRedisClient: () => ({
    incr: jest.fn().mockResolvedValue(1),
    expire: jest.fn().mockResolvedValue(1),
    del: jest.fn().mockResolvedValue(1),
  }),
  setRedisClient: jest.fn(),
}));

// ── Mock pg module for the dynamic import in deleteAccount ────────────────────
jest.mock('pg', () => {
  const mockPoolQuery = jest.fn().mockResolvedValue({ rowCount: 0, rows: [] });
  const mockEnd = jest.fn().mockResolvedValue(undefined);
  return {
    Pool: jest.fn(() => ({
      query: mockPoolQuery,
      end: mockEnd,
      on: jest.fn(),
    })),
  };
});

beforeEach(() => {
  jest.clearAllMocks();
});

// ─────────────────────────────────────────────────────────────────────────────
// PATCH /auth/admin/account-type
// ─────────────────────────────────────────────────────────────────────────────

describe('PATCH /auth/admin/account-type', () => {
  it('returns 200 and updates account type to trader', async () => {
    // SELECT user exists
    mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'user-1' }] });
    // UPDATE users
    mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [] });

    const res = await request(app)
      .patch('/auth/admin/account-type')
      .send({ userId: 'user-1', accountType: 'trader' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ userId: 'user-1', accountType: 'trader' });
  });

  it('returns 200 and updates account type to general', async () => {
    mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'user-2' }] });
    mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [] });

    const res = await request(app)
      .patch('/auth/admin/account-type')
      .send({ userId: 'user-2', accountType: 'general' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ userId: 'user-2', accountType: 'general' });
  });

  it('returns 422 for invalid accountType', async () => {
    const res = await request(app)
      .patch('/auth/admin/account-type')
      .send({ userId: 'user-1', accountType: 'premium' });

    expect(res.status).toBe(422);
    expect(res.body.error).toBe('VALIDATION_ERROR');
  });

  it('returns 422 when userId is missing', async () => {
    const res = await request(app)
      .patch('/auth/admin/account-type')
      .send({ accountType: 'trader' });

    expect(res.status).toBe(422);
    expect(res.body.field).toBe('userId');
  });

  it('returns 422 when accountType is missing', async () => {
    const res = await request(app)
      .patch('/auth/admin/account-type')
      .send({ userId: 'user-1' });

    expect(res.status).toBe(422);
    expect(res.body.field).toBe('accountType');
  });

  it('returns 404 when user does not exist', async () => {
    mockQuery.mockResolvedValueOnce({ rowCount: 0, rows: [] });

    const res = await request(app)
      .patch('/auth/admin/account-type')
      .send({ userId: 'nonexistent', accountType: 'trader' });

    expect(res.status).toBe(404);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /auth/me
// ─────────────────────────────────────────────────────────────────────────────

describe('GET /auth/me', () => {
  it('returns 200 with user profile for a general user', async () => {
    mockQuery.mockResolvedValueOnce({
      rowCount: 1,
      rows: [{
        id: 'user-1',
        email: 'alice@example.com',
        display_name: 'Alice',
        account_type: 'general',
      }],
    });

    const res = await request(app)
      .get('/auth/me')
      .set('X-User-ID', 'user-1');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      userId: 'user-1',
      email: 'alice@example.com',
      displayName: 'Alice',
      accountType: 'general',
      maxListings: 1,
    });
    expect(res.body.activeListingCount).toBeDefined();
  });

  it('returns 200 with user profile for a trader (no maxListings)', async () => {
    mockQuery.mockResolvedValueOnce({
      rowCount: 1,
      rows: [{
        id: 'user-2',
        email: 'bob@example.com',
        display_name: 'Bob',
        account_type: 'trader',
      }],
    });

    const res = await request(app)
      .get('/auth/me')
      .set('X-User-ID', 'user-2');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      userId: 'user-2',
      email: 'bob@example.com',
      displayName: 'Bob',
      accountType: 'trader',
    });
    expect(res.body.maxListings).toBeUndefined();
    expect(res.body.activeListingCount).toBeUndefined();
  });

  it('returns 401 when X-User-ID header is missing', async () => {
    const res = await request(app).get('/auth/me');

    expect(res.status).toBe(401);
  });

  it('returns 404 when user does not exist', async () => {
    mockQuery.mockResolvedValueOnce({ rowCount: 0, rows: [] });

    const res = await request(app)
      .get('/auth/me')
      .set('X-User-ID', 'nonexistent');

    expect(res.status).toBe(404);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// DELETE /auth/account
// ─────────────────────────────────────────────────────────────────────────────

describe('DELETE /auth/account', () => {
  it('returns 200 with success message on account deletion', async () => {
    // SELECT user exists
    mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'user-1' }] });
    // UPDATE users (anonymise)
    mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [] });
    // DELETE refresh_tokens
    mockQuery.mockResolvedValueOnce({ rowCount: 0, rows: [] });
    // DELETE email_verification_tokens
    mockQuery.mockResolvedValueOnce({ rowCount: 0, rows: [] });

    const res = await request(app)
      .delete('/auth/account')
      .set('X-User-ID', 'user-1');

    expect(res.status).toBe(200);
    expect(res.body.message).toContain('Account deletion request processed');
    expect(res.body.message).toContain('30 days');
  });

  it('anonymises user email and display name', async () => {
    mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'user-1' }] });
    mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [] });
    mockQuery.mockResolvedValueOnce({ rowCount: 0, rows: [] });
    mockQuery.mockResolvedValueOnce({ rowCount: 0, rows: [] });

    await request(app)
      .delete('/auth/account')
      .set('X-User-ID', 'user-1');

    // The UPDATE users call is the 2nd query
    const updateCall = mockQuery.mock.calls[1];
    const sql = (updateCall[0] as string).toLowerCase();
    expect(sql).toContain('update users');
    expect(sql).toContain('deleted user');
    expect(sql).toContain('deleted');

    // First param should be the anonymised email
    const params = updateCall[1] as string[];
    expect(params[0]).toMatch(/^deleted-.*@anonymised\.local$/);
  });

  it('deletes refresh tokens and email verification tokens', async () => {
    mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'user-1' }] });
    mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [] });
    mockQuery.mockResolvedValueOnce({ rowCount: 2, rows: [] });
    mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [] });

    await request(app)
      .delete('/auth/account')
      .set('X-User-ID', 'user-1');

    // 3rd call: DELETE refresh_tokens
    const refreshCall = mockQuery.mock.calls[2];
    expect((refreshCall[0] as string).toLowerCase()).toContain('refresh_tokens');

    // 4th call: DELETE email_verification_tokens
    const verificationCall = mockQuery.mock.calls[3];
    expect((verificationCall[0] as string).toLowerCase()).toContain('email_verification_tokens');
  });

  it('returns 401 when X-User-ID header is missing', async () => {
    const res = await request(app).delete('/auth/account');

    expect(res.status).toBe(401);
  });

  it('returns 404 when user does not exist', async () => {
    mockQuery.mockResolvedValueOnce({ rowCount: 0, rows: [] });

    const res = await request(app)
      .delete('/auth/account')
      .set('X-User-ID', 'nonexistent');

    expect(res.status).toBe(404);
  });
});
