/**
 * Standard error envelope returned by all services on 4xx/5xx responses.
 */
export interface ApiError {
  /** Machine-readable error code, e.g. "VALIDATION_ERROR", "EMAIL_IN_USE" */
  error: string;
  /** Human-readable description of the problem */
  message: string;
  /** For VALIDATION_ERROR: the specific field that failed validation */
  field?: string;
  /** Correlation ID for distributed tracing; matches the X-Correlation-ID header */
  correlationId?: string;
}

// ── Well-known error codes ────────────────────────────────────────────────────

export const ErrorCodes = {
  // Auth_Service
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  EMAIL_IN_USE: 'EMAIL_IN_USE',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  ACCOUNT_LOCKED: 'ACCOUNT_LOCKED',
  EMAIL_NOT_VERIFIED: 'EMAIL_NOT_VERIFIED',
  INVALID_VERIFICATION_LINK: 'INVALID_VERIFICATION_LINK',
  INVALID_REFRESH_TOKEN: 'INVALID_REFRESH_TOKEN',

  // Listing_Service
  LISTING_LIMIT_REACHED: 'LISTING_LIMIT_REACHED',
  INVALID_REGISTRATION_NUMBER: 'INVALID_REGISTRATION_NUMBER',
  DVLA_TIMEOUT: 'DVLA_TIMEOUT',
  VEHICLE_NOT_FOUND: 'VEHICLE_NOT_FOUND',
  NON_SCOTTISH_POSTCODE: 'NON_SCOTTISH_POSTCODE',
  LISTING_NOT_FOUND: 'LISTING_NOT_FOUND',
  FORBIDDEN: 'FORBIDDEN',
  LISTING_NOT_EDITABLE: 'LISTING_NOT_EDITABLE',
  INVALID_FILTER_RANGE: 'INVALID_FILTER_RANGE',
  INVALID_SORT_VALUE: 'INVALID_SORT_VALUE',

  // Media_Service
  UNSUPPORTED_MEDIA_TYPE: 'UNSUPPORTED_MEDIA_TYPE',
  FILE_TOO_LARGE: 'FILE_TOO_LARGE',
  PHOTO_LIMIT_EXCEEDED: 'PHOTO_LIMIT_EXCEEDED',

  // Chat_Service
  MESSAGE_TOO_LONG: 'MESSAGE_TOO_LONG',
  THREAD_CLOSED: 'THREAD_CLOSED',
} as const;

export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];
