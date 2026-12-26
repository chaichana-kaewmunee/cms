import { expect, test } from '@playwright/test';
import { waitForSeededOrganizationId } from './helpers';

const API_BASE = process.env.E2E_API_URL ?? 'http://localhost:3000';

test.describe('Security & Editorial Lifecycle Regression', () => {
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

  test('completes full author -> review -> publish -> live public SEO delivery -> non-disruptive draft edit flow', async ({
    page,
    request,
  }) => {
    const slug = `e2e-audit-${Date.now()}`;

    let created = false;
    try {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto('/login');
      const seededOrgIdPromise = waitForSeededOrganizationId(page);

      // 1. Author creates a new draft with SEO metadata
      await page.getByLabel('Email address').fill('author@acme.local');
      await page.getByLabel('Password').fill('SecureCms@2026!');
      await page.getByRole('button', { name: 'Sign in' }).click();

      await page.getByRole('button', { name: 'Create content' }).click();
      await page.getByLabel('Heading text for block 1').fill('Live Published Revision v1');
      await page.getByLabel(/URL slug/).fill(slug);
      await page.getByLabel('SEO title').fill('Audit E2E SEO Title');
      await page.getByLabel('SEO description').fill('Verified SEO description persisted atomically.');
      await page.getByLabel('Canonical URL').fill(`https://example.com/articles/${slug}`);
      await page.getByRole('button', { name: 'Save draft' }).click();

      await expect(page.getByText(`Saved "${slug}" as revision 1.`)).toBeVisible();
      created = true;

      // 2. Author submits for review in Approval queue
      await page.getByRole('button', { name: 'Approval queue' }).click();
      const authorRow = page.locator('tr', { hasText: slug });
      await authorRow.getByRole('button', { name: 'Submit for review' }).click();
      await expect(page.getByText(new RegExp(`Submit for review completed for "${slug}"`))).toBeVisible();
      await expect(authorRow.getByRole('button', { name: 'Approve' })).toHaveCount(0);

      await page.getByRole('button', { name: 'Sign out', exact: true }).click();

      // 3. Owner approves and publishes
      await page.getByLabel('Email address').fill('owner@acme.local');
      await page.getByLabel('Password').fill('SecureCms@2026!');
      await page.getByRole('button', { name: 'Sign in' }).click();

      const seededOrgId = await seededOrgIdPromise;
      await page.getByRole('button', { name: 'Approval queue' }).click();
      const ownerRow = page.locator('tr', { hasText: slug });
      await ownerRow.getByRole('button', { name: 'Approve' }).click();
      await expect(page.getByText(new RegExp(`Approval completed for "${slug}"`))).toBeVisible();

      await ownerRow.getByRole('button', { name: 'Publish' }).click();
      await expect(page.getByText(new RegExp(`Publish completed for "${slug}"`))).toBeVisible();

      // 4. Verify Public Content Delivery API returns published blocks + SEO metadata
      const pubV1 = await request.get(`${API_BASE}/api/v1/public/en-US/contents/${slug}`, {
        headers: { 'x-organization-id': seededOrgId },
      });
      expect(pubV1.status()).toBe(200);
      const pubV1Json = (await pubV1.json()) as {
        data: {
          localization: { title: string; slug: string };
          seo: { metaTitle: string; canonicalUrl: string };
          document: { blocks: Array<{ data: { text?: string } }> };
        };
      };
      expect(pubV1Json.data.seo.metaTitle).toBe('Audit E2E SEO Title');
      expect(pubV1Json.data.seo.canonicalUrl).toBe(`https://example.com/articles/${slug}`);
      expect(pubV1Json.data.document.blocks[0]?.data.text).toBe('Live Published Revision v1');

      // 5. Edit published article to create unapproved draft Revision 2; live endpoint must keep serving v1!
      await page.getByRole('button', { name: 'Content' }).click();
      const contentRow = page.locator('tr', { hasText: slug });
      await contentRow.getByRole('button', { name: 'Edit' }).click();
      await page.getByLabel('Heading text for block 1').fill('Unpublished Draft Revision v2');
      await page.getByRole('button', { name: 'Save new revision' }).click();
      await expect(page.getByText(`Saved "${slug}" as revision 2.`)).toBeVisible();

      const pubDuringDraft = await request.get(`${API_BASE}/api/v1/public/en-US/contents/${slug}`, {
        headers: { 'x-organization-id': seededOrgId },
      });
      expect(pubDuringDraft.status()).toBe(200);
      const pubDuringDraftJson = (await pubDuringDraft.json()) as typeof pubV1Json;
      expect(pubDuringDraftJson.data.document.blocks[0]?.data.text).toBe(
        'Live Published Revision v1'
      );
    } finally {
      if (created) {
        await page.getByRole('button', { name: 'Content' }).click().catch(() => {});
        const cleanupRow = page.locator('tr', { hasText: slug });
        if ((await cleanupRow.count()) > 0) {
          await cleanupRow.getByRole('button', { name: 'Delete' }).click().catch(() => {});
          await page.getByRole('button', { name: 'Delete content' }).click().catch(() => {});
          await expect(page.getByText(`Deleted "${slug}".`)).toBeVisible().catch(() => {});
        }
      }
    }
  });
});
