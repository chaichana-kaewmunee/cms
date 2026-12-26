import { Elysia, t } from 'elysia';
import { and, desc, eq, ilike, lt, or, type SQL } from 'drizzle-orm';
import { db } from '../../db';
import { auditLogs, users } from '../../db/schema';
import { withTenantContext } from '../../db/tenant-context';
import { hasPermission } from '../rbac/policy';
import { resolveAuthContext } from '../../middleware/auth';
import { decodeCursor, encodeCursor } from '../../utils/cursor';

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
    const limit = Math.min(Math.max(Number.isFinite(parsedLimit) ? parsedLimit : 50, 1), 100);
    const decoded = query.cursor ? decodeCursor(query.cursor) : null;
    if (query.cursor && !decoded) {
      set.status = 422;
      return {
        success: false as const,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid pagination cursor' },
        meta: { requestId },
      };
    }
    const parsedOffset = query.offset ? Number(query.offset) : 0;
    const offset = decoded ? 0 : Math.max(Number.isFinite(parsedOffset) ? parsedOffset : 0, 0);
    const trimmedQ = query.q?.trim();

    const rows = await withTenantContext(db, ctx.organizationId, (tx) => {
      const conditions: SQL[] = [eq(auditLogs.organizationId, ctx.organizationId)];
      if (trimmedQ) {
        const escaped = trimmedQ.replace(/[%_\\]/g, '\\$&');
        const pattern = `%${escaped}%`;
        conditions.push(
          or(
            ilike(auditLogs.action, pattern),
            ilike(auditLogs.resourceType, pattern),
            ilike(auditLogs.resourceId, pattern),
            ilike(users.email, pattern)
          )!
        );
      }
      if (decoded) {
        conditions.push(
          or(
            lt(auditLogs.createdAt, new Date(decoded.timestamp)),
            and(
              eq(auditLogs.createdAt, new Date(decoded.timestamp)),
              lt(auditLogs.id, decoded.id)
            )
          )!
        );
      }

      return tx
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
        .where(and(...conditions))
        .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
        .limit(limit + 1)
        .offset(offset);
    });

    const hasMore = rows.length > limit;
    const logs = hasMore ? rows.slice(0, limit) : rows;
    const last = logs[logs.length - 1];
    const nextCursor = hasMore && last ? encodeCursor(last.createdAt, last.id) : null;

    return {
      success: true as const,
      data: logs,
      meta: { requestId, hasMore, nextCursor },
    };
  },
  {
    detail: { tags: ['Security'], summary: 'List audit logs for organization (supports keyset cursor)' },
    query: t.Object({
      limit: t.Optional(t.String()),
      offset: t.Optional(t.String()),
      cursor: t.Optional(t.String({ maxLength: 256 })),
      q: t.Optional(t.String({ maxLength: 200 })),
    }),
  }
);
