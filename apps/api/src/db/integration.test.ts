import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import postgres from 'postgres';
import { eq, sql } from 'drizzle-orm';
import { db } from './index';
import { withTenantContext } from './tenant-context';
import { contentTypes, contents, rolePermissions, roles } from './schema';
import { generateSessionToken, hashSessionToken } from '../security/crypto';
import { resolveAuthenticatedUser } from '../middleware/auth';
import { ContentService } from '../modules/content/service';
import { SYSTEM_ROLE_PERMISSIONS } from '../modules/rbac/policy';

const runIntegration = process.env.RUN_DB_INTEGRATION === '1';

const ORG_A_ID = '5e1154b7-f78b-48b6-b5ff-f8b1387eddc2'; // Seeded Acme Editorial
const ORG_B_ID = '8b8c9d0e-1111-4222-8333-444455556666'; // Isolated Tenant B fixture

function resolveOwnerConnectionString(): string {
  if (process.env.OWNER_DATABASE_URL) {
    return process.env.OWNER_DATABASE_URL;
  }
  const appUrl =
    process.env.DATABASE_URL ?? 'postgres://cms_app:cms_app_password@localhost:5433/secure_cms';
  return appUrl.replace('cms_app:cms_app_password', 'cms_owner:cms_owner_password');
}

