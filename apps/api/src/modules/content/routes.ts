import { Elysia, t } from 'elysia';
import { eq } from 'drizzle-orm';
import { db } from '../../db';
import { contentTypes } from '../../db/schema';
import { withTenantContext } from '../../db/tenant-context';
import { ContentService } from './service';
import { resolveAuthContext } from '../../middleware/auth';

const contentService = new ContentService(db);

function mapErrorStatus(code: 'FORBIDDEN' | 'NOT_FOUND' | 'VALIDATION_ERROR' | 'CONFLICT'): number {
  switch (code) {
    case 'FORBIDDEN':
      return 403;
    case 'NOT_FOUND':
      return 404;
    case 'VALIDATION_ERROR':
      return 422;
    case 'CONFLICT':
      return 409;
  }
}

export const contentRoutes = new Elysia({ prefix: '/api/v1/contents' })
  .get(
    '/types',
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
      const types = await withTenantContext(db, ctx.organizationId, (tx) =>
        tx
          .select({ id: contentTypes.id, name: contentTypes.name })
          .from(contentTypes)
          .where(eq(contentTypes.organizationId, ctx.organizationId))
      );
      return { success: true as const, data: types, meta: { requestId } };
    },
    { detail: { tags: ['Content'], summary: 'List content types for organization' } }
  )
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

      const res = await contentService.list(ctx);
      if (!res.ok) {
        set.status = mapErrorStatus(res.code);
        return {
          success: false as const,
          error: { code: res.code, message: res.message },
          meta: { requestId },
        };
      }

      return { success: true as const, data: res.data, meta: { requestId } };
    },
    {
      detail: { tags: ['Content'], summary: 'List contents for organization' },
    }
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

      const res = await contentService.create(ctx, body);
      if (!res.ok) {
        set.status = mapErrorStatus(res.code);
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
      detail: { tags: ['Content'], summary: 'Create content with initial revision' },
      body: t.Object({
        contentTypeId: t.String({ format: 'uuid' }),
        slug: t.String({ minLength: 1, maxLength: 200 }),
        document: t.Unknown(),
      }),
    }
  )
  .get(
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
      const res = await contentService.getById(ctx, params.id);
      if (!res.ok) {
        set.status = mapErrorStatus(res.code);
        return {
          success: false as const,
          error: { code: res.code, message: res.message },
          meta: { requestId },
        };
      }
      return { success: true as const, data: res.data, meta: { requestId } };
    },
    { detail: { tags: ['Content'], summary: 'Get content detail and current revision' } }
  )
  .patch(
    '/:id',
    async ({ params, body, cookie, headers, set }) => {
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
      const ifMatch = headers['if-match'];
      const parsedExpected = ifMatch ? Number(ifMatch.replace(/^"|"$/g, '').replace('revision-', '')) : undefined;
      const res = await contentService.update(ctx, {
        contentId: params.id,
        slug: body.slug,
        document: body.document,
        expectedRevisionNumber: Number.isInteger(parsedExpected) ? parsedExpected : body.expectedRevisionNumber,
      });
      if (!res.ok) {
        set.status = mapErrorStatus(res.code);
        return {
          success: false as const,
          error: { code: res.code, message: res.message },
          meta: { requestId },
        };
      }
      return { success: true as const, data: res.data, meta: { requestId } };
    },
    {
      detail: { tags: ['Content'], summary: 'Update content and create new immutable revision' },
      body: t.Object({
        slug: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
        document: t.Unknown(),
        expectedRevisionNumber: t.Optional(t.Integer({ minimum: 1 })),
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
      const res = await contentService.remove(ctx, params.id);
      if (!res.ok) {
        set.status = mapErrorStatus(res.code);
        return {
          success: false as const,
          error: { code: res.code, message: res.message },
          meta: { requestId },
        };
      }
      return { success: true as const, data: res.data, meta: { requestId } };
    },
    { detail: { tags: ['Content'], summary: 'Delete content' } }
  );
