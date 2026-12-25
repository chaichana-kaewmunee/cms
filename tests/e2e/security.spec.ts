import { expect, test } from '@playwright/test';

const API_BASE = process.env.E2E_API_URL ?? 'http://localhost:3000';

test.describe('Security Regression', () => {
  test('blocks unauthenticated access to protected API endpoints', async ({ request }) => {
    const res = await request.get(`${API_BASE}/api/v1/contents`, {
      headers: { 'x-organization-id': '550e8400-e29b-41d4-a716-446655440000' },
    });
    expect(res.status()).toBe(401);
  });

  test('blocks CSRF origin mismatch on mutating requests', async ({ request }) => {
    const res = await request.post(`${API_BASE}/api/v1/auth/logout`, {
      headers: { origin: 'https://evil.example.com' },
    });
    expect(res.status()).toBe(403);
  });
});
