/**
 * Application-level error class that maps to HTTP error responses.
 * Middleware catches these and serialises them into the standard ApiError envelope.
 */
export class ApiError extends Error {
  readonly statusCode: number;
  readonly errorCode: string;
  readonly field?: string;

  constructor(statusCode: number, errorCode: string, message: string, field?: string) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.errorCode = errorCode;
    this.field = field;
    // Maintain proper prototype chain for instanceof checks
    Object.setPrototypeOf(this, ApiError.prototype);
  }

  static validationError(message: string, field: string): ApiError {
    return new ApiError(422, 'VALIDATION_ERROR', message, field);
  }

  static emailInUse(): ApiError {
    return new ApiError(409, 'EMAIL_IN_USE', 'email is already in use');
  }
}
