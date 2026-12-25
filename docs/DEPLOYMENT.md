# Deployment & Operations Guide

## 1. Local / Staging Startup
1. Copy `.env.example` to `.env` and set strong secrets (`SESSION_SECRET`, `DATABASE_URL`).
2. Start PostgreSQL & Redis:
   ```bash
   docker compose up -d
   ```
3. Push Drizzle schema and apply RLS policies:
   ```bash
   bun --filter @secure-cms/api drizzle-kit push
   psql "$DATABASE_URL" -f apps/api/src/db/rls.sql
   ```
4. Start API & Web:
   ```bash
   bun run dev:api
   bun run dev:web
   ```

## 2. Backup & Restore Drill
### Backup
```bash
pg_dump "$DATABASE_URL" --format=custom --file=backup_$(date +%Y%m%d).dump
```
### Restore
```bash
pg_restore --dbname="$DATABASE_URL" --clean --if-exists backup_YYYYMMDD.dump
```
Verify row counts and RLS policies (`SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public';`) after every restore drill.
