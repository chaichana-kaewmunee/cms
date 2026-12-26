-- Query Performance Tuning: multi-tenant covering, partial, and GIN indexes
-- Safe to re-run idempotently (IF NOT EXISTS).

-- 1. API keys listing (GET /api/v1/api-keys ORDER BY created_at DESC)
CREATE INDEX IF NOT EXISTS "idx_api_keys_org_created"
  ON "api_keys" ("organization_id", "created_at" DESC);

-- 2. Media assets listing by organization
CREATE INDEX IF NOT EXISTS "idx_media_assets_org_created"
  ON "media_assets" ("organization_id", "created_at" DESC);

-- 3. Partial index for live published contents (public delivery & media auth checks)
CREATE INDEX IF NOT EXISTS "idx_contents_org_published"
  ON "contents" ("organization_id", "published_revision_id")
  WHERE "published_revision_id" IS NOT NULL;

-- 4. Partial index for published localizations (public delivery & sitemap.xml)
CREATE INDEX IF NOT EXISTS "idx_localizations_org_published"
  ON "content_localizations" ("organization_id", "locale", "slug")
  WHERE "status" = 'published';

-- 5. RBAC lookup indexes used on every authenticated request (resolveAuthContext)
CREATE INDEX IF NOT EXISTS "idx_member_roles_org_member"
  ON "member_roles" ("organization_id", "organization_member_id");

CREATE INDEX IF NOT EXISTS "idx_role_permissions_org_role"
  ON "role_permissions" ("organization_id", "role_id");

-- 6. GIN (jsonb_path_ops) index for O(log n) JSONB @> containment checks on mediaId
CREATE INDEX IF NOT EXISTS "idx_revisions_document_gin"
  ON "content_revisions" USING gin ("document_json" jsonb_path_ops);
