import { Elysia, t } from 'elysia';
import { desc, eq } from 'drizzle-orm';
import { db } from '../../db';
import { apiKeys } from '../../db/schema';
import { withTenantContext } from '../../db/tenant-context';
import { hasPermission } from '../rbac/policy';
import { ApiKeyService } from './service';
import { resolveAuthContext } from '../../middleware/auth';

const apiKeyService = new ApiKeyService(db);

export const apiKeyRoutes = new Elysia({ prefix: '/api/v1/api-keys' })
  .get(
    '/',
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
      if (!hasPermission(ctx, 'apikey:manage')) {
        set.status = 403;
        return {
          success: false as const,
          error: { code: 'FORBIDDEN', message: 'Insufficient permissions' },
          meta: { requestId },
        };
      }
      const rows = await withTenantContext(db, ctx.organizationId, (tx) =>
        tx
          .select({
            id: apiKeys.id,
            name: apiKeys.name,
            keyPrefix: apiKeys.keyPrefix,
            scopesJson: apiKeys.scopesJson,
            expiresAt: apiKeys.expiresAt,
            lastUsedAt: apiKeys.lastUsedAt,
            revokedAt: apiKeys.revokedAt,
            createdAt: apiKeys.createdAt,
          })
          .from(apiKeys)
          .where(eq(apiKeys.organizationId, ctx.organizationId))
          .orderBy(desc(apiKeys.createdAt))
      );
      return { success: true as const, data: rows, meta: { requestId } };
    },
    { detail: { tags: ['Security'], summary: 'List API keys for organization' } }
  )
  .post(
    '/',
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

      let expiresAt: Date | undefined;
      if (body.expiresInDays !== undefined) {
        expiresAt = new Date(Date.now() + body.expiresInDays * 86_400_000);
      }

      const res = await apiKeyService.create(ctx, {
        name: body.name,
        scopes: body.scopes,
        expiresAt,
      });

      if (!res.ok) {
        set.status = 403;
        return {
          success: false as const,
          error: { code: res.code, message: res.message },
          meta: { requestId },
        };
      }

      set.status = 201;
      return { success: true as const, data: res.data, meta: { requestId } };
    },
    {
      detail: { tags: ['Security'], summary: 'Create scoped API key' },
      body: t.Object({
        name: t.String({ minLength: 1, maxLength: 100 }),
        scopes: t.Array(t.Union([t.Literal('content:read'), t.Literal('content:write')]), {
          minItems: 1,
        }),
        expiresInDays: t.Optional(t.Integer({ minimum: 1, maximum: 3650 })),
      }),
    }
  )
  .delete(
    '/:id',
    async ({ params, cookie, headers, set }) => {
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

    const res = await apiKeyService.revoke(ctx, params.id);
    if (!res.ok) {
      set.status = res.code === 'FORBIDDEN' ? 403 : 404;
      return {
        success: false as const,
        error: { code: res.code, message: res.message },
        meta: { requestId },
      };
    }

    return { success: true as const, data: res.data, meta: { requestId } };
  },
  {
    detail: { tags: ['Security'], summary: 'Revoke API key' },
    params: t.Object({ id: t.String({ format: 'uuid' }) }),
  }
);
