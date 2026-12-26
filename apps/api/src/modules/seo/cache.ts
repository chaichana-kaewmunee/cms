export interface CacheStore {
  get(key: string): Promise<string | null>;
  setex(key: string, ttlSeconds: number, value: string): Promise<void>;
  del(key: string): Promise<void>;
}

const redisClient = process.env.REDIS_URL ? new Bun.RedisClient(process.env.REDIS_URL) : null;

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
  if (!store) return;
  try {
    const version = await getTenantCacheVersion(orgId, store);
    await store.del(`${buildThemeCacheKey(orgId)}:v${version}`);
  } catch {
    // Fail open
  }
}
