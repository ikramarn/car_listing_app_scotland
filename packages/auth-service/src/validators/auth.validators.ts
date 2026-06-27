import isEmail from 'validator/lib/isEmail';

/**
 * Validates an email address:
 *  - Must be RFC 5322 compliant (validator.js isEmail)
 *  - Maximum 254 characters
 */
export function validateEmail(email: unknown): string {
  if (typeof email !== 'string' || email.length === 0) {
    return 'email is required';
  }
  if (email.length > 254) {
    return 'email must not exceed 254 characters';
  }
  if (!isEmail(email)) {
    return 'email is invalid';
  }
  return '';
}

/**
 * Validates a password:
 *  - 8–72 characters inclusive
 */
export function validatePassword(password: unknown): string {
  if (typeof password !== 'string' || password.length === 0) {
    return 'password is required';
  }
  if (password.length < 8) {
    return 'password must be at least 8 characters';
  }
  if (password.length > 72) {
    return 'password must not exceed 72 characters';
  }
  return '';
}

/**
 * Validates a display name:
 *  - 2–50 characters inclusive
 */
export function validateDisplayName(displayName: unknown): string {
  if (typeof displayName !== 'string' || displayName.length === 0) {
    return 'display_name is required';
  }
  if (displayName.length < 2) {
    return 'display_name must be at least 2 characters';
  }
  if (displayName.length > 50) {
    return 'display_name must not exceed 50 characters';
  }
  return '';
}

/**
 * Validates an account type:
 *  - Must be exactly "general" or "trader"
 */
export function validateAccountType(accountType: unknown): string {
  if (typeof accountType !== 'string' || accountType.length === 0) {
    return 'account_type is required';
  }
  if (accountType !== 'general' && accountType !== 'trader') {
    return 'account_type must be one of: general, trader';
  }
  return '';
}
