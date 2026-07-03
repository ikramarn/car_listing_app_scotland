/**
 * UK vehicle registration number validator.
 *
 * Recognised formats:
 *   - Current format:  2 letters, 2 digits, optional space, 3 letters
 *                      e.g. "AB12 CDE", "AB12CDE"
 *     Regex: /^[A-Z]{2}\d{2}\s?[A-Z]{3}$/i
 *
 *   - Legacy format:   1–3 letters followed by 1–4 digits
 *                      e.g. "ABC1234", "A1"
 *     Regex: /^[A-Z]{1,3}\d{1,4}$/i
 *
 * Returns `''` if the value matches either format, or an error message if not.
 *
 * Requirements: 4.1, 4.2
 */

const CURRENT_FORMAT_REGEX = /^[A-Z]{2}\d{2}\s?[A-Z]{3}$/i;
const LEGACY_FORMAT_REGEX = /^[A-Z]{1,3}\d{1,4}$/i;

/**
 * Validates a UK vehicle registration number.
 *
 * @param reg - Raw value from request body (unknown type).
 * @returns `''` if valid, error message string if invalid.
 */
export function validateUKRegistration(reg: unknown): string {
  // Registration number is optional — only validate if provided
  if (reg === undefined || reg === null || reg === '') {
    return '';
  }

  if (typeof reg !== 'string') {
    return 'registration number must be a valid UK format';
  }

  const trimmed = reg.trim();

  if (CURRENT_FORMAT_REGEX.test(trimmed) || LEGACY_FORMAT_REGEX.test(trimmed)) {
    return '';
  }

  return 'registration number must be a valid UK format';
}
