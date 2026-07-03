/**
 * Property-based tests for UK Registration Number Format Validation.
 *
 * Tests the pure validateUKRegistration() function directly.
 *
 * Property covered:
 *   - Property 9: UK Registration Number Format Validation
 */

// Feature: scotland-vehicle-marketplace, Property 9: UK Registration Number Format Validation

import * as fc from 'fast-check';
import { validateUKRegistration } from '../validators/registration.validator';

// ── Generators ────────────────────────────────────────────────────────────────

/**
 * Current UK registration format: 2 letters + 2 digits + optional space + 3 letters
 * e.g. "AB12 CDE", "AB12CDE"
 */
const currentFormat = fc
  .tuple(
    fc.stringOf(fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')), {
      minLength: 2,
      maxLength: 2,
    }),
    fc.integer({ min: 0, max: 99 }).map((n) => String(n).padStart(2, '0')),
    fc.constantFrom('', ' '),
    fc.stringOf(fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')), {
      minLength: 3,
      maxLength: 3,
    }),
  )
  .map(([l, d, sp, r]) => `${l}${d}${sp}${r}`);

/**
 * Legacy UK registration format: 1–3 letters + 1–4 digits
 * e.g. "ABC1234", "A1"
 */
const legacyFormat = fc
  .tuple(
    fc.stringOf(fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')), {
      minLength: 1,
      maxLength: 3,
    }),
    fc.integer({ min: 1, max: 9999 }).map((n) => String(n)),
  )
  .map(([l, d]) => `${l}${d}`);

/**
 * Arbitrary strings that do not match either valid format.
 * Filtered to exclude strings that happen to match current or legacy format.
 */
const noiseStrings = fc.string().filter((s) => {
  const t = s.trim();
  return (
    !/^[A-Z]{2}\d{2}\s?[A-Z]{3}$/i.test(t) &&
    !/^[A-Z]{1,3}\d{1,4}$/i.test(t) &&
    t.length > 0
  );
});

// ── Test suite ────────────────────────────────────────────────────────────────

describe('Property 9: UK Registration Number Format Validation', () => {
  /**
   * For any string matching the current UK format (2 letters + 2 digits + optional space + 3 letters),
   * validateUKRegistration must return '' (no error).
   *
   * **Validates: Requirements 4.1, 4.2**
   */
  it('current format strings always return empty string (valid)', () => {
    fc.assert(
      fc.property(currentFormat, (reg) => {
        expect(validateUKRegistration(reg)).toBe('');
      }),
      { numRuns: 100 },
    );
  });

  /**
   * For any string matching the legacy UK format (1–3 letters + 1–4 digits),
   * validateUKRegistration must return '' (no error).
   *
   * **Validates: Requirements 4.1, 4.2**
   */
  it('legacy format strings always return empty string (valid)', () => {
    fc.assert(
      fc.property(legacyFormat, (reg) => {
        expect(validateUKRegistration(reg)).toBe('');
      }),
      { numRuns: 100 },
    );
  });

  /**
   * For any string that does not match either recognised format,
   * validateUKRegistration must return a non-empty error string.
   *
   * **Validates: Requirements 4.1, 4.2**
   */
  it('non-matching strings always return a non-empty error string (invalid)', () => {
    fc.assert(
      fc.property(noiseStrings, (reg) => {
        expect(validateUKRegistration(reg)).not.toBe('');
      }),
      { numRuns: 100 },
    );
  });

  /**
   * Optional field handling: undefined, null, and '' must all return '' (no error).
   *
   * **Validates: Requirements 4.1, 4.2**
   */
  it('undefined, null, and empty string all return empty string (optional field)', () => {
    expect(validateUKRegistration(undefined)).toBe('');
    expect(validateUKRegistration(null)).toBe('');
    expect(validateUKRegistration('')).toBe('');
  });
});
