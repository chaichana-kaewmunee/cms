import { expect, test } from '@playwright/test';

const API_BASE = process.env.E2E_API_URL ?? 'http://localhost:3000';

test('F-11: failed locale switch never sends PATCH with English content under Thai locale', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/login');
  await page.getByLabel('Email address').fill('author@acme.local');
  await page.getByLabel('Password').fill('SecureCms@2026!');
  await page.getByRole('button', { name: 'Sign in' }).click();

  await page
    .locator('tr', { hasText: 'author-locale-switch-fixture' })
    .getByRole('button', { name: 'Edit', exact: true })
    .click();
  let patchRequests = 0;
  let patchWithThaiLocale = 0;
  page.on('request', (request) => {
    if (request.method() === 'PATCH' && request.url().startsWith(`${API_BASE}/api/v1/contents/`)) {
      patchRequests++;
      const postData = request.postData();
      if (postData && JSON.parse(postData).locale === 'th-TH') patchWithThaiLocale++;
    }
  });

  await page.route(`${API_BASE}/api/v1/contents/*`, async (route) => {
    const request = route.request();
    if (request.method() === 'GET' && request.url().includes('locale=th-TH')) {
      await route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: '{"success":false}',
      });
      return;
    }
    if (request.method() === 'PATCH') {
      const contentId = new URL(request.url()).pathname.split('/').pop();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: { id: contentId, revisionNumber: 1 },
          meta: { requestId: 'e2e-locale-switch' },
        }),
      });
      return;
    }
    await route.continue();
  });
  await page.getByLabel('Language locale').selectOption('th-TH');
  await expect(page.getByText(/wrong-locale content/)).toBeVisible();
  await expect(page.getByLabel('Language locale')).toHaveValue('en-US');

  const saveButton = page.getByRole('button', { name: /Save new revision/ });
  await expect(saveButton).toBeEnabled();
  await saveButton.click();
  expect(patchRequests).toBe(1);
  expect(patchWithThaiLocale).toBe(0);
});
