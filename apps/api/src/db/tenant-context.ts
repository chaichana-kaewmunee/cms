import { sql } from 'drizzle-orm';
import type { Database } from './index';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function assertValidTenantId(organizationId: string): void {
  if (!organizationId || !UUID_REGEX.test(organizationId)) {
    throw new Error('TENANT_CONTEXT_INVALID: organizationId must be a valid UUID');
  }
}

/**
 * Executes a callback inside a database transaction with `app.organization_id`
 * scoped strictly to the transaction via `set_config(..., true)` (SET LOCAL).
 * Prevents connection-pool tenant leakage across requests.
 */
export async function withTenantContext<T>(
  db: Database,
  organizationId: string,
  fn: (tx: Parameters<Parameters<Database['transaction']>[0]>[0]) => Promise<T>
): Promise<T> {
  assertValidTenantId(organizationId);

  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.organization_id', ${organizationId}, true)`);
    return fn(tx);
  });
}
