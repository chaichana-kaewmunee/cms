import { afterEach, describe, expect, test } from 'bun:test';
import {
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  hashToken,
  verifyPassword,
} from './crypto';
import { isProductionMode, isSecureTransportMode, resolveAppSecret } from './config';

const savedEnv = { ...process.env };
afterEach(() => {
  for (const key of ['APP_ENV', 'NODE_ENV', 'SESSION_SECRET', 'APP_ORIGIN', 'COOKIE_SECURE']) {
    const value = savedEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe('Security Crypto', () => {
  test('hashes and verifies password with argon2id', async () => {
    const hash = await hashPassword('CorrectHorseBatteryStaple!');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword('CorrectHorseBatteryStaple!', hash)).toBe(true);
    expect(await verifyPassword('wrong-password', hash)).toBe(false);
  });

  test('generates unique session tokens and deterministic SHA-256 hashes', () => {
    const t1 = generateSessionToken();
    const t2 = generateSessionToken();
    expect(t1).not.toBe(t2);
    expect(t1.length).toBeGreaterThanOrEqual(40);
    expect(hashToken(t1)).toBe(hashToken(t1));
    expect(hashToken(t1)).not.toBe(t1);
  });

  test('SEC-05: session token hash is keyed by SESSION_SECRET so rotation invalidates old sessions', () => {
    const token = generateSessionToken();
    const secretA = 'a'.repeat(32);
    const secretB = 'b'.repeat(32);
    expect(hashSessionToken(token, secretA)).toBe(hashSessionToken(token, secretA));
    expect(hashSessionToken(token, secretA)).not.toBe(hashSessionToken(token, secretB));
    expect(hashSessionToken(token, secretA)).not.toBe(hashToken(token));
  });

  test('F-02: fail-closed secret validation rejects missing, short, low-entropy and placeholder secrets in production', () => {
    delete process.env.APP_ENV;
    process.env.NODE_ENV = 'production';
    delete process.env.SESSION_SECRET;
    expect(isProductionMode()).toBe(true);
    expect(() => resolveAppSecret()).toThrow('SESSION_SECRET must be configured');

    process.env.SESSION_SECRET = 'short';
    expect(() => resolveAppSecret()).toThrow('non-placeholder secret');

    process.env.SESSION_SECRET = 'replace-with-32-byte-random-secret-in-prod';
    expect(() => resolveAppSecret()).toThrow('non-placeholder secret');

    process.env.SESSION_SECRET = 'dev-local-session-secret-32-bytes-minimum';
    expect(() => resolveAppSecret()).toThrow('non-placeholder secret');

    process.env.SESSION_SECRET = 'a'.repeat(48);
    expect(() => resolveAppSecret()).toThrow('sufficient entropy');

    process.env.SESSION_SECRET = 'a9f3c7e1b5d0f2846a2c9e71b3d5f08a';
    expect(resolveAppSecret()).toBe(process.env.SESSION_SECRET);
  });

  test('F-02: secure transport does not depend on exact NODE_ENV === production', () => {
    delete process.env.APP_ENV;
    delete process.env.NODE_ENV;
    expect(isProductionMode()).toBe(true);
    expect(isSecureTransportMode()).toBe(true);

    process.env.APP_ENV = 'development';
    process.env.NODE_ENV = 'development';
    process.env.APP_ORIGIN = 'https://cms.example.com';
    expect(isProductionMode()).toBe(false);
    expect(isSecureTransportMode()).toBe(true);
  });
});
