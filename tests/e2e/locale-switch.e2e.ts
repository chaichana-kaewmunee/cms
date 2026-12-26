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

  await page.getByRole('button', { name: /Edit/ }).first().click();
  let patchWithThaiLocale = 0;
  page.on('request', (request) => {
    if (request.method() === 'PATCH' && request.url().startsWith(`${API_BASE}/api/v1/contents/`)) {
      const postData = request.postData();
      if (postData && JSON.parse(postData).locale === 'th-TH') patchWithThaiLocale++;
    }
  });

  await page.route(`${API_BASE}/api/v1/contents/*?locale=th-TH`, (route) =>
    route.fulfill({ status: 404, contentType: 'application/json', body: '{"success":false}' })
  );
  await page.getByLabel('Language locale').selectOption('th-TH');
  await expect(page.getByText(/wrong-locale content/)).toBeVisible();
  await expect(page.getByLabel('Language locale')).toHaveValue('en-US');

  const saveButton = page.getByRole('button', { name: /Save new revision/ });
  if (await saveButton.isEnabled()) {
    await saveButton.click();
  }
  expect(patchWithThaiLocale).toBe(0);
});
