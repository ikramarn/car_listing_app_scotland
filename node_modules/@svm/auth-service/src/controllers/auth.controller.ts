import { Request, Response, NextFunction } from 'express';
import { registerUser, verifyEmail, resendVerification, loginUser } from '../services/auth.service';
import type { RegisterUserDto } from '@svm/shared';

type RequestWithCorrelationId = Request & { correlationId: string };

/**
 * POST /auth/register
 *
 * Accepts a JSON body conforming to RegisterUserDto.
 * Delegates all validation and persistence to registerUser().
 * Returns 201 with { userId } on success.
 */
export async function registerController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const correlationId = (req as RequestWithCorrelationId).correlationId ?? '';

    const dto: RegisterUserDto = {
      email: req.body.email,
      password: req.body.password,
      displayName: req.body.display_name,
      accountType: req.body.account_type,
      privacyConsent: req.body.privacy_consent,
      policyVersion: req.body.policy_version ?? 'v1.0',
    };

    const result = await registerUser(dto, correlationId);

    res.status(201).json({ userId: result.userId });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /auth/verify-email?token=<hex>
 *
 * Verifies the user's email address using the raw token from the link.
 * Returns 200 on success; 400 INVALID_VERIFICATION_LINK on any failure.
 *
 * Requirements: 1.6, 1.7, 1.8
 */
export async function verifyEmailController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const correlationId = (req as RequestWithCorrelationId).correlationId ?? '';
    const token = (req.query['token'] as string | undefined) ?? '';

    await verifyEmail(token, correlationId);

    res.status(200).json({ message: 'Email verified successfully. You can now log in.' });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /auth/resend-verification
 *
 * Sends a fresh verification email for the given address.
 * Always returns 200 to prevent user enumeration (Requirement 1.8).
 */
export async function resendVerificationController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const correlationId = (req as RequestWithCorrelationId).correlationId ?? '';
    const email = (req.body.email as string | undefined) ?? '';

    await resendVerification(email, correlationId);

    res
      .status(200)
      .json({
        message: 'If your email is registered and unverified, a new verification link has been sent.',
      });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /auth/login
 *
 * Validates credentials, enforces lockout, issues JWT + refresh token.
 * Returns 200 { accessToken, refreshToken, expiresAt } on success.
 *
 * Requirements: 2.1, 2.2, 1.7
 */
export async function loginController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const email = req.body.email as string | undefined;
    const password = req.body.password as string | undefined;

    const result = await loginUser(email, password);

    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}
