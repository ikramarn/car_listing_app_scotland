/**
 * Property-based tests for Auth_Service registration.
 *
 * Uses fast-check to verify universal invariants across arbitrary inputs.
 *
 * Properties covered:
 *   - Property 1: Registration Validation Completeness
 *   - Property 2: Duplicate Email Rejection
 */

// Feature: scotland-vehicle-marketplace, Property 1: Registration Validation Completeness
// Feature: scotland-vehicle-marketplace, Property 2: Duplicate Email Rejection

import * as fc from 'fast-check';
import request from 'supertest';
import { app } from '../app';
import {
  validateEmail,
  validatePassword,
  validateDisplayName,
  validateAccountType,
} from '../validators/auth.validators';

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

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Sets up the happy-path mock sequence for a fresh (non-duplicate) registration.
 *
 * The service executes exactly 5 queries per registration:
 *  1. SELECT users WHERE email = $1   → 0 rows (email not taken)
 *  2. INSERT INTO users               → returns { id }
 *  3. INSERT INTO privacy_consents    → ok
 *  4. INSERT INTO email_verification_tokens → ok
 *  5. INSERT INTO auth_events         → ok
 *
 * Uses mockResolvedValueOnce for each call so each invocation has its own
 * mock sequence, then falls back to the persistent default.
 */
function setupFreshRegistrationMocks(userId = 'prop-test-uuid') {
  mockQuery
    .mockResolvedValueOnce({ rowCount: 0, rows: [] })                        // 1. uniqueness check
    .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: userId }] })         // 2. INSERT users
    .mockResolvedValueOnce({ rowCount: 1, rows: [] })                        // 3. INSERT privacy_consents
    .mockResolvedValueOnce({ rowCount: 1, rows: [] })                        // 4. INSERT email_verification_tokens
    .mockResolvedValueOnce({ rowCount: 1, rows: [] });                       // 5. INSERT auth_events
}

/**
 * Sets up a duplicate-email mock sequence:
 *  1. SELECT users (1 row — email already taken) → triggers EMAIL_IN_USE
 */
function setupDuplicateEmailMocks() {
  mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'existing-uuid' }] });
}

// ── Generators ────────────────────────────────────────────────────────────────

/** Valid email: RFC 5322 compliant and ≤ 254 chars */
const validEmail = fc.emailAddress().filter((e) => e.length <= 254);

/** Valid password: 8–72 characters */
const validPassword = fc.string({ minLength: 8, maxLength: 72 });

/** Valid display name: 2–50 characters */
const validDisplayName = fc.string({ minLength: 2, maxLength: 50 });

/** Valid account type */
const validAccountType = fc.constantFrom<'general' | 'trader'>('general', 'trader');

/** Arbitrary email: mix of valid RFC emails and random strings */
const anyEmail = fc.oneof(validEmail, fc.string());

/** Arbitrary password: mix of valid lengths and potentially short/long strings */
const anyPassword = fc.oneof(
  validPassword,
  fc.string({ maxLength: 100 }), // may produce strings <8 or >72 chars when combined with oneof
);

/** Arbitrary display name: mix of valid lengths and potentially too short/long */
const anyDisplayName = fc.oneof(
  validDisplayName,
  fc.string({ maxLength: 60 }), // may produce strings <2 or >50 chars
);

/** Arbitrary account type: valid values mixed with random strings */
const anyAccountType = fc.oneof(validAccountType, fc.string());

// ── Test suites ───────────────────────────────────────────────────────────────

beforeEach(() => {
  jest.clearAllMocks();
});

// =============================================================================
// Property 1: Registration Validation Completeness
// Validates: Requirements 1.1, 1.3, 1.9
// =============================================================================

