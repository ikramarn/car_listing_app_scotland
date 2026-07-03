import { Request, Response, NextFunction } from 'express';
import {
  registerUser,
  verifyEmail,
  resendVerification,
  loginUser,
  refreshToken,
  logoutUser,
  updateAccountType,
  getMe,
  deleteAccount,
} from '../services/auth.service';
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

/**
 * POST /auth/refresh
 *
 * Exchanges a valid refresh token for a new access token + refresh token pair.
 * Body: { refreshToken: string }
 * Returns 200 { accessToken, refreshToken, expiresAt } on success.
 *
 * Requirements: 2.4, 2.5
 */
export async function refreshController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const rawToken = req.body.refreshToken as string | undefined;

    if (!rawToken) {
      res.status(401).json({ error: 'INVALID_REFRESH_TOKEN', message: 'Refresh token is required' });
      return;
    }

    const result = await refreshToken(rawToken);

    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

/**
 * POST /auth/logout
 *
 * Revokes the refresh token for this session.
 * Body: { refreshToken: string }
 * Returns 200 { message: "Logged out successfully" } on success.
 *
 * Requirements: 2.5
 */
export async function logoutController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const rawToken = req.body.refreshToken as string | undefined;

    await logoutUser(rawToken ?? '');

    res.status(200).json({ message: 'Logged out successfully' });
  } catch (err) {
    next(err);
  }
}


/**
 * PATCH /auth/admin/account-type
 *
 * Admin endpoint to update a user's account type.
 * Body: { userId: string, accountType: 'general' | 'trader' }
 * Returns 200 { userId, accountType } on success.
 *
 * Requirements: 11.1, 11.5, 11.6
 */
export async function updateAccountTypeController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { userId, accountType } = req.body as { userId?: string; accountType?: string };

    if (!userId || typeof userId !== 'string') {
      res.status(422).json({
        error: 'VALIDATION_ERROR',
        message: 'userId is required',
        field: 'userId',
      });
      return;
    }

    if (!accountType || typeof accountType !== 'string') {
      res.status(422).json({
        error: 'VALIDATION_ERROR',
        message: 'accountType is required',
        field: 'accountType',
      });
      return;
    }

    const result = await updateAccountType(userId, accountType);

    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

/**
 * GET /auth/me
 *
 * Returns the authenticated user's profile information.
 * Reads userId from X-User-ID header.
 * Returns 200 { userId, email, displayName, accountType, activeListingCount?, maxListings? }
 *
 * Requirements: 11.2
 */
export async function getMeController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const rawUserId = req.headers['x-user-id'];

    if (typeof rawUserId !== 'string' || rawUserId.trim().length === 0) {
      res.status(401).json({ error: 'UNAUTHORIZED', message: 'Missing X-User-ID header' });
      return;
    }

    const result = await getMe(rawUserId.trim());

    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

/**
 * DELETE /auth/account
 *
 * Deletes / anonymises the authenticated user's account data.
 * Requires X-User-ID header.
 * Returns 200 { message } on success.
 *
 * Requirements: 16.2
 */
export async function deleteAccountController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const rawUserId = req.headers['x-user-id'];

    if (typeof rawUserId !== 'string' || rawUserId.trim().length === 0) {
      res.status(401).json({ error: 'UNAUTHORIZED', message: 'Missing X-User-ID header' });
      return;
    }

    await deleteAccount(rawUserId.trim());

    res.status(200).json({
      message: 'Account deletion request processed. PII will be anonymised within 30 days.',
    });
  } catch (err) {
    next(err);
  }
}
