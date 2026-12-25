export interface RateLimitRule {
  maxRequests: number;
  windowMs: number;
}

export const RATE_LIMIT_RULES = {
  login: { maxRequests: 5, windowMs: 15 * 60 * 1000 },
  passwordReset: { maxRequests: 3, windowMs: 60 * 60 * 1000 },
  publicRead: { maxRequests: 60, windowMs: 60 * 1000 },
  adminApi: { maxRequests: 120, windowMs: 60 * 1000 },
} as const satisfies Record<string, RateLimitRule>;

export class InMemoryRateLimiter {
  private readonly buckets = new Map<string, number[]>();

  consume(
    key: string,
    rule: RateLimitRule,
    now = Date.now()
  ): { allowed: boolean; remaining: number } {
    const cutoff = now - rule.windowMs;
    const timestamps = (this.buckets.get(key) ?? []).filter((t) => t > cutoff);

    if (timestamps.length >= rule.maxRequests) {
      this.buckets.set(key, timestamps);
      return { allowed: false, remaining: 0 };
    }

    timestamps.push(now);
    this.buckets.set(key, timestamps);
    return { allowed: true, remaining: rule.maxRequests - timestamps.length };
  }
}

export interface RedisLike {
  eval(script: string, numkeys: number, ...args: (string | number)[]): Promise<unknown>;
}

const SLIDING_WINDOW_LUA = `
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
      await this.redis.eval(SLIDING_WINDOW_LUA, 1, `rl:${key}`, rule.windowMs)
    );
    if (count > rule.maxRequests) {
      return { allowed: false, remaining: 0 };
    }
    return { allowed: true, remaining: rule.maxRequests - count };
  }
}
