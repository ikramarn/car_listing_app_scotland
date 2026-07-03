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

  static listingLimitReached(): ApiError {
    return new ApiError(
      403,
      'LISTING_LIMIT_REACHED',
      'General accounts are limited to one active listing at a time',
    );
  }

  static nonScottishPostcode(): ApiError {
    return new ApiError(
      422,
      'NON_SCOTTISH_POSTCODE',
      'postcode must be within a Scottish postcode area',
    );
  }

  static listingNotFound(): ApiError {
    return new ApiError(404, 'LISTING_NOT_FOUND', 'Listing not found');
  }

  static forbidden(): ApiError {
    return new ApiError(403, 'FORBIDDEN', 'You do not have permission to perform this action');
  }

  static listingNotEditable(): ApiError {
    return new ApiError(
      409,
      'LISTING_NOT_EDITABLE',
      'This listing can no longer be edited because it is sold or deleted',
    );
  }

  static invalidRegistrationNumber(): ApiError {
    return new ApiError(
      422,
      'INVALID_REGISTRATION_NUMBER',
      'registration number must be a valid UK format',
    );
  }

  static vehicleNotFound(): ApiError {
    return new ApiError(
      404,
      'VEHICLE_NOT_FOUND',
      'Vehicle not found. Please enter vehicle details manually.',
    );
  }

  static dvlaTimeout(): ApiError {
    return new ApiError(
      504,
      'DVLA_TIMEOUT',
      'The DVLA service did not respond in time. Please enter vehicle details manually.',
    );
  }

  static invalidSortValue(): ApiError {
    return new ApiError(
      422,
      'INVALID_SORT_VALUE',
      'sort must be one of: price_asc, price_desc, date_desc',
      'sort',
    );
  }

  static invalidFilterRange(): ApiError {
    return new ApiError(
      422,
      'INVALID_FILTER_RANGE',
      'min_price must not exceed max_price, and min_year must not exceed max_year',
    );
  }
}
