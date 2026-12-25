import { describe, expect, test } from 'bun:test';
import { app } from './index';

describe('API Health', () => {
  test('GET /api/v1/health returns 200 ok', async () => {
    const response = await app.handle(new Request('http://localhost/api/v1/health'));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.data.status).toBe('ok');
    expect(typeof body.meta.requestId).toBe('string');
  });
});
