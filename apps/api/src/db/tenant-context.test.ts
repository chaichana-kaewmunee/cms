import { describe, expect, test } from 'bun:test';
import { assertValidTenantId, withTenantContext } from './tenant-context';
import type { Database } from './index';

describe('Tenant Context (Fail-Closed)', () => {
  test('rejects empty or invalid organizationId before opening transaction', async () => {
    const fakeDb = {
      transaction: async () => {
        throw new Error('Should not be called');
      },
    } as unknown as Database;

    expect(() => assertValidTenantId('')).toThrow('TENANT_CONTEXT_INVALID');
    expect(() => assertValidTenantId('not-a-uuid')).toThrow('TENANT_CONTEXT_INVALID');
    await expect(withTenantContext(fakeDb, 'invalid', async () => 'ok')).rejects.toThrow(
      'TENANT_CONTEXT_INVALID'
    );
  });

  test('executes set_config(..., true) inside transaction for valid UUID', async () => {
    let executed = false;
    let capturedQuery: unknown = null;
    const fakeTx = {
      execute: async (query: unknown) => {
        executed = true;
        capturedQuery = query;
        return [];
      },
    };
    const fakeDb = {
      transaction: async (cb: (tx: typeof fakeTx) => Promise<string>) => cb(fakeTx),
    } as unknown as Database;

    const tenantId = '550e8400-e29b-41d4-a716-446655440000';
    const result = await withTenantContext(fakeDb, tenantId, async () => 'isolated');

    expect(executed).toBe(true);
    expect(result).toBe('isolated');
    const serialized = JSON.stringify(capturedQuery);
    expect(serialized).toContain('set_config');
    expect(serialized).toContain('app.organization_id');
    expect(serialized).toContain(tenantId);
  });
});
