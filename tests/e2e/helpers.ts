import { expect, type Page } from '@playwright/test';

export function waitForSeededOrganizationId(page: Page): Promise<string> {
  return page
    .waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/v1/organizations' &&
        response.request().method() === 'GET'
    )
    .then(async (response) => {
      const body = await response.text();
      expect(response.ok(), `Organization lookup failed: ${body}`).toBe(true);

      const payload = JSON.parse(body) as {
        data: Array<{ id: string; slug: string }>;
      };
      const organization = payload.data.find((item) => item.slug === 'acme-editorial');
      if (!organization) {
        throw new Error(
          'Seeded acme-editorial organization was not returned for the signed-in user.'
        );
      }

      return organization.id;
    });
}
