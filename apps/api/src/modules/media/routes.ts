import { Elysia, t } from 'elysia';
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { db } from '../../db';
import { auditLogs, contentRevisions, contents, mediaAssets } from '../../db/schema';
import { withTenantContext } from '../../db/tenant-context';
import { resolveAuthContext } from '../../middleware/auth';
import { hasPermission } from '../rbac/policy';
import { resolvePublicTenant } from '../seo/routes';
import { MAX_UPLOAD_BYTES, validateMediaUpload } from './validator';
import { deleteMediaObject, readMediaObject, storeMediaObject } from './storage';

export const mediaRoutes = new Elysia({ prefix: '/api/v1/media' })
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
      }

      const asset = await withTenantContext(db, targetOrgId, async (tx) => {
        const [row] = await tx
          .select()
          .from(mediaAssets)
          .where(
            and(eq(mediaAssets.id, params.id), eq(mediaAssets.organizationId, targetOrgId))
          )
          .limit(1);
        if (!row) return null;

        // Public / API-key callers may ONLY read media referenced in a live published revision.
        // Uses JSONB containment (@>) backed by GIN (jsonb_path_ops) instead of ::text LIKE full scans.
        if (!ctx) {
          const blockProbe = JSON.stringify({
            blocks: [{ type: 'image', data: { mediaId: row.id } }],
          });
          const [publishedRef] = await tx
            .select({ id: contents.id })
            .from(contents)
            .innerJoin(contentRevisions, eq(contents.publishedRevisionId, contentRevisions.id))
            .where(
              and(
                eq(contents.organizationId, targetOrgId),
                isNotNull(contents.publishedRevisionId),
                sql`(
                  ${contentRevisions.documentJson} @> ${blockProbe}::jsonb
                  OR EXISTS (
                    SELECT 1
                    FROM jsonb_each(COALESCE(${contentRevisions.metadataJson} -> 'localizations', '{}'::jsonb)) AS loc
                    WHERE (loc.value -> 'document') @> ${blockProbe}::jsonb
                  )
                )`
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