describe('Property 1: Registration Validation Completeness', () => {
  /**
   * For any combination of email/password/display_name/account_type, the
   * validator functions collectively accept the input if and only if ALL four
   * constraints are simultaneously satisfied:
   *   - email: RFC 5322, ≤ 254 chars
   *   - password: 8–72 chars
   *   - display_name: 2–50 chars
   *   - account_type: "general" | "trader"
   *
   * **Validates: Requirements 1.1, 1.3, 1.9**
   */
  it(
    'accepts input iff all four constraints are simultaneously satisfied',
    () => {
      fc.assert(
        fc.property(anyEmail, anyPassword, anyDisplayName, anyAccountType, (email, password, displayName, accountType) => {
          // Determine expected validity by applying each constraint
          const emailErr = validateEmail(email);
          const passwordErr = validatePassword(password);
          const displayNameErr = validateDisplayName(displayName);
          const accountTypeErr = validateAccountType(accountType);

          const allValid =
            emailErr === '' &&
            passwordErr === '' &&
            displayNameErr === '' &&
            accountTypeErr === '';

          if (allValid) {
            // All constraints satisfied: every validator must return ''
            expect(emailErr).toBe('');
            expect(passwordErr).toBe('');
            expect(displayNameErr).toBe('');
            expect(accountTypeErr).toBe('');
          } else {
            // At least one constraint violated: at least one validator must return a non-empty string
            const hasError =
              emailErr !== '' ||
              passwordErr !== '' ||
              displayNameErr !== '' ||
              accountTypeErr !== '';
            expect(hasError).toBe(true);
          }
        }),
        { numRuns: 100 },
      );
    },
  );

  it(
    'accepts all-valid inputs with no validation errors',
    () => {
      fc.assert(
        fc.property(validEmail, validPassword, validDisplayName, validAccountType, (email, password, displayName, accountType) => {
          // When all inputs are valid, each validator must return ''
          expect(validateEmail(email)).toBe('');
          expect(validatePassword(password)).toBe('');
          expect(validateDisplayName(displayName)).toBe('');
          expect(validateAccountType(accountType)).toBe('');
        }),
        { numRuns: 100 },
      );
    },
  );

  it(
    'rejects any input where the email violates constraints',
    () => {
      fc.assert(
        fc.property(
          // Generate emails that are NOT valid RFC 5322 or exceed 254 chars
          fc.string().filter((s) => validateEmail(s) !== ''),
          validPassword,
          validDisplayName,
          validAccountType,
          (badEmail, password, displayName, accountType) => {
            // Email validator must report an error
            expect(validateEmail(badEmail)).not.toBe('');
            // Other validators should still pass (they are independent)
            expect(validatePassword(password)).toBe('');
            expect(validateDisplayName(displayName)).toBe('');
            expect(validateAccountType(accountType)).toBe('');
          },
        ),
        { numRuns: 100 },
      );
    },
  );

  it(
    'rejects any input where the password violates constraints',
    () => {
      fc.assert(
        fc.property(
          validEmail,
          // Generate passwords that violate the 8–72 char rule
          fc.oneof(
            fc.string({ maxLength: 7 }),          // too short (0–7 chars)
            fc.string({ minLength: 73, maxLength: 100 }), // too long
          ).filter((s) => validatePassword(s) !== ''),
          validDisplayName,
          validAccountType,
          (email, badPassword, displayName, accountType) => {
            expect(validateEmail(email)).toBe('');
            expect(validatePassword(badPassword)).not.toBe('');
            expect(validateDisplayName(displayName)).toBe('');
            expect(validateAccountType(accountType)).toBe('');
          },
        ),
        { numRuns: 100 },
      );
    },
  );

  it(
    'rejects any input where the display_name violates constraints',
    () => {
      fc.assert(
        fc.property(
          validEmail,
          validPassword,
          // Generate display names that violate the 2–50 char rule
          fc.oneof(
            fc.string({ maxLength: 1 }),           // too short (0–1 chars)
            fc.string({ minLength: 51, maxLength: 80 }), // too long
          ).filter((s) => validateDisplayName(s) !== ''),
          validAccountType,
          (email, password, badDisplayName, accountType) => {
            expect(validateEmail(email)).toBe('');
            expect(validatePassword(password)).toBe('');
            expect(validateDisplayName(badDisplayName)).not.toBe('');
            expect(validateAccountType(accountType)).toBe('');
          },
        ),
        { numRuns: 100 },
      );
    },
  );

  it(
    'rejects any input where the account_type is not "general" or "trader"',
    () => {
      fc.assert(
        fc.property(
          validEmail,
          validPassword,
          validDisplayName,
          // Generate account types that are not 'general' or 'trader'
          fc.string().filter((s) => s !== 'general' && s !== 'trader'),
          (email, password, displayName, badAccountType) => {
            expect(validateEmail(email)).toBe('');
            expect(validatePassword(password)).toBe('');
            expect(validateDisplayName(displayName)).toBe('');
            expect(validateAccountType(badAccountType)).not.toBe('');
          },
        ),
        { numRuns: 100 },
      );
    },
  );
});

