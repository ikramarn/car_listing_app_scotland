import nodemailer from 'nodemailer';

/**
 * Nodemailer transporter — driven entirely by environment variables.
 *
 * Required env vars:
 *   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS
 *
 * Optional:
 *   SMTP_FROM  (defaults to SMTP_USER)
 *   APP_BASE_URL (used to build the verification link)
 */
function createTransporter() {
  return nodemailer.createTransport({
    host: process.env['SMTP_HOST'] ?? 'localhost',
    port: parseInt(process.env['SMTP_PORT'] ?? '587', 10),
    secure: process.env['SMTP_SECURE'] === 'true',
    auth: {
      user: process.env['SMTP_USER'] ?? '',
      pass: process.env['SMTP_PASS'] ?? '',
    },
  });
}

export interface SendVerificationEmailOptions {
  toEmail: string;
  displayName: string;
  /** The raw 256-bit token (hex string) — sent in the verification link */
  rawToken: string;
}

/**
 * Sends the email-verification link to the newly registered user.
 * The link encodes the raw token; the server will hash it for comparison.
 */
export async function sendVerificationEmail(opts: SendVerificationEmailOptions): Promise<void> {
  const baseUrl = process.env['APP_BASE_URL'] ?? 'http://localhost:3001';
  const from = process.env['SMTP_FROM'] ?? process.env['SMTP_USER'] ?? 'no-reply@svm.local';

  const verificationUrl = `${baseUrl}/auth/verify-email?token=${opts.rawToken}`;

  const transporter = createTransporter();

  await transporter.sendMail({
    from,
    to: opts.toEmail,
    subject: 'Verify your Scotland Vehicle Marketplace email address',
    text: [
      `Hi ${opts.displayName},`,
      '',
      'Thank you for registering with Scotland Vehicle Marketplace.',
      'Please verify your email address by clicking the link below:',
      '',
      verificationUrl,
      '',
      'This link is valid for 24 hours.',
      '',
      'If you did not create an account, please ignore this email.',
    ].join('\n'),
    html: `
      <p>Hi ${opts.displayName},</p>
      <p>Thank you for registering with Scotland Vehicle Marketplace.</p>
      <p>
        Please verify your email address by clicking the link below:<br/>
        <a href="${verificationUrl}">${verificationUrl}</a>
      </p>
      <p>This link is valid for <strong>24 hours</strong>.</p>
      <p>If you did not create an account, please ignore this email.</p>
    `,
  });
}
