import { Router } from 'express';
import {
  registerController,
  verifyEmailController,
  resendVerificationController,
  loginController,
  refreshController,
  logoutController,
  updateAccountTypeController,
  getMeController,
  deleteAccountController,
} from '../controllers/auth.controller';

const router = Router();

/**
 * POST /auth/register
 * Create a new user account and send a verification email.
 */
router.post('/register', registerController);

/**
 * GET /auth/verify-email?token=<hex>
 * Verify a user's email address via the one-time token link.
 * Requirements: 1.6, 1.7, 1.8
 */
router.get('/verify-email', verifyEmailController);

/**
 * POST /auth/resend-verification
 * Resend a verification email (always 200 to prevent user enumeration).
 * Requirements: 1.8
 */
router.post('/resend-verification', resendVerificationController);

/**
 * POST /auth/login
 * Validate credentials and issue JWT + refresh token.
 * Requirements: 2.1, 2.2, 1.7
 */
router.post('/login', loginController);

/**
 * POST /auth/refresh
 * Exchange a valid refresh token for a new token pair (rotation).
 * Body: { refreshToken: string }
 * Requirements: 2.4, 2.5
 */
router.post('/refresh', refreshController);

/**
 * POST /auth/logout
 * Revoke the refresh token for this session.
 * Body: { refreshToken: string }
 * Requirements: 2.5
 */
router.post('/logout', logoutController);

/**
 * GET /auth/me
 * Returns the authenticated user's profile information.
 * Requires X-User-ID header.
 * Requirements: 11.2
 */
router.get('/me', getMeController);

/**
 * PATCH /auth/admin/account-type
 * Admin endpoint to update a user's account type.
 * Body: { userId: string, accountType: 'general' | 'trader' }
 * Requirements: 11.1, 11.5, 11.6
 */
router.patch('/admin/account-type', updateAccountTypeController);

/**
 * DELETE /auth/account
 * Anonymises user's PII across all databases.
 * Requires X-User-ID header.
 * Requirements: 16.2
 */
router.delete('/account', deleteAccountController);

export { router as authRouter };
