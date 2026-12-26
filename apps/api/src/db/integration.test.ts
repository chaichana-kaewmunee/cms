import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import postgres from 'postgres';
import { eq, sql } from 'drizzle-orm';
import { db } from './index';
import { withTenantContext } from './tenant-context';
import { contentTypes, contents, publishedContentMedia, rolePermissions, roles } from './schema';
import { generateSessionToken, hashSessionToken } from '../security/crypto';
import { resolveAuthContext, resolveAuthenticatedUser } from '../middleware/auth';
import { ContentService } from '../modules/content/service';
import { WorkflowService } from '../modules/workflow/service';
import { resolvePublicTenant } from '../modules/seo/routes';
import { generateApiKey } from '../modules/api-keys/service';
import { SYSTEM_ROLE_PERMISSIONS } from '../modules/rbac/policy';
import { Elysia } from 'elysia';
import { contentRoutes } from '../modules/content/routes';

const runIntegration = process.env.RUN_DB_INTEGRATION === '1';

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
  let orgAId = '';
  let seededUserId = '';
  let orgBTypeId = '';
  let orgBMediaId = '';
  let orgATypeId = '';
  const suspendedEmail = `suspended-${Date.now()}@integration.local`;

  beforeAll(async () => {
    ownerSql = postgres(resolveOwnerConnectionString(), { max: 2 });

    const orgRows = await ownerSql`SELECT id FROM organizations WHERE slug = 'acme-editorial' LIMIT 1`;
    if (!orgRows[0]?.id) {
      throw new Error('Integration test requires seeded acme-editorial organization (run seed.ts first)');
    }
    orgAId = String(orgRows[0].id);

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
      SELECT id FROM content_types WHERE organization_id = ${orgAId} ORDER BY created_at ASC LIMIT 1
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
    const orgAContents = await withTenantContext(db, orgAId, (tx) => tx.select().from(contents));
    expect(orgAContents.length).toBeGreaterThan(0);
    expect(orgAContents.every((r) => r.organizationId === orgAId)).toBe(true);
    expect(orgAContents.some((r) => r.slug === 'tenant-b-confidential')).toBe(false);

    const orgBContents = await withTenantContext(db, ORG_B_ID, (tx) => tx.select().from(contents));
    expect(orgBContents.length).toBe(1);
    expect(orgBContents[0]?.organizationId).toBe(ORG_B_ID);
    expect(orgBContents[0]?.slug).toBe('tenant-b-confidential');

    const orgARolePerms = await withTenantContext(db, orgAId, (tx) =>
      tx.select().from(rolePermissions)
    );
    expect(orgARolePerms.length).toBeGreaterThan(0);
    expect(orgARolePerms.every((rp) => rp.organizationId === orgAId)).toBe(true);

    const orgBRolePerms = await withTenantContext(db, ORG_B_ID, (tx) =>
      tx.select().from(rolePermissions)
    );
    expect(orgBRolePerms.length).toBe(1);
    expect(orgBRolePerms[0]?.organizationId).toBe(ORG_B_ID);
  });

  test('blocks cross-tenant INSERT when row organization_id mismatches active SET LOCAL tenant', async () => {
    await expect(
      withTenantContext(db, orgAId, (tx) =>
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
    const visibleRolesInA = await withTenantContext(db, orgAId, (tx) =>
      tx.select().from(roles).where(eq(roles.organizationId, ORG_B_ID))
    );
    expect(visibleRolesInA.length).toBe(0);

    const visibleTypesInA = await withTenantContext(db, orgAId, (tx) =>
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
      VALUES (${orgAId}, ${userId}, 'active')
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
        organizationId: orgAId,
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
        organizationId: orgAId,
        permissions: new Set(SYSTEM_ROLE_PERMISSIONS.owner),
      },
      {
        contentTypeId: orgAId,
        slug: `bad-type-${Date.now()}`,
        document: { schemaVersion: 1, blocks: [] },
      }
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe('VALIDATION_ERROR');
  });

  test('SEC-01: suspended organization is rejected by resolveAuthContext, lookup_api_key_by_hash, and resolvePublicTenant', async () => {
    const orgId = crypto.randomUUID();
    const userEmail = `org-susp-${Date.now()}@integration.local`;
    try {
      await ownerSql!`
        INSERT INTO organizations (id, name, slug, status)
        VALUES (${orgId}, 'Temp Org', ${`temp-org-${Date.now()}`}, 'active')
      `;
      const [u] = await ownerSql!`
        INSERT INTO users (email, password_hash, status)
        VALUES (${userEmail}, 'unused-hash', 'active')
        RETURNING id
      `;
      const userId = String(u!.id);
      await ownerSql!`
        INSERT INTO organization_members (organization_id, user_id, status)
        VALUES (${orgId}, ${userId}, 'active')
      `;
      const rawToken = generateSessionToken();
      await ownerSql!`
        INSERT INTO sessions (user_id, token_hash, expires_at)
        VALUES (${userId}, ${hashSessionToken(rawToken)}, NOW() + INTERVAL '1 hour')
      `;
      const { rawKey, keyPrefix, keyHash } = generateApiKey();
      await ownerSql!`
        INSERT INTO api_keys (organization_id, name, key_prefix, key_hash, scopes_json)
        VALUES (${orgId}, 'Temp Key', ${keyPrefix}, ${keyHash}, '["content:read"]'::jsonb)
      `;

      const cookie = { cms_session: { value: rawToken } };
      const headers = { 'x-organization-id': orgId };
      expect(await resolveAuthContext(cookie, headers)).not.toBeNull();
      expect((await resolvePublicTenant(headers)).ok).toBe(true);
      expect((await resolvePublicTenant({ authorization: `Bearer ${rawKey}` })).ok).toBe(true);

      await ownerSql!`UPDATE organizations SET status = 'suspended' WHERE id = ${orgId}`;
      expect(await resolveAuthContext(cookie, headers)).toBeNull();
      expect((await resolvePublicTenant(headers)).ok).toBe(false);
      expect((await resolvePublicTenant({ authorization: `Bearer ${rawKey}` })).ok).toBe(false);
    } finally {
      await ownerSql!`DELETE FROM users WHERE email = ${userEmail}`;
      await ownerSql!`DELETE FROM organizations WHERE id = ${orgId}`;
    }
  });

  test('PERF-01: published_content_media is populated on publish and cleared on unpublish', async () => {
    const contentService = new ContentService(db);
    const workflowService = new WorkflowService(db);
    const secondUserRows = await ownerSql!`
      SELECT id FROM users WHERE id <> ${seededUserId} ORDER BY created_at ASC LIMIT 1
    `;
    const reviewerUserId = String(secondUserRows[0]?.id ?? seededUserId);
    const [mediaRow] = await ownerSql!`
      INSERT INTO media_assets (organization_id, storage_key, mime_type, size_bytes, uploaded_by)
      VALUES (${orgAId}, ${`${orgAId}/${crypto.randomUUID()}`}, 'image/png', 16, ${seededUserId})
      RETURNING id
    `;
    const mediaId = String(mediaRow!.id);
    const authorCtx = {
      userId: seededUserId,
      organizationId: orgAId,
      permissions: new Set(SYSTEM_ROLE_PERMISSIONS.owner),
    };
    const reviewerCtx = {
      userId: reviewerUserId,
      organizationId: orgAId,
      permissions: new Set(SYSTEM_ROLE_PERMISSIONS.owner),
    };
    let createdContentId = '';
    try {
      const created = await contentService.create(authorCtx, {
        contentTypeId: orgATypeId,
        slug: `pub-media-test-${Date.now()}`,
        document: {
          schemaVersion: 1,
          blocks: [{ id: 'b1', type: 'image', data: { mediaId, alt: 'test' } }],
        },
      });
      expect(created.ok).toBe(true);
      if (!created.ok) return;
      createdContentId = created.data.id;

      // Not in published_content_media while draft
      const beforePub = await withTenantContext(db, orgAId, (tx) =>
        tx
          .select()
          .from(publishedContentMedia)
          .where(eq(publishedContentMedia.contentId, createdContentId))
      );
      expect(beforePub.length).toBe(0);

      expect((await workflowService.transition(authorCtx, createdContentId, 'submit_review')).ok).toBe(true);
      expect((await workflowService.transition(reviewerCtx, createdContentId, 'approve')).ok).toBe(true);
      expect((await workflowService.transition(reviewerCtx, createdContentId, 'publish')).ok).toBe(true);

      const afterPub = await withTenantContext(db, orgAId, (tx) =>
        tx
          .select()
          .from(publishedContentMedia)
          .where(eq(publishedContentMedia.contentId, createdContentId))
      );
      expect(afterPub.length).toBe(1);
      expect(afterPub[0]?.mediaId).toBe(mediaId);

      expect((await workflowService.transition(reviewerCtx, createdContentId, 'unpublish')).ok).toBe(true);
      const afterUnpub = await withTenantContext(db, orgAId, (tx) =>
        tx
          .select()
          .from(publishedContentMedia)
          .where(eq(publishedContentMedia.contentId, createdContentId))
      );
      expect(afterUnpub.length).toBe(0);
    } finally {
      if (createdContentId) {
        await ownerSql!`DELETE FROM contents WHERE id = ${createdContentId}`;
      }
      await ownerSql!`DELETE FROM media_assets WHERE id = ${mediaId}`;
    }
  });

  test('BUG-02: PATCH /api/v1/contents/:id requires If-Match or expectedRevisionNumber (428)', async () => {
    const rawToken = generateSessionToken();
    await ownerSql!`
      INSERT INTO sessions (user_id, token_hash, expires_at)
      VALUES (${seededUserId}, ${hashSessionToken(rawToken)}, NOW() + INTERVAL '1 hour')
    `;
    try {
      // Mount contentRoutes directly so this contract test is isolated from
      // security.test.ts exhausting the shared Redis 'local' IP rate-limit bucket.
      const app = new Elysia().use(contentRoutes);
      const res = await app.handle(
        new Request(`http://localhost/api/v1/contents/${crypto.randomUUID()}`, {
          method: 'PATCH',
          headers: {
            'content-type': 'application/json',
            origin: process.env.APP_ORIGIN ?? 'http://localhost:5173',
            'x-organization-id': orgAId,
            cookie: `cms_session=${rawToken}`,
          },
          body: JSON.stringify({
            document: { schemaVersion: 1, blocks: [] },
          }),
        })
      );
      expect(res.status).toBe(428);
    } finally {
      await ownerSql!`DELETE FROM sessions WHERE token_hash = ${hashSessionToken(rawToken)}`;
    }
  });
});
