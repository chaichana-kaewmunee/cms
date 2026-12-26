import { Elysia, t } from 'elysia';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../../db';
import { auditLogs, webhookDeliveries, webhookEndpoints } from '../../db/schema';
import { withTenantContext } from '../../db/tenant-context';
import { resolveAuthContext } from '../../middleware/auth';
import { hasPermission } from '../rbac/policy';
import { isProductionMode } from '../../security/config';
import { signWebhookPayload } from './signer';

const ALLOWED_EVENTS = ['workflow.publish', 'workflow.unpublish'] as const;

function validateWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (isProductionMode()) {
      return parsed.protocol === 'https:';
    }
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const webhookRoutes = new Elysia({ prefix: '/api/v1/webhooks' })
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
      if (!hasPermission(ctx, 'org:manage')) {
        set.status = 403;
        return {
          success: false as const,
          error: { code: 'FORBIDDEN', message: 'Insufficient permissions' },
          meta: { requestId },
        };
      }

      const data = await withTenantContext(db, ctx.organizationId, async (tx) => {
        const endpoints = await tx
          .select({
            id: webhookEndpoints.id,
            url: webhookEndpoints.url,
            eventsJson: webhookEndpoints.eventsJson,
            isActive: webhookEndpoints.isActive,
            createdAt: webhookEndpoints.createdAt,
          })
          .from(webhookEndpoints)
          .where(eq(webhookEndpoints.organizationId, ctx.organizationId))
          .orderBy(desc(webhookEndpoints.createdAt));

        const deliveries = await tx
          .select({
            id: webhookDeliveries.id,
            endpointId: webhookDeliveries.endpointId,
            eventType: webhookDeliveries.eventType,
            status: webhookDeliveries.status,
            attempts: webhookDeliveries.attempts,
            createdAt: webhookDeliveries.createdAt,
          })
          .from(webhookDeliveries)
          .where(eq(webhookDeliveries.organizationId, ctx.organizationId))
          .orderBy(desc(webhookDeliveries.createdAt))
          .limit(30);

        return { endpoints, deliveries };
      });

      return { success: true as const, data, meta: { requestId } };
    },
    { detail: { tags: ['Security'], summary: 'List webhook endpoints and recent deliveries' } }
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
      if (!hasPermission(ctx, 'org:manage')) {
        set.status = 403;
        return {
          success: false as const,
          error: { code: 'FORBIDDEN', message: 'Insufficient permissions' },
          meta: { requestId },
        };
      }

      const url = body.url.trim();
      if (!validateWebhookUrl(url)) {
        set.status = 422;
        return {
          success: false as const,
          error: {
            code: 'VALIDATION_ERROR',
            message: isProductionMode()
              ? 'Webhook URL must use https://'
              : 'Webhook URL must use http:// or https://',
          },
          meta: { requestId },
        };
      }

      const created = await withTenantContext(db, ctx.organizationId, async (tx) => {
        const [row] = await tx
          .insert(webhookEndpoints)
          .values({
            organizationId: ctx.organizationId,
            url,
            eventsJson: body.events,
            isActive: true,
          })
          .returning({
            id: webhookEndpoints.id,
            url: webhookEndpoints.url,
            eventsJson: webhookEndpoints.eventsJson,
            isActive: webhookEndpoints.isActive,
            createdAt: webhookEndpoints.createdAt,
          });
        await tx.insert(auditLogs).values({
          organizationId: ctx.organizationId,
          actorId: ctx.userId,
          action: 'webhook.create',
          resourceType: 'webhook_endpoint',
          resourceId: row!.id,
          metadataJson: { url, events: body.events },
        });
        return row!;
      });

      set.status = 201;
      return { success: true as const, data: created, meta: { requestId } };
    },
    {
      detail: { tags: ['Security'], summary: 'Create webhook endpoint' },
      body: t.Object({
        url: t.String({ minLength: 8, maxLength: 2048 }),
        events: t.Array(t.Union(ALLOWED_EVENTS.map((ev) => t.Literal(ev))), { minItems: 1 }),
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
      if (!hasPermission(ctx, 'org:manage')) {
        set.status = 403;
        return {
          success: false as const,
          error: { code: 'FORBIDDEN', message: 'Insufficient permissions' },
          meta: { requestId },
        };
      }

      const deleted = await withTenantContext(db, ctx.organizationId, async (tx) => {
        const rows = await tx
          .delete(webhookEndpoints)
          .where(
            and(
              eq(webhookEndpoints.id, params.id),
              eq(webhookEndpoints.organizationId, ctx.organizationId)
            )
          )
          .returning({ id: webhookEndpoints.id });
        if (rows.length === 0) return false;
        await tx.insert(auditLogs).values({
          organizationId: ctx.organizationId,
          actorId: ctx.userId,
          action: 'webhook.delete',
          resourceType: 'webhook_endpoint',
          resourceId: params.id,
          metadataJson: {},
        });
        return true;
      });

      if (!deleted) {
        set.status = 404;
        return {
          success: false as const,
          error: { code: 'NOT_FOUND', message: 'Webhook endpoint not found' },
          meta: { requestId },
        };
      }

      return { success: true as const, data: { id: params.id, deleted: true }, meta: { requestId } };
    },
    {
      detail: { tags: ['Security'], summary: 'Delete webhook endpoint' },
      params: t.Object({ id: t.String({ format: 'uuid' }) }),
    }
  )
  .post(
    '/deliveries/:id/dispatch',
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
      if (!hasPermission(ctx, 'org:manage')) {
        set.status = 403;
        return {
          success: false as const,
          error: { code: 'FORBIDDEN', message: 'Insufficient permissions' },
          meta: { requestId },
        };
      }

      const secret = process.env.WEBHOOK_SIGNING_SECRET ?? process.env.SESSION_SECRET ?? 'dev-webhook-secret';
      const job = await withTenantContext(db, ctx.organizationId, async (tx) => {
        const [row] = await tx
          .select({
            id: webhookDeliveries.id,
            eventType: webhookDeliveries.eventType,
            payloadJson: webhookDeliveries.payloadJson,
            attempts: webhookDeliveries.attempts,
            url: webhookEndpoints.url,
          })
          .from(webhookDeliveries)
          .innerJoin(webhookEndpoints, eq(webhookDeliveries.endpointId, webhookEndpoints.id))
          .where(
            and(
              eq(webhookDeliveries.id, params.id),
              eq(webhookDeliveries.organizationId, ctx.organizationId)
            )
          )
          .limit(1);
        return row ?? null;
      });

      if (!job) {
        set.status = 404;
        return {
          success: false as const,
          error: { code: 'NOT_FOUND', message: 'Webhook delivery not found' },
          meta: { requestId },
        };
      }

      const payload = JSON.stringify({
        event: job.eventType,
        organizationId: ctx.organizationId,
        data: job.payloadJson,
        deliveredAt: new Date().toISOString(),
      });
      const signature = signWebhookPayload(secret, payload);
      let ok = false;
      try {
        const res = await fetch(job.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-CMS-Event': job.eventType,
            'X-CMS-Signature': `sha256=${signature}`,
          },
          body: payload,
          signal: AbortSignal.timeout(10_000),
        });
        ok = res.ok;
      } catch {
        ok = false;
      }

      const nextStatus = ok ? 'delivered' : 'failed';
      await withTenantContext(db, ctx.organizationId, (tx) =>
        tx
          .update(webhookDeliveries)
          .set({ status: nextStatus, attempts: job.attempts + 1 })
          .where(
            and(
              eq(webhookDeliveries.id, job.id),
              eq(webhookDeliveries.organizationId, ctx.organizationId)
            )
          )
      );

      return {
        success: true as const,
        data: { id: job.id, status: nextStatus, attempts: job.attempts + 1 },
        meta: { requestId },
      };
    },
    {
      detail: { tags: ['Security'], summary: 'Dispatch a pending/failed webhook delivery with HMAC-SHA256 signature' },
      params: t.Object({ id: t.String({ format: 'uuid' }) }),
    }
  );
