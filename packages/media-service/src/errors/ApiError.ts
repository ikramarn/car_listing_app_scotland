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

  static unsupportedMediaType(accepted = 'jpeg, png, webp'): ApiError {
    return new ApiError(
      415,
      'UNSUPPORTED_MEDIA_TYPE',
      `File format not supported. Accepted formats: ${accepted}`,
    );
  }

  static fileTooLarge(maxMb = 10): ApiError {
    return new ApiError(
      413,
      'FILE_TOO_LARGE',
      `File exceeds the maximum allowed size of ${maxMb} MB`,
    );
  }

  static photoLimitExceeded(currentCount: number): ApiError {
    return new ApiError(
      422,
      'PHOTO_LIMIT_EXCEEDED',
      `Photo limit exceeded. Current count: ${currentCount}. Allowed range: 1–20`,
    );
  }

  static notFound(message = 'Resource not found'): ApiError {
    return new ApiError(404, 'NOT_FOUND', message);
  }

  static forbidden(message = 'You do not have permission to perform this action'): ApiError {
    return new ApiError(403, 'FORBIDDEN', message);
  }
}
