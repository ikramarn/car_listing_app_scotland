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
    Object.setPrototypeOf(this, ApiError.prototype);
  }

  static messageTooLong(): ApiError {
    return new ApiError(422, 'MESSAGE_TOO_LONG', 'Message body must not exceed 2000 characters');
  }

  static threadClosed(): ApiError {
    return new ApiError(409, 'THREAD_CLOSED', 'This chat thread is closed');
  }

  static forbidden(): ApiError {
    return new ApiError(403, 'FORBIDDEN', 'You are not a participant of this thread');
  }

  static threadNotFound(): ApiError {
    return new ApiError(404, 'THREAD_NOT_FOUND', 'Chat thread not found');
  }

  static validationError(message: string, field: string): ApiError {
    return new ApiError(422, 'VALIDATION_ERROR', message, field);
  }
}
