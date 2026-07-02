import crypto from 'crypto';
import bcrypt from 'bcrypt';
import { pool } from '../db';
import { ApiError } from '../errors/ApiError';
import { sendVerificationEmail } from '../email/email.service';
import {
  validateEmail,
  validatePassword,
  validateDisplayName,
  validateAccountType,
} from '../validators/auth.validators';
import type { RegisterUserDto } from '@svm/shared';

const BCRYPT_COST = 12;
const VERIFICATION_TOKEN_BYTES = 32; // 256 bits
const VERIFICATION_TOKEN_EXPIRY_HOURS = 24;

export interface RegisterUserResult {
  userId: string;
}

/**
 * Registers a new user account.
 *
 * Steps:
 *  1. Validate all fields — throw ApiError 422 on failure
 *  2. Check email uniqueness — throw ApiError 409 EMAIL_IN_USE if taken
 *  3. Hash password with bcrypt (cost 12)
 *  4. Insert user row (email_verified = false)
 *  5. Insert privacy_consents row
 *  6. Generate 256-bit token, store SHA-256 hash in email_verification_tokens (expires in 24h)
 *  7. Send verification email
 *  8. Insert 'register' event in auth_events
 *  9. Return { userId }
 */
export async function registerUser(
  dto: RegisterUserDto,
  correlationId: string,
): Promise<RegisterUserResult> {
  // ── 1. Validate inputs ───────────────────────────────────────────────────
  const emailError = validateEmail(dto.email);
  if (emailError) throw ApiError.validationError(emailError, 'email');

  const passwordError = validatePassword(dto.password);
  if (passwordError) throw ApiError.validationError(passwordError, 'password');

  const displayNameError = validateDisplayName(dto.displayName);
  if (displayNameError) throw ApiError.validationError(displayNameError, 'display_name');

  const accountTypeError = validateAccountType(dto.accountType);
  if (accountTypeError) throw ApiError.validationError(accountTypeError, 'account_type');

  // ── 2. Check email uniqueness ────────────────────────────────────────────
  const existing = await pool.query<{ id: string }>(
    'SELECT id FROM users WHERE email = $1 LIMIT 1',
    [dto.email.toLowerCase()],
  );
  if (existing.rowCount && existing.rowCount > 0) {
    throw ApiError.emailInUse();
  }

  // ── 3. Hash password ─────────────────────────────────────────────────────
  const passwordHash = await bcrypt.hash(dto.password, BCRYPT_COST);

  // ── 4. Insert user row ───────────────────────────────────────────────────
  const userResult = await pool.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, display_name, account_type, email_verified)
     VALUES ($1, $2, $3, $4, FALSE)
     RETURNING id`,
    [dto.email.toLowerCase(), passwordHash, dto.displayName, dto.accountType],
  );
  const userId = userResult.rows[0]!.id;

  // ── 5. Insert privacy_consents row ───────────────────────────────────────
  const policyVersion = dto.policyVersion ?? 'v1.0';
  await pool.query(
    `INSERT INTO privacy_consents (user_id, policy_version) VALUES ($1, $2)`,
    [userId, policyVersion],
  );

  // ── 6. Generate & store verification token ───────────────────────────────
  const rawTokenBuffer = crypto.randomBytes(VERIFICATION_TOKEN_BYTES);
  const rawToken = rawTokenBuffer.toString('hex'); // 64-char hex string
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

  const expiresAt = new Date();
  expiresAt.setHours(expiresAt.getHours() + VERIFICATION_TOKEN_EXPIRY_HOURS);

  await pool.query(
    `INSERT INTO email_verification_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, $3)`,
    [userId, tokenHash, expiresAt.toISOString()],
  );

  // ── 7. Send verification email ───────────────────────────────────────────
  // Fire-and-forget style: we don't let email failures block registration
  await sendVerificationEmail({
    toEmail: dto.email,
    displayName: dto.displayName,
    rawToken,
  });

  // ── 8. Record auth event ─────────────────────────────────────────────────
  await pool.query(
    `INSERT INTO auth_events (user_id, event_type) VALUES ($1, 'register')`,
    [userId],
  );

  void correlationId; // used for logging in production tracing

  // ── 9. Return userId ─────────────────────────────────────────────────────
  return { userId };
}

// ─────────────────────────────────────────────────────────────────────────────
// Email verification
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Verifies a user's email address using the raw token from the verification link.
 *
 * Steps:
 *  1. SHA-256 hash the raw token
 *  2. Look up the token in email_verification_tokens by hash
 *  3. Validate: must exist, must not be expired, must not be already used
 *  4. Mark token as used (used_at = NOW())
 *  5. Mark the associated user as email_verified = true
 *
 * Throws ApiError 400 INVALID_VERIFICATION_LINK on any failure.
 *
 * Requirements: 1.6, 1.7, 1.8
 */
export async function verifyEmail(rawToken: string, correlationId: string): Promise<void> {
  void correlationId;

  if (!rawToken) {
    throw new ApiError(
      400,
      'INVALID_VERIFICATION_LINK',
      'Verification link is invalid or has already been used',
    );
  }

  // ── 1. Hash the token ────────────────────────────────────────────────────
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

  // ── 2. Look up the token ─────────────────────────────────────────────────
  const result = await pool.query<{
    id: string;
    user_id: string;
    expires_at: Date;
    used_at: Date | null;
  }>(
    `SELECT id, user_id, expires_at, used_at
     FROM email_verification_tokens
     WHERE token_hash = $1
     LIMIT 1`,
    [tokenHash],
  );

  if (!result.rowCount || result.rowCount === 0) {
    throw new ApiError(
      400,
      'INVALID_VERIFICATION_LINK',
      'Verification link is invalid or has already been used',
    );
  }

  const token = result.rows[0]!;

  // ── 3a. Check expiry ──────────────────────────────────────────────────────
  if (new Date(token.expires_at) < new Date()) {
    throw new ApiError(
      400,
      'INVALID_VERIFICATION_LINK',
      'Verification link has expired. Please request a new one.',
    );
  }

  // ── 3b. Check already used ────────────────────────────────────────────────
  if (token.used_at !== null) {
    throw new ApiError(
      400,
      'INVALID_VERIFICATION_LINK',
      'Verification link has already been used.',
    );
  }

  // ── 4. Mark token as used ────────────────────────────────────────────────
  await pool.query(
    `UPDATE email_verification_tokens SET used_at = NOW() WHERE id = $1`,
    [token.id],
  );

  // ── 5. Mark user as verified ─────────────────────────────────────────────
  await pool.query(
    `UPDATE users SET email_verified = TRUE, updated_at = NOW() WHERE id = $1`,
    [token.user_id],
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Resend verification email
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Resends a verification email for the given address, if the account exists
 * and is not yet verified. Always returns without error to prevent user
 * enumeration (Requirement 1.8).
 *
 * Steps (only when user exists and is unverified):
 *  1. Look up user by email
 *  2. If already verified, return silently
 *  3. Generate a fresh 256-bit token, hash it, insert into email_verification_tokens
 *  4. Send the verification email
 *
 * Requirements: 1.8
 */
export async function resendVerification(email: string, correlationId: string): Promise<void> {
  void correlationId;

  if (!email) return;

  // ── 1. Look up user ──────────────────────────────────────────────────────
  const userResult = await pool.query<{
    id: string;
    display_name: string;
    email: string;
    email_verified: boolean;
  }>(
    `SELECT id, display_name, email, email_verified
     FROM users
     WHERE email = $1
     LIMIT 1`,
    [email.toLowerCase()],
  );

  // ── 2. No-op if user not found ───────────────────────────────────────────
  if (!userResult.rowCount || userResult.rowCount === 0) return;

  const user = userResult.rows[0]!;

  // ── 2b. No-op if already verified ────────────────────────────────────────
  if (user.email_verified) return;

  // ── 3. Generate & store new verification token ────────────────────────────
  const rawTokenBuffer = crypto.randomBytes(VERIFICATION_TOKEN_BYTES);
  const rawToken = rawTokenBuffer.toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

  const expiresAt = new Date();
  expiresAt.setHours(expiresAt.getHours() + VERIFICATION_TOKEN_EXPIRY_HOURS);

  await pool.query(
    `INSERT INTO email_verification_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, $3)`,
    [user.id, tokenHash, expiresAt.toISOString()],
  );

  // ── 4. Send verification email ───────────────────────────────────────────
  await sendVerificationEmail({
    toEmail: user.email,
    displayName: user.display_name,
    rawToken,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Login
// ─────────────────────────────────────────────────────────────────────────────

import jwt from 'jsonwebtoken';
import fs from 'fs';
import { getRedisClient } from '../redis';

/** Maximum consecutive failed attempts before lockout */
const MAX_FAILED_ATTEMPTS = 5;
/** Sliding window for failed attempts tracking (seconds) */
const FAILED_ATTEMPTS_WINDOW_SECONDS = 600; // 10 minutes
/** Duration of account lockout (seconds) */
const LOCKOUT_DURATION_SECONDS = 900; // 15 minutes
/** Access token expiry in seconds */
const ACCESS_TOKEN_EXPIRY_SECONDS = 900; // 15 minutes
/** Refresh token expiry in days */
const REFRESH_TOKEN_EXPIRY_DAYS = 30;

/**
 * Loads the RS256 private key from:
 *  1. The `JWT_PRIVATE_KEY` env var (PEM string), or
 *  2. The file path specified in `JWT_PRIVATE_KEY_PATH` env var.
 * Throws if neither is set.
 */
function loadPrivateKey(): string {
  const keyEnv = process.env['JWT_PRIVATE_KEY'];
  if (keyEnv) return keyEnv;

  const keyPath = process.env['JWT_PRIVATE_KEY_PATH'];
  if (keyPath) return fs.readFileSync(keyPath, 'utf-8');

  throw new Error('JWT_PRIVATE_KEY or JWT_PRIVATE_KEY_PATH must be set');
}

export interface LoginResult {
  accessToken: string;
  refreshToken: string;
  expiresAt: string; // ISO-8601
}

/**
 * Authenticates a user with email + password and issues JWT + refresh token.
 *
 * Steps:
 *  1. Validate email + password present
 *  2. Look up user by email (case-insensitive)
 *  3. User not found → 401 INVALID_CREDENTIALS (same body as wrong password — prevents enumeration)
 *  4. email_verified = false → 403 EMAIL_NOT_VERIFIED
 *  5. locked_until IS NOT NULL AND locked_until > NOW() → 423 ACCOUNT_LOCKED
 *  6. bcrypt compare — mismatch → increment Redis counter; at 5 lock account → 401 or 423
 *  7. Password match → clear counter, issue RS256 JWT + opaque refresh token
 *  8. Record login_ok event
 *  9. Return { accessToken, refreshToken, expiresAt }
 *
 * Requirements: 2.1, 2.2, 1.7
 */
export async function loginUser(
  email: string | undefined,
  password: string | undefined,
): Promise<LoginResult> {
  // ── 1. Validate presence ─────────────────────────────────────────────────
  if (!email || !password) {
    throw ApiError.validationError(
      'email and password are required',
      !email ? 'email' : 'password',
    );
  }

  // ── 2. Look up user by email ─────────────────────────────────────────────
  const userResult = await pool.query<{
    id: string;
    password_hash: string;
    email_verified: boolean;
    locked_until: Date | null;
    account_type: string;
  }>(
    `SELECT id, password_hash, email_verified, locked_until, account_type
     FROM users
     WHERE email = $1
     LIMIT 1`,
    [email.toLowerCase()],
  );

  // ── 3. User not found → generic error (prevents enumeration, Req 2.2) ────
  if (!userResult.rowCount || userResult.rowCount === 0) {
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  const user = userResult.rows[0]!;

  // ── 4. Email not verified ─────────────────────────────────────────────────
  if (!user.email_verified) {
    throw new ApiError(
      403,
      'EMAIL_NOT_VERIFIED',
      'Please verify your email before logging in.',
    );
  }

  // ── 5. Account locked (DB-level) ─────────────────────────────────────────
  if (user.locked_until !== null && new Date(user.locked_until) > new Date()) {
    throw new ApiError(
      423,
      'ACCOUNT_LOCKED',
      `Account locked. Try again after ${new Date(user.locked_until).toISOString()}`,
      undefined,
    ) as unknown as ApiError & { unlockTime: string };
  }

  // ── 6. Verify password hash ───────────────────────────────────────────────
  const passwordMatch = await bcrypt.compare(password, user.password_hash);

  if (!passwordMatch) {
    // Increment Redis failed-login counter
    const redis = getRedisClient();
    const key = `failed_login:${user.id}`;
    const count = await redis.incr(key);

    // Set TTL on first increment
    if (count === 1) {
      await redis.expire(key, FAILED_ATTEMPTS_WINDOW_SECONDS);
    }

    if (count >= MAX_FAILED_ATTEMPTS) {
      // Lock the account in the DB
      const lockUntil = new Date(Date.now() + LOCKOUT_DURATION_SECONDS * 1000);
      await pool.query(
        `UPDATE users SET locked_until = $1, updated_at = NOW() WHERE id = $2`,
        [lockUntil.toISOString(), user.id],
      );
      // Clear the Redis counter after locking
      await redis.del(key);

      throw new ApiError(
        423,
        'ACCOUNT_LOCKED',
        `Account locked. Try again after ${lockUntil.toISOString()}`,
      );
    }

    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  // ── 7. Password matches — clear counter and issue tokens ─────────────────
  const redis = getRedisClient();
  await redis.del(`failed_login:${user.id}`);

  // Issue RS256 JWT access token
  const privateKey = loadPrivateKey();
  const now = Math.floor(Date.now() / 1000);
  const expiresAtDate = new Date((now + ACCESS_TOKEN_EXPIRY_SECONDS) * 1000);

  const accessToken = jwt.sign(
    {
      userId: user.id,
      accountType: user.account_type,
      emailVerified: user.email_verified,
    },
    privateKey,
    {
      algorithm: 'RS256',
      expiresIn: ACCESS_TOKEN_EXPIRY_SECONDS,
      subject: user.id,
    },
  );

  // Issue opaque refresh token (256-bit → 64-char hex)
  const rawRefreshToken = crypto.randomBytes(32).toString('hex');
  const refreshTokenHash = crypto.createHash('sha256').update(rawRefreshToken).digest('hex');

  const refreshExpiresAt = new Date();
  refreshExpiresAt.setDate(refreshExpiresAt.getDate() + REFRESH_TOKEN_EXPIRY_DAYS);

  await pool.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, $3)`,
    [user.id, refreshTokenHash, refreshExpiresAt.toISOString()],
  );

  // ── 8. Record login_ok event ─────────────────────────────────────────────
  await pool.query(
    `INSERT INTO auth_events (user_id, event_type) VALUES ($1, 'login_ok')`,
    [user.id],
  );

  // ── 9. Return tokens ─────────────────────────────────────────────────────
  return {
    accessToken,
    refreshToken: rawRefreshToken,
    expiresAt: expiresAtDate.toISOString(),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Token refresh
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Exchanges a valid refresh token for a new token pair (rotation).
 *
 * Steps:
 *  1. SHA-256 hash the raw refresh token
 *  2. Look up in refresh_tokens by hash — not found → 401 INVALID_REFRESH_TOKEN
 *  3. revoked_at IS NOT NULL or expires_at < NOW() → 401 INVALID_REFRESH_TOKEN
 *  4. Look up user by user_id from the token row
 *  5. Issue new RS256 access token (15 min) and new 256-bit refresh token (30 days)
 *  6. Revoke old refresh token (set revoked_at = NOW())
 *  7. Insert new refresh token row
 *  8. Return { accessToken, refreshToken, expiresAt }
 *
 * Requirements: 2.4, 2.5
 */
export async function refreshToken(rawToken: string): Promise<LoginResult> {
  if (!rawToken) {
    throw new ApiError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid or expired');
  }

  // ── 1. Hash the provided token ─────────────────────────────────────────────
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

  // ── 2. Look up token in DB ────────────────────────────────────────────────
  const tokenResult = await pool.query<{
    id: string;
    user_id: string;
    expires_at: Date;
    revoked_at: Date | null;
  }>(
    `SELECT id, user_id, expires_at, revoked_at
     FROM refresh_tokens
     WHERE token_hash = $1
     LIMIT 1`,
    [tokenHash],
  );

  if (!tokenResult.rowCount || tokenResult.rowCount === 0) {
    throw new ApiError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid or expired');
  }

  const tokenRow = tokenResult.rows[0]!;

  // ── 3. Check revocation and expiry ───────────────────────────────────────
  if (tokenRow.revoked_at !== null || new Date(tokenRow.expires_at) < new Date()) {
    throw new ApiError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid or expired');
  }

  // ── 4. Look up user ───────────────────────────────────────────────────────
  const userResult = await pool.query<{
    id: string;
    account_type: string;
    email_verified: boolean;
  }>(
    `SELECT id, account_type, email_verified FROM users WHERE id = $1 LIMIT 1`,
    [tokenRow.user_id],
  );

  if (!userResult.rowCount || userResult.rowCount === 0) {
    throw new ApiError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid or expired');
  }

  const user = userResult.rows[0]!;

  // ── 5. Issue new tokens ───────────────────────────────────────────────────
  const privateKey = loadPrivateKey();
  const now = Math.floor(Date.now() / 1000);
  const expiresAtDate = new Date((now + ACCESS_TOKEN_EXPIRY_SECONDS) * 1000);

  const accessToken = jwt.sign(
    {
      userId: user.id,
      accountType: user.account_type,
      emailVerified: user.email_verified,
    },
    privateKey,
    {
      algorithm: 'RS256',
      expiresIn: ACCESS_TOKEN_EXPIRY_SECONDS,
      subject: user.id,
    },
  );

  const newRawRefreshToken = crypto.randomBytes(32).toString('hex');
  const newRefreshTokenHash = crypto.createHash('sha256').update(newRawRefreshToken).digest('hex');

  const refreshExpiresAt = new Date();
  refreshExpiresAt.setDate(refreshExpiresAt.getDate() + REFRESH_TOKEN_EXPIRY_DAYS);

  // ── 6. Revoke old refresh token ───────────────────────────────────────────
  await pool.query(
    `UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1`,
    [tokenRow.id],
  );

  // ── 7. Insert new refresh token row ──────────────────────────────────────
  await pool.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, $3)`,
    [user.id, newRefreshTokenHash, refreshExpiresAt.toISOString()],
  );

  // ── 8. Return new tokens ──────────────────────────────────────────────────
  return {
    accessToken,
    refreshToken: newRawRefreshToken,
    expiresAt: expiresAtDate.toISOString(),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Logout
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Revokes a refresh token, effectively logging the user out.
 *
 * Steps:
 *  1. SHA-256 hash the raw refresh token
 *  2. Set revoked_at = NOW() on the matching refresh_tokens row
 *  3. Return (no error even if token not found — prevents enumeration)
 *
 * Requirements: 2.5
 */
export async function logoutUser(rawRefreshToken: string): Promise<void> {
  if (!rawRefreshToken) return;

  const tokenHash = crypto.createHash('sha256').update(rawRefreshToken).digest('hex');

  await pool.query(
    `UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL`,
    [tokenHash],
  );
}
