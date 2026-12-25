import { describe, expect, test } from 'bun:test';
import { generateApiKey, hasApiKeyScope } from './service';

describe('API Keys', () => {
  test('generates prefixed key and SHA-256 hash without storing raw key', () => {
    const { rawKey, keyPrefix, keyHash } = generateApiKey();
    expect(rawKey.startsWith('scms_live_')).toBe(true);
    expect(keyPrefix).toBe(rawKey.slice(0, 16));
    expect(keyHash).not.toBe(rawKey);
    expect(keyHash.length).toBe(64);
  });

  test('enforces fail-closed scope verification', () => {
    expect(hasApiKeyScope(null, 'content:read')).toBe(false);
    expect(hasApiKeyScope([], 'content:read')).toBe(false);
    expect(hasApiKeyScope(['content:read'], 'content:read')).toBe(true);
    expect(hasApiKeyScope(['content:read'], 'content:write')).toBe(false);
  });
});
