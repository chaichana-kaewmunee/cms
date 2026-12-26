import { Elysia, t } from 'elysia';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../../db';
import { apiKeys, auditLogs, mediaAssets, publishedContentMedia } from '../../db/schema';
import { withTenantContext } from '../../db/tenant-context';
import { resolveAuthContext } from '../../middleware/auth';
import { hasPermission } from '../rbac/policy';
import { resolvePublicTenant } from '../seo/routes';
import { shouldTouchApiKey } from '../seo/cache';
import { MAX_UPLOAD_BYTES, validateMediaUpload } from './validator';
import { deleteMediaObject, readMediaObject, storeMediaObject } from './storage';

export const mediaRoutes = new Elysia({ prefix: '/api/v1/media' })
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
      if (!hasPermission(ctx, 'content:read')) {
        set.status = 403;
        return {
          success: false as const,
          error: { code: 'FORBIDDEN', message: 'Insufficient permissions' },
          meta: { requestId },
        };
      }

      const data = await withTenantContext(db, ctx.organizationId, async (tx) => {
        const rows = await tx
          .select({
            id: mediaAssets.id,
            storageKey: mediaAssets.storageKey,
            mimeType: mediaAssets.mimeType,
            sizeBytes: mediaAssets.sizeBytes,
            createdAt: mediaAssets.createdAt,
          })
          .from(mediaAssets)
          .where(eq(mediaAssets.organizationId, ctx.organizationId))
          .orderBy(desc(mediaAssets.createdAt))
          .limit(100);

        if (rows.length === 0) return [];
        const refs = await tx
          .select({ mediaId: publishedContentMedia.mediaId })
          .from(publishedContentMedia)
          .where(
            and(
              eq(publishedContentMedia.organizationId, ctx.organizationId),
              inArray(
                publishedContentMedia.mediaId,
                rows.map((r) => r.id)
              )
            )
          );
        const publishedIds = new Set(refs.map((r) => r.mediaId));
        return rows.map((r) => ({ ...r, publishedInUse: publishedIds.has(r.id) }));
      });

      return { success: true as const, data, meta: { requestId } };
    },
    { detail: { tags: ['Content'], summary: 'List media assets for organization' } }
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
      if (!hasPermission(ctx, 'content:delete')) {
        set.status = 403;
        return {
          success: false as const,
          error: { code: 'FORBIDDEN', message: 'Insufficient permissions' },
          meta: { requestId },
        };
      }

      const result = await withTenantContext(db, ctx.organizationId, async (tx) => {
        const [asset] = await tx
          .select({ id: mediaAssets.id, storageKey: mediaAssets.storageKey, mimeType: mediaAssets.mimeType })
          .from(mediaAssets)
          .where(and(eq(mediaAssets.id, params.id), eq(mediaAssets.organizationId, ctx.organizationId)))
          .limit(1);
        if (!asset) {
          return { ok: false as const, status: 404 as const, code: 'NOT_FOUND', message: 'Media asset not found' };
        }

        const [inUse] = await tx
          .select({ mediaId: publishedContentMedia.mediaId })
          .from(publishedContentMedia)
          .where(
            and(
              eq(publishedContentMedia.organizationId, ctx.organizationId),
              eq(publishedContentMedia.mediaId, asset.id)
            )
          )
          .limit(1);
        if (inUse) {
          return {
            ok: false as const,
            status: 409 as const,
            code: 'CONFLICT',
            message: 'Cannot delete media asset referenced by published content',
          };
        }

        await tx
          .delete(mediaAssets)
          .where(and(eq(mediaAssets.id, asset.id), eq(mediaAssets.organizationId, ctx.organizationId)));

        await tx.insert(auditLogs).values({
          organizationId: ctx.organizationId,
          actorId: ctx.userId,
          action: 'media.delete',
          resourceType: 'media',
          resourceId: asset.id,
          metadataJson: { storageKey: asset.storageKey, mime: asset.mimeType },
        });

        return { ok: true as const, storageKey: asset.storageKey, id: asset.id };
      });

      if (!result.ok) {
        set.status = result.status;
        return {
          success: false as const,
          error: { code: result.code, message: result.message },
          meta: { requestId },
        };
      }

      await deleteMediaObject(result.storageKey).catch(() => {});
      return { success: true as const, data: { id: result.id, deleted: true }, meta: { requestId } };
    },
    {
      detail: { tags: ['Content'], summary: 'Delete unused media asset' },
      params: t.Object({ id: t.String({ format: 'uuid' }) }),
    }
  )
  .post(
    '/upload',
    async ({ request, cookie, headers, set }) => {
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

      if (!hasPermission(ctx, 'content:create')) {
        set.status = 403;
        return {
          success: false as const,
          error: { code: 'FORBIDDEN', message: 'Insufficient permissions' },
          meta: { requestId },
        };
      }

      const contentLength = Number(headers['content-length'] ?? 0);
      if (Number.isFinite(contentLength) && contentLength > MAX_UPLOAD_BYTES + 65_536) {
        set.status = 413;
        return {
          success: false as const,
          error: { code: 'PAYLOAD_TOO_LARGE', message: 'File exceeds 10 MB limit' },
          meta: { requestId },
        };
      }

      const formData = await request.formData();
      const file = formData.get('file');
      if (!(file instanceof File)) {
        set.status = 400;
        return {
          success: false as const,
          error: { code: 'BAD_REQUEST', message: 'file field is required' },
          meta: { requestId },
        };
      }

      if (file.size > MAX_UPLOAD_BYTES) {
        set.status = 413;
        return {
          success: false as const,
          error: { code: 'PAYLOAD_TOO_LARGE', message: 'File exceeds 10 MB limit' },
          meta: { requestId },
        };
      }

      const bytes = new Uint8Array(await file.arrayBuffer());
      const validation = validateMediaUpload(bytes);
      if (!validation.valid) {
        set.status = 422;
        return {
          success: false as const,
          error: { code: 'INVALID_MEDIA', message: validation.error },
          meta: { requestId },
        };
      }

      const storageKey = `${ctx.organizationId}/${crypto.randomUUID()}`;
      await storeMediaObject(storageKey, bytes, validation.mime);

      let assetId: string;
      try {
        assetId = await withTenantContext(db, ctx.organizationId, async (tx) => {
          const [inserted] = await tx
            .insert(mediaAssets)
            .values({
              organizationId: ctx.organizationId,
              storageKey,
              mimeType: validation.mime,
              sizeBytes: bytes.byteLength,
              uploadedBy: ctx.userId,
            })
            .returning({ id: mediaAssets.id });

          if (!inserted) {
            throw new Error('Failed to persist media asset metadata');
          }

          await tx.insert(auditLogs).values({
            organizationId: ctx.organizationId,
            actorId: ctx.userId,
            action: 'media.upload',
            resourceType: 'media',
            resourceId: inserted.id,
            metadataJson: {
              storageKey,
              mime: validation.mime,
              sizeBytes: bytes.byteLength,
            },
          });

          return inserted.id;
        });
      } catch (err) {
        await deleteMediaObject(storageKey).catch(() => {});
        throw err;
      }

      set.status = 201;
      return {
        success: true as const,
        data: {
          id: assetId,
          storageKey,
          mime: validation.mime,
          sizeBytes: bytes.byteLength,
        },
        meta: { requestId },
      };
    },
    {
      detail: { tags: ['Content'], summary: 'Upload media with magic-byte validation' },
    }
  )
  .get(
    '/:id',
    async ({ params, query, cookie, headers, set }) => {
      const requestId = crypto.randomUUID();
      let targetOrgId: string | null = null;
      let publicApiKeyId: string | null = null;

      const ctx = await resolveAuthContext(cookie, headers);
      if (ctx) {
        if (!hasPermission(ctx, 'content:read')) {
          set.status = 403;
          return {
            success: false as const,
            error: { code: 'FORBIDDEN', message: 'Insufficient permissions' },
            meta: { requestId },
          };
        }
        targetOrgId = ctx.organizationId;
      } else {
        const publicTenant = await resolvePublicTenant(headers, query.orgId);
        if (!publicTenant.ok) {
          set.status = publicTenant.status === 400 ? 401 : publicTenant.status;
          return {
            success: false as const,
            error: { code: publicTenant.code, message: publicTenant.message },
            meta: { requestId },
          };
        }
        targetOrgId = publicTenant.orgId;
        publicApiKeyId = publicTenant.apiKeyId;
      }

      const asset = await withTenantContext(db, targetOrgId, async (tx) => {
        if (publicApiKeyId && (await shouldTouchApiKey(publicApiKeyId))) {
          await tx
            .update(apiKeys)
            .set({ lastUsedAt: new Date() })
            .where(and(eq(apiKeys.id, publicApiKeyId), eq(apiKeys.organizationId, targetOrgId)));
        }

        const [row] = await tx
          .select()
          .from(mediaAssets)
          .where(
            and(eq(mediaAssets.id, params.id), eq(mediaAssets.organizationId, targetOrgId))
          )
          .limit(1);
        if (!row) return null;

        // Public / API-key callers may ONLY read media referenced in a live published revision.
        // Backed by B-tree index idx_pub_content_media_org_media (O(log n)).
        if (!ctx) {
          const [publishedRef] = await tx
            .select({ mediaId: publishedContentMedia.mediaId })
            .from(publishedContentMedia)
            .where(
              and(
                eq(publishedContentMedia.organizationId, targetOrgId),
                eq(publishedContentMedia.mediaId, row.id)
              )
            )
            .limit(1);
          if (!publishedRef) return null;
        }

        return row;
      });

      if (!asset) {
        set.status = 404;
        return {
          success: false as const,
          error: { code: 'NOT_FOUND', message: 'Media asset not found' },
          meta: { requestId },
        };
      }

      const bytes = await readMediaObject(asset.storageKey);
      if (!bytes) {
        set.status = 404;
        return {
          success: false as const,
          error: { code: 'NOT_FOUND', message: 'Media object bytes not found' },
          meta: { requestId },
        };
      }

      const disposition = asset.mimeType === 'application/pdf' ? 'attachment' : 'inline';
      return new Response(Buffer.from(bytes), {
        status: 200,
        headers: {
          'Content-Type': asset.mimeType,
          'Content-Length': String(bytes.byteLength),
          'Content-Disposition': disposition,
          'Content-Security-Policy': "default-src 'none'; sandbox",
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'private, max-age=3600',
        },
      });
    },
    {
      detail: { tags: ['Content'], summary: 'Read tenant-scoped media asset bytes' },
      params: t.Object({
        id: t.String({ format: 'uuid' }),
      }),
      query: t.Object({
        orgId: t.Optional(t.String()),
      }),
    }
  );
