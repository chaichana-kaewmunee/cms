import { isIP } from 'node:net';
import { Elysia } from 'elysia';
import { getSharedRedisClient } from '../redis/client';

export interface RateLimitRule {
  maxRequests: number;
  windowMs: number;
}

export const RATE_LIMIT_RULES = {
  login: { maxRequests: 5, windowMs: 15 * 60 * 1000 },
  loginIp: { maxRequests: 20, windowMs: 15 * 60 * 1000 },
  loginAccount: { maxRequests: 10, windowMs: 15 * 60 * 1000 },
  passwordReset: { maxRequests: 3, windowMs: 60 * 60 * 1000 },
  publicRead: { maxRequests: 60, windowMs: 60 * 1000 },
  adminApi: { maxRequests: 120, windowMs: 60 * 1000 },
} as const satisfies Record<string, RateLimitRule>;

export class InMemoryRateLimiter {
  private static readonly MAX_BUCKETS = 10_000;
  private readonly buckets = new Map<string, number[]>();

  private pruneExpired(now: number, maxWindowMs: number): void {
    const minCutoff = now - maxWindowMs;
    for (const [k, ts] of this.buckets) {
      const last = ts[ts.length - 1];
      if (last === undefined || last <= minCutoff) {
        this.buckets.delete(k);
      }
    }
    if (this.buckets.size >= InMemoryRateLimiter.MAX_BUCKETS) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey !== undefined) {
        this.buckets.delete(oldestKey);
      }
    }
  }

  consume(
    key: string,
    rule: RateLimitRule,
    now = Date.now()
  ): { allowed: boolean; remaining: number } {
    const cutoff = now - rule.windowMs;
    const existing = this.buckets.get(key);
    const timestamps = existing ? existing.filter((t) => t > cutoff) : [];

    if (timestamps.length === 0 && existing) {
      this.buckets.delete(key);
    }

    if (timestamps.length >= rule.maxRequests) {
      this.buckets.set(key, timestamps);
      return { allowed: false, remaining: 0 };
    }

    if (!this.buckets.has(key) && this.buckets.size >= InMemoryRateLimiter.MAX_BUCKETS) {
      this.pruneExpired(now, Math.max(rule.windowMs, RATE_LIMIT_RULES.passwordReset.windowMs));
    }

    timestamps.push(now);
    this.buckets.set(key, timestamps);
    return { allowed: true, remaining: rule.maxRequests - timestamps.length };
  }
}

export interface RedisLike {
  eval(script: string, numkeys: number, ...args: (string | number)[]): Promise<unknown>;
}

/**
 * Atomic Redis fixed-window counter with millisecond expiry.
 */
