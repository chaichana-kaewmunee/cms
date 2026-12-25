import { Elysia } from 'elysia';
import { db } from '../../db';
import { auditLogs, mediaAssets } from '../../db/schema';
import { withTenantContext } from '../../db/tenant-context';
import { resolveAuthContext } from '../../middleware/auth';
import { hasPermission } from '../rbac/policy';
import { MAX_UPLOAD_BYTES, validateMediaUpload } from './validator';
import { storeMediaObject } from './storage';

export const mediaRoutes = new Elysia({ prefix: '/api/v1/media' }).post(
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

    await withTenantContext(db, ctx.organizationId, async (tx) => {
      await tx.insert(mediaAssets).values({
        organizationId: ctx.organizationId,
        storageKey,
        mimeType: validation.mime,
        sizeBytes: bytes.byteLength,
        uploadedBy: ctx.userId,
      });
      await tx.insert(auditLogs).values({
        organizationId: ctx.organizationId,
        actorId: ctx.userId,
        action: 'media.upload',
        resourceType: 'media',
        resourceId: storageKey,
        metadataJson: { mime: validation.mime, sizeBytes: bytes.byteLength },
      });
    });

    set.status = 201;
    return {
      success: true as const,
      data: { storageKey, mime: validation.mime, sizeBytes: bytes.byteLength },
      meta: { requestId },
    };
  },
  {
    detail: { tags: ['Content'], summary: 'Upload media with magic-byte validation' },
  }
);
