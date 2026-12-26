import { createHash, createHmac, randomBytes } from 'node:crypto';
import { resolveAppSecret } from './config';

export function resolveSessionSecret(overrideSecret?: string): string {
  return resolveAppSecret(overrideSecret);
}

export async function hashPassword(password: string): Promise<string> {
  return Bun.password.hash(password, {
    algorithm: 'argon2id',
    memoryCost: 65536,
    timeCost: 3,
  });
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return Bun.password.verify(password, hash);
}

export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * Keyed HMAC-SHA256 hash for user session tokens so rotating `SESSION_SECRET`
 * immediately invalidates all previously issued session cookies.
 */
export function hashSessionToken(token: string, overrideSecret?: string): string {
  const secret = resolveSessionSecret(overrideSecret);
  return createHmac('sha256', secret).update(token).digest('hex');
}

/**
 * Deterministic SHA-256 hash for high-entropy `scms_live_*` API keys.
 */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
