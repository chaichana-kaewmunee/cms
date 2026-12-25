import { and, desc, eq } from 'drizzle-orm';
import { validateBlockDocument, type BlockDocument } from '@secure-cms/shared';
import { db, type Database } from '../../db';
import { withTenantContext } from '../../db/tenant-context';
import { auditLogs, contentRevisions, contents } from '../../db/schema';
import { hasPermission, type AuthContext } from '../rbac/policy';

export interface CreateContentInput {
  contentTypeId: string;
  slug: string;
  document: unknown;
}

export interface UpdateContentInput {
  contentId: string;
  slug?: string;
  document: unknown;
  expectedRevisionNumber?: number;
}

export type ServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: 'FORBIDDEN' | 'NOT_FOUND' | 'VALIDATION_ERROR' | 'CONFLICT'; message: string };

export class ContentService {
  constructor(private readonly db: Database) {}

  async list(ctx: AuthContext): Promise<ServiceResult<typeof contents.$inferSelect[]>> {
    if (!hasPermission(ctx, 'content:read')) {
      return { ok: false, code: 'FORBIDDEN', message: 'Insufficient permissions' };
    }

    const rows = await withTenantContext(this.db, ctx.organizationId, (tx) =>
      tx
        .select()
        .from(contents)
        .where(eq(contents.organizationId, ctx.organizationId))
        .orderBy(desc(contents.updatedAt))
        .limit(25)
    );

    return { ok: true, data: rows };
  }

  async create(
    ctx: AuthContext,
    input: CreateContentInput
  ): Promise<ServiceResult<{ id: string; status: string; revisionNumber: number }>> {
    if (!hasPermission(ctx, 'content:create')) {
      return { ok: false, code: 'FORBIDDEN', message: 'Insufficient permissions' };
    }

    const validation = validateBlockDocument(input.document);
    if (!validation.valid) {
      return { ok: false, code: 'VALIDATION_ERROR', message: validation.error };
    }

    const result = await withTenantContext(this.db, ctx.organizationId, async (tx) => {
      const [created] = await tx
        .insert(contents)
        .values({
          organizationId: ctx.organizationId,
          contentTypeId: input.contentTypeId,
          slug: input.slug,
          status: 'draft',
          createdBy: ctx.userId,
        })
        .returning({ id: contents.id, status: contents.status });

      if (!created) {
        throw new Error('Failed to create content');
      }

      const [rev] = await tx
        .insert(contentRevisions)
        .values({
          organizationId: ctx.organizationId,
          contentId: created.id,
          revisionNumber: 1,
          documentJson: validation.document,
          createdBy: ctx.userId,
        })
        .returning({ id: contentRevisions.id, revisionNumber: contentRevisions.revisionNumber });

      await tx
        .update(contents)
        .set({ currentRevisionId: rev!.id })
        .where(and(eq(contents.id, created.id), eq(contents.organizationId, ctx.organizationId)));

      await tx.insert(auditLogs).values({
        organizationId: ctx.organizationId,
        actorId: ctx.userId,
        action: 'content.create',
        resourceType: 'content',
        resourceId: created.id,
        metadataJson: { slug: input.slug, revisionNumber: rev!.revisionNumber },
      });

      return {
        id: created.id,
        status: created.status,
        revisionNumber: rev!.revisionNumber,
      };
    });

    return { ok: true, data: result };
  }

  async getById(
    ctx: AuthContext,
    contentId: string
  ): Promise<
    ServiceResult<{
      content: typeof contents.$inferSelect;
      document: BlockDocument | null;
      revisionNumber: number | null;
    }>
  > {
    if (!hasPermission(ctx, 'content:read')) {
      return { ok: false, code: 'FORBIDDEN', message: 'Insufficient permissions' };
    }

    const row = await withTenantContext(this.db, ctx.organizationId, async (tx) => {
      const [content] = await tx
        .select()
        .from(contents)
        .where(and(eq(contents.id, contentId), eq(contents.organizationId, ctx.organizationId)))
        .limit(1);

      if (!content) return null;

      let document: BlockDocument | null = null;
      let revisionNumber: number | null = null;

      if (content.currentRevisionId) {
        const [rev] = await tx
          .select()
          .from(contentRevisions)
          .where(eq(contentRevisions.id, content.currentRevisionId))
          .limit(1);
        if (rev) {
          document = rev.documentJson as BlockDocument;
          revisionNumber = rev.revisionNumber;
        }
      }

      return { content, document, revisionNumber };
    });

    if (!row) {
      return { ok: false, code: 'NOT_FOUND', message: 'Content not found' };
    }

    return { ok: true, data: row };
  }

