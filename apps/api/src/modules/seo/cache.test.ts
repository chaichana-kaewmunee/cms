import { describe, expect, test } from 'bun:test';
import {
  buildContentCacheKey,
  getCachedJson,
  invalidatePublicTenantCache,
  setCachedJson,
  type CacheStore,
} from './cache';

function createMemoryStore(): CacheStore {
  const map = new Map<string, string>();
  return {
    get: async (k) => map.get(k) ?? null,
    setex: async (k, _ttl, v) => {
      map.set(k, v);
    },
    del: async (k) => {
      map.delete(k);
    },
  };
}

describe('Tenant-Scoped Public Read Cache', () => {
  test('caches per tenant and invalidates in O(1) without affecting other tenants', async () => {
    const store = createMemoryStore();
    const orgA = '5e1154b7-f78b-48b6-b5ff-f8b1387eddc2';
    const orgB = '8b8c9d0e-1111-4222-8333-444455556666';
    const keyA = buildContentCacheKey(orgA, 'en-US', 'hello');
    const keyB = buildContentCacheKey(orgB, 'en-US', 'hello');

    await setCachedJson(orgA, keyA, { title: 'A v1' }, 60, store);
    await setCachedJson(orgB, keyB, { title: 'B v1' }, 60, store);

    expect(await getCachedJson<{ title: string }>(orgA, keyA, store)).toEqual({ title: 'A v1' });
    expect(await getCachedJson<{ title: string }>(orgB, keyB, store)).toEqual({ title: 'B v1' });

    await invalidatePublicTenantCache(orgA, store);
    expect(await getCachedJson(orgA, keyA, store)).toBeNull();
    expect(await getCachedJson<{ title: string }>(orgB, keyB, store)).toEqual({ title: 'B v1' });
  });

  test('fails open when cache store throws', async () => {
    const broken: CacheStore = {
      get: async () => {
        throw new Error('Redis down');
      },
      setex: async () => {
        throw new Error('Redis down');
      },
      del: async () => {
        throw new Error('Redis down');
      },
    };
    expect(await getCachedJson('org', 'key', broken)).toBeNull();
    await expect(setCachedJson('org', 'key', { ok: true }, 60, broken)).resolves.toBeUndefined();
    await expect(invalidatePublicTenantCache('org', broken)).resolves.toBeUndefined();
  });
});
