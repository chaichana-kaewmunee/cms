import { Elysia } from 'elysia';
import { desc, eq } from 'drizzle-orm';
import { db } from '../../db';
import { auditLogs } from '../../db/schema';
import { withTenantContext } from '../../db/tenant-context';
import { hasPermission } from '../rbac/policy';
import { resolveAuthContext } from '../../middleware/auth';

export const auditRoutes = new Elysia({ prefix: '/api/v1/audit-logs' }).get(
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

    if (!hasPermission(ctx, 'audit:read')) {
      set.status = 403;
      return {
        success: false as const,
        error: { code: 'FORBIDDEN', message: 'Insufficient permissions' },
        meta: { requestId },
      };
    }

    const logs = await withTenantContext(db, ctx.organizationId, (tx) =>
      tx
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.organizationId, ctx.organizationId))
        .orderBy(desc(auditLogs.createdAt))
        .limit(50)
    );

    return { success: true as const, data: logs, meta: { requestId } };
  },
  {
    detail: { tags: ['Security'], summary: 'List audit logs for organization' },
  }
);
