# Secure CMS

Multi-tenant, security-first Headless CMS built with **Bun**, **Elysia**, **TypeScript**, **React**, **PostgreSQL (Drizzle ORM + RLS)**, and **Redis**.

## Key Features
- **Tenant Isolation**: Composite Foreign Keys + PostgreSQL Row-Level Security (`FORCE ROW LEVEL SECURITY`) across all 16 tenant-owned tables (including `role_permissions` and `organization_ui_settings`) + transaction-scoped `SET LOCAL app.organization_id`.
- **Authentication & RBAC**: Argon2id password hashing, CSPRNG session cookies with login session rotation, and a 5-tier RBAC matrix (`owner`, `admin`, `editor`, `author`, `viewer`) with per-row ownership checks and separation of duties.
- **Block-based Content, Immutable Revisions & Live Delivery**: Strict block-type allowlist (`heading`, `paragraph`, `image`), optimistic concurrency (`If-Match` / `expectedRevisionNumber`), `REVOKE UPDATE, DELETE` immutable revision history, and separate `published_revision_id` vs `current_revision_id` so editing a new draft never disrupts live published content.
- **Approval Workflow**: Row-locked state machine (`draft` → `in_review` → `approved` → `published`) with transactional append-only audit logging.
- **API Keys, SEO, i18n & Headless Theme Tokens**: Scoped SHA-256 hashed API keys (`Authorization: Bearer scms_live_*`), BCP-47 localizations, transactional SEO metadata validation, XML-escaped sitemaps, and per-organization UX/UI customization (`Appearance & UX Studio` + `/api/v1/public/theme`).
- **Security Hardening**: Strict CSP (no `unsafe-eval`), global safe JSON error boundary (zero SQL leakage), Redis fixed-window & bounded in-memory sliding-window rate limiting, AWS SigV4 S3/MinIO or private `.storage/` media storage, and magic-byte media validation.

## Quickstart
```bash
bun install
export CMS_OWNER_DB_PASSWORD='replace-with-a-strong-random-owner-password'
export CMS_APP_DB_PASSWORD='replace-with-a-strong-random-password'
export CMS_REDIS_PASSWORD='replace-with-a-strong-random-redis-password'
docker compose up -d
export OWNER_DATABASE_URL="postgres://cms_owner:${CMS_OWNER_DB_PASSWORD}@localhost:5433/secure_cms"
psql "$OWNER_DATABASE_URL" -v ON_ERROR_STOP=1 -v cms_app_password="$CMS_APP_DB_PASSWORD" -f apps/api/src/db/rls.sql
DATABASE_URL="$OWNER_DATABASE_URL" bun --cwd apps/api node_modules/drizzle-kit/bin.cjs migrate
psql "$OWNER_DATABASE_URL" -v ON_ERROR_STOP=1 -f apps/api/src/db/verify-security.sql
PGPASSWORD="$CMS_APP_DB_PASSWORD" psql "postgres://cms_app@localhost:5433/secure_cms" -v ON_ERROR_STOP=1 -c "SELECT current_user, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user"
DATABASE_URL="$OWNER_DATABASE_URL" bun run apps/api/src/db/seed.ts
bun run typecheck
RUN_DB_INTEGRATION=1 DATABASE_URL="postgres://cms_app:${CMS_APP_DB_PASSWORD}@localhost:5433/secure_cms" OWNER_DATABASE_URL="$OWNER_DATABASE_URL" bun test
```

## License
[MIT](LICENSE)
