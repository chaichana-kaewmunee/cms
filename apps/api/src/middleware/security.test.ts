import { afterEach, describe, expect, test } from 'bun:test';
import { app, createApp } from '../index';
import {
  InMemoryRateLimiter,
  RATE_LIMIT_RULES,
  consumeRateLimit,
  isIpInCidr,
  resolveClientIp,
} from './rate-limit';
import { resetReadinessChecker, setReadinessChecker } from '../health/readiness';
import { validateMediaUpload } from '../modules/media/validator';
import { storeMediaObject } from '../modules/media/storage';

describe('Security Hardening', () => {
  test('attaches CSP (no unsafe-eval) and security headers to responses', async () => {
    const res = await app.handle(new Request('http://localhost/api/v1/health'));
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).not.toContain('unsafe-eval');
  });

  test('enforces login rate limit (5 requests per 15 min)', () => {
    const limiter = new InMemoryRateLimiter();
    const now = 1_000_000;
    for (let i = 0; i < 5; i++) {
      expect(limiter.consume('ip:1.2.3.4', RATE_LIMIT_RULES.login, now + i).allowed).toBe(true);
    }
    expect(limiter.consume('ip:1.2.3.4', RATE_LIMIT_RULES.login, now + 10).allowed).toBe(false);
  });

  test('validates media magic bytes and rejects SVG/HTML scripts', () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(validateMediaUpload(pngBytes)).toEqual({ valid: true, mime: 'image/png' });

    const svgBytes = new TextEncoder().encode('<svg onload="alert(1)"></svg>');
    expect(validateMediaUpload(svgBytes).valid).toBe(false);
  });

  test('blocks CSRF referer prefix spoofing (e.g. localhost:5173.attacker.example)', async () => {
    const res = await app.handle(
      new Request('http://localhost/api/v1/auth/logout', {
        method: 'POST',
        headers: {
          cookie: 'cms_session=dummy',
          referer: 'http://localhost:5173.attacker.example/evil',
        },
      })
    );
    expect(res.status).toBe(403);
  });

  test('F-03: trusted proxy CIDR allowlist blocks spoofed XFF, short chains and untrusted sockets', () => {
    const req = new Request('http://localhost/api/v1/auth/login');
    const opts = { trustedProxy: true, trustedProxyHops: 1, trustedProxyCidrs: ['10.0.0.0/8', '127.0.0.1/32'] };
    const trustedSocket = { requestIP: () => ({ address: '10.0.0.2' }) };

    expect(resolveClientIp(req, { 'x-forwarded-for': '198.51.100.1, 203.0.113.9' }, trustedSocket, opts))
      .toBe('203.0.113.9');
    expect(resolveClientIp(req, { 'x-forwarded-for': '10.9.9.9, 203.0.113.9' }, trustedSocket, opts))
      .toBe('203.0.113.9');

    const shortChain = resolveClientIp(req, { 'x-forwarded-for': '198.51.100.77' }, trustedSocket,
      { ...opts, trustedProxyHops: 2 });
    expect(shortChain).toBe('10.0.0.2');

    const untrustedSocket = resolveClientIp(req, { 'x-forwarded-for': '198.51.100.77' },
      { requestIP: () => ({ address: '192.0.2.50' }) }, opts);
    expect(untrustedSocket).toBe('192.0.2.50');

    expect(resolveClientIp(req, { 'x-forwarded-for': '198.51.100.77' }, trustedSocket,
      { ...opts, trustedProxyCidrs: [] })).toBe('10.0.0.2');

    expect(isIpInCidr('::ffff:127.0.0.1', '127.0.0.1/32')).toBe(true);
    expect(isIpInCidr('::1', '::1/128')).toBe(true);
    expect(isIpInCidr('198.51.100.77', '10.0.0.0/8')).toBe(false);
  });

  test('F-04: login rate limiter enforces per-IP and per-account bounds beyond (IP,email)', async () => {
    const limiter = new InMemoryRateLimiter();
    const clientIp = '198.51.100.99';
    const email = 'victim@acme.local';

    for (let i = 0; i < RATE_LIMIT_RULES.loginIp.maxRequests; i++) {
      const results = await Promise.all([
        consumeRateLimit(`logini:${clientIp}`, RATE_LIMIT_RULES.loginIp, null, limiter),
        consumeRateLimit(`loginacct:spray-${i}@acme.local`, RATE_LIMIT_RULES.loginAccount, null, limiter),
        consumeRateLimit(`login:${clientIp}:spray-${i}@acme.local`, RATE_LIMIT_RULES.login, null, limiter),
      ]);
      expect(results.every((result) => result.allowed)).toBe(true);
    }
    const spray = await consumeRateLimit(`logini:${clientIp}`, RATE_LIMIT_RULES.loginIp, null, limiter);
    expect(spray.allowed).toBe(false);

    const accountLimiter = new InMemoryRateLimiter();
    for (let i = 0; i < RATE_LIMIT_RULES.loginAccount.maxRequests; i++) {
      expect((await consumeRateLimit(`loginacct:${email}`, RATE_LIMIT_RULES.loginAccount, null, accountLimiter)).allowed)
        .toBe(true);
    }
    expect((await consumeRateLimit(`loginacct:${email}`, RATE_LIMIT_RULES.loginAccount, null, accountLimiter)).allowed)
      .toBe(false);
  });

  test('rejects oversized login passwords (>128 chars) with 422 JSON before Argon2id hashing', async () => {
    const res = await app.handle(
      new Request('http://localhost/api/v1/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@acme.local',
          password: 'A'.repeat(200),
        }),
      })
    );
    expect(res.status).toBe(422);
    const json = (await res.json()) as { success: boolean; error: { code: string } };
    expect(json.success).toBe(false);
    expect(json.error.code).toBe('VALIDATION_ERROR');
  });

  test('rejects invalid organization ID and invalid Bearer API key on public delivery routes cleanly', async () => {
    const badOrgRes = await app.handle(
      new Request('http://localhost/api/v1/public/en-US/contents/welcome-to-secure-cms', {
        headers: { 'x-organization-id': 'not-a-uuid' },
      })
    );
    expect(badOrgRes.status).toBe(400);

    const badKeyRes = await app.handle(
      new Request('http://localhost/api/v1/public/en-US/contents/welcome-to-secure-cms', {
        headers: { authorization: 'Bearer invalid_token' },
      })
    );
    expect(badKeyRes.status).toBe(401);
  });

  test('SEC-02: GET /api/v1/public/theme enforces REQUIRE_PUBLIC_API_KEY=true', async () => {
    const prev = process.env.REQUIRE_PUBLIC_API_KEY;
    process.env.REQUIRE_PUBLIC_API_KEY = 'true';
    try {
      const res = await app.handle(
        new Request(
          'http://localhost/api/v1/public/theme?orgId=5e1154b7-f78b-48b6-b5ff-f8b1387eddc2'
        )
      );
      expect(res.status).toBe(401);
      const json = (await res.json()) as { success: boolean; error: { code: string } };
      expect(json.success).toBe(false);
      expect(json.error.code).toBe('UNAUTHORIZED');
    } finally {
      if (prev === undefined) delete process.env.REQUIRE_PUBLIC_API_KEY;
      else process.env.REQUIRE_PUBLIC_API_KEY = prev;
    }
  });

  test('SEC-03: storeMediaObject fails closed when S3_ENDPOINT is set without credentials', async () => {
    const prevEndpoint = process.env.S3_ENDPOINT;
    const prevAccess = process.env.S3_ACCESS_KEY_ID;
    const prevSecret = process.env.S3_SECRET_ACCESS_KEY;
    process.env.S3_ENDPOINT = 'https://s3.example.invalid';
    delete process.env.S3_ACCESS_KEY_ID;
    delete process.env.S3_SECRET_ACCESS_KEY;
    try {
      await expect(
        storeMediaObject(
          '5e1154b7-f78b-48b6-b5ff-f8b1387eddc2/11111111-1111-4111-8111-111111111111',
          new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
          'image/png'
        )
      ).rejects.toThrow(/S3_ACCESS_KEY_ID/);
    } finally {
      if (prevEndpoint === undefined) delete process.env.S3_ENDPOINT;
      else process.env.S3_ENDPOINT = prevEndpoint;
      if (prevAccess === undefined) delete process.env.S3_ACCESS_KEY_ID;
      else process.env.S3_ACCESS_KEY_ID = prevAccess;
      if (prevSecret === undefined) delete process.env.S3_SECRET_ACCESS_KEY;
      else process.env.S3_SECRET_ACCESS_KEY = prevSecret;
    }
  });

  test('F-04: global API rate limiter returns HTTP 429 on burst', async () => {
    let limited = false;
    for (let i = 0; i <= RATE_LIMIT_RULES.adminApi.maxRequests + 1; i++) {
      const res = await app.handle(new Request('http://localhost/api/v1/auth/logout', { method: 'POST' }));
      if (res.status === 429) {
        expect(((await res.json()) as { error: { code: string } }).error.code).toBe('RATE_LIMITED');
        limited = true;
        break;
      }
    }
    expect(limited).toBe(true);
  });

  test('returns standardized 422 JSON for malformed UUID path parameters without leaking SQL', async () => {
    const res = await app.handle(
      new Request('http://localhost/api/v1/contents/not-a-uuid')
    );
    expect(res.status).toBe(422);
    const text = await res.text();
    expect(text).not.toContain('Failed query');
    const json = JSON.parse(text) as { success: boolean; error: { code: string } };
    expect(json.success).toBe(false);
    expect(json.error.code).toBe('VALIDATION_ERROR');
  });

  test('F-02: production app hides /openapi and emits HSTS regardless of NODE_ENV string', async () => {
    const saved = { ...process.env };
    try {
      delete process.env.NODE_ENV;
      process.env.APP_ENV = 'production';
      process.env.SESSION_SECRET = 'a9f3c7e1b5d0f2846a2c9e71b3d5f08a';
      const prodApp = createApp();

      const openapiRes = await prodApp.handle(new Request('http://localhost/openapi'));
      expect(openapiRes.status).toBe(404);

      setReadinessChecker(async () => undefined);
      try {
        const healthRes = await prodApp.handle(new Request('http://localhost/api/v1/health'));
        expect(healthRes.headers.get('strict-transport-security')).toBe('max-age=31536000; includeSubDomains');
      } finally {
        resetReadinessChecker();
      }
    } finally {
      for (const key of ['APP_ENV', 'NODE_ENV', 'SESSION_SECRET', 'APP_ORIGIN']) {
        const value = saved[key];
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  test('SEC-02: error responses (404/422) still include security headers and Vary: Origin', async () => {
    const app = createApp();
    const notFoundRes = await app.handle(new Request('http://localhost/api/v1/does-not-exist'));
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(notFoundRes.headers.get('x-frame-options')).toBe('DENY');
    expect(notFoundRes.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(notFoundRes.headers.get('vary')).toBe('Origin');

    const validationRes = await app.handle(new Request('http://localhost/api/v1/contents/not-a-uuid'));
    expect(validationRes.status).toBe(422);
    expect(validationRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(validationRes.headers.get('vary')).toBe('Origin');
  });
});