const FIXED_WINDOW_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
return current
`;

export class RedisRateLimiter {
  constructor(private readonly redis: RedisLike) {}

  async consume(
    key: string,
    rule: RateLimitRule
  ): Promise<{ allowed: boolean; remaining: number }> {
    const count = Number(
      await this.redis.eval(FIXED_WINDOW_LUA, 1, `rl:${key}`, rule.windowMs)
    );
    if (count > rule.maxRequests) {
      return { allowed: false, remaining: 0 };
    }
    return { allowed: true, remaining: rule.maxRequests - count };
  }
}

export function normalizeIp(raw: string): string {
  const ip = raw.trim().replace(/^\[|\]$/g, '');
  if (ip.toLowerCase().startsWith('::ffff:')) {
    const mapped = ip.slice(7);
    if (isIP(mapped) === 4) return mapped;
  }
  return ip;
}

function ipToBigInt(raw: string): bigint | null {
  const ip = normalizeIp(raw);
  const version = isIP(ip);
  if (version === 4) {
    const parts = ip.split('.');
    if (parts.length !== 4) return null;
    let value = 0n;
    for (const part of parts) {
      const n = Number(part);
      if (!Number.isInteger(n) || n < 0 || n > 255) return null;
      value = (value << 8n) + BigInt(n);
    }
    return value;
  }
  if (version === 6) {
    const [left, right] = ip.split('::');
    if (right !== undefined && ip.indexOf('::') !== ip.lastIndexOf('::')) return null;
    const leftParts = left ? left.split(':') : [];
    const rightParts = right ? right.split(':') : [];
    const missing = 8 - leftParts.length - rightParts.length;
    if (right !== undefined && missing < 0) return null;
    if (right === undefined && leftParts.length !== 8) return null;
    const hextets = [...leftParts, ...Array(right !== undefined ? missing : 0).fill('0'), ...rightParts];
    if (hextets.length !== 8) return null;
    let value = 0n;
    for (const part of hextets) {
      if (part.includes('.')) {
        const v4 = ipToBigInt(part);
        if (v4 === null) return null;
        value = (value << 32n) + v4;
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/.test(part)) return null;
        value = (value << 16n) + BigInt(parseInt(part, 16));
      }
    }
    return value;
  }
  return null;
}

export function isIpInCidr(rawIp: string, cidr: string): boolean {
  const [network, prefixRaw] = cidr.trim().split('/');
  if (!network) return false;
  const ipValue = ipToBigInt(rawIp);
  const networkValue = ipToBigInt(network);
  if (ipValue === null || networkValue === null) return false;
  const version = isIP(normalizeIp(rawIp));
  const maxBits = version === 4 ? 32 : 128;
  if (isIP(normalizeIp(network)) !== version) return false;
  const prefix = prefixRaw === undefined ? maxBits : Number(prefixRaw);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > maxBits) return false;
  const shift = BigInt(maxBits - prefix);
  return (ipValue >> shift) === (networkValue >> shift);
}

export function parseTrustedProxyCidrs(value?: string): string[] {
  return (value ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0 && entry.includes('/'));
}

export function resolveClientIp(
  request: Request,
  headers: Record<string, string | undefined>,
  server?: { requestIP?: (req: Request) => { address: string } | null } | null,
  options?: {
    trustedProxy?: boolean;
    trustedProxyHops?: number;
    trustedProxyCidrs?: string[];
  }
): string {
  const socketIpRaw = server?.requestIP?.(request)?.address;
  const directIp = socketIpRaw ? normalizeIp(socketIpRaw) : 'local';
  const isTrustedProxy = options?.trustedProxy ?? process.env.TRUSTED_PROXY === 'true';
  if (!isTrustedProxy || directIp === 'local') return directIp;

  const cidrs = options?.trustedProxyCidrs ?? parseTrustedProxyCidrs(process.env.TRUSTED_PROXY_CIDRS);
  if (cidrs.length === 0 || !cidrs.some((cidr) => isIpInCidr(directIp, cidr))) {
    return directIp;
  }

  const rawHops = options?.trustedProxyHops ?? Number(process.env.TRUSTED_PROXY_HOPS ?? 1);
  const hops = Number.isInteger(rawHops) && rawHops >= 1 && rawHops <= 8 ? rawHops : 1;
  const chain = (headers['x-forwarded-for'] ?? '')
    .split(',')
    .map((ip) => normalizeIp(ip))
    .filter((ip) => ip.length > 0);

  if (chain.length < hops) return directIp;
  const candidate = chain[chain.length - hops]!;
  if (isIP(candidate) === 0 || cidrs.some((cidr) => isIpInCidr(candidate, cidr))) {
    return directIp;
  }
  return candidate;
}

const routeLimiter = new InMemoryRateLimiter();
const routeRedisClient = getSharedRedisClient();
const routeRedisLimiter = routeRedisClient
  ? new RedisRateLimiter({
      eval: (script, numkeys, ...args) =>
        routeRedisClient.send('EVAL', [script, String(numkeys), ...args.map(String)]),
    })
  : null;

export async function consumeRateLimit(
  key: string,
  rule: RateLimitRule,
  redisLimiter?: RedisRateLimiter | null,
  memoryLimiter: InMemoryRateLimiter = routeLimiter
): Promise<{ allowed: boolean; remaining: number }> {
  if (redisLimiter) {
    try {
      return await redisLimiter.consume(key, rule);
    } catch {
      return memoryLimiter.consume(key, rule);
    }
  }
  return memoryLimiter.consume(key, rule);
}

export const apiRateLimitGuard = new Elysia({ name: 'api-rate-limit-guard' }).onBeforeHandle(
  { as: 'global' },
  async ({ request, headers, set, server }) => {
    const pathname = new URL(request.url).pathname;
    if (
      !pathname.startsWith('/api/v1/') ||
      pathname === '/api/v1/health' ||
      pathname === '/api/v1/auth/login'
    ) {
      return;
    }

    const clientIp = resolveClientIp(request, headers, server);
    const isPublic = pathname.startsWith('/api/v1/public/');
    const rule = isPublic ? RATE_LIMIT_RULES.publicRead : RATE_LIMIT_RULES.adminApi;
    const bucketKey = `${isPublic ? 'pub' : 'api'}:${clientIp}`;

    const res = await consumeRateLimit(bucketKey, rule, routeRedisLimiter, routeLimiter);

    if (!res.allowed) {
      set.status = 429;
      return {
        success: false as const,
        error: { code: 'RATE_LIMITED', message: 'Too many requests, please retry shortly' },
        meta: { requestId: crypto.randomUUID() },
      };
    }
  }
);
