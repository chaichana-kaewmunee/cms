import { Elysia, t } from 'elysia';
import { desc, eq } from 'drizzle-orm';
import { db } from '../../db';
import { auditLogs, users } from '../../db/schema';
import { withTenantContext } from '../../db/tenant-context';
import { hasPermission } from '../rbac/policy';
import { resolveAuthContext } from '../../middleware/auth';

export const auditRoutes = new Elysia({ prefix: '/api/v1/audit-logs' }).get(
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

    if (!hasPermission(ctx, 'audit:read')) {
      set.status = 403;
      return {
        success: false as const,
        error: { code: 'FORBIDDEN', message: 'Insufficient permissions' },
        meta: { requestId },
      };
    }

    const parsedLimit = query.limit ? Number(query.limit) : 50;
    const parsedOffset = query.offset ? Number(query.offset) : 0;
    const limit = Math.min(Math.max(Number.isFinite(parsedLimit) ? parsedLimit : 50, 1), 100);
    const offset = Math.max(Number.isFinite(parsedOffset) ? parsedOffset : 0, 0);

    const logs = await withTenantContext(db, ctx.organizationId, (tx) =>
      tx
        .select({
          id: auditLogs.id,
          organizationId: auditLogs.organizationId,
          actorId: auditLogs.actorId,
          actorEmail: users.email,
          action: auditLogs.action,
          resourceType: auditLogs.resourceType,
          resourceId: auditLogs.resourceId,
          metadataJson: auditLogs.metadataJson,
          createdAt: auditLogs.createdAt,
        })
        .from(auditLogs)
        .leftJoin(users, eq(auditLogs.actorId, users.id))
        .where(eq(auditLogs.organizationId, ctx.organizationId))
        .orderBy(desc(auditLogs.createdAt))
        .limit(limit)
        .offset(offset)
    );

    return { success: true as const, data: logs, meta: { requestId } };
  },
  {
    detail: { tags: ['Security'], summary: 'List audit logs for organization' },
    query: t.Object({
      limit: t.Optional(t.String()),
      offset: t.Optional(t.String()),
    }),
  }
);