describe.skipIf(!runIntegration)('PostgreSQL RLS & Least-Privilege Integrity Integration', () => {
  let ownerSql: ReturnType<typeof postgres> | null = null;
  let seededUserId = '';
  let orgBTypeId = '';
  let orgBMediaId = '';
  let orgATypeId = '';
  const suspendedEmail = `suspended-${Date.now()}@integration.local`;

  beforeAll(async () => {
    ownerSql = postgres(resolveOwnerConnectionString(), { max: 2 });

    const userRows = await ownerSql`SELECT id FROM users ORDER BY created_at ASC LIMIT 1`;
    if (!userRows[0]?.id) {
      throw new Error('Integration test requires seeded database (run seed.ts first)');
    }
    seededUserId = String(userRows[0].id);

    await ownerSql`
      INSERT INTO organizations (id, name, slug)
      VALUES (${ORG_B_ID}, 'Tenant B Corp', 'tenant-b-corp')
      ON CONFLICT (id) DO NOTHING
    `;

    const permRows = await ownerSql`SELECT id FROM permissions WHERE code = 'content:read' LIMIT 1`;
    const permId = String(permRows[0]!.id);

    const roleRows = await ownerSql`
      INSERT INTO roles (organization_id, name, is_system)
      VALUES (${ORG_B_ID}, 'tenant_b_viewer', true)
      ON CONFLICT (organization_id, name) DO UPDATE SET is_system = true
      RETURNING id
    `;
    const roleBId = String(roleRows[0]!.id);

    await ownerSql`
      INSERT INTO role_permissions (role_id, organization_id, permission_id)
      VALUES (${roleBId}, ${ORG_B_ID}, ${permId})
      ON CONFLICT DO NOTHING
    `;

    const typeRows = await ownerSql`
      INSERT INTO content_types (organization_id, name, schema_json)
      VALUES (${ORG_B_ID}, 'Article', '{"allowedBlocks":["heading","paragraph","image"]}'::jsonb)
      ON CONFLICT (organization_id, name) DO UPDATE SET name = EXCLUDED.name
      RETURNING id
    `;
    orgBTypeId = String(typeRows[0]!.id);

    await ownerSql`
      INSERT INTO contents (organization_id, content_type_id, slug, status, created_by)
      VALUES (${ORG_B_ID}, ${orgBTypeId}, 'tenant-b-confidential', 'draft', ${seededUserId})
      ON CONFLICT (organization_id, slug) DO NOTHING
    `;

    const mediaRows = await ownerSql`
      INSERT INTO media_assets (organization_id, storage_key, mime_type, size_bytes, uploaded_by)
      VALUES (${ORG_B_ID}, ${`${ORG_B_ID}/${crypto.randomUUID()}`}, 'image/png', 8, ${seededUserId})
      RETURNING id
    `;
    orgBMediaId = String(mediaRows[0]!.id);

    const typeARows = await ownerSql`
      SELECT id FROM content_types WHERE organization_id = ${ORG_A_ID} ORDER BY created_at ASC LIMIT 1
    `;
    orgATypeId = String(typeARows[0]!.id);
  });

  afterAll(async () => {
    if (ownerSql) {
      await ownerSql`DELETE FROM users WHERE email = ${suspendedEmail}`;
      await ownerSql`DELETE FROM organizations WHERE id = ${ORG_B_ID}`;
      await ownerSql.end();
    }
  });

  test('fails closed (0 rows) when cms_app queries tenant tables without SET LOCAL context', async () => {
    const leakedContents = await db.select().from(contents);
    expect(leakedContents.length).toBe(0);

    const leakedRolePerms = await db.select().from(rolePermissions);
    expect(leakedRolePerms.length).toBe(0);
  });

  test('strictly isolates contents and role_permissions between Tenant A and Tenant B via RLS', async () => {
    const orgAContents = await withTenantContext(db, ORG_A_ID, (tx) => tx.select().from(contents));
    expect(orgAContents.length).toBeGreaterThan(0);
    expect(orgAContents.every((r) => r.organizationId === ORG_A_ID)).toBe(true);
    expect(orgAContents.some((r) => r.slug === 'tenant-b-confidential')).toBe(false);

    const orgBContents = await withTenantContext(db, ORG_B_ID, (tx) => tx.select().from(contents));
    expect(orgBContents.length).toBe(1);
    expect(orgBContents[0]?.organizationId).toBe(ORG_B_ID);
    expect(orgBContents[0]?.slug).toBe('tenant-b-confidential');

    const orgARolePerms = await withTenantContext(db, ORG_A_ID, (tx) =>
      tx.select().from(rolePermissions)
    );
    expect(orgARolePerms.length).toBeGreaterThan(0);
    expect(orgARolePerms.every((rp) => rp.organizationId === ORG_A_ID)).toBe(true);

    const orgBRolePerms = await withTenantContext(db, ORG_B_ID, (tx) =>
      tx.select().from(rolePermissions)
    );
    expect(orgBRolePerms.length).toBe(1);
    expect(orgBRolePerms[0]?.organizationId).toBe(ORG_B_ID);
  });

  test('blocks cross-tenant INSERT when row organization_id mismatches active SET LOCAL tenant', async () => {
    await expect(
      withTenantContext(db, ORG_A_ID, (tx) =>
        tx.insert(contents).values({
          organizationId: ORG_B_ID,
          contentTypeId: orgBTypeId,
          slug: 'forged-cross-tenant-write',
          status: 'draft',
          createdBy: seededUserId,
        })
      )
    ).rejects.toThrow();

    // Verify active Role in Tenant A cannot see Tenant B roles
    const visibleRolesInA = await withTenantContext(db, ORG_A_ID, (tx) =>
      tx.select().from(roles).where(eq(roles.organizationId, ORG_B_ID))
    );
    expect(visibleRolesInA.length).toBe(0);

    const visibleTypesInA = await withTenantContext(db, ORG_A_ID, (tx) =>
      tx.select().from(contentTypes).where(eq(contentTypes.organizationId, ORG_B_ID))
    );
    expect(visibleTypesInA.length).toBe(0);
  });

  test('enforces append-only audit_logs and immutable content_revisions for cms_app role', async () => {
    await expect(
      Promise.resolve(
        db.execute(sql`DELETE FROM audit_logs WHERE id = '00000000-0000-0000-0000-000000000000'`)
      )
    ).rejects.toThrow();

    await expect(
      Promise.resolve(
        db.execute(
          sql`UPDATE audit_logs SET action = 'tampered' WHERE id = '00000000-0000-0000-0000-000000000000'`
        )
      )
    ).rejects.toThrow();

    await expect(
      Promise.resolve(
        db.execute(
          sql`DELETE FROM content_revisions WHERE id = '00000000-0000-0000-0000-000000000000'`
        )
      )
    ).rejects.toThrow();

    await expect(
      Promise.resolve(
        db.execute(
          sql`UPDATE content_revisions SET revision_number = 999 WHERE id = '00000000-0000-0000-0000-000000000000'`
        )
      )
    ).rejects.toThrow();

    await expect(
      Promise.resolve(db.execute(sql`DELETE FROM permissions WHERE code = 'content:read'`))
    ).rejects.toThrow();
  });

  test('SEC-03: cms_app cannot UPDATE/DELETE global users and PUBLIC cannot execute SECURITY DEFINER functions', async () => {
    await expect(
      Promise.resolve(
        db.execute(sql`DELETE FROM users WHERE id = '00000000-0000-0000-0000-000000000000'`)
      )
    ).rejects.toThrow();
    await expect(
      Promise.resolve(
        db.execute(
          sql`UPDATE users SET status = 'active' WHERE id = '00000000-0000-0000-0000-000000000000'`
        )
      )
    ).rejects.toThrow();

    const publicGrants = await ownerSql!`
      SELECT p.proname
      FROM pg_proc p
      WHERE p.proname IN ('lookup_api_key_by_hash', 'list_user_organizations')
        AND has_function_privilege('public', p.oid, 'EXECUTE')
    `;
    expect(publicGrants.length).toBe(0);
  });

  test('SEC-02: suspended users are rejected by the central session validator and org listing', async () => {
    const userRows = await ownerSql!`
      INSERT INTO users (email, password_hash, status)
      VALUES (${suspendedEmail}, 'unused-hash', 'active')
      RETURNING id
    `;
    const userId = String(userRows[0]!.id);
    await ownerSql!`
      INSERT INTO organization_members (organization_id, user_id, status)
      VALUES (${ORG_A_ID}, ${userId}, 'active')
    `;
    const rawToken = generateSessionToken();
    await ownerSql!`
      INSERT INTO sessions (user_id, token_hash, expires_at)
      VALUES (${userId}, ${hashSessionToken(rawToken)}, NOW() + INTERVAL '1 hour')
    `;

    const cookie = { cms_session: { value: rawToken } };
    expect((await resolveAuthenticatedUser(cookie))?.userId).toBe(userId);

    await ownerSql!`UPDATE users SET status = 'suspended' WHERE id = ${userId}`;
    expect(await resolveAuthenticatedUser(cookie)).toBeNull();

    const orgs = await db.execute(
      sql`SELECT id FROM list_user_organizations(${userId}::uuid)`
    );
    expect(orgs.length).toBe(0);
  });

  test('SEC-04: content referencing another tenant media asset is rejected with VALIDATION_ERROR', async () => {
    const service = new ContentService(db);
    const res = await service.create(
      {
        userId: seededUserId,
        organizationId: ORG_A_ID,
        permissions: new Set(SYSTEM_ROLE_PERMISSIONS.owner),
      },
      {
        contentTypeId: orgATypeId,
        slug: `cross-tenant-media-${Date.now()}`,
        document: {
          schemaVersion: 1,
          blocks: [{ id: 'img-1', type: 'image', data: { mediaId: orgBMediaId, alt: 'x' } }],
        },
      }
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe('VALIDATION_ERROR');
  });

  test('BUG-04: invalid contentTypeId returns VALIDATION_ERROR instead of an unhandled FK error', async () => {
    const service = new ContentService(db);
    const res = await service.create(
      {
        userId: seededUserId,
        organizationId: ORG_A_ID,
        permissions: new Set(SYSTEM_ROLE_PERMISSIONS.owner),
      },
      {
        contentTypeId: ORG_A_ID,
        slug: `bad-type-${Date.now()}`,
        document: { schemaVersion: 1, blocks: [] },
      }
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe('VALIDATION_ERROR');
  });
});
