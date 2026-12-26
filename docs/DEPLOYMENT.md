# Deployment & Operations Guide

## 1. Local / Staging Startup
1. Copy `.env.example` to `.env` and configure production secrets:
   - `DATABASE_URL` (`cms_app` least-privilege role with `NOBYPASSRLS`)
   - `SESSION_SECRET` (32+ char random secret used as HMAC-SHA256 key for session tokens; rotating this secret immediately invalidates all active sessions)
   - `APP_ORIGIN` (exact frontend origin, e.g. `https://cms.example.com`)
   - `TRUSTED_PROXY`, `TRUSTED_PROXY_HOPS`, `TRUSTED_PROXY_CIDRS` (enable `TRUSTED_PROXY=true` only behind a reverse proxy whose IP is in `TRUSTED_PROXY_CIDRS`, e.g. `127.0.0.1/32,::1/128`; otherwise XFF is ignored and the socket IP is used)
   - `REDIS_URL` (for multi-instance login & API rate limiting)
   - `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` (for AWS SigV4 S3/MinIO object storage; falls back to private `.storage/` in local dev)
2. Start PostgreSQL 16 (`localhost:5433`) & Redis 7 (`localhost:6380`):
   ```bash
   docker compose up -d
   ```
3. Provision the `cms_app` role password from your Secrets Manager, apply versioned Drizzle SQL migrations (which include RLS, policies, `SECURITY DEFINER` functions, and least-privilege grants in `0001_rls_security.sql`), then verify security invariants:
   ```bash
   export CMS_APP_DB_PASSWORD='<secret-from-secrets-manager>'
   psql "$OWNER_DATABASE_URL" -v ON_ERROR_STOP=1 -v cms_app_password="$CMS_APP_DB_PASSWORD" -f apps/api/src/db/rls.sql
   DATABASE_URL="$OWNER_DATABASE_URL" bun --cwd apps/api node_modules/drizzle-kit/bin.cjs migrate
   psql "$OWNER_DATABASE_URL" -v ON_ERROR_STOP=1 -f apps/api/src/db/verify-security.sql
   PGPASSWORD="$CMS_APP_DB_PASSWORD" psql "postgres://cms_app@localhost:5433/secure_cms" -v ON_ERROR_STOP=1 -c "SELECT current_user, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user"
   ```
   > `rls.sql` fails closed unless `-v cms_app_password` is supplied; it is idempotent and safe to re-run on every release to rotate the password. `drizzle-kit migrate` is the single schema+security migration path in both CI and deployment.
4. Start production API + built Web bundle (or `bun run dev:api` / `bun run dev:web` locally):
   ```bash
   bun run build
   NODE_ENV=production WEB_DIST_DIR=apps/web/dist bun apps/api/src/index.ts
   ```
   Terminate TLS at a reverse proxy in front of the API, set `APP_ORIGIN` to the HTTPS origin, and set `TRUSTED_PROXY=true` only after configuring a trusted-proxy CIDR allowlist. Mount `/app/.storage` on durable storage or configure S3.

## 2. Backup & Restore Drill
`cms_app` lacks `CREATE`/ownership privileges; use the owner DSN (`OWNER_DATABASE_URL`) for backup and restore.

### Automated Backup
```bash
export OWNER_DATABASE_URL='postgres://cms_owner:<secret>@db:5432/secure_cms'
export BACKUP_DIR='/var/backups/secure-cms'
export BACKUP_RETENTION_DAYS=14
bash scripts/backup.sh
```
Schedule via cron/systemd timer (e.g. daily `0 2 * * * OWNER_DATABASE_URL=... BACKUP_DIR=... bash /app/scripts/backup.sh`), store dumps on durable encrypted storage, and alert if the job fails or no fresh dump exists.

### Restore Drill (disposable target DB)
```bash
pg_restore --dbname="$OWNER_DATABASE_URL" --clean --if-exists --no-owner --no-acl backup_YYYYMMDD.dump
psql "$OWNER_DATABASE_URL" -v ON_ERROR_STOP=1 -f apps/api/src/db/migrations/0001_rls_security.sql
psql "$OWNER_DATABASE_URL" -v ON_ERROR_STOP=1 -f apps/api/src/db/verify-security.sql
```
Verify row counts and RLS policies (`SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r';`) after every restore drill. Run a documented restore drill at least monthly.

### Expired Sessions Cleanup
`cms_app` has `REVOKE DELETE ON sessions`. Schedule the batch cleanup script using the owner DSN (`OWNER_DATABASE_URL`) via cron/systemd timer (e.g. daily `0 3 * * *`):
```bash
OWNER_DATABASE_URL='postgres://cms_owner:<secret>@db:5432/secure_cms' bun run apps/api/src/db/cleanup-sessions.ts
```

### Observability
API errors emit structured single-line JSON (`timestamp`, `level`, `requestId`, `code`, `method`, `path`) to `stderr` (`console.error`); ship container `stdout` and `stderr` to a log aggregator with alerts on `level=error` spikes, `/api/v1/health` readiness failures (503), and backup/cleanup job failures.

### Public Read Cache (Redis)
When `REDIS_URL` is configured, `/api/v1/public/*` responses (content, sitemap, theme) are cached per tenant using versioned keys (`cms:pub:<orgId>:*`) with O(1) atomic version-bump invalidation on publish, unpublish, delete, and theme updates.
