import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  boolean,
  integer,
  jsonb,
  timestamp,
  index,
  uniqueIndex,
  unique,
  foreignKey,
  primaryKey,
  check,
} from 'drizzle-orm/pg-core';

// 1. Identity & Multi-tenancy
export const organizations = pgTable(
  'organizations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check('chk_organizations_status', sql`${t.status} IN ('active', 'suspended', 'archived')`),
  ]
);


export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [check('chk_users_status', sql`${t.status} IN ('active', 'suspended', 'disabled')`)]
);


export const organizationMembers = pgTable(
  'organization_members',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    unique('uq_org_members_org_user').on(t.organizationId, t.userId),
    unique('uq_org_members_id_org').on(t.id, t.organizationId),
    index('idx_org_members_user').on(t.userId),
    check('chk_org_members_status', sql`${t.status} IN ('active', 'suspended', 'invited')`),
  ]
);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_sessions_user').on(t.userId),
    index('idx_sessions_expires').on(t.expiresAt),
  ]
);


export const passwordResetTokens = pgTable('password_reset_tokens', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});


// 2. Authorization (RBAC)
export const roles = pgTable(
  'roles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    isSystem: boolean('is_system').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    unique('uq_roles_org_name').on(t.organizationId, t.name),
    unique('uq_roles_id_org').on(t.id, t.organizationId),
  ]
);

export const permissions = pgTable('permissions', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: text('code').notNull().unique(),
  description: text('description').notNull(),
});

export const memberRoles = pgTable(
  'member_roles',
  {
    organizationId: uuid('organization_id').notNull(),
    organizationMemberId: uuid('organization_member_id').notNull(),
    roleId: uuid('role_id').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.organizationMemberId, t.roleId] }),
    index('idx_member_roles_org_member').on(t.organizationId, t.organizationMemberId),
    foreignKey({
      columns: [t.organizationMemberId, t.organizationId],
      foreignColumns: [organizationMembers.id, organizationMembers.organizationId],
      name: 'fk_member_roles_member_org',
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.roleId, t.organizationId],
      foreignColumns: [roles.id, roles.organizationId],
      name: 'fk_member_roles_role_org',
    }).onDelete('cascade'),
  ]
);

export const rolePermissions = pgTable(
  'role_permissions',
  {
    organizationId: uuid('organization_id').notNull(),
    roleId: uuid('role_id').notNull(),
    permissionId: uuid('permission_id')
      .notNull()
      .references(() => permissions.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.roleId, t.permissionId] }),
    index('idx_role_permissions_org_role').on(t.organizationId, t.roleId),
    foreignKey({
      columns: [t.roleId, t.organizationId],
      foreignColumns: [roles.id, roles.organizationId],
      name: 'fk_role_permissions_role_org',
    }).onDelete('cascade'),
  ]
);

// 3. Content & Revisions
export const contentTypes = pgTable(
  'content_types',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    schemaJson: jsonb('schema_json').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    unique('uq_content_types_org_name').on(t.organizationId, t.name),
    unique('uq_content_types_id_org').on(t.id, t.organizationId),
  ]
);

export const contents = pgTable(
  'contents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    contentTypeId: uuid('content_type_id').notNull(),
    slug: text('slug').notNull(),
    status: text('status').notNull().default('draft'),
    currentRevisionId: uuid('current_revision_id'),
    publishedRevisionId: uuid('published_revision_id'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('uq_contents_org_slug').on(t.organizationId, t.slug),
    unique('uq_contents_id_org').on(t.id, t.organizationId),
    index('idx_contents_org_updated').on(t.organizationId, t.updatedAt),
    index('idx_contents_org_published')
      .on(t.organizationId, t.publishedRevisionId)
      .where(sql`${t.publishedRevisionId} IS NOT NULL`),
    check(
      'chk_contents_status',
      sql`${t.status} IN ('draft', 'in_review', 'changes_requested', 'approved', 'published')`
    ),
    foreignKey({
      columns: [t.contentTypeId, t.organizationId],
      foreignColumns: [contentTypes.id, contentTypes.organizationId],
      name: 'fk_contents_type_org',
    }),
  ]
);

export interface RevisionLocaleSnapshot {
  title: string;
  slug: string;
  document?: unknown;
  seo?: {
    metaTitle: string;
    metaDescription: string;
    canonicalUrl: string | null;
  } | null;
}

export interface RevisionMetadataSnapshot {
  primaryLocale?: string;
  localizations?: Record<string, RevisionLocaleSnapshot>;
}

export const contentRevisions = pgTable(
  'content_revisions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').notNull(),
    contentId: uuid('content_id').notNull(),
    revisionNumber: integer('revision_number').notNull(),
    documentJson: jsonb('document_json').notNull(),
    metadataJson: jsonb('metadata_json')
      .$type<RevisionMetadataSnapshot>()
      .notNull()
      .default({}),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    unique('uq_revisions_org_content_num').on(t.organizationId, t.contentId, t.revisionNumber),
    unique('uq_revisions_id_content_org').on(t.id, t.contentId, t.organizationId),
    index('idx_revisions_document_gin').using('gin', sql`${t.documentJson} jsonb_path_ops`),
    foreignKey({
      columns: [t.contentId, t.organizationId],
      foreignColumns: [contents.id, contents.organizationId],
      name: 'fk_revisions_content_org',
    }).onDelete('cascade'),
  ]
);


