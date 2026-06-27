import { Router } from 'express';
import {
  registerController,
  verifyEmailController,
  resendVerificationController,
  loginController,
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
 * Stubs for tasks yet to be implemented:
 * POST /auth/refresh  — Task 2.5
 * POST /auth/logout   — Task 2.6
 */
router.post('/login', loginController);
router.post('/refresh', (_req, res) => res.status(501).json({ error: 'NOT_IMPLEMENTED' }));
router.post('/logout', (_req, res) => res.status(501).json({ error: 'NOT_IMPLEMENTED' }));

export { router as authRouter };
