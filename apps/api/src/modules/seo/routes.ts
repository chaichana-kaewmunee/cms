import { Elysia } from 'elysia';
import { and, eq } from 'drizzle-orm';
import { db } from '../../db';
import { withTenantContext } from '../../db/tenant-context';
import { contentLocalizations, contentRevisions, contents, seoMetadata } from '../../db/schema';
import { buildSitemapXml, isValidLocaleCode } from './validator';
import { resolveApiKeyContext } from '../../middleware/api-key-auth';

export const publicSeoRoutes = new Elysia({ prefix: '/api/v1/public' })
  .get(
    '/:locale/contents/:slug',
    async ({ params, headers, set }) => {
    const requestId = crypto.randomUUID();
    const orgId = headers['x-organization-id'];

    if (!orgId) {
      set.status = 400;
      return {
        success: false as const,
        error: { code: 'BAD_REQUEST', message: 'x-organization-id header required' },
        meta: { requestId },
      };
    }

    if (!isValidLocaleCode(params.locale)) {
      set.status = 400;
      return {
        success: false as const,
        error: { code: 'INVALID_LOCALE', message: 'Invalid locale code' },
        meta: { requestId },
      };
    }

    const result = await withTenantContext(db, orgId, async (tx) => {
      const [loc] = await tx
        .select()
        .from(contentLocalizations)
        .innerJoin(contents, eq(contentLocalizations.contentId, contents.id))
        .where(
          and(
            eq(contentLocalizations.organizationId, orgId),
            eq(contentLocalizations.locale, params.locale),
            eq(contentLocalizations.slug, params.slug),
            eq(contentLocalizations.status, 'published'),
            eq(contents.status, 'published')
          )
        )
        .limit(1);

      if (!loc) return null;

      const [seo] = await tx
        .select()
        .from(seoMetadata)
        .where(
          and(
            eq(seoMetadata.organizationId, orgId),
            eq(seoMetadata.contentId, loc.contents.id),
            eq(seoMetadata.locale, params.locale)
          )
        )
        .limit(1);

      let document: unknown = null;
      if (loc.contents.currentRevisionId) {
        const [rev] = await tx
          .select({ documentJson: contentRevisions.documentJson })
          .from(contentRevisions)
          .where(eq(contentRevisions.id, loc.contents.currentRevisionId))
          .limit(1);
        document = rev?.documentJson ?? null;
      }

      return { localization: loc.content_localizations, seo: seo ?? null, document };
    });

    if (!result) {
      set.status = 404;
      return {
        success: false as const,
        error: { code: 'NOT_FOUND', message: 'Published content not found' },
        meta: { requestId },
      };
    }

    return { success: true as const, data: result, meta: { requestId } };
  },
  { detail: { tags: ['Content'], summary: 'Get published localized content by slug' } }
  )
  .get(
    '/sitemap.xml',
    async ({ headers, set }) => {
    const orgId = headers['x-organization-id'];
    if (!orgId) {
      set.status = 400;
      return 'x-organization-id header required';
    }

    const baseUrl = process.env.PUBLIC_BASE_URL ?? 'https://example.com';
    const published = await withTenantContext(db, orgId, (tx) =>
      tx
        .select({
          locale: contentLocalizations.locale,
          slug: contentLocalizations.slug,
        })
        .from(contentLocalizations)
        .innerJoin(contents, eq(contentLocalizations.contentId, contents.id))
        .where(
          and(
            eq(contentLocalizations.organizationId, orgId),
            eq(contentLocalizations.status, 'published'),
            eq(contents.status, 'published')
          )
        )
    );

    set.headers['content-type'] = 'application/xml; charset=utf-8';
    return buildSitemapXml(
      published.map((p) => ({ loc: `${baseUrl}/${p.locale}/${p.slug}` }))
    );
  },
  { detail: { tags: ['Content'], summary: 'Generate XML sitemap for published content' } }
  );
