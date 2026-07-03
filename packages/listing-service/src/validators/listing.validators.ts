/**
 * Validators for listing creation / update fields.
 *
 * Each function returns `''` on success, or a human-readable error string on
 * failure. The error string is used directly in the API error response.
 *
 * Requirements: 3.1, 3.6, 3.7, 3.8
 */

/** Accepted vehicle condition values (Requirements 3.1) */
const VALID_CONDITIONS = ['excellent', 'good', 'fair', 'poor'] as const;
type Condition = (typeof VALID_CONDITIONS)[number];

// ─────────────────────────────────────────────────────────────────────────────
// Asking price
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Validates asking_price: number in the range 0.01–999,999,999.99 (GBP).
 *
 * Requirements: 3.1
 */
export function validateAskingPrice(value: unknown): string {
  if (value === undefined || value === null) {
    return 'asking_price is required';
  }

  const num = typeof value === 'string' ? Number(value) : value;

  if (typeof num !== 'number' || !isFinite(num)) {
    return 'asking_price must be a number';
  }

  if (num < 0.01) {
    return 'asking_price must be at least 0.01';
  }

  if (num > 999_999_999.99) {
    return 'asking_price must not exceed 999999999.99';
  }

  return '';
}

// ─────────────────────────────────────────────────────────────────────────────
// Contact phone
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Validates contact_phone:
 *   - Optionally prefixed with +44
 *   - 10–11 digits after stripping the optional +44 prefix
 *
 * Accepted examples: "07123456789", "+447123456789", "01234567890"
 *
 * Requirements: 3.1
 */
export function validateContactPhone(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return 'contact_phone is required';
  }

  const trimmed = value.trim();

  // Strip optional +44 prefix, then count remaining digits
  const stripped = trimmed.startsWith('+44') ? trimmed.slice(3) : trimmed;

  // Must consist entirely of digits after optional prefix removal
  if (!/^\d+$/.test(stripped)) {
    return 'contact_phone must contain 10 to 11 digits, optionally prefixed with +44';
  }

  if (stripped.length < 10 || stripped.length > 11) {
    return 'contact_phone must contain 10 to 11 digits, optionally prefixed with +44';
  }

  return '';
}

// ─────────────────────────────────────────────────────────────────────────────
// Condition
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Validates condition: must be one of "excellent" | "good" | "fair" | "poor".
 *
 * Requirements: 3.1
 */
export function validateCondition(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0) {
    return 'condition is required';
  }

  if (!VALID_CONDITIONS.includes(value as Condition)) {
    return `condition must be one of: ${VALID_CONDITIONS.join(', ')}`;
  }

  return '';
}

// ─────────────────────────────────────────────────────────────────────────────
// Description
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Validates optional description: must be ≤ 2000 characters if provided.
 *
 * Requirements: 3.6, 3.7
 */
export function validateDescription(value: unknown): string {
  if (value === undefined || value === null || value === '') {
    // Optional field — absence is valid
    return '';
  }

  if (typeof value !== 'string') {
    return 'description must be a string';
  }

  if (value.length > 2000) {
    return 'description must not exceed 2000 characters';
  }

  return '';
}
