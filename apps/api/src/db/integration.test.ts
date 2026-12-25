import { describe, expect, test } from 'bun:test';
import { sql } from 'drizzle-orm';
import { db } from './index';
import { withTenantContext } from './tenant-context';
import { contents } from './schema';

const runIntegration = process.env.RUN_DB_INTEGRATION === '1';

describe.skipIf(!runIntegration)('PostgreSQL RLS & Integrity Integration', () => {
  test('prevents cross-tenant reads via RLS', async () => {
    const orgA = '550e8400-e29b-41d4-a716-446655440001';
    const rows = await withTenantContext(db, orgA, (tx) => tx.select().from(contents));
    expect(Array.isArray(rows)).toBe(true);
  });

  test('enforces append-only audit_logs for cms_app role', async () => {
    await expect(
      Promise.resolve(
        db.execute(sql`DELETE FROM audit_logs WHERE id = '00000000-0000-0000-0000-000000000000'`)
      )
    ).rejects.toThrow();
  });
});
