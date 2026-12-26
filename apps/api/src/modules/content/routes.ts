import { Elysia, t } from 'elysia';
import { eq } from 'drizzle-orm';
import { db } from '../../db';
import { contentTypes } from '../../db/schema';
import { withTenantContext } from '../../db/tenant-context';
import { ContentService } from './service';
import { resolveAuthContext } from '../../middleware/auth';
import { hasPermission } from '../rbac/policy';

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

function parseIfMatchHeader(rawHeader: string | undefined): { valid: true; revision?: number } | { valid: false } {
  if (rawHeader === undefined) {
    return { valid: true };
  }
  const normalized = rawHeader.trim().replace(/^W\//, '').replace(/^"|"$/g, '').replace(/^revision-/, '');
  if (!/^[1-9]\d*$/.test(normalized)) {
    return { valid: false };
  }
  const parsed = Number(normalized);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return { valid: false };
  }
  return { valid: true, revision: parsed };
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
      if (!hasPermission(ctx, 'content:read')) {
        set.status = 403;
        return {
          success: false as const,
          error: { code: 'FORBIDDEN', message: 'Insufficient permissions' },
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
    async ({ query, cookie, headers, set }) => {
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

      const limit = query.limit ? Number(query.limit) : undefined;
      const offset = query.offset ? Number(query.offset) : undefined;
      const res = await contentService.list(ctx, {
        limit: Number.isFinite(limit) ? limit : undefined,
        offset: Number.isFinite(offset) ? offset : undefined,
        cursor: query.cursor,
        q: query.q,
        status: query.status,
      });
      if (!res.ok) {
        set.status = mapErrorStatus(res.code);
        return {
          success: false as const,
          error: { code: res.code, message: res.message },
          meta: { requestId },
        };
      }

      return {
        success: true as const,
        data: res.data,
        meta: {
          requestId,
          hasMore: res.meta?.hasMore ?? false,
          nextCursor: res.meta?.nextCursor ?? null,
          counts: res.meta?.counts,
        },
      };
    },
    {
      detail: { tags: ['Content'], summary: 'List contents for organization (supports keyset cursor and filters)' },
      query: t.Object({
        limit: t.Optional(t.String()),
        offset: t.Optional(t.String()),
        cursor: t.Optional(t.String({ maxLength: 256 })),
        q: t.Optional(t.String({ maxLength: 200 })),
        status: t.Optional(t.String({ maxLength: 40 })),
      }),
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
        locale: t.Optional(t.String({ minLength: 2, maxLength: 10 })),
        title: t.Optional(t.String({ maxLength: 255 })),
        metaTitle: t.Optional(t.String({ maxLength: 70 })),
        metaDescription: t.Optional(t.String({ maxLength: 160 })),
        canonicalUrl: t.Optional(t.Nullable(t.String({ maxLength: 2048 }))),
      }),
    }
  )
  .get(
    '/:id',
    async ({ params, query, cookie, headers, set }) => {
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
      const res = await contentService.getById(ctx, params.id, query.locale);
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
      detail: { tags: ['Content'], summary: 'Get content detail and current revision' },
      params: t.Object({ id: t.String({ format: 'uuid' }) }),
      query: t.Object({ locale: t.Optional(t.String({ minLength: 2, maxLength: 10 })) }),
    }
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
      const parsedIfMatch = parseIfMatchHeader(headers['if-match']);
      if (!parsedIfMatch.valid) {
        set.status = 412;
        return {
          success: false as const,
          error: {
            code: 'PRECONDITION_FAILED',
            message: 'Malformed If-Match header; expected a positive revision integer',
          },
          meta: { requestId },
        };
      }
      const expectedRevisionNumber = parsedIfMatch.revision ?? body.expectedRevisionNumber;
      if (expectedRevisionNumber === undefined) {
        set.status = 428;
        return {
          success: false as const,
          error: {
            code: 'PRECONDITION_REQUIRED',
            message: 'If-Match header or expectedRevisionNumber is required to prevent lost updates',
          },
          meta: { requestId },
        };
      }
      const res = await contentService.update(ctx, {
        contentId: params.id,
        slug: body.slug,
        document: body.document,
        expectedRevisionNumber,
        locale: body.locale,
        title: body.title,
        metaTitle: body.metaTitle,
        metaDescription: body.metaDescription,
        canonicalUrl: body.canonicalUrl,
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
      params: t.Object({ id: t.String({ format: 'uuid' }) }),
      body: t.Object({
        slug: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
        document: t.Unknown(),
        expectedRevisionNumber: t.Optional(t.Integer({ minimum: 1 })),
        locale: t.Optional(t.String({ minLength: 2, maxLength: 10 })),
        title: t.Optional(t.String({ maxLength: 255 })),
        metaTitle: t.Optional(t.String({ maxLength: 70 })),
        metaDescription: t.Optional(t.String({ maxLength: 160 })),
        canonicalUrl: t.Optional(t.Nullable(t.String({ maxLength: 2048 }))),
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
    {
      detail: { tags: ['Content'], summary: 'Delete content' },
      params: t.Object({ id: t.String({ format: 'uuid' }) }),
    }
  );
