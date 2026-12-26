import { and, eq } from 'drizzle-orm';
import { db, sqlClient } from './index';
import {
  apiKeys,
  auditLogs,
  contentLocalizations,
  contentRevisions,
  contents,
  contentTypes,
  locales,
  memberRoles,
  organizationMembers,
  organizations,
  permissions,
  rolePermissions,
  roles,
  seoMetadata,
  users,
} from './schema';
import { hashPassword, hashToken } from '../security/crypto';
import { SYSTEM_ROLE_PERMISSIONS, type PermissionCode } from '../modules/rbac/policy';

async function seed() {
  console.log('Seeding Secure CMS database...');

  // 1. Organization
  const [org] = await db
    .insert(organizations)
    .values({
      name: 'Acme Editorial',
      slug: 'acme-editorial',
      status: 'active',
    })
    .onConflictDoNothing()
    .returning();

  const orgId =
    org?.id ??
    (await db.query.organizations.findFirst({
      where: (t, { eq }) => eq(t.slug, 'acme-editorial'),
    }))!.id;

  // 2. Permissions
  const allPermCodes = Object.values(SYSTEM_ROLE_PERMISSIONS).flat();
  const uniqueCodes = [...new Set(allPermCodes)] as PermissionCode[];

  for (const code of uniqueCodes) {
    await db
      .insert(permissions)
      .values({ code, description: `Permission for ${code}` })
      .onConflictDoNothing();
  }

  const permRows = await db.select().from(permissions);
  const permIdByCode = new Map(permRows.map((p) => [p.code, p.id]));

  // 3. Users, Members, Roles & RolePermissions for all 5 system roles
  const passwordHash = await hashPassword('SecureCms@2026!');
  const roleNames = ['owner', 'admin', 'editor', 'author', 'viewer'] as const;
  let ownerId = '';
  let authorId = '';

  for (const roleName of roleNames) {
    const email = `${roleName}@acme.local`;
    const [u] = await db
      .insert(users)
      .values({ email, passwordHash, status: 'active' })
      .onConflictDoNothing()
      .returning();

    const userId =
      u?.id ??
      (await db.query.users.findFirst({
        where: (t, { eq }) => eq(t.email, email),
      }))!.id;

    if (roleName === 'owner') ownerId = userId;
    if (roleName === 'author') authorId = userId;

    const [m] = await db
      .insert(organizationMembers)
      .values({ organizationId: orgId, userId, status: 'active' })
      .onConflictDoNothing()
      .returning();

    const memberId =
      m?.id ??
      (await db.query.organizationMembers.findFirst({
        where: (t, { and, eq }) =>
          and(eq(t.organizationId, orgId), eq(t.userId, userId)),
      }))!.id;

    const [r] = await db
      .insert(roles)
      .values({ organizationId: orgId, name: roleName, isSystem: true })
      .onConflictDoNothing()
      .returning();

    const roleId =
      r?.id ??
      (await db.query.roles.findFirst({
        where: (t, { and, eq }) => and(eq(t.organizationId, orgId), eq(t.name, roleName)),
      }))!.id;

    for (const code of SYSTEM_ROLE_PERMISSIONS[roleName]) {
      const permissionId = permIdByCode.get(code);
      if (permissionId) {
        await db
          .insert(rolePermissions)
          .values({ organizationId: orgId, roleId, permissionId })
          .onConflictDoNothing();
      }
    }

    await db
      .insert(memberRoles)
      .values({ organizationId: orgId, organizationMemberId: memberId, roleId })
      .onConflictDoNothing();
  }

  // 5. Locales
  await db
    .insert(locales)
    .values([
      { organizationId: orgId, localeCode: 'en-US', isDefault: true },
      { organizationId: orgId, localeCode: 'th-TH', isDefault: false },
    ])
    .onConflictDoNothing();

  // 6. Content Type
  const [articleType] = await db
    .insert(contentTypes)
    .values({
      organizationId: orgId,
      name: 'article',
      schemaJson: { allowedBlocks: ['heading', 'paragraph', 'image'] },
    })
    .onConflictDoNothing()
    .returning();

  const contentTypeId =
    articleType?.id ??
    (await db.query.contentTypes.findFirst({
      where: (t, { and, eq }) => and(eq(t.organizationId, orgId), eq(t.name, 'article')),
    }))!.id;

  // 7. Content + Immutable Revision + Localization + SEO
  const [content] = await db
    .insert(contents)
    .values({
      organizationId: orgId,
      contentTypeId,
      slug: 'welcome-to-secure-cms',
      status: 'published',
      createdBy: ownerId,
    })
    .onConflictDoNothing()
    .returning();

  if (content) {
    const [rev] = await db
      .insert(contentRevisions)
      .values({
        organizationId: orgId,
        contentId: content.id,
        revisionNumber: 1,
        documentJson: {
          schemaVersion: 1,
          blocks: [
            {
              id: 'b-001',
              type: 'heading',
              data: { text: 'Welcome to Secure CMS', level: 1 },
            },
            {
              id: 'b-002',
              type: 'paragraph',
              data: {
                text: 'Multi-tenant headless CMS with PostgreSQL RLS, RBAC, and immutable revisions.',
              },
            },
          ],
        },
        createdBy: ownerId,
      })
      .returning();

    if (rev) {
      await db
        .update(contents)
        .set({ currentRevisionId: rev.id, publishedRevisionId: rev.id })
        .where(eq(contents.id, content.id));
    }

    await db
      .insert(contentLocalizations)
      .values([
        {
          organizationId: orgId,
          contentId: content.id,
          locale: 'en-US',
          title: 'Welcome to Secure CMS',
          slug: 'welcome-to-secure-cms',
          excerpt: 'Introduction to Secure Multi-tenant Headless CMS',
          status: 'published',
        },
        {
          organizationId: orgId,
          contentId: content.id,
          locale: 'th-TH',
          title: 'ยินดีต้อนรับสู่ Secure CMS',
          slug: 'welcome-to-secure-cms',
          excerpt: 'แนะนำระบบ Headless CMS ที่เน้นความปลอดภัย',
          status: 'published',
        },
      ])
      .onConflictDoNothing();

    await db
      .insert(seoMetadata)
      .values({
        organizationId: orgId,
        contentId: content.id,
        locale: 'en-US',
        metaTitle: 'Welcome to Secure CMS',
        metaDescription: 'Multi-tenant headless CMS with PostgreSQL RLS and RBAC.',
        canonicalUrl: 'https://example.com/en-US/welcome-to-secure-cms',
        robots: 'index,follow',
      })
      .onConflictDoNothing();

    // 8. Sample API Key (hash only)
    const sampleSecret = 'scms_live_demo_key_for_local_testing_only';
    await db
      .insert(apiKeys)
      .values({
        organizationId: orgId,
        name: 'Public Website Read Key',
        keyPrefix: sampleSecret.slice(0, 16),
        keyHash: hashToken(sampleSecret),
        scopesJson: ['content:read'],
      })
      .onConflictDoNothing();

    // 9. Audit Log
    await db.insert(auditLogs).values({
      organizationId: orgId,
      actorId: ownerId,
      action: 'seed.initial_data',
      resourceType: 'content',
      resourceId: content.id,
      metadataJson: { revisionId: rev?.id },
    });
  }

  if (!authorId) {
    throw new Error('Unable to resolve seeded author user.');
  }

  await db.transaction(async (tx) => {
    const [existingFixture] = await tx
      .select({ id: contents.id })
      .from(contents)
      .where(
        and(
          eq(contents.organizationId, orgId),
          eq(contents.slug, 'author-locale-switch-fixture')
        )
      )
      .limit(1);
    if (existingFixture) return;

    const [fixture] = await tx
      .insert(contents)
      .values({
        organizationId: orgId,
        contentTypeId,
        slug: 'author-locale-switch-fixture',
        status: 'draft',
        createdBy: authorId,
      })
      .returning();
    if (!fixture) {
      throw new Error('Unable to create seeded author locale-switch fixture.');
    }

    const [revision] = await tx
      .insert(contentRevisions)
      .values({
        organizationId: orgId,
        contentId: fixture.id,
        revisionNumber: 1,
        documentJson: {
          schemaVersion: 1,
          blocks: [
            {
              id: 'author-locale-switch-heading',
              type: 'heading',
              data: { text: 'Author Locale Switch Fixture', level: 1 },
            },
          ],
        },
        createdBy: authorId,
      })
      .returning();
    if (!revision) {
      throw new Error('Unable to create seeded author locale-switch revision.');
    }

    await tx
      .update(contents)
      .set({ currentRevisionId: revision.id })
      .where(eq(contents.id, fixture.id));

    await tx.insert(contentLocalizations).values({
      organizationId: orgId,
      contentId: fixture.id,
      locale: 'en-US',
      title: 'Author Locale Switch Fixture',
      slug: 'author-locale-switch-fixture',
      status: 'draft',
    });
  });

  console.log('Seed completed.');
  console.log('Login email: owner@acme.local');
  console.log('Login password: SecureCms@2026!');
  console.log(`Organization ID: ${orgId}`);
  await sqlClient.end();
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
