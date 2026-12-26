# Test Strategy — Secure Headless CMS

## 1. Testing Pyramid
1. **Unit & Security Policy Tests (`bun run test`)**: Fast, isolated verification of domain services, RBAC matrix, workflow state machine, block allowlist, crypto, SEO/i18n validators, rate limiting, and media magic-byte checks.
2. **Database Integration Tests (`RUN_DB_INTEGRATION=1 bun run test`)**: Executed against PostgreSQL 16 (`docker compose up -d`) to verify `FORCE ROW LEVEL SECURITY`, composite foreign keys, connection-pool `SET LOCAL` scoping, optimistic locking, and append-only `audit_logs`.
3. **E2E & Security Regression (`bunx playwright test`)**: Browser-level verification of `/login`, `ProtectedRoute` guard, Block Editor, workflow transitions, CSRF origin rejection (`403`), and unauthenticated API blocking (`401`).
4. **Static, Dependency & Container Scanning (CI)**: `bun audit`, Semgrep (`p/typescript`, `p/owasp-top-ten`), and Trivy (`CRITICAL,HIGH`) in `.github/workflows/ci.yml`.

## 2. Commands
| Suite | Command |
| :--- | :--- |
| Monorepo Typecheck (`shared`, `api`, `web`) | `bun run typecheck` |
| Unit & Security Policy | `bun run test` |
| Production Bundle Build (`api`, `web`) | `bun run build` |
| Dependency Audit | `bun audit` |
| PostgreSQL 2-Tenant RLS & Immutability Integration | `docker compose up -d` then `RUN_DB_INTEGRATION=1 DATABASE_URL=postgres://cms_app:cms_app_password@localhost:5433/secure_cms bun test` |
| Playwright E2E & Editorial Lifecycle | `bunx playwright test` |

## 3. Quality Gates
- **Unit & Security Policy**: 100% pass (`0 fail`).
- **Critical / High Vulnerabilities**: `0 unresolved` in `bun audit`, Semgrep, and Trivy.
- **Tenant Isolation & RBAC**: All cross-tenant and separation-of-duties tests must pass before release.
