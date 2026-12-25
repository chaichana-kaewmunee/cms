import { and, eq } from 'drizzle-orm';
import type { Database } from '../../db';
import { withTenantContext } from '../../db/tenant-context';
import { auditLogs, contents } from '../../db/schema';
import type { AuthContext } from '../rbac/policy';
import {
  evaluateWorkflowTransition,
  type WorkflowAction,
  type WorkflowStatus,
} from './state-machine';

export type WorkflowServiceResult =
  | { ok: true; data: { id: string; status: WorkflowStatus } }
  | { ok: false; code: 'FORBIDDEN' | 'NOT_FOUND' | 'CONFLICT'; message: string };

export class WorkflowService {
  constructor(private readonly db: Database) {}

  async transition(
    ctx: AuthContext,
    contentId: string,
    action: WorkflowAction
  ): Promise<WorkflowServiceResult> {
    return withTenantContext(this.db, ctx.organizationId, async (tx) => {
      const [content] = await tx
        .select()
        .from(contents)
        .where(and(eq(contents.id, contentId), eq(contents.organizationId, ctx.organizationId)))
        .limit(1);

      if (!content) {
        return { ok: false as const, code: 'NOT_FOUND' as const, message: 'Content not found' };
      }

      const evaluation = evaluateWorkflowTransition({
        ctx,
        action,
        currentStatus: content.status as WorkflowStatus,
        contentAuthorId: content.createdBy,
      });

      if (!evaluation.ok) {
        return evaluation;
      }

      // Optimistic locking: ensure status has not changed concurrently
      const updated = await tx
        .update(contents)
        .set({ status: evaluation.nextStatus, updatedAt: new Date() })
        .where(
          and(
            eq(contents.id, content.id),
            eq(contents.organizationId, ctx.organizationId),
            eq(contents.status, content.status)
          )
        )
        .returning({ id: contents.id, status: contents.status });

      if (updated.length === 0) {
        return {
          ok: false as const,
          code: 'CONFLICT' as const,
          message: 'Concurrent workflow state change detected',
        };
      }

      // Transactional audit log
      await tx.insert(auditLogs).values({
        organizationId: ctx.organizationId,
        actorId: ctx.userId,
        action: `workflow.${action}`,
        resourceType: 'content',
        resourceId: content.id,
        metadataJson: {
          fromStatus: content.status,
          toStatus: evaluation.nextStatus,
        },
      });

      return {
        ok: true as const,
        data: { id: content.id, status: evaluation.nextStatus },
      };
    });
  }
}
