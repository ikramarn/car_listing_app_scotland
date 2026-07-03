/**
 * Scottish postcode validator.
 *
 * Valid Scottish postcode area prefixes:
 *   AB, DD, DG, EH, FK, HS, IV, KA, KW, KY, ML, PA, PH, TD, ZE
 *   or G immediately followed by a digit (to distinguish from non-Scottish GU/GY).
 *
 * Matching is case-insensitive. Leading/trailing whitespace is stripped before
 * checking.
 *
 * Requirements: 12.1, 12.2
 */

const SCOTTISH_PREFIX_REGEX =
  /^(AB|DD|DG|EH|FK|HS|IV|KA|KW|KY|ML|PA|PH|TD|ZE|G\d)/i;

/**
 * Returns `''` if the postcode starts with a recognised Scottish area prefix,
 * or an error message string if it does not.
 *
 * @param postcode - The raw postcode value from the request body (unknown type).
 */
export function validateScottishPostcode(postcode: unknown): string {
  if (typeof postcode !== 'string' || postcode.trim().length === 0) {
    return 'postcode is required';
  }

  const trimmed = postcode.trim();

  if (SCOTTISH_PREFIX_REGEX.test(trimmed)) {
    return '';
  }

  return 'postcode must be within a Scottish postcode area';
}
