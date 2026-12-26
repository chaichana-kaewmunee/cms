import { afterEach, describe, expect, test } from 'bun:test';
import { app, createApp } from './index';
import { resetReadinessChecker, setReadinessChecker } from './health/readiness';

afterEach(() => resetReadinessChecker());

describe('API Health', () => {
  test('GET /api/v1/health returns 503 when database readiness fails', async () => {
    setReadinessChecker(async () => {
      throw new Error('DB unavailable');
    });
    const response = await app.handle(new Request('http://localhost/api/v1/health'));
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(typeof body.meta.requestId).toBe('string');
  });

  test('GET /api/v1/health returns 200 ok when readiness succeeds', async () => {
    setReadinessChecker(async () => undefined);
    const response = await app.handle(new Request('http://localhost/api/v1/health'));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.data.status).toBe('ok');
    expect(typeof body.meta.requestId).toBe('string');
  });

  test('BUG-01: WEB_DIST_DIR SPA fallback returns 404 JSON for unknown /api/v1/* routes', async () => {
    const prev = process.env.WEB_DIST_DIR;
    process.env.WEB_DIST_DIR = 'apps/web/dist';
    try {
      const spaApp = createApp();
      const response = await spaApp.handle(new Request('http://localhost/api/v1/does-not-exist'));
      expect(response.status).toBe(404);
      const body = (await response.json()) as { success: boolean; error: { code: string } };
      expect(body.success).toBe(false);
      expect(body.error.code).toBe('NOT_FOUND');
    } finally {
      if (prev === undefined) delete process.env.WEB_DIST_DIR;
      else process.env.WEB_DIST_DIR = prev;
    }
  });
});
