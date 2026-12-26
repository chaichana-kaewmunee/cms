import { expect, type Page } from '@playwright/test';

const API_BASE = process.env.E2E_API_URL ?? 'http://localhost:3000';

export async function getSeededOrganizationId(page: Page): Promise<string> {
  await expect(page.getByRole('heading', { name: 'Content', exact: true })).toBeVisible();

  const response = await page.evaluate(async (apiBase) => {
    const result = await fetch(`${apiBase}/api/v1/organizations`, {
      credentials: 'include',
    });
    return { status: result.status, body: await result.text() };
  }, API_BASE);
  expect(response.status, `Organization lookup failed: ${response.body}`).toBe(200);

  const payload = JSON.parse(response.body) as {
    data: Array<{ id: string; slug: string }>;
  };
  const organization = payload.data.find((item) => item.slug === 'acme-editorial');
  if (!organization) {
    throw new Error('Seeded acme-editorial organization was not returned for the signed-in user.');
  }

  return organization.id;
}
