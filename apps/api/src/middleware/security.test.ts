import { describe, expect, test } from 'bun:test';
import { app } from '../index';
import { InMemoryRateLimiter, RATE_LIMIT_RULES } from './rate-limit';
import { validateMediaUpload } from '../modules/media/validator';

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
});