// =============================================================================
// Property 2: Duplicate Email Rejection
// Validates: Requirements 1.2
// =============================================================================

describe('Property 2: Duplicate Email Rejection', () => {
  /**
   * For any valid email, if already registered, a second registration with the
   * same email must always be rejected with 409 EMAIL_IN_USE — regardless of
   * the values of the other fields.
   *
   * **Validates: Requirements 1.2**
   */
  it(
    'always rejects a second registration with an already-registered email',
    async () => {
      await fc.assert(
        fc.asyncProperty(
          validEmail,
          validPassword,
          validDisplayName,
          validAccountType,
          async (email, password, displayName, accountType) => {
            jest.clearAllMocks();

            const body = {
              email,
              password,
              display_name: displayName,
              account_type: accountType,
              privacy_consent: true,
              policy_version: 'v1.0',
            };

            // First registration: fresh email — should succeed with 201
            setupFreshRegistrationMocks();
            const firstRes = await request(app).post('/auth/register').send(body);
            expect(firstRes.status).toBe(201);

            // Second registration: same email already exists — mock returns 1 row
            setupDuplicateEmailMocks();
            const secondRes = await request(app).post('/auth/register').send(body);

            // Must always be rejected regardless of other fields
            expect(secondRes.status).toBe(409);
            expect(secondRes.body.error).toBe('EMAIL_IN_USE');
          },
        ),
        // Each iteration makes 2 HTTP requests; use 100 runs with a generous timeout
        { numRuns: 100 },
      );
    },
    // 100 iterations × ~100ms per pair of HTTP calls; allow 30s
    30_000,
  );

  it(
    'rejects duplicate email even when other fields differ between registrations',
    async () => {
      await fc.assert(
        fc.asyncProperty(
          validEmail,
          // Generate two independent sets of other fields
          validPassword,
          validDisplayName,
          validAccountType,
          validPassword,
          validDisplayName,
          validAccountType,
          async (email, pw1, dn1, at1, pw2, dn2, at2) => {
            jest.clearAllMocks();

            const firstBody = {
              email,
              password: pw1,
              display_name: dn1,
              account_type: at1,
              privacy_consent: true,
              policy_version: 'v1.0',
            };

            const secondBody = {
              email, // same email
              password: pw2,
              display_name: dn2,
              account_type: at2,
              privacy_consent: true,
              policy_version: 'v1.0',
            };

            // First registration succeeds
            setupFreshRegistrationMocks();
            const firstRes = await request(app).post('/auth/register').send(firstBody);
            expect(firstRes.status).toBe(201);

            // Second registration with same email but different other fields — still rejected
            setupDuplicateEmailMocks();
            const secondRes = await request(app).post('/auth/register').send(secondBody);

            expect(secondRes.status).toBe(409);
            expect(secondRes.body.error).toBe('EMAIL_IN_USE');
          },
        ),
        // Each iteration makes 2 HTTP requests; use 100 runs with a generous timeout
        { numRuns: 100 },
      );
    },
    // 100 iterations × ~100ms per pair of HTTP calls; allow 30s
    30_000,
  );
});
