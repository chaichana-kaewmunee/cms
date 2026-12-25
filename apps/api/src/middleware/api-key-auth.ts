import { sql } from 'drizzle-orm';
import { db } from '../db';
import { hashToken } from '../security/crypto';
import { hasApiKeyScope, type ApiKeyScope } from '../modules/api-keys/service';

export interface ApiKeyContext {
  apiKeyId: string;
  organizationId: string;
  scopes: string[];
}

/**
 * Verifies `Authorization: Bearer scms_live_*` via SECURITY DEFINER function
 * so it works safely under FORCE ROW LEVEL SECURITY for `cms_app`.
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
  const rows = await db.execute(
    sql`SELECT id, organization_id, scopes_json FROM lookup_api_key_by_hash(${keyHash})`
  );

  const keyRow = rows[0] as
    | { id: string; organization_id: string; scopes_json: string[] }
    | undefined;

  if (!keyRow || !hasApiKeyScope(keyRow.scopes_json, requiredScope)) {
    return null;
  }

  return {
    apiKeyId: keyRow.id,
    organizationId: keyRow.organization_id,
    scopes: keyRow.scopes_json,
  };
}
