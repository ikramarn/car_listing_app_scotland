/**
 * Claims embedded inside a signed RS256 JWT access token.
 */
export interface JwtPayload {
    /** UUID of the authenticated user */
    userId: string;
    /** Account tier — used for business-rule enforcement downstream */
    accountType: 'general' | 'trader';
    /** Whether the user has confirmed their email address */
    emailVerified: boolean;
    /** Issued-at timestamp (seconds since epoch) */
    iat: number;
    /** Expiry timestamp (seconds since epoch); access tokens expire 15 min after issuance */
    exp: number;
}
/**
 * Response body returned on a successful login or token refresh.
 */
export interface AuthTokenResponse {
    /** Signed RS256 JWT; 15-minute expiry */
    accessToken: string;
    /** Opaque 256-bit refresh token; 30-day expiry */
    refreshToken: string;
    /** Unix timestamp (seconds) when the access token expires */
    expiresAt: number;
}
//# sourceMappingURL=auth.d.ts.map