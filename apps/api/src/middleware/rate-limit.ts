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
