const TEST_ONLY_SESSION_SECRET = 'test-only-session-secret-not-for-production-0001';
const DEV_FALLBACK_SESSION_SECRET = 'dev-local-session-secret-32-bytes-minimum';
const PLACEHOLDER_PATTERN = /replace-with|change-me|dev-local-session|test-only-session/i;

export function isProductionMode(): boolean {
  const appEnv = process.env.APP_ENV;
  const nodeEnv = process.env.NODE_ENV;
  if (appEnv === 'production' || nodeEnv === 'production') return true;
  if (appEnv === 'development' && nodeEnv === 'development') return false;
  if (nodeEnv === 'test' && appEnv !== 'production') return false;
  return true;
}

export function isSecureTransportMode(): boolean {
  return isProductionMode() || process.env.COOKIE_SECURE === 'true' ||
    (process.env.APP_ORIGIN?.startsWith('https://') ?? false);
}

export function validateSessionSecret(secret: string): void {
  if (secret.length < 32 || PLACEHOLDER_PATTERN.test(secret)) {
    throw new Error('SESSION_SECRET must be a non-placeholder secret of at least 32 characters');
  }
  if (isProductionMode() && new Set(secret).size < 16) {
    throw new Error('SESSION_SECRET must have sufficient entropy in production');
  }
}

export function resolveAppSecret(overrideSecret?: string): string {
  const secret = overrideSecret ?? process.env.SESSION_SECRET ?? '';
  if (secret.length > 0) {
    validateSessionSecret(secret);
    return secret;
  }
  if (isProductionMode()) {
    throw new Error('SESSION_SECRET must be configured in production');
  }
  return process.env.NODE_ENV === 'test' ? TEST_ONLY_SESSION_SECRET : DEV_FALLBACK_SESSION_SECRET;
}
