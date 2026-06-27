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
export declare const ErrorCodes: {
    readonly VALIDATION_ERROR: "VALIDATION_ERROR";
    readonly EMAIL_IN_USE: "EMAIL_IN_USE";
    readonly INVALID_CREDENTIALS: "INVALID_CREDENTIALS";
    readonly ACCOUNT_LOCKED: "ACCOUNT_LOCKED";
    readonly EMAIL_NOT_VERIFIED: "EMAIL_NOT_VERIFIED";
    readonly INVALID_VERIFICATION_LINK: "INVALID_VERIFICATION_LINK";
    readonly INVALID_REFRESH_TOKEN: "INVALID_REFRESH_TOKEN";
    readonly LISTING_LIMIT_REACHED: "LISTING_LIMIT_REACHED";
    readonly INVALID_REGISTRATION_NUMBER: "INVALID_REGISTRATION_NUMBER";
    readonly DVLA_TIMEOUT: "DVLA_TIMEOUT";
    readonly VEHICLE_NOT_FOUND: "VEHICLE_NOT_FOUND";
    readonly NON_SCOTTISH_POSTCODE: "NON_SCOTTISH_POSTCODE";
    readonly LISTING_NOT_FOUND: "LISTING_NOT_FOUND";
    readonly FORBIDDEN: "FORBIDDEN";
    readonly LISTING_NOT_EDITABLE: "LISTING_NOT_EDITABLE";
    readonly INVALID_FILTER_RANGE: "INVALID_FILTER_RANGE";
    readonly INVALID_SORT_VALUE: "INVALID_SORT_VALUE";
    readonly UNSUPPORTED_MEDIA_TYPE: "UNSUPPORTED_MEDIA_TYPE";
    readonly FILE_TOO_LARGE: "FILE_TOO_LARGE";
    readonly PHOTO_LIMIT_EXCEEDED: "PHOTO_LIMIT_EXCEEDED";
    readonly MESSAGE_TOO_LONG: "MESSAGE_TOO_LONG";
    readonly THREAD_CLOSED: "THREAD_CLOSED";
};
export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];
//# sourceMappingURL=api-error.d.ts.map