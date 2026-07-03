/**
 * Property-based tests for Scottish postcode enforcement.
 *
 * // Feature: scotland-vehicle-marketplace, Property 18: Scottish Postcode Enforcement
 *
 * For any postcode string, the request must be accepted if the leading
 * characters match one of the recognised Scottish postcode area prefixes
 * (AB, DD, DG, EH, FK, HS, IV, KA, KW, KY, ML, PA, PH, TD, ZE, or G
 * immediately followed by a digit). Any postcode whose prefix does not match
 * must be rejected.
 *
 * **Validates: Requirements 12.1, 12.2**
 */

import * as fc from 'fast-check';
import { validateScottishPostcode } from '../validators/postcode.validator';

// ── Known valid Scottish prefixes ─────────────────────────────────────────────
const SCOTTISH_TWO_LETTER_PREFIXES = [
  'AB', 'DD', 'DG', 'EH', 'FK', 'HS', 'IV', 'KA', 'KW',
  'KY', 'ML', 'PA', 'PH', 'TD', 'ZE',
];

// ── Generators ────────────────────────────────────────────────────────────────

/** Concrete known-valid Scottish postcodes */
const knownValidScottishPostcodes = fc.constantFrom(
  'AB10 1AA',
  'G1 1AA',
  'EH1 1AA',
  'KA1 1AA',
  'IV1 1AA',
  'ZE1 1AA',
  'PA1 1AA',
  'DD1 4AB',
  'DG1 2BC',
  'FK1 1ZZ',
  'HS1 2AB',
  'KW1 1AA',
  'KY1 3CD',
  'ML1 4EF',
  'PH1 5GH',
  'TD1 9IJ',
);

/** Concrete known-invalid (non-Scottish) postcodes */
const knownInvalidPostcodes = fc.constantFrom(
  'SW1A 1AA', // London
  'GU1 1AA',  // Guildford (not Scottish G)
  'GY1 1AA',  // Guernsey
  'M1 1AA',   // Manchester
  'W1A 1AA',  // London
  'E1 1AA',   // London East
  'BT1 1AA',  // Belfast
  'B1 1AA',   // Birmingham
  'LS1 1AA',  // Leeds
);

/**
 * Generates a postcode string that starts with a known Scottish two-letter prefix
 * followed by arbitrary suffix content. Used to test prefix matching with varied
 * full postcode formats.
 */
const arbitraryScottishPrefixPostcode = fc
  .tuple(
    fc.constantFrom(...SCOTTISH_TWO_LETTER_PREFIXES),
    fc.string({ minLength: 1, maxLength: 8 }),
  )
  .map(([prefix, suffix]) => `${prefix}${suffix}`);

/**
 * Generates a "G + digit" postcode (Glasgow area).
 */
const glasgowAreaPostcode = fc
  .tuple(
    fc.integer({ min: 1, max: 9 }).map(String),
    fc.string({ minLength: 0, maxLength: 6 }),
  )
  .map(([digit, suffix]) => `G${digit}${suffix}`);

/**
 * Generates a random string that does NOT start with a Scottish prefix.
 * We create non-Scottish strings by filtering out those that would be accepted.
 */
const nonScottishString = fc
  .string({ minLength: 1, maxLength: 10 })
  .filter((s) => {
    const upper = s.toUpperCase().trimStart();
    // Exclude strings that start with known Scottish prefixes
    for (const prefix of SCOTTISH_TWO_LETTER_PREFIXES) {
      if (upper.startsWith(prefix)) return false;
    }
    // Exclude strings that start with G followed by a digit
    if (/^G\d/i.test(upper)) return false;
    return true;
  });

// ── Test suites ───────────────────────────────────────────────────────────────

describe('Property 18: Scottish Postcode Enforcement', () => {
  /**
   * Known-valid Scottish postcodes must always be accepted (return '').
   *
   * **Validates: Requirements 12.1, 12.2**
   */
  it(
    'accepts all known-valid Scottish postcodes',
    () => {
      fc.assert(
        fc.property(knownValidScottishPostcodes, (postcode) => {
          const result = validateScottishPostcode(postcode);
          expect(result).toBe('');
        }),
        { numRuns: 100 },
      );
    },
  );

  /**
   * Postcodes starting with any two-letter Scottish prefix must be accepted.
   *
   * **Validates: Requirements 12.1, 12.2**
   */
  it(
    'accepts postcodes with any valid Scottish two-letter prefix',
    () => {
      fc.assert(
        fc.property(arbitraryScottishPrefixPostcode, (postcode) => {
          const result = validateScottishPostcode(postcode);
          expect(result).toBe('');
        }),
        { numRuns: 100 },
      );
    },
  );

  /**
   * Postcodes starting with G followed by a digit (Glasgow area) must be accepted.
   *
   * **Validates: Requirements 12.1, 12.2**
   */
  it(
    'accepts postcodes starting with G followed by a digit (Glasgow area)',
    () => {
      fc.assert(
        fc.property(glasgowAreaPostcode, (postcode) => {
          const result = validateScottishPostcode(postcode);
          expect(result).toBe('');
        }),
        { numRuns: 100 },
      );
    },
  );

  /**
   * Known-invalid (non-Scottish) postcodes must always be rejected.
   *
   * **Validates: Requirements 12.1, 12.2**
   */
  it(
    'rejects all known-invalid non-Scottish postcodes',
    () => {
      fc.assert(
        fc.property(knownInvalidPostcodes, (postcode) => {
          const result = validateScottishPostcode(postcode);
          expect(result).not.toBe('');
        }),
        { numRuns: 100 },
      );
    },
  );

  /**
   * Random strings that do not start with a Scottish prefix must be rejected.
   *
   * **Validates: Requirements 12.1, 12.2**
   */
  it(
    'rejects arbitrary non-Scottish strings',
    () => {
      fc.assert(
        fc.property(nonScottishString, (postcode) => {
          const result = validateScottishPostcode(postcode);
          expect(result).not.toBe('');
        }),
        { numRuns: 100 },
      );
    },
  );

  /**
   * GU and GY prefixes (Guildford and Guernsey) must be rejected — they start
   * with G but are NOT followed immediately by a digit.
   *
   * **Validates: Requirements 12.1, 12.2**
   */
  it(
    'rejects GU and GY postcodes (not Scottish G)',
    () => {
      fc.assert(
        fc.property(
          fc.tuple(
            fc.constantFrom('GU', 'GY'),
            fc.string({ minLength: 1, maxLength: 8 }),
          ).map(([prefix, suffix]) => `${prefix}${suffix}`),
          (postcode) => {
            const result = validateScottishPostcode(postcode);
            expect(result).not.toBe('');
          },
        ),
        { numRuns: 100 },
      );
    },
  );

  /**
   * Validation is case-insensitive: lowercase/mixed-case Scottish prefixes
   * must also be accepted.
   *
   * **Validates: Requirements 12.1, 12.2**
   */
  it(
    'accepts Scottish postcodes regardless of case',
    () => {
      fc.assert(
        fc.property(knownValidScottishPostcodes, (postcode) => {
          expect(validateScottishPostcode(postcode.toLowerCase())).toBe('');
          expect(validateScottishPostcode(postcode.toUpperCase())).toBe('');
        }),
        { numRuns: 100 },
      );
    },
  );
});
