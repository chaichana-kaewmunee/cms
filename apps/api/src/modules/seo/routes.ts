import { Elysia } from 'elysia';
import { and, eq, isNotNull, or } from 'drizzle-orm';
import { db } from '../../db';
import { assertValidTenantId, withTenantContext } from '../../db/tenant-context';
import {
  apiKeys,
  contentLocalizations,
  contentRevisions,
  contents,
  organizations,
  seoMetadata,
} from '../../db/schema';
import { buildSitemapXml, isValidLocaleCode } from './validator';
import { resolveApiKeyContext } from '../../middleware/api-key-auth';
import {
  PUBLIC_CACHE_TTL,
  buildContentCacheKey,
  buildSitemapCacheKey,
  getCachedJson,
  setCachedJson,
  shouldTouchApiKey,
} from './cache';

async function touchApiKeyIfNeeded(orgId: string, apiKeyId: string | null): Promise<void> {
  if (!apiKeyId) return;
  const shouldTouch = await shouldTouchApiKey(apiKeyId);
  if (!shouldTouch) return;
  try {
    await withTenantContext(db, orgId, async (tx) => {
      await tx
        .update(apiKeys)
        .set({ lastUsedAt: new Date() })
        .where(and(eq(apiKeys.id, apiKeyId), eq(apiKeys.organizationId, orgId)));
    });
  } catch {
    // Non-fatal telemetry update
  }
}

export async function resolvePublicTenant(
  headers: Record<string, string | undefined>,
  fallbackOrgId?: string
): Promise<
  | { ok: true; orgId: string; apiKeyId: string | null }
  | { ok: false; status: 400 | 401 | 403; code: string; message: string }
> {
  const hasAuthHeader = Boolean(headers['authorization']);
  if (hasAuthHeader) {
    const apiKeyCtx = await resolveApiKeyContext(headers, 'content:read');
    if (!apiKeyCtx) {
      return {
        ok: false,
        status: 401,
        code: 'UNAUTHORIZED',
        message: 'Invalid, expired, or revoked API key',
      };
    }
    const headerOrg = headers['x-organization-id'];
    if (headerOrg && headerOrg !== apiKeyCtx.organizationId) {
      return {
        ok: false,
        status: 403,
        code: 'FORBIDDEN',
        message: 'API key does not belong to requested organization',
      };
    }
    return { ok: true, orgId: apiKeyCtx.organizationId, apiKeyId: apiKeyCtx.apiKeyId };
  }

  if (process.env.REQUIRE_PUBLIC_API_KEY === 'true') {
    return {
      ok: false,
      status: 401,
      code: 'UNAUTHORIZED',
      message: 'Bearer API key with content:read scope required',
    };
  }

  const orgId = headers['x-organization-id'] ?? fallbackOrgId;
  if (!orgId) {
    return {
      ok: false,
      status: 400,
      code: 'BAD_REQUEST',
      message: 'x-organization-id header or Bearer API key required',
    };
  }

  try {
    assertValidTenantId(orgId);
  } catch {
    return {
      ok: false,
      status: 400,
      code: 'BAD_REQUEST',
      message: 'Invalid organization ID format',
    };
  }

  const [org] = await db
    .select({ status: organizations.status })
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .limit(1);
  if (!org || org.status !== 'active') {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN',
      message: 'Organization is not active',
    };
  }

  return { ok: true, orgId, apiKeyId: null };
}

