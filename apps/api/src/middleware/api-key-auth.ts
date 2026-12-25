import { and, eq, gt, isNull, or } from 'drizzle-orm';
import { db } from '../db';
import { apiKeys } from '../db/schema';
import { hashToken } from '../security/crypto';
import { hasApiKeyScope, type ApiKeyScope } from '../modules/api-keys/service';

export interface ApiKeyContext {
  apiKeyId: string;
  organizationId: string;
  scopes: string[];
}

/**
 * Verifies `Authorization: Bearer scms_live_*` against `api_keys`.
 * Fails closed if missing, invalid, expired, revoked, or lacking required scope.
 */
export async function resolveApiKeyContext(
  headers: Record<string, string | undefined>,
  requiredScope: ApiKeyScope
): Promise<ApiKeyContext | null> {
  const authHeader = headers['authorization'];
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }

  const rawKey = authHeader.slice('Bearer '.length).trim();
  if (!rawKey.startsWith('scms_live_')) {
    return null;
  }

  const keyHash = hashToken(rawKey);
  const now = new Date();

  const [keyRow] = await db
    .select({
      id: apiKeys.id,
      organizationId: apiKeys.organizationId,
      scopesJson: apiKeys.scopesJson,
    })
    .from(apiKeys)
    .where(
      and(
        eq(apiKeys.keyHash, keyHash),
        isNull(apiKeys.revokedAt),
        or(isNull(apiKeys.expiresAt), gt(apiKeys.expiresAt, now))
      )
    )
    .limit(1);

  if (!keyRow || !hasApiKeyScope(keyRow.scopesJson, requiredScope)) {
    return null;
  }

  return {
    apiKeyId: keyRow.id,
    organizationId: keyRow.organizationId,
    scopes: keyRow.scopesJson,
  };
}
