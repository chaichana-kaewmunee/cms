import { getSharedRedisClient } from '../../redis/client';

export interface CacheStore {
  get(key: string): Promise<string | null>;
  setex(key: string, ttlSeconds: number, value: string): Promise<void>;
  del(key: string): Promise<void>;
}

const redisClient = getSharedRedisClient();

const defaultStore: CacheStore | null = redisClient
  ? {
      get: async (key) => {
        const res = await redisClient.send('GET', [key]);
        return typeof res === 'string' ? res : null;
      },
      setex: async (key, ttlSeconds, value) => {
        await redisClient.send('SETEX', [key, String(ttlSeconds), value]);
      },
      del: async (key) => {
        await redisClient.send('DEL', [key]);
      },
    }
  : null;

export const PUBLIC_CACHE_TTL = {
  content: 60,
  sitemap: 60,
  theme: 300,
} as const;

export function buildContentCacheKey(orgId: string, locale: string, slug: string): string {
  return `cms:pub:${orgId}:content:${locale}:${slug}`;
}

export function buildSitemapCacheKey(orgId: string): string {
  return `cms:pub:${orgId}:sitemap`;
}

export function buildThemeCacheKey(orgId: string): string {
  return `cms:pub:${orgId}:theme`;
}

function buildVersionCacheKey(orgId: string): string {
  return `cms:pub:${orgId}:ver`;
}

async function getTenantCacheVersion(orgId: string, store: CacheStore): Promise<string> {
  const v = await store.get(buildVersionCacheKey(orgId));
  return v ?? '0';
}

export async function getCachedJson<T>(
  orgId: string,
  baseKey: string,
  store: CacheStore | null = defaultStore
): Promise<T | null> {
  if (!store) return null;
  try {
    const version = await getTenantCacheVersion(orgId, store);
    const raw = await store.get(`${baseKey}:v${version}`);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function setCachedJson(
  orgId: string,
  baseKey: string,
  value: unknown,
  ttlSeconds: number,
  store: CacheStore | null = defaultStore
): Promise<void> {
  if (!store) return;
  try {
    const version = await getTenantCacheVersion(orgId, store);
    await store.setex(`${baseKey}:v${version}`, ttlSeconds, JSON.stringify(value));
  } catch {
    // Fail open: cache errors never break public delivery
  }
}

/**
 * O(1) tenant-scoped cache invalidation by bumping the org cache version key
 * (avoids expensive Redis `KEYS *` / `SCAN` across tenants).
 */
export async function invalidatePublicTenantCache(
  orgId: string,
  store: CacheStore | null = defaultStore
): Promise<void> {
  if (!store) return;
  try {
    const nextVersion = String(Date.now());
    await store.setex(buildVersionCacheKey(orgId), 86_400, nextVersion);
  } catch {
    // Fail open
  }
}

export async function invalidatePublicThemeCache(
  orgId: string,
  store: CacheStore | null = defaultStore
): Promise<void> {
  // Bump the tenant cache version atomically instead of DEL to eliminate
  // the read-miss / write-stale race window under concurrent GET /public/theme requests.
  await invalidatePublicTenantCache(orgId, store);
}

const apiKeyTouchMemory = new Map<string, number>();

/**
 * Throttles api_keys.last_used_at updates to at most once per 60s per key
 * so cache HITs and media reads still record usage without hot-row DB contention.
 */
export async function shouldTouchApiKey(
  apiKeyId: string,
  ttlSeconds = 60,
  store: CacheStore | null = defaultStore
): Promise<boolean> {
  const key = `cms:apikey:touch:${apiKeyId}`;
  if (store) {
    try {
      const existing = await store.get(key);
      if (existing) return false;
      await store.setex(key, ttlSeconds, '1');
      return true;
    } catch {
      // Fall through to in-memory throttle
    }
  }
  const now = Date.now();
  const prev = apiKeyTouchMemory.get(apiKeyId) ?? 0;
  if (now - prev < ttlSeconds * 1000) return false;
  if (apiKeyTouchMemory.size > 10_000) apiKeyTouchMemory.clear();
  apiKeyTouchMemory.set(apiKeyId, now);
  return true;
}
