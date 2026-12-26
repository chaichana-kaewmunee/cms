\if :{?cms_app_password}
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cms_app') THEN
    CREATE ROLE cms_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END
$$;
ALTER ROLE cms_app WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'cms_app_password';
\else
DO $$
BEGIN
  RAISE EXCEPTION 'cms_app_password psql variable is required (-v cms_app_password="$CMS_APP_DB_PASSWORD")';
END
$$;
\endif
