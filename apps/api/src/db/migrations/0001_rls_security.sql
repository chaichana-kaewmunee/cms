ALTER TABLE organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_members FORCE ROW LEVEL SECURITY;

ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;

ALTER TABLE member_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE member_roles FORCE ROW LEVEL SECURITY;

ALTER TABLE role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;

ALTER TABLE content_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE content_types FORCE ROW LEVEL SECURITY;

ALTER TABLE contents ENABLE ROW LEVEL SECURITY;
ALTER TABLE contents FORCE ROW LEVEL SECURITY;

ALTER TABLE content_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE content_revisions FORCE ROW LEVEL SECURITY;

ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;

ALTER TABLE api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_keys FORCE ROW LEVEL SECURITY;

ALTER TABLE locales ENABLE ROW LEVEL SECURITY;
ALTER TABLE locales FORCE ROW LEVEL SECURITY;

ALTER TABLE content_localizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE content_localizations FORCE ROW LEVEL SECURITY;

ALTER TABLE seo_metadata ENABLE ROW LEVEL SECURITY;
ALTER TABLE seo_metadata FORCE ROW LEVEL SECURITY;

ALTER TABLE media_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE media_assets FORCE ROW LEVEL SECURITY;

ALTER TABLE webhook_endpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_endpoints FORCE ROW LEVEL SECURITY;

ALTER TABLE webhook_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_deliveries FORCE ROW LEVEL SECURITY;

ALTER TABLE organization_ui_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_ui_settings FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_org_members ON organization_members;
CREATE POLICY tenant_isolation_org_members ON organization_members
  USING (organization_id = current_setting('app.organization_id', true)::uuid)
  WITH CHECK (organization_id = current_setting('app.organization_id', true)::uuid);

DROP POLICY IF EXISTS tenant_isolation_roles ON roles;
CREATE POLICY tenant_isolation_roles ON roles
  USING (organization_id = current_setting('app.organization_id', true)::uuid)
  WITH CHECK (organization_id = current_setting('app.organization_id', true)::uuid);

DROP POLICY IF EXISTS tenant_isolation_member_roles ON member_roles;
CREATE POLICY tenant_isolation_member_roles ON member_roles
  USING (organization_id = current_setting('app.organization_id', true)::uuid)
  WITH CHECK (organization_id = current_setting('app.organization_id', true)::uuid);

DROP POLICY IF EXISTS tenant_isolation_role_permissions ON role_permissions;
CREATE POLICY tenant_isolation_role_permissions ON role_permissions
  USING (organization_id = current_setting('app.organization_id', true)::uuid)
  WITH CHECK (organization_id = current_setting('app.organization_id', true)::uuid);

DROP POLICY IF EXISTS tenant_isolation_content_types ON content_types;
CREATE POLICY tenant_isolation_content_types ON content_types
  USING (organization_id = current_setting('app.organization_id', true)::uuid)
  WITH CHECK (organization_id = current_setting('app.organization_id', true)::uuid);

DROP POLICY IF EXISTS tenant_isolation_contents ON contents;
CREATE POLICY tenant_isolation_contents ON contents
  USING (organization_id = current_setting('app.organization_id', true)::uuid)
  WITH CHECK (organization_id = current_setting('app.organization_id', true)::uuid);

DROP POLICY IF EXISTS tenant_isolation_content_revisions ON content_revisions;
CREATE POLICY tenant_isolation_content_revisions ON content_revisions
  USING (organization_id = current_setting('app.organization_id', true)::uuid)
  WITH CHECK (organization_id = current_setting('app.organization_id', true)::uuid);

DROP POLICY IF EXISTS tenant_isolation_audit_logs ON audit_logs;
CREATE POLICY tenant_isolation_audit_logs ON audit_logs
  USING (organization_id = current_setting('app.organization_id', true)::uuid)
  WITH CHECK (organization_id = current_setting('app.organization_id', true)::uuid);

DROP POLICY IF EXISTS tenant_isolation_api_keys ON api_keys;
CREATE POLICY tenant_isolation_api_keys ON api_keys
  USING (organization_id = current_setting('app.organization_id', true)::uuid)
  WITH CHECK (organization_id = current_setting('app.organization_id', true)::uuid);

