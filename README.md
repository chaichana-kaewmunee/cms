# Secure CMS

Multi-tenant, security-first Headless CMS built with **Bun**, **Elysia**, **TypeScript**, **React**, **PostgreSQL (Drizzle ORM + RLS)**, and **Redis**.

## Key Features
- **Tenant Isolation**: Composite Foreign Keys + PostgreSQL Row-Level Security (`FORCE ROW LEVEL SECURITY`) + transaction-scoped `SET LOCAL app.organization_id`.
- **Authentication & RBAC**: Argon2id password hashing, CSPRNG session cookies, 5-tier RBAC matrix with ownership checks and separation of duties.
- **Block-based Content & Immutable Revisions**: Strict block-type allowlist (`heading`, `paragraph`, `image`), optimistic concurrency, and immutable revision history.
- **Approval Workflow**: State machine (`draft` → `in_review` → `approved` → `published`) with transactional audit logging.
- **API Keys, SEO & i18n**: Scoped SHA-256 hashed API keys, BCP-47 localizations, SEO metadata validation, and XML-escaped sitemaps.
- **Security Hardening**: CSP (no `unsafe-eval`), security headers, sliding-window rate limiting, and magic-byte media validation.

## Quickstart
```bash
bun install
docker compose up -d
bun test
```

## License
[MIT](LICENSE)
