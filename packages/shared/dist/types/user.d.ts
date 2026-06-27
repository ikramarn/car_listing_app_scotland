/**
 * User entity — stored in auth_db
 */
export interface User {
    /** UUID primary key */
    id: string;
    /** RFC 5322 email address, max 254 characters */
    email: string;
    /** bcrypt or Argon2 hash — never plaintext */
    passwordHash: string;
    /** Display name, 2–50 characters */
    displayName: string;
    /** Account tier */
    accountType: 'general' | 'trader';
    /** Whether the user has confirmed their email address */
    emailVerified: boolean;
    /** When the account lock expires; null when not locked */
    lockedUntil: Date | null;
    /** Consecutive failed login attempts within the current 10-minute window */
    failedAttempts: number;
    createdAt: Date;
    updatedAt: Date;
}
/**
 * DTO for creating a new user account (inbound from client).
 */
export interface RegisterUserDto {
    email: string;
    password: string;
    displayName: string;
    accountType: 'general' | 'trader';
    /** Must be true — affirmative GDPR consent */
    privacyConsent: boolean;
    /** Policy version string shown to the user, e.g. "v1.0" */
    policyVersion: string;
}
//# sourceMappingURL=user.d.ts.map