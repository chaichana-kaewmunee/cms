import { randomBytes } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { Database } from '../../db';
import { withTenantContext } from '../../db/tenant-context';
import { apiKeys, auditLogs } from '../../db/schema';
import { hashToken } from '../../security/crypto';
import { hasPermission, type AuthContext } from '../rbac/policy';

export type ApiKeyScope = 'content:read' | 'content:write';

export function generateApiKey(): { rawKey: string; keyPrefix: string; keyHash: string } {
  const secret = randomBytes(24).toString('base64url');
  const rawKey = `scms_live_${secret}`;
  const keyPrefix = rawKey.slice(0, 16);
  const keyHash = hashToken(rawKey);
  return { rawKey, keyPrefix, keyHash };
}

export function hasApiKeyScope(
  scopes: readonly string[] | null | undefined,
  required: ApiKeyScope
): boolean {
  if (!scopes || scopes.length === 0) return false;
  return scopes.includes(required);
}

export class ApiKeyService {
  constructor(private readonly db: Database) {}

  async create(
    ctx: AuthContext,
    input: { name: string; scopes: ApiKeyScope[]; expiresAt?: Date }
  ) {
    if (!hasPermission(ctx, 'apikey:manage')) {
      return { ok: false as const, code: 'FORBIDDEN' as const, message: 'Insufficient permissions' };
    }

    const { rawKey, keyPrefix, keyHash } = generateApiKey();

    const created = await withTenantContext(this.db, ctx.organizationId, async (tx) => {
      const [row] = await tx
        .insert(apiKeys)
        .values({
          organizationId: ctx.organizationId,
          name: input.name,
          keyPrefix,
          keyHash,
          scopesJson: input.scopes,
          expiresAt: input.expiresAt ?? null,
        })
        .returning({ id: apiKeys.id, keyPrefix: apiKeys.keyPrefix, name: apiKeys.name });

      await tx.insert(auditLogs).values({
        organizationId: ctx.organizationId,
        actorId: ctx.userId,
        action: 'apikey.create',
        resourceType: 'api_key',
        resourceId: row!.id,
        metadataJson: { name: input.name, scopes: input.scopes },
      });

      return row!;
    });

    return {
      ok: true as const,
      data: { id: created.id, name: created.name, keyPrefix: created.keyPrefix, secret: rawKey },
    };
  }

  async revoke(ctx: AuthContext, apiKeyId: string) {
    if (!hasPermission(ctx, 'apikey:manage')) {
      return { ok: false as const, code: 'FORBIDDEN' as const, message: 'Insufficient permissions' };
    }

    const revoked = await withTenantContext(this.db, ctx.organizationId, async (tx) => {
      const rows = await tx
        .update(apiKeys)
        .set({ revokedAt: new Date() })
        .where(and(eq(apiKeys.id, apiKeyId), eq(apiKeys.organizationId, ctx.organizationId)))
        .returning({ id: apiKeys.id });

      if (rows.length === 0) return null;

      await tx.insert(auditLogs).values({
        organizationId: ctx.organizationId,
        actorId: ctx.userId,
        action: 'apikey.revoke',
        resourceType: 'api_key',
        resourceId: apiKeyId,
        metadataJson: {},
      });

      return rows[0]!;
    });

    if (!revoked) {
      return { ok: false as const, code: 'NOT_FOUND' as const, message: 'API key not found' };
    }

    return { ok: true as const, data: { id: revoked.id, revoked: true } };
  }
}