  async update(
    ctx: AuthContext,
    input: UpdateContentInput
  ): Promise<ServiceResult<{ id: string; revisionNumber: number }>> {
    const validation = validateBlockDocument(input.document);
    if (!validation.valid) {
      return { ok: false, code: 'VALIDATION_ERROR', message: validation.error };
    }

    return withTenantContext(this.db, ctx.organizationId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(contents)
        .where(
          and(eq(contents.id, input.contentId), eq(contents.organizationId, ctx.organizationId))
        )
        .for('update')
        .limit(1);

      if (!existing) {
        return { ok: false as const, code: 'NOT_FOUND' as const, message: 'Content not found' };
      }

      if (!hasPermission(ctx, 'content:update', existing.createdBy)) {
        return { ok: false as const, code: 'FORBIDDEN' as const, message: 'Insufficient permissions' };
      }

      if (existing.status === 'in_review' || existing.status === 'approved') {
        return {
          ok: false as const,
          code: 'CONFLICT' as const,
          message: `Cannot edit content while in ${existing.status} status`,
        };
      }

      const [latestRev] = await tx
        .select()
        .from(contentRevisions)
        .where(
          and(
            eq(contentRevisions.contentId, existing.id),
            eq(contentRevisions.organizationId, ctx.organizationId)
          )
        )
        .orderBy(desc(contentRevisions.revisionNumber))
        .limit(1);

      const currentRevNum = latestRev?.revisionNumber ?? 0;
      if (
        input.expectedRevisionNumber !== undefined &&
        input.expectedRevisionNumber !== currentRevNum
      ) {
        return {
          ok: false as const,
          code: 'CONFLICT' as const,
          message: `Revision conflict: expected ${input.expectedRevisionNumber}, current is ${currentRevNum}`,
        };
      }

      const nextRevNum = currentRevNum + 1;
      const [newRev] = await tx
        .insert(contentRevisions)
        .values({
          organizationId: ctx.organizationId,
          contentId: existing.id,
          revisionNumber: nextRevNum,
          documentJson: validation.document,
          createdBy: ctx.userId,
        })
        .returning({ id: contentRevisions.id, revisionNumber: contentRevisions.revisionNumber });

      await tx
        .update(contents)
        .set({
          slug: input.slug ?? existing.slug,
          status: existing.status === 'published' ? 'draft' : existing.status,
          currentRevisionId: newRev!.id,
          updatedAt: new Date(),
        })
        .where(and(eq(contents.id, existing.id), eq(contents.organizationId, ctx.organizationId)));

      await tx.insert(auditLogs).values({
        organizationId: ctx.organizationId,
        actorId: ctx.userId,
        action: 'content.update',
        resourceType: 'content',
        resourceId: existing.id,
        metadataJson: { revisionNumber: newRev!.revisionNumber },
      });

      return {
        ok: true as const,
        data: { id: existing.id, revisionNumber: newRev!.revisionNumber },
      };
    });
  }

  async remove(
    ctx: AuthContext,
    contentId: string
  ): Promise<ServiceResult<{ id: string; deleted: true }>> {
    return withTenantContext(this.db, ctx.organizationId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(contents)
        .where(and(eq(contents.id, contentId), eq(contents.organizationId, ctx.organizationId)))
        .limit(1);

      if (!existing) {
        return { ok: false as const, code: 'NOT_FOUND' as const, message: 'Content not found' };
      }

      if (!hasPermission(ctx, 'content:delete', existing.createdBy)) {
        return { ok: false as const, code: 'FORBIDDEN' as const, message: 'Insufficient permissions' };
      }

      await tx
        .delete(contents)
        .where(and(eq(contents.id, existing.id), eq(contents.organizationId, ctx.organizationId)));

      await tx.insert(auditLogs).values({
        organizationId: ctx.organizationId,
        actorId: ctx.userId,
        action: 'content.delete',
        resourceType: 'content',
        resourceId: existing.id,
        metadataJson: { slug: existing.slug },
      });

      return { ok: true as const, data: { id: existing.id, deleted: true as const } };
    });
  }
}
