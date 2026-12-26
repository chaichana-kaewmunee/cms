import { Elysia, t } from 'elysia';
import { and, eq } from 'drizzle-orm';
import {
  DEFAULT_UI_THEME,
  validateUiThemeSettings,
  type UiThemeSettings,
} from '@secure-cms/shared';
import { db } from '../../db';
import { apiKeys, auditLogs, organizationUiSettings } from '../../db/schema';
import { withTenantContext } from '../../db/tenant-context';
import { resolveAuthContext } from '../../middleware/auth';
import { resolvePublicTenant } from '../seo/routes';
import {
  PUBLIC_CACHE_TTL,
  buildThemeCacheKey,
  getCachedJson,
  invalidatePublicThemeCache,
  setCachedJson,
  shouldTouchApiKey,
} from '../seo/cache';
import { hasPermission } from '../rbac/policy';

function normalizeStoredTheme(stored: unknown): UiThemeSettings {
  const res = validateUiThemeSettings({ ...DEFAULT_UI_THEME, ...(stored as object) });
  return res.valid ? res.settings : DEFAULT_UI_THEME;
}

export const uiSettingsRoutes = new Elysia({ prefix: '/api/v1' })
  .get(
    '/ui-settings',
    async ({ cookie, headers, set }) => {
      const requestId = crypto.randomUUID();
      const ctx = await resolveAuthContext(cookie, headers);
      if (!ctx) {
        set.status = 401;
        return {
          success: false as const,
          error: { code: 'UNAUTHORIZED', message: 'Authentication and tenant context required' },
          meta: { requestId },
        };
      }

      if (!hasPermission(ctx, 'content:read')) {
        set.status = 403;
        return {
          success: false as const,
          error: { code: 'FORBIDDEN', message: 'Insufficient permissions' },
          meta: { requestId },
        };
      }

      const row = await withTenantContext(db, ctx.organizationId, async (tx) => {
        const [existing] = await tx
          .select({ themeJson: organizationUiSettings.themeJson })
          .from(organizationUiSettings)
          .where(eq(organizationUiSettings.organizationId, ctx.organizationId))
          .limit(1);
        return existing ?? null;
      });

      const theme = row ? normalizeStoredTheme(row.themeJson) : DEFAULT_UI_THEME;
      return { success: true as const, data: theme, meta: { requestId } };
    },
    { detail: { tags: ['System'], summary: 'Get organization UX/UI customization settings' } }
  )
  .put(
    '/ui-settings',
    async ({ body, cookie, headers, set }) => {
      const requestId = crypto.randomUUID();
      const ctx = await resolveAuthContext(cookie, headers);
      if (!ctx) {
        set.status = 401;
        return {
          success: false as const,
          error: { code: 'UNAUTHORIZED', message: 'Authentication and tenant context required' },
          meta: { requestId },
        };
      }

      if (!hasPermission(ctx, 'org:manage')) {
        set.status = 403;
        return {
          success: false as const,
          error: {
            code: 'FORBIDDEN',
            message: 'Only organization owners can save organization-wide UX/UI settings',
          },
          meta: { requestId },
        };
      }

      const validation = validateUiThemeSettings(body);
      if (!validation.valid) {
        set.status = 422;
        return {
          success: false as const,
          error: { code: 'VALIDATION_ERROR', message: validation.error },
          meta: { requestId },
        };
      }

      const saved = await withTenantContext(db, ctx.organizationId, async (tx) => {
        await tx
          .insert(organizationUiSettings)
          .values({
            organizationId: ctx.organizationId,
            themeJson: validation.settings,
            updatedBy: ctx.userId,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: organizationUiSettings.organizationId,
            set: {
              themeJson: validation.settings,
              updatedBy: ctx.userId,
              updatedAt: new Date(),
            },
          });

        await tx.insert(auditLogs).values({
          organizationId: ctx.organizationId,
          actorId: ctx.userId,
          action: 'ui_settings.update',
          resourceType: 'organization_ui_settings',
          resourceId: ctx.organizationId,
          metadataJson: {
            brandName: validation.settings.brandName,
            accentColor: validation.settings.accentColor,
            colorMode: validation.settings.colorMode,
            density: validation.settings.density,
          },
        });

        return validation.settings;
      });

      await invalidatePublicThemeCache(ctx.organizationId);
      return { success: true as const, data: saved, meta: { requestId } };
    },
    {
      detail: { tags: ['System'], summary: 'Update organization UX/UI customization settings' },
      body: t.Unknown(),
    }
  )
  .get(
    '/public/theme',
    async ({ headers, query, set }) => {
      const requestId = crypto.randomUUID();
      const tenant = await resolvePublicTenant(headers, query.orgId);
      if (!tenant.ok) {
        set.status = tenant.status;
        return {
          success: false as const,
          error: { code: tenant.code, message: tenant.message },
          meta: { requestId },
        };
      }

      const themeCacheKey = buildThemeCacheKey(tenant.orgId);
      const cachedTheme = await getCachedJson<UiThemeSettings>(tenant.orgId, themeCacheKey);
      if (cachedTheme) {
        if (tenant.apiKeyId) {
          void shouldTouchApiKey(tenant.apiKeyId).then((touch) => {
            if (!touch) return;
            return withTenantContext(db, tenant.orgId, (tx) =>
              tx
                .update(apiKeys)
                .set({ lastUsedAt: new Date() })
                .where(and(eq(apiKeys.id, tenant.apiKeyId!), eq(apiKeys.organizationId, tenant.orgId)))
            ).catch(() => {});
          });
        }
        set.headers['x-cache'] = 'HIT';
        return { success: true as const, data: cachedTheme, meta: { requestId } };
      }

      const row = await withTenantContext(db, tenant.orgId, async (tx) => {
        if (tenant.apiKeyId && (await shouldTouchApiKey(tenant.apiKeyId))) {
          await tx
            .update(apiKeys)
            .set({ lastUsedAt: new Date() })
            .where(and(eq(apiKeys.id, tenant.apiKeyId), eq(apiKeys.organizationId, tenant.orgId)));
        }

        const [existing] = await tx
          .select({ themeJson: organizationUiSettings.themeJson })
          .from(organizationUiSettings)
          .where(eq(organizationUiSettings.organizationId, tenant.orgId))
          .limit(1);
        return existing ?? null;
      });

      const theme = row ? normalizeStoredTheme(row.themeJson) : DEFAULT_UI_THEME;
      await setCachedJson(tenant.orgId, themeCacheKey, theme, PUBLIC_CACHE_TTL.theme);
      set.headers['x-cache'] = 'MISS';
      return { success: true as const, data: theme, meta: { requestId } };
    },
    { detail: { tags: ['System'], summary: 'Get public organization UI theme tokens' } }
  );