export const publicSeoRoutes = new Elysia({ prefix: '/api/v1/public' })
  .get(
    '/:locale/contents/:slug',
    async ({ params, headers, set }) => {
      const requestId = crypto.randomUUID();
      const tenant = await resolvePublicTenant(headers);
      if (!tenant.ok) {
        set.status = tenant.status;
        return {
          success: false as const,
          error: { code: tenant.code, message: tenant.message },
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

      const cacheKey = buildContentCacheKey(tenant.orgId, params.locale, params.slug);
      const cached = await getCachedJson<{
        localization: typeof contentLocalizations.$inferSelect;
        seo: typeof seoMetadata.$inferSelect | null;
        document: unknown;
      }>(tenant.orgId, cacheKey);
      if (cached) {
        void touchApiKeyIfNeeded(tenant.orgId, tenant.apiKeyId);
        set.headers['x-cache'] = 'HIT';
        return { success: true as const, data: cached, meta: { requestId } };
      }

      const result = await withTenantContext(db, tenant.orgId, async (tx) => {
        if (tenant.apiKeyId && (await shouldTouchApiKey(tenant.apiKeyId))) {
          await tx
            .update(apiKeys)
            .set({ lastUsedAt: new Date() })
            .where(and(eq(apiKeys.id, tenant.apiKeyId), eq(apiKeys.organizationId, tenant.orgId)));
        }

        const [loc] = await tx
          .select()
          .from(contentLocalizations)
          .innerJoin(contents, eq(contentLocalizations.contentId, contents.id))
          .where(
            and(
              eq(contentLocalizations.organizationId, tenant.orgId),
              eq(contentLocalizations.locale, params.locale),
              eq(contentLocalizations.slug, params.slug),
              eq(contentLocalizations.status, 'published'),
              or(eq(contents.status, 'published'), isNotNull(contents.publishedRevisionId))
            )
          )
          .limit(1);

        if (!loc) return null;

        const [seo] = await tx
          .select()
          .from(seoMetadata)
          .where(
            and(
              eq(seoMetadata.organizationId, tenant.orgId),
              eq(seoMetadata.contentId, loc.contents.id),
              eq(seoMetadata.locale, params.locale)
            )
          )
          .limit(1);

        let document: unknown = null;
        const targetRevisionId =
          loc.contents.publishedRevisionId ?? loc.contents.currentRevisionId;
        if (targetRevisionId) {
          const [rev] = await tx
            .select({
              documentJson: contentRevisions.documentJson,
              metadataJson: contentRevisions.metadataJson,
            })
            .from(contentRevisions)
            .where(eq(contentRevisions.id, targetRevisionId))
            .limit(1);
          const localizedDoc = rev?.metadataJson?.localizations?.[params.locale]?.document;
          document = localizedDoc ?? rev?.documentJson ?? null;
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

      await setCachedJson(tenant.orgId, cacheKey, result, PUBLIC_CACHE_TTL.content);
      set.headers['x-cache'] = 'MISS';
      return { success: true as const, data: result, meta: { requestId } };
    },
    { detail: { tags: ['Content'], summary: 'Get published localized content by slug' } }
  )
  .get(
    '/sitemap.xml',
    async ({ headers, query, set }) => {
      const tenant = await resolvePublicTenant(headers, query.orgId);
      if (!tenant.ok) {
        set.status = tenant.status;
        return tenant.message;
      }

      const sitemapCacheKey = buildSitemapCacheKey(tenant.orgId);
      const cachedXml = await getCachedJson<string>(tenant.orgId, sitemapCacheKey);
      if (cachedXml !== null) {
        void touchApiKeyIfNeeded(tenant.orgId, tenant.apiKeyId);
        set.headers['content-type'] = 'application/xml; charset=utf-8';
        set.headers['x-cache'] = 'HIT';
        return cachedXml;
      }

      const baseUrl = process.env.PUBLIC_BASE_URL ?? 'https://example.com';
      const published = await withTenantContext(db, tenant.orgId, async (tx) => {
        if (tenant.apiKeyId && (await shouldTouchApiKey(tenant.apiKeyId))) {
          await tx
            .update(apiKeys)
            .set({ lastUsedAt: new Date() })
            .where(and(eq(apiKeys.id, tenant.apiKeyId), eq(apiKeys.organizationId, tenant.orgId)));
        }

        return tx
          .select({
            locale: contentLocalizations.locale,
            slug: contentLocalizations.slug,
          })
          .from(contentLocalizations)
          .innerJoin(contents, eq(contentLocalizations.contentId, contents.id))
          .where(
            and(
              eq(contentLocalizations.organizationId, tenant.orgId),
              eq(contentLocalizations.status, 'published'),
              or(eq(contents.status, 'published'), isNotNull(contents.publishedRevisionId))
            )
          );
      });

      const xml = buildSitemapXml(
        published.map((p) => ({ loc: `${baseUrl}/${p.locale}/${p.slug}` }))
      );
      await setCachedJson(tenant.orgId, sitemapCacheKey, xml, PUBLIC_CACHE_TTL.sitemap);
      set.headers['content-type'] = 'application/xml; charset=utf-8';
      set.headers['x-cache'] = 'MISS';
      return xml;
    },
    { detail: { tags: ['Content'], summary: 'Generate XML sitemap for published content' } }
  );
