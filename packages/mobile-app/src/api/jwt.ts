/**
 * Lightweight JWT decoder (no signature verification).
 * We trust our own tokens on the client — verification happens server-side.
 */
export interface JwtPayload {
  userId: string;
  accountType: 'general' | 'trader';
  emailVerified: boolean;
  sub?: string;
  iat?: number;
  exp?: number;
}

function base64UrlDecode(str: string): string {
  // Convert base64url to base64
  let s = str.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  // In React Native we have global.atob
  if (typeof atob === 'function') return atob(s);
  // Fallback for environments without atob
  return Buffer.from(s, 'base64').toString('binary');
}

export function decodeJwt(token: string): JwtPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const json = base64UrlDecode(parts[1]);
    return JSON.parse(json) as JwtPayload;
  } catch {
    return null;
  }
}
