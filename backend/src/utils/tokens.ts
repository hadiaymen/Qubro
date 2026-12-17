import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** Generate a secure random 256-bit token, base64url-encoded. */
export function generateToken(): string {
  return randomBytes(32).toString('base64url');
}

/** SHA-256 hex of a token. Only hashes are stored in the database. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/**
 * Constant-time comparison of a presented token against a stored hash.
 * Returns false for malformed input instead of throwing.
 */
export function verifyToken(token: string, storedHash: string): boolean {
  if (typeof token !== 'string' || token.length === 0) return false;
  let presented: Buffer;
  try {
    presented = Buffer.from(hashToken(token), 'hex');
  } catch {
    return false;
  }
  let expected: Buffer;
  try {
    expected = Buffer.from(storedHash, 'hex');
  } catch {
    return false;
  }
  if (presented.length !== expected.length) return false;
  return timingSafeEqual(presented, expected);
}

/** Session code shown to the user, e.g. QUBRO-82941. */
export function generateSessionCode(): string {
  const n = randomBytes(3).readUIntBE(0, 3) % 90000 + 10000;
  return `QUBRO-${n}`;
}