DROP POLICY IF EXISTS tenant_isolation_locales ON locales;
CREATE POLICY tenant_isolation_locales ON locales
  USING (organization_id = current_setting('app.organization_id', true)::uuid)
  WITH CHECK (organization_id = current_setting('app.organization_id', true)::uuid);

DROP POLICY IF EXISTS tenant_isolation_content_localizations ON content_localizations;
CREATE POLICY tenant_isolation_content_localizations ON content_localizations
  USING (organization_id = current_setting('app.organization_id', true)::uuid)
  WITH CHECK (organization_id = current_setting('app.organization_id', true)::uuid);

DROP POLICY IF EXISTS tenant_isolation_seo_metadata ON seo_metadata;
CREATE POLICY tenant_isolation_seo_metadata ON seo_metadata
  USING (organization_id = current_setting('app.organization_id', true)::uuid)
  WITH CHECK (organization_id = current_setting('app.organization_id', true)::uuid);

DROP POLICY IF EXISTS tenant_isolation_media_assets ON media_assets;
CREATE POLICY tenant_isolation_media_assets ON media_assets
  USING (organization_id = current_setting('app.organization_id', true)::uuid)
  WITH CHECK (organization_id = current_setting('app.organization_id', true)::uuid);

DROP POLICY IF EXISTS tenant_isolation_webhook_endpoints ON webhook_endpoints;
CREATE POLICY tenant_isolation_webhook_endpoints ON webhook_endpoints
  USING (organization_id = current_setting('app.organization_id', true)::uuid)
  WITH CHECK (organization_id = current_setting('app.organization_id', true)::uuid);

DROP POLICY IF EXISTS tenant_isolation_webhook_deliveries ON webhook_deliveries;
CREATE POLICY tenant_isolation_webhook_deliveries ON webhook_deliveries
  USING (organization_id = current_setting('app.organization_id', true)::uuid)
  WITH CHECK (organization_id = current_setting('app.organization_id', true)::uuid);

DROP POLICY IF EXISTS tenant_isolation_org_ui_settings ON organization_ui_settings;
CREATE POLICY tenant_isolation_org_ui_settings ON organization_ui_settings
  USING (organization_id = current_setting('app.organization_id', true)::uuid)
  WITH CHECK (organization_id = current_setting('app.organization_id', true)::uuid);

CREATE OR REPLACE FUNCTION lookup_api_key_by_hash(p_key_hash TEXT)
RETURNS TABLE (
  id UUID,
  organization_id UUID,
  scopes_json JSONB
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT k.id, k.organization_id, k.scopes_json
  FROM api_keys k
  WHERE k.key_hash = p_key_hash
    AND k.revoked_at IS NULL
    AND (k.expires_at IS NULL OR k.expires_at > NOW())
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION lookup_api_key_by_hash(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lookup_api_key_by_hash(TEXT) TO cms_app;

CREATE OR REPLACE FUNCTION list_user_organizations(p_user_id UUID)
RETURNS TABLE (
  id UUID,
  name TEXT,
  slug TEXT
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT o.id, o.name, o.slug
  FROM organization_members om
  JOIN organizations o ON o.id = om.organization_id
  JOIN users u ON u.id = om.user_id
  WHERE om.user_id = p_user_id
    AND om.status = 'active'
    AND o.status = 'active'
    AND u.status = 'active';
$$;

REVOKE ALL ON FUNCTION list_user_organizations(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION list_user_organizations(UUID) TO cms_app;

GRANT USAGE ON SCHEMA public TO cms_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM cms_app;

GRANT SELECT ON organizations, permissions, users TO cms_app;
REVOKE INSERT, UPDATE, DELETE ON organizations, permissions, users FROM cms_app;

GRANT SELECT, INSERT, UPDATE ON sessions, password_reset_tokens TO cms_app;
REVOKE DELETE ON sessions, password_reset_tokens FROM cms_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  organization_members,
  roles,
  member_roles,
  role_permissions,
  content_types,
  contents,
  api_keys,
  locales,
  content_localizations,
  seo_metadata,
  media_assets,
  webhook_endpoints,
  webhook_deliveries,
  organization_ui_settings
TO cms_app;

GRANT SELECT, INSERT ON audit_logs, content_revisions TO cms_app;
REVOKE UPDATE, DELETE ON audit_logs, content_revisions FROM cms_app;
