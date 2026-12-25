import { Elysia, t } from 'elysia';
import { db } from '../../db';
import { ApiKeyService } from './service';
import { resolveAuthContext } from '../../middleware/auth';

const apiKeyService = new ApiKeyService(db);

export const apiKeyRoutes = new Elysia({ prefix: '/api/v1/api-keys' })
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

      const res = await apiKeyService.create(ctx, {
        name: body.name,
        scopes: body.scopes,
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
  { detail: { tags: ['Security'], summary: 'Revoke API key' } }
);