// 4. Audit Logs (Append-only)
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict' }),
    actorId: uuid('actor_id').references(() => users.id),
    action: text('action').notNull(),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id').notNull(),
    metadataJson: jsonb('metadata_json').notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_audit_logs_org_created').on(t.organizationId, t.createdAt)]
);


// 5. API Keys
export const apiKeys = pgTable(
  'api_keys',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    keyPrefix: text('key_prefix').notNull(),
    keyHash: text('key_hash').notNull().unique(),
    scopesJson: jsonb('scopes_json').$type<string[]>().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_api_keys_org_created').on(t.organizationId, t.createdAt.desc())]
);


// 6. i18n & SEO
export const locales = pgTable(
  'locales',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    localeCode: text('locale_code').notNull(),
    isDefault: boolean('is_default').notNull().default(false),
  },
  (t) => [
    unique('uq_locales_org_code').on(t.organizationId, t.localeCode),
    uniqueIndex('uq_locales_org_default')
      .on(t.organizationId)
      .where(sql`${t.isDefault} = true`),
  ]
);

export const contentLocalizations = pgTable(
  'content_localizations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').notNull(),
    contentId: uuid('content_id').notNull(),
    locale: text('locale').notNull(),
    title: text('title').notNull(),
    slug: text('slug').notNull(),
    excerpt: text('excerpt'),
    status: text('status').notNull().default('draft'),
  },
  (t) => [
    unique('uq_localizations_org_locale_slug').on(t.organizationId, t.locale, t.slug),
    unique('uq_localizations_org_content_locale').on(t.organizationId, t.contentId, t.locale),
    index('idx_localizations_org_published')
      .on(t.organizationId, t.locale, t.slug)
      .where(sql`${t.status} = 'published'`),
    check('chk_localizations_status', sql`${t.status} IN ('draft', 'published')`),
    foreignKey({
      columns: [t.contentId, t.organizationId],
      foreignColumns: [contents.id, contents.organizationId],
      name: 'fk_localizations_content_org',
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.organizationId, t.locale],
      foreignColumns: [locales.organizationId, locales.localeCode],
      name: 'fk_localizations_locale_org',
    }).onDelete('restrict'),
  ]
);

export const seoMetadata = pgTable(
  'seo_metadata',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').notNull(),
    contentId: uuid('content_id').notNull(),
    locale: text('locale').notNull(),
    metaTitle: text('meta_title').notNull(),
    metaDescription: text('meta_description').notNull(),
    canonicalUrl: text('canonical_url'),
    robots: text('robots').notNull().default('index,follow'),
  },
  (t) => [
    unique('uq_seo_org_content_locale').on(t.organizationId, t.contentId, t.locale),
    check(
      'chk_seo_robots',
      sql`${t.robots} IN ('index,follow', 'noindex,follow', 'index,nofollow', 'noindex,nofollow')`
    ),
    foreignKey({
      columns: [t.contentId, t.organizationId],
      foreignColumns: [contents.id, contents.organizationId],
      name: 'fk_seo_content_org',
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.organizationId, t.locale],
      foreignColumns: [locales.organizationId, locales.localeCode],
      name: 'fk_seo_locale_org',
    }).onDelete('restrict'),
  ]
);

// 7. Media Assets
export const mediaAssets = pgTable(
  'media_assets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    storageKey: text('storage_key').notNull().unique(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    uploadedBy: uuid('uploaded_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    unique('uq_media_assets_id_org').on(t.id, t.organizationId),
    index('idx_media_assets_org_created').on(t.organizationId, t.createdAt.desc()),
  ]
);

export const publishedContentMedia = pgTable(
  'published_content_media',
  {
    organizationId: uuid('organization_id').notNull(),
    contentId: uuid('content_id').notNull(),
    mediaId: uuid('media_id').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.organizationId, t.contentId, t.mediaId] }),
    index('idx_pub_content_media_org_media').on(t.organizationId, t.mediaId),
    foreignKey({
      columns: [t.contentId, t.organizationId],
      foreignColumns: [contents.id, contents.organizationId],
      name: 'fk_pub_content_media_content_org',
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.mediaId, t.organizationId],
      foreignColumns: [mediaAssets.id, mediaAssets.organizationId],
      name: 'fk_pub_content_media_asset_org',
    }).onDelete('cascade'),
  ]
);

// 8. Webhooks (Transactional Outbox)
export const webhookEndpoints = pgTable(
  'webhook_endpoints',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    eventsJson: jsonb('events_json').$type<string[]>().notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [unique('uq_webhook_endpoints_id_org').on(t.id, t.organizationId)]
);

export const webhookDeliveries = pgTable(
  'webhook_deliveries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    endpointId: uuid('endpoint_id').notNull(),
    eventType: text('event_type').notNull(),
    payloadJson: jsonb('payload_json').notNull(),
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check(
      'chk_webhook_deliveries_status',
      sql`${t.status} IN ('pending', 'delivered', 'failed')`
    ),
    foreignKey({
      columns: [t.endpointId, t.organizationId],
      foreignColumns: [webhookEndpoints.id, webhookEndpoints.organizationId],
      name: 'fk_webhook_deliveries_endpoint_org',
    }).onDelete('cascade'),
  ]
);

// 9. Organization UX/UI Customization Settings
export const organizationUiSettings = pgTable('organization_ui_settings', {
  organizationId: uuid('organization_id')
    .primaryKey()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  themeJson: jsonb('theme_json').notNull(),
  updatedBy: uuid('updated_by')
    .notNull()
    .references(() => users.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});
