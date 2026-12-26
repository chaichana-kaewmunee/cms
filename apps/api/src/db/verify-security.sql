DO $$
DECLARE
  expected_tables TEXT[] := ARRAY[
    'organization_members', 'roles', 'member_roles', 'role_permissions',
    'content_types', 'contents', 'content_revisions', 'audit_logs',
    'api_keys', 'locales', 'content_localizations', 'seo_metadata',
    'media_assets', 'published_content_media', 'webhook_endpoints', 'webhook_deliveries',
    'organization_ui_settings'
  ];
  tbl TEXT;
  policies INTEGER;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cms_app' AND rolcanlogin AND NOT rolsuper AND NOT rolbypassrls) THEN
    RAISE EXCEPTION 'cms_app role missing or overly privileged';
  END IF;

  FOREACH tbl IN ARRAY expected_tables LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = tbl
        AND c.relrowsecurity AND c.relforcerowsecurity
    ) THEN
      RAISE EXCEPTION 'RLS not enabled and forced on %', tbl;
    END IF;

    SELECT count(*) INTO policies
    FROM pg_policies WHERE schemaname = 'public' AND tablename = tbl;
    IF policies < 1 THEN
      RAISE EXCEPTION 'No tenant isolation policy on %', tbl;
    END IF;
  END LOOP;

  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'lookup_api_key_by_hash'
      AND p.prosecdef
      AND has_function_privilege('cms_app', p.oid, 'EXECUTE')
      AND NOT has_function_privilege('public', p.oid, 'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'lookup_api_key_by_hash SECURITY DEFINER function missing, not executable by cms_app, or executable by PUBLIC';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'list_user_organizations'
      AND p.prosecdef
      AND has_function_privilege('cms_app', p.oid, 'EXECUTE')
      AND NOT has_function_privilege('public', p.oid, 'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'list_user_organizations SECURITY DEFINER function missing, not executable by cms_app, or executable by PUBLIC';
  END IF;

  IF has_table_privilege('cms_app', 'audit_logs', 'UPDATE')
     OR has_table_privilege('cms_app', 'audit_logs', 'DELETE')
     OR has_table_privilege('cms_app', 'content_revisions', 'UPDATE')
     OR has_table_privilege('cms_app', 'content_revisions', 'DELETE') THEN
    RAISE EXCEPTION 'append-only tables must not be mutable by cms_app';
  END IF;

  IF has_table_privilege('cms_app', 'users', 'INSERT')
     OR has_table_privilege('cms_app', 'users', 'UPDATE')
     OR has_table_privilege('cms_app', 'users', 'DELETE')
     OR has_table_privilege('cms_app', 'organizations', 'INSERT')
     OR has_table_privilege('cms_app', 'organizations', 'UPDATE')
     OR has_table_privilege('cms_app', 'organizations', 'DELETE')
     OR has_table_privilege('cms_app', 'permissions', 'INSERT')
     OR has_table_privilege('cms_app', 'permissions', 'UPDATE')
     OR has_table_privilege('cms_app', 'permissions', 'DELETE')
     OR has_table_privilege('cms_app', 'sessions', 'DELETE')
     OR has_table_privilege('cms_app', 'password_reset_tokens', 'DELETE') THEN
    RAISE EXCEPTION 'cms_app has excessive privileges on global auth tables';
  END IF;
END
$$;
