import { expect, test } from '@playwright/test';
import { waitForSeededOrganizationId } from './helpers';

const API_BASE = process.env.E2E_API_URL ?? 'http://localhost:3000';

test.describe('Enterprise UX, Accessibility & Responsive Layout', () => {
  test('login page has accessible labels and zero horizontal overflow at 320px', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/login');

    await expect(page.getByLabel('Email address')).toBeVisible();
    await expect(page.getByLabel('Password')).toBeVisible();

    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(hasOverflow).toBe(false);
  });

  test('authenticated dashboard supports clean navigation, workflow table, and mobile drawer', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/login');

    await page.getByLabel('Email address').fill('owner@acme.local');
    await page.getByLabel('Password').fill('SecureCms@2026!');
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page.getByRole('heading', { name: 'Content' })).toBeVisible();
    await expect(page.getByLabel('Search content by slug')).toBeVisible();

    // Navigate to API keys first to load keys, then verify Approval queue has no leaked API keys
    await page.getByRole('button', { name: 'API keys' }).click();
    await expect(page.getByRole('heading', { name: 'API keys' })).toBeVisible();

    await page.getByRole('button', { name: 'Approval queue' }).click();
    await expect(page.getByRole('heading', { name: 'Approval queue' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Revoke' })).toHaveCount(0);

    // Verify mobile drawer at 390px
    await page.setViewportSize({ width: 390, height: 844 });
    const menuBtn = page.getByRole('button', { name: 'Menu' });
    await expect(menuBtn).toBeVisible();
    await menuBtn.click();
    await expect(menuBtn).toHaveAttribute('aria-expanded', 'true');

    const hasMobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(hasMobileOverflow).toBe(false);
  });

  test('appearance & UX studio customizes live DOM tokens and persists organization theme', async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/login');
    const seededOrgIdPromise = waitForSeededOrganizationId(page);

    await page.getByLabel('Email address').fill('owner@acme.local');
    await page.getByLabel('Password').fill('SecureCms@2026!');
    await page.getByRole('button', { name: 'Sign in' }).click();

    const seededOrgId = await seededOrgIdPromise;
    await page.getByRole('button', { name: 'Appearance & UX' }).click();
    await expect(page.getByRole('heading', { name: 'Appearance & UX studio' })).toBeVisible();

    // Select Emerald Green preset & Compact density
    await page.getByRole('button', { name: 'Select Emerald Green (#047857)' }).click();
    await page.getByLabel('Default table & form density').selectOption('compact');

    const applied = await page.evaluate(() => ({
      density: document.documentElement.dataset.density,
      accent: document.documentElement.style.getPropertyValue('--accent-primary').trim(),
    }));
    expect(applied.density).toBe('compact');
    expect(applied.accent).toBe('#047857');

    // Persist to PostgreSQL
    await page.getByRole('button', { name: 'Save organization theme' }).click();
    await expect(page.getByText(/Saved organization-wide UX\/UI theme/)).toBeVisible();

    // Verify public headless theme endpoint reflects saved tokens
    const pubRes = await request.get(
      `${API_BASE}/api/v1/public/theme?orgId=${encodeURIComponent(seededOrgId)}`
    );
    expect(pubRes.ok()).toBe(true);
    const pubJson = (await pubRes.json()) as { data: { accentColor: string; density: string } };
    expect(pubJson.data.accentColor).toBe('#047857');
    expect(pubJson.data.density).toBe('compact');

    // Restore default theme so workspace stays clean
    await page.getByRole('button', { name: 'Reset draft to default' }).click();
    await page.getByRole('button', { name: 'Save organization theme' }).click();
    await expect(page.getByText(/Saved organization-wide UX\/UI theme/)).toBeVisible();
  });
});
