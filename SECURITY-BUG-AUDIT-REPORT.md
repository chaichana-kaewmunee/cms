# SECURITY-BUG-AUDIT-REPORT.md — Secure CMS

**Audit Date:** 2026-12-25
**Audit Mode:** Independent, Read-Only, Comprehensive (Phases 0–12)
**Target:** `C:\Projects\cms` (working tree, HEAD `f5e8242`, dirty with 42 modified + 24 untracked files)
**Upstream:** `https://github.com/chaichana-kaewmunee/cms.git`
**Code modified during audit:** NONE (only this report file created)

---

## 1. Executive Summary

Secure CMS has a well-structured multi-tenant architecture: transaction-scoped `SET LOCAL app.organization_id`, `FORCE ROW LEVEL SECURITY` on all 16 tenant tables, keyed HMAC session token hashing, Argon2id, CSPRNG tokens, strict CORS/CSRF origin checks, magic-byte media validation, and safe JSON error handling. Typecheck passes across all 3 packages and 44/44 unit tests pass (10 DB integration tests skipped).

However, the **current working tree is not production-ready** and contains one release-blocking deployment defect plus several high-impact security and data-integrity gaps:

- **P0 deployment blocker:** `rls.sql:6` creates the `cms_app` role with **no password**, while CI, README, `.env.example`, and `docs/TEST-STRATEGY.md` all connect as `cms_app:cms_app_password`. Every documented startup/CI test using the least-privilege role fails password authentication, creating strong pressure to run the app as `cms_owner` (defeating `NOBYPASSRLS` and append-only grants).
- **High:** security fail-closed checks depend on the exact string `NODE_ENV === 'production'` with silently insecure development defaults (public known HMAC session secret, `Secure=false` cookies, no HSTS, `/openapi` exposed); `.env.example` ships a placeholder secret that passes the 32-character check.
- **High:** `TRUSTED_PROXY=true` trusts arbitrary client-supplied `X-Forwarded-For` with no proxy CIDR allowlist, and `Math.max(0, chain.length - hops)` selects the *leftmost* client-controlled IP on short chains → rate-limit bypass (login brute force / password spraying / API flooding).
- **High:** security-critical RLS/grants/functions live in a manual `rls.sql` outside the Drizzle migration, so a migration-only deploy has **zero tenant isolation**.
- **High:** the container/deployment story cannot run the application in production (Dockerfile omits `apps/web/dist`, compose defines only DB/Redis, `/api/v1/health` is not readiness-aware, documented `pg_restore` fails under least privilege).
- **High:** a frontend locale-switch failure can silently persist `en-US` document content under `th-TH`, corrupting localized data.
- **Medium:** optional optimistic concurrency (silent lost updates), publish with null revision pointer, deferred draft slug conflicts, missing revision-pointer FKs, non-composite webhook delivery FK, missing per-IP/per-account login caps, timing-based user enumeration, perpetual API keys, frontend workflow route not permission-gated, stale async UI state, and multiple weak/false-positive tests.

**Verdict:** NOT READY FOR PRODUCTION. Remediate P0/P1 items, add HTTP-level and production-mode regression tests, and run a full live-PostgreSQL RLS + E2E verification before release.

---

## 2. Repository Information

| Item | Value |
|---|---|
| Branch / HEAD | `main` / `f5e8242 feat(web): add content edit (PATCH) and public sitemap link` |
| Working tree | Dirty: 42 modified tracked files, 24 untracked files; `main...origin/main` (no unpushed commits reported) |
| Stack | Bun 1.4.2, Elysia, TypeScript 5.9.3, React + Vite, PostgreSQL 16 (Drizzle ORM + RLS), Redis 7, Playwright 1.66.1 |
| Workspaces | `apps/api`, `apps/web`, `packages/shared` |
| Lockfile | `bun.lock` (40,576 bytes) |
| Docs | `README.md`, `docs/DEPLOYMENT.md`, `docs/PHASE-GATES.md`, `docs/TEST-STRATEGY.md`; **no threat model, no security policy, no OpenAPI spec file, no previous audit report** |
| Migrations | Single generated migration `apps/api/src/db/migrations/0000_groovy_sharon_carter.sql` + `_journal.json` + `0000_snapshot.json` |
| Container/IaC | `Dockerfile` (untracked), `.dockerignore` (untracked), `docker-compose.yml` |
| CI | `.github/workflows/ci.yml` (Semgrep, Trivy, `bun audit`, typecheck, integration tests, build, Playwright) |

**Files that could not be verified:** none of the source files; live PostgreSQL/Redis runtime behavior was **NOT VERIFIED** (no database or services were started, no migration applied, no active exploitation or load testing performed). Dependency CVE status was **NOT VERIFIED** (network/OSV queries not authorized).

---

## 3. Audit Scope

In scope: all source under `apps/api/src`, `apps/web/src`, `packages/shared/src`, `tests/e2e`, `docs/`, CI/CD, container config, env templates, schema/migration/RLS, and unit tests. Read-only static analysis plus safe local checks (`bun run typecheck`, `bun test apps packages` with `RUN_DB_INTEGRATION` unset) and bounded read-only `app.handle()` / `resolveClientIp()` evaluation where behavior needed confirmation.

Out of scope / not verified: live DB/Redis behavior, deployed reverse proxy/TLS, external identity/provider configuration, dependency vulnerability feeds, browser-level E2E execution.

---

## 4. Audit Methodology

Applied the `security-audit` skill (`advise.cjs` → 8 units, 71 files; no threat model; 6 security-fix commits in history; 3 stated invariants). Ran six parallel read-only layer reviewers (backend core/middleware, DB/RLS/migrations, content/workflow, remaining API modules, frontend/UX, infra/docs/tests), then independently verified every candidate against verbatim source at exact line numbers, checked counter-evidence for false positives, and ran safe offline validation commands. Findings were classified as CONFIRMED / LIKELY / POTENTIAL / UNVERIFIED / NOT APPLICABLE with severity and confidence.

---

## 5. Tools and Commands Executed

| Command / Tool | Purpose | Result |
|---|---|---|
| `git status --short --branch`, `git log --oneline -5`, `git diff --stat HEAD` | Git state / scope | Dirty tree, 42 modified + 24 untracked |
| `node .../security-audit/advise.cjs --repo C:\Projects\cms` | Skill workflow planning | 8 units, 71 files, no threat model |
| `bun run typecheck` | Safe static typecheck | Pass (3/3 packages) |
| `bun test apps packages` | Safe unit tests (`RUN_DB_INTEGRATION` unset → 10 skipped) | 44 pass, 10 skip, 0 fail, 115 assertions |
| Read/Grep/Glob across all source, SQL, config, tests | Static evidence collection | Verified line-numbered evidence |
| Read-only `app.handle()` / `resolveClientIp()` checks (subagent) | Confirm header/response behavior | Confirmed XFF fallback and missing error/OPTIONS headers |

No migrations, DB operations, installs, commits, or destructive commands were executed.

---

## 6. Audit Coverage Matrix

| Layer | Files Reviewed | Status |
|---|---|---|
| Backend core & middleware | `index.ts`, `crypto.ts`, `db/index.ts`, `tenant-context.ts`, `auth.ts`, `api-key-auth.ts`, `cors.ts`, `csrf.ts`, `rate-limit.ts`, `security-headers.ts` | Covered |
| API routes | auth, content, workflow, api-keys, audit, organizations, seo, media, ui-settings (+ services/validators) | Covered |
| DB schema, RLS, migration, seed | `schema.ts`, `rls.sql`, `0000_groovy_sharon_carter.sql`, `_journal.json`, `seed.ts`, `integration.test.ts` | Covered statically; live DB NOT VERIFIED |
| Frontend | `App.tsx`, `useAuth.ts`, `api.ts`, `applyTheme.ts`, `BlockEditor.tsx`, 6 pages, 5 components, `index.html`, `vite.config.ts`, `styles.css` | Covered statically; browser E2E NOT VERIFIED |
| Shared package | `contracts/api.ts`, `schemas/blocks.ts`, `schemas/ui-theme.ts`, `index.ts` | Covered |
| Tests | 15 unit test files + 3 Playwright E2E files + `playwright.config.ts` | Covered statically |
| Infra / docs | `Dockerfile`, `.dockerignore`, `docker-compose.yml`, `.env.example`, `.gitignore`, `ci.yml`, `docs/*`, `README.md` | Covered |
| Dependency advisories (OSV/CVE) | `bun.lock` (160 locked packages) | NOT VERIFIED (network not authorized) |
| Deployed runtime (TLS, proxy, secrets) | External to repo | NOT VERIFIED |

---

## 7. Confirmed Security Vulnerabilities

### F-01 — `cms_app` role has no password; CI and docs authenticate with a nonexistent password
- **Category:** Security Misconfiguration / Authentication Failure | **Severity:** High | **Confidence:** High | **Status:** CONFIRMED
- **Affected Files:** `apps/api/src/db/rls.sql:3-9`; `.github/workflows/ci.yml:36`; `docs/DEPLOYMENT.md:20`; `.env.example:7`; `README.md:21`; `docs/TEST-STRATEGY.md:16`; `apps/api/src/db/index.ts:9-10`
- **Code Evidence:** `rls.sql:6` → `CREATE ROLE cms_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;` (no `PASSWORD`). `ci.yml:36` → `DATABASE_URL: postgres://cms_app:cms_app_password@localhost:5433/secure_cms`. Grep for `ALTER ROLE|PASSWORD '` over the entire repo returns only the comment at `rls.sql:2`.
- **Root Cause:** The hardcoded `PASSWORD 'cms_app_password'` was removed from `rls.sql` (diff vs HEAD) without provisioning that password in CI, Compose, docs, or an init script.
- **Preconditions:** Fresh Postgres 16 provisioned per README/CI/DEPLOYMENT.
- **Reproduction Steps (safe, static):** Apply `rls.sql` as `cms_owner` to a disposable local Postgres; attempt `psql "postgres://cms_app:cms_app_password@localhost:5433/secure_cms" -c 'select 1'`.
- **Expected Behavior:** Least-privilege `cms_app` connects with a provisioned password.
- **Actual Behavior:** `password authentication failed for user "cms_app"`; all `cms_app`-backed API requests, integration tests (which use `db` from `db/index.ts` with `DATABASE_URL=cms_app`), and Playwright API flows fail.
- **Impact:** Complete failure of documented startup and CI; operators likely "fix" by pointing `DATABASE_URL` at `cms_owner`, bypassing `NOBYPASSRLS`, append-only `audit_logs`/`content_revisions` revokes, and tenant isolation.
- **Recommended Fix:** Provision the password explicitly (e.g., `ALTER ROLE cms_app WITH PASSWORD :'app_password';` in a secrets-managed provisioning step), inject via CI secret/env, and add a connection smoke-test gate that asserts `current_user = 'cms_app'` and `not bypassrls`.
- **Required Regression Tests:** CI step verifying `cms_app` login + `SELECT current_user, rolsuper, rolbypassrls`; fail CI if `cms_app` role is absent or password auth fails.
- **Verification Evidence:** Static grep + line-numbered source inspection; live DB reproduction NOT VERIFIED (no DB started).

### F-02 — Fail-closed security controls depend solely on exact `NODE_ENV === 'production'`; known dev HMAC secret and placeholder secret accepted
- **Category:** Cryptographic Failures / Security Misconfiguration | **Severity:** High | **Confidence:** High (code behavior), Medium (exploitability of known HMAC key alone) | **Status:** CONFIRMED
- **Affected Files:** `apps/api/src/security/crypto.ts:3-17`; `apps/api/src/db/index.ts:5-7`; `apps/api/src/modules/auth/routes.ts:104-111`; `apps/api/src/middleware/security-headers.ts:23-25`; `apps/api/src/index.ts:63-66`; `.env.example:3,26`; `docs/DEPLOYMENT.md:4-10`
- **Code Evidence:** `crypto.ts:3` `DEV_FALLBACK_SESSION_SECRET = 'dev-local-session-secret-32-bytes-minimum'`; `crypto.ts:8,13` gate on `NODE_ENV === 'production'`; `auth/routes.ts:108` `secure: process.env.NODE_ENV === 'production'`; `.env.example:26` `SESSION_SECRET=replace-with-32-byte-random-secret-in-prod` (41 chars, passes `length < 32` check).
- **Root Cause:** All fail-closed checks test one exact env value that Bun does not set automatically; `.env.example` has `NODE_ENV=development` and a publicly known placeholder secret that satisfies length validation.
- **Preconditions:** Production-like deployment with `NODE_ENV` unset, `development`, or `staging`, or copying `.env.example` and only changing `DATABASE_URL`.
- **Reproduction Steps (safe):** `bun -e "console.log(process.env.NODE_ENV)"` → `undefined`; call `hashSessionToken('x')` with no env → HMAC under the hardcoded public string.
- **Expected Behavior:** Production uses a high-entropy secret, `Secure` cookies, HSTS, and no `/openapi`.
- **Actual Behavior:** Known HMAC key, cookie sent over plaintext HTTP, no HSTS, `/openapi` exposed. Note: knowing the HMAC key alone does not invert a stored `tokenHash` into a usable cookie; an additional DB-write/SQL-injection primitive would be needed to forge a session row (`cms_app` has INSERT/UPDATE on `sessions`, `rls.sql:195`).
- **Impact:** Session integrity depends on a public constant; plaintext cookie transmission; disclosure of API docs.
- **Recommended Fix:** Require an explicit `APP_ENV`/`SESSION_SECRET` with entropy/length validation independent of `NODE_ENV` (or fail closed unless an explicit production config is set); reject known placeholder values; always set `Secure` when served over HTTPS; set `NODE_ENV=production` in Dockerfile (already done at `Dockerfile:18`) and CI smoke tests.
- **Required Regression Tests:** Production-mode unit/HTTP test asserting missing/placeholder `SESSION_SECRET` throws, `Secure` cookie set, HSTS present, `/openapi` absent.
- **Verification Evidence:** Source verified; `bun -e` read-only check performed by reviewer.

### F-03 — `TRUSTED_PROXY=true` trusts unvalidated `X-Forwarded-For` and falls back to client-controlled leftmost IP on short chains → rate-limit bypass
- **Category:** Insecure Design / Authentication Failures | **Severity:** High | **Confidence:** High (logic), Medium (deployment precondition) | **Status:** CONFIRMED
- **Affected Files:** `apps/api/src/middleware/rate-limit.ts:95-117,128-164`; `apps/api/src/modules/auth/routes.ts:36-48`; `docs/DEPLOYMENT.md:8`; `.env.example:22-23`
- **Code Evidence:** `rate-limit.ts:101` `options?.trustedProxy ?? process.env.TRUSTED_PROXY === 'true'`; `:111-112` `const trustedIndex = Math.max(0, chain.length - hops); return chain[trustedIndex]!;` — no check that `server.requestIP()` is a trusted proxy address, and when `chain.length < hops` index clamps to `0` (attacker-supplied leftmost entry), discarding the real socket IP.
- **Root Cause:** Boolean trust flag without proxy CIDR allowlist; unsafe short-chain fallback.
- **Preconditions:** `TRUSTED_PROXY=true` with `TRUSTED_PROXY_HOPS >= 2` and either short XFF chains (proxy overwrites XFF) or direct reachability to origin; documented deployment sets `TRUSTED_PROXY=true`.
- **Reproduction Steps (safe, local function call):** `resolveClientIp(req, {'x-forwarded-for':'198.51.100.77'}, {requestIP:()=>({address:'203.0.113.9'})}, {trustedProxy:true, trustedProxyHops:2})` → `'198.51.100.77'` (verified by reviewer).
- **Expected Behavior:** Only IP appended by a known trusted proxy hop is used; short chain falls back to `server.requestIP()`.
- **Actual Behavior:** Arbitrary attacker-chosen IP is accepted, yielding a fresh `login:${clientIp}:${email}` bucket and `pub|api:${clientIp}` bucket per request.
- **Impact:** Unlimited login brute force / credential stuffing, password spraying, API rate-limit bypass, and Argon2id CPU/memory amplification.
- **Recommended Fix:** Allowlist trusted proxy CIDRs against `server.requestIP()`; require `chain.length >= hops` before trusting XFF, otherwise use the socket IP; cap `TRUSTED_PROXY_HOPS`.
- **Required Regression Tests:** Unit tests for short XFF chains, untrusted socket IP, spoofed XFF with invalid hop count, and HTTP 429 enforcement through a simulated proxy.
- **Verification Evidence:** Read-only function evaluation confirmed.

### F-04 — Login rate limiter keyed by attacker-supplied email with no per-IP or per-account cap
- **Category:** Authentication Failures / Resource Exhaustion | **Severity:** Medium | **Confidence:** High | **Status:** CONFIRMED
- **Affected Files:** `apps/api/src/modules/auth/routes.ts:36-57`; `apps/api/src/middleware/rate-limit.ts:9,132-138`; `apps/api/src/security/crypto.ts:19-25`
- **Code Evidence:** `auth/routes.ts:37` `const rateKey = \`login:${clientIp}:${normalizedEmail}\`;`; `rate-limit.ts:135` skips `/api/v1/auth/login` in global guard; `RATE_LIMIT_RULES.login = { maxRequests: 5, windowMs: 15*60*1000 }`.
- **Root Cause:** Composite key includes attacker-controlled email; neither `clientIp` nor `email` is independently bounded.
- **Preconditions:** Attacker can reach login endpoint.
- **Reproduction Steps (safe, static):** From one IP send 5 login POSTs for each of 1,000 email addresses within 15 min → 5,000 attempts, none blocked beyond the pair rule; from N IPs, N×5 attempts per target account.
- **Expected Behavior:** Bounded login attempts per source IP and per account.
- **Actual Behavior:** Only `(IP,email)` is bounded; each valid-email bad password triggers Argon2id (`memoryCost: 65536`, `timeCost: 3`), amplifying DoS.
- **Impact:** Distributed brute force / password spraying against arbitrary accounts; CPU/memory exhaustion on login.
- **Recommended Fix:** Add separate per-IP and per-account (normalized email) login limiters in addition to the composite key; return uniform 429 with bounded retry-after.
- **Required Regression Tests:** Spray (many emails/one IP), brute force (one email/many IPs), and combined burst tests asserting 429.
- **Verification Evidence:** Source verified.

### F-05 — RLS, grants, immutable-revokes and auth helper functions are outside the versioned Drizzle migration
- **Category:** Broken Access Control / Insecure Design | **Severity:** High | **Confidence:** High | **Status:** CONFIRMED
- **Affected Files:** `apps/api/src/db/migrations/0000_groovy_sharon_carter.sql:1-256`; `apps/api/src/db/migrations/meta/_journal.json:1-13`; `apps/api/src/db/rls.sql:1-218`; `docs/DEPLOYMENT.md:15-20`; `README.md:17-19`; `.github/workflows/ci.yml:52-55`
- **Code Evidence:** Migration contains only `CREATE TABLE`/FK/index DDL; journal has a single entry; `rls.sql:12-58` enables+forces RLS on 16 tables; `rls.sql:142-185` defines `SECURITY DEFINER` functions `lookup_api_key_by_hash` and `list_user_organizations`; `rls.sql:187-218` grants/revokes privileges.
- **Root Cause:** Security controls are split into a manual, out-of-band SQL script; CI uses `drizzle-kit push --force` + `rls.sql`, never executing the versioned migration.
- **Preconditions:** Operator applies migration only, or skips/wrongly orders `rls.sql`.
- **Reproduction Steps (safe, static):** Grep migration for `ROW LEVEL SECURITY|CREATE POLICY|cms_app` → zero matches.
- **Expected Behavior:** A migrated database enforces tenant isolation and privilege bounds by construction.
- **Actual Behavior:** Migration-only DB has no RLS, no policies, no `cms_app` grants hardening, and missing `lookup_api_key_by_hash` / `list_user_organizations` functions (API key auth and org listing fail; if roles are misconfigured, tenant data is unprotected).
- **Impact:** Fail-open tenant isolation on deploy drift; production outage from missing DB functions.
- **Recommended Fix:** Fold RLS/policies/functions/grants into versioned migrations (or an idempotent migration-finalizer executed by the migration tool) and verify `rowsecurity=true` + `forcerowsecurity=true` + policy counts in CI.
- **Required Regression Tests:** Automated post-migration assertion querying `pg_class`/`pg_policies`/`pg_proc` and running a 2-tenant RLS check.
- **Verification Evidence:** Migration inspected line-by-line; live DB NOT VERIFIED.

### F-06 — Exposed unauthenticated tenant-scoped media objects and public theme bypass `REQUIRE_PUBLIC_API_KEY`
- **Category:** Broken Access Control / IDOR | **Severity:** Medium | **Confidence:** High | **Status:** CONFIRMED
- **Affected Files:** `apps/api/src/modules/media/routes.ts:136-207`; `apps/api/src/modules/seo/routes.ts:15-76`; `apps/api/src/modules/ui-settings/routes.ts:136-176`; `.env.example:20`; `docs/DEPLOYMENT.md:4-10`
- **Code Evidence:** `media/routes.ts:153-163` falls back to `resolvePublicTenant(headers, query.orgId)`; `seo/routes.ts:45` only blocks when `REQUIRE_PUBLIC_API_KEY === 'true'`, else line 54 `headers['x-organization-id'] ?? fallbackOrgId` returns `ok:true`; `ui-settings/routes.ts:142-155` never checks `REQUIRE_PUBLIC_API_KEY` at all.
- **Root Cause:** Media GET (non-`/public` route) uses anonymous public-tenant resolution; theme endpoint has its own policy path inconsistent with `resolvePublicTenant`.
- **Preconditions:** `REQUIRE_PUBLIC_API_KEY !== 'true'` (default); caller knows org UUID and media asset UUID.
- **Reproduction Steps (safe, static):** Anonymous `GET /api/v1/media/{asset-id}?orgId={org-id}` and `GET /api/v1/public/theme?orgId={org-id}`.
- **Expected Behavior:** Private media and public reads require an authorized API key when public-key policy is enabled; media access tied to published content.
- **Actual Behavior:** Any unauthenticated caller with tenant ID + asset UUID retrieves media bytes; `/public/theme` ignores `REQUIRE_PUBLIC_API_KEY` entirely.
- **Impact:** Unauthorized disclosure of uploaded (potentially unpublished/private) media and theme/branding data. UUID entropy limits mass enumeration; tenant isolation itself is intact.
- **Recommended Fix:** Route media GET through `resolvePublicTenant` consistently, require `REQUIRE_PUBLIC_API_KEY` enforcement in `/public/theme`, and restrict media serving to assets referenced by published content when anonymous.
- **Required Regression Tests:** Anonymous media/theme GET with `REQUIRE_PUBLIC_API_KEY=true` → 401; authenticated/authorized key → 200; cross-tenant asset UUID → 404.
- **Verification Evidence:** Source verified.

### F-07 — User enumeration via login timing side channel
- **Category:** Authentication Failures | **Severity:** Medium | **Confidence:** High | **Status:** CONFIRMED
- **Affected Files:** `apps/api/src/modules/auth/routes.ts:59-82`
- **Code Evidence:** `if (!user || user.status !== 'active') { set.status = 401; return ... }` at lines 65-72 returns before `await verifyPassword(body.password, user.passwordHash)` at line 74.
- **Root Cause:** Argon2id work is performed only for existing active accounts.
- **Preconditions:** Attacker can measure response latency (login limiter is 5/15min per `(IP,email)`, distributable).
- **Reproduction Steps (safe, static):** Compare response time for a known active email vs. a random email; active user incurs Argon2id (`65536 KiB`, `timeCost=3`).
- **Expected Behavior:** Uniform work/error for unknown, inactive, and wrong-password principals.
- **Actual Behavior:** Measurably slower responses for existing active accounts despite identical error message.
- **Impact:** Account/email enumeration facilitates targeted credential stuffing and phishing.
- **Recommended Fix:** Perform dummy Argon2id verification against a fixed precomputed hash when user is absent/inactive; bound dummy work to match active verification.
- **Required Regression Tests:** Timing/dummy-verify branch test (and assertion that both paths call `verifyPassword`).
- **Verification Evidence:** Source verified; timing not measured against live service (not authorized).

### F-08 — API key creation cannot set expiry; keys are perpetual via API and validation relies solely on DB function
- **Category:** Authentication Failures / Cryptographic Failures | **Severity:** Medium | **Confidence:** High (API limitation), Medium (auth enforcement in TS) | **Status:** CONFIRMED
- **Affected Files:** `apps/api/src/modules/api-keys/routes.ts:52-92`; `apps/api/src/modules/api-keys/service.ts:30-50`; `apps/api/src/middleware/api-key-auth.ts:16-47`; `apps/api/src/db/schema.ts:278-296`; `apps/api/src/db/rls.sql:142-158`
- **Code Evidence:** `routes.ts:86-91` body accepts only `name` and `scopes`; `service.ts:49` `expiresAt: input.expiresAt ?? null`; `api-key-auth.ts:32` calls `lookup_api_key_by_hash` which in `rls.sql:155-156` does check `revoked_at IS NULL AND (expires_at IS NULL OR expires_at > NOW())`.
- **Root Cause:** No expiry input in the API/UI; TS layer performs no defensive expiry/revocation check.
- **Preconditions:** An API key created through the API is leaked or compromised.
- **Reproduction Steps (safe, static):** POST `/api/v1/api-keys` → `expiresAt` is `null` in DB; key remains valid until manual revocation.
- **Expected Behavior:** Configurable bounded key lifetime with enforced expiry.
- **Actual Behavior:** Keys never expire; leaked keys remain valid indefinitely unless explicitly revoked.
- **Impact:** Increased blast radius of key compromise; no automatic credential rotation.
- **Recommended Fix:** Accept optional `expiresAt` (with max TTL/validation) in route + service + UI; defensively re-check `expiresAt`/`revokedAt` in `resolveApiKeyContext` using returned columns.
- **Required Regression Tests:** Create key with expiry → 401 after expiry; revoked key → 401; unbounded TTL rejected.
- **Verification Evidence:** Source + RLS function verified.

### F-09 — `resolveAuthContext` ignores `organizations.status`
- **Category:** Broken Access Control | **Severity:** Medium | **Confidence:** Medium | **Status:** CONFIRMED (behavior), LIKELY (intended policy)
- **Affected Files:** `apps/api/src/middleware/auth.ts:70-131`; `apps/api/src/db/rls.sql:164-182`; `apps/api/src/db/schema.ts` (`organizations.status`)
- **Code Evidence:** `auth.ts:90-104` checks only `organizationMembers.status === 'active'`; `rls.sql:180` `list_user_organizations` additionally filters `AND o.status = 'active'`.
- **Root Cause:** Inconsistent status enforcement between org discovery and authorization/RLS.
- **Preconditions:** Org status set to `suspended`/`archived` while memberships remain active.
- **Reproduction Steps (safe, static):** Set `organizations.status='suspended'` (in a disposable DB), call authenticated API with `x-organization-id: <org>`.
- **Expected Behavior:** Suspended/archived organization denies API access consistently.
- **Actual Behavior:** Org disappears from `/api/v1/organizations` but direct API calls succeed.
- **Impact:** Suspension policy bypassable by supplying the known org UUID.
- **Recommended Fix:** Join `organizations` in `resolveAuthContext` (or add tenant policy check) and require `status='active'`; document whether `status` is intended to be authorization-relevant.
- **Required Regression Tests:** Suspended org + active member → 401/403 on content, workflow, media, audit, API keys.
- **Verification Evidence:** Source verified; counter-evidence: no documented contract states suspension must block direct API calls.

### F-10 — Security headers omitted on `onError` (404/422/400/500) and `OPTIONS` preflight responses
- **Category:** Security Misconfiguration | **Severity:** Low | **Confidence:** High | **Status:** CONFIRMED
- **Affected Files:** `apps/api/src/middleware/security-headers.ts:12-26`; `apps/api/src/middleware/cors.ts:19-24`; `apps/api/src/index.ts:23-61`
- **Code Evidence:** `securityHeaders` uses only `onAfterHandle({ as: 'global' })`; `corsAllowlist.onRequest` returns `new Response(null, { status: 204, headers })` directly. Reviewer-verified: `404`, `422`, and `OPTIONS 204` responses have `CSP=null`, `X-Frame-Options=null`, `Strict-Transport-Security=null`.
- **Root Cause:** Elysia `onError` and `onRequest` short-circuit bypass `onAfterHandle`.
- **Impact:** Inconsistent HSTS/CSP/XFO enforcement on error/preflight responses (limited because error bodies are JSON and 200 responses still send HSTS).
- **Recommended Fix:** Attach security headers in `onRequest`/`onError` as well (or a single global response hook covering all paths).
- **Required Regression Tests:** Assert full header set on 200, 204, 400, 404, 422, 500 responses.
- **Verification Evidence:** Reviewer read-only `app.handle()` verification.

---

## 8. Confirmed Functional Bugs

### F-11 — Frontend locale switch failure silently saves wrong-locale content (data corruption)
- **Category:** Frontend Functional / Data Integrity | **Severity:** High | **Confidence:** High | **Status:** CONFIRMED
- **Affected Files:** `apps/web/src/editors/BlockEditor.tsx:165-175,425-439`; `apps/web/src/pages/ContentPage.tsx:192-267`; `apps/api/src/modules/content/routes.ts:209-219`
- **Code Evidence:** `BlockEditor.tsx:429-435` `setLocale(next); if (onLocaleChange) { void onLocaleChange(next); }`; `handleSaveClick` sends `{ ..., locale, ... }` (`:165-173`). `ContentPage.tsx:206-218` fetches new localization and calls `setEditing` **only on success** with no error/rollback/loading state; key at `:193-197` includes locale so remount happens only when `editing.locale` changes.
- **Root Cause:** Local editor `locale` state is decoupled from loaded document; failed async fetch is swallowed.
- **Preconditions:** Edit existing content; select `th-TH`; `GET /api/v1/contents/:id?locale=th-TH` fails (network, 403, 404, missing localization).
- **Reproduction Steps (safe, static/UI):** Open edit for `en-US` content, block the `getContent` request for `th-TH`, switch locale to `th-TH`, click Save.
- **Expected Behavior:** Show an error and keep locale/document consistent (or disable Save until loaded).
- **Actual Behavior:** Dropdown shows `th-TH` while fields still hold `en-US` document/slug/SEO; PATCH succeeds with `locale: 'th-TH'` and English content (with `expectedRevisionNumber: editing.revisionNumber`), creating/overwriting Thai localization with English data.
- **Impact:** Silent localized data corruption; published localized content can serve wrong-language blocks/SEO.
- **Recommended Fix:** Await locale load before changing editor locale state, disable Save during switch, surface errors via `onNotify`, and revert dropdown on failure.
- **Required Regression Tests:** Playwright test intercepting `getContent` with 500/404 on locale switch, asserting Save is disabled or blocked and no PATCH occurs.
- **Verification Evidence:** Source verified end-to-end (editor → parent → API route).

### F-12 — Workflow route is not permission-gated in frontend
- **Category:** Frontend Authorization / Broken Access Control (UI) | **Severity:** Medium | **Confidence:** High | **Status:** CONFIRMED
- **Affected Files:** `apps/web/src/App.tsx:132-135,202-220,316-326,453-467`
- **Code Evidence:** `canAccessWorkflow` only controls nav button visibility (`:316-326`); data loader condition `if (section === 'content' || section === 'workflow') { void loadContents(); }` (`:204-206`) has no permission check, and `{section === 'workflow' && (<WorkflowPage ... />)}` (`:453-467`) renders without `canAccessWorkflow`. Compare `:485-522` where `audit` and `api-keys` render an explicit "Access restricted" panel.
- **Root Cause:** Route-level authorization applied inconsistently across sections.
- **Preconditions:** Authenticated user lacking submit/review/publish permissions navigates directly to `/workflow`.
- **Reproduction Steps (safe, UI):** Login as a minimal-permission user, visit `/workflow`.
- **Expected Behavior:** "Access restricted" panel and no unnecessary content fetch.
- **Actual Behavior:** `loadContents()` runs and `WorkflowPage` displays slugs/statuses/owners; action buttons mostly hidden.
- **Impact:** UI-level data exposure beyond role (backend still enforces `content:read` and transition permissions; not a backend bypass).
- **Recommended Fix:** Gate `section === 'workflow'` on `canAccessWorkflow` for both fetch and render, with the same "Access restricted" fallback.
- **Required Regression Tests:** Playwright test with viewer/restricted role direct-navigating `/workflow`, asserting no `/api/v1/contents` fetch and restricted panel.
- **Verification Evidence:** Source verified.

### F-13 — Logout network failure causes unhandled rejection and stale authenticated UI
- **Category:** Frontend Reliability / Session Handling | **Severity:** Medium | **Confidence:** High | **Status:** CONFIRMED
- **Affected Files:** `apps/web/src/hooks/useAuth.ts:73-79`; `apps/web/src/App.tsx:364-373`
- **Code Evidence:** `logout` has no `try/catch/finally`: `await fetch(.../auth/logout, ...); setState({ status: 'unauthenticated', user: null });`; `App.tsx:367-370` `await auth.logout(); navigate('/login');`.
- **Root Cause:** No fail-closed local state clearing when logout request fails.
- **Preconditions:** `/api/v1/auth/logout` fails (offline, 5xx, CORS).
- **Expected Behavior:** Always clear client auth state and navigate (optionally notify), even on server failure.
- **Actual Behavior:** Promise rejects; `setState`/`navigate` never run; user remains in authenticated SPA with contents/logs/keys still in memory.
- **Impact:** Stale sensitive data in memory; user believes they signed out when they did not.
- **Recommended Fix:** Wrap in `try/catch/finally` with `finally { setState({status:'unauthenticated',user:null}); }` and always navigate.
- **Required Regression Tests:** Playwright test blocking `/auth/logout` and asserting redirect to `/login` and cleared UI.
- **Verification Evidence:** Source verified.

### F-14 — Stale async responses overwrite newer org/page data
- **Category:** Frontend Concurrency / Race Condition | **Severity:** Medium | **Confidence:** High | **Status:** CONFIRMED
- **Affected Files:** `apps/web/src/App.tsx:142-200`
- **Code Evidence:** `loadContents`, `loadAuditLogs`, `loadApiKeys` call `setLoadingData(false)` and `set...` unconditionally on resolution; `useEffect` at `:185-200` fires org/theme requests with no cancellation or active-org guard.
- **Root Cause:** No request generation counter / `AbortController` / active-org check.
- **Preconditions:** Rapid org switching or pagination with out-of-order responses.
- **Expected Behavior:** Only the latest request for the active org/section commits state.
- **Actual Behavior:** Last-resolved response wins; stale org's contents/logs/keys/theme can populate the UI.
- **Impact:** Cross-tenant UI data confusion (backend still enforces RLS; no cross-tenant write), misleading user actions.
- **Recommended Fix:** Track a request ID / `AbortController` per effect and ignore stale resolutions; clear in-flight state on org change.
- **Required Regression Tests:** Playwright/network-throttle test delaying Org A response while switching to Org B, asserting Org B data remains.
- **Verification Evidence:** Source verified.

### F-15 — Stale permissions drive nav/render during org switch
- **Category:** Frontend Authorization / State Synchronization | **Severity:** Medium | **Confidence:** Medium | **Status:** CONFIRMED
- **Affected Files:** `apps/web/src/App.tsx:124-141,203-220,316-360,453-522`; `apps/web/src/hooks/useAuth.ts:21-47`
- **Code Evidence:** `isOrgPermissionsSynced = auth.user?.syncedOrgId === orgId` (`:140`) guards only `useEffect` data loads (`:203`), not nav buttons (`:316-360`) or workflow/appearance panels (`:453-483`). `useAuth.refresh` retains prior state until `/me` returns.
- **Expected Behavior:** Authorization-derived UI gates on synced org permissions or shows loading.
- **Actual Behavior:** Previous org's permissions temporarily drive nav/actions after switching to a lower-privilege org.
- **Impact:** Transient display of forbidden affordances / 403 errors; UX confusion.
- **Recommended Fix:** Gate all permission-derived UI on `isOrgPermissionsSynced` (or clear permissions while unsynced).
- **Required Regression Tests:** Playwright org-switch test from owner org to viewer org asserting restricted nav disappears immediately.
- **Verification Evidence:** Source verified.

---

## 9. Logic and Business Rule Defects

### F-16 — Optimistic concurrency is optional → silent lost updates
- **Category:** Concurrency / Logic Bug | **Severity:** Medium | **Confidence:** High | **Status:** CONFIRMED
- **Affected Files:** `apps/api/src/modules/content/routes.ts:197-219`; `apps/api/src/modules/content/service.ts:519-541,552-590`; `apps/web/src/pages/ContentPage.tsx:234-243`
- **Code Evidence:** `routes.ts:213` `expectedRevisionNumber: parsedIfMatch.revision ?? body.expectedRevisionNumber`; `service.ts:532-541` only checks conflict when `input.expectedRevisionNumber !== undefined`.
- **Root Cause:** OCC precondition is optional; row lock (`service.ts:464-471`) serializes but does not detect staleness.
- **Preconditions:** Two clients read rev N; both PATCH without `If-Match`/`expectedRevisionNumber`.
- **Expected vs Actual:** Expected stale client to receive 409/412; actual second writer merges over first's metadata and creates rev N+2 with 200 OK, silently discarding first writer's change.
- **Impact:** Undetected data loss under concurrent editing. Frontend does send `expectedRevisionNumber`, but direct API clients may omit it.
- **Recommended Fix:** Require `If-Match` (or `expectedRevisionNumber`) on PATCH, or return 428 Precondition Required; keep row lock + unique revision constraint.
- **Required Regression Tests:** Two concurrent PATCHes without precondition → second returns 409; with precondition → 409.
- **Verification Evidence:** Source verified.

### F-17 — Publish can succeed with null/missing published revision
- **Category:** Business Rule / State Integrity | **Severity:** Medium | **Confidence:** Medium | **Status:** CONFIRMED (conditional precondition)
- **Affected Files:** `apps/api/src/modules/workflow/service.ts:56-105,173-203,231-235`; `apps/api/src/modules/seo/routes.ts:140-153`
- **Code Evidence:** `service.ts:60` `if (isPublishing && content.currentRevisionId)`; `:82-84` sets `publishedRevisionId` only when `content.currentRevisionId` is truthy; no guard otherwise; `:105-203` still marks localizations published / inserts fallback localization with `title: promotedPrimarySlug` and returns success (`:231-235`).
- **Preconditions:** Approved content has `currentRevisionId = null` or dangling pointer (legacy row / corruption / manual DB state; `schema.ts:192` allows NULL and has no FK).
- **Expected vs Actual:** Expected publish to fail with 409; actual status becomes `published` while `publishedRevisionId` stays null and public read resolves `publishedRevisionId ?? currentRevisionId` → `document: null` with a synthetic title=slug localization.
- **Impact:** "Published" content with no live document.
- **Recommended Fix:** Reject publish when `currentRevisionId` is null or its revision row is missing/not belonging to same content+org; enforce DB FK on `currentRevisionId` (F-22).
- **Required Regression Tests:** Publish approved content with null `currentRevisionId` → 409, status unchanged.
- **Verification Evidence:** Source verified.

### F-18 — Draft slug/localization conflicts for live-published content are deferred to publish
- **Category:** Business Rule / Workflow Defect | **Severity:** Medium | **Confidence:** High | **Status:** CONFIRMED
- **Affected Files:** `apps/api/src/modules/content/service.ts:592-664`; `apps/api/src/modules/workflow/service.ts:72-139,236-244`
- **Code Evidence:** `service.ts:592` `const hasLivePublishedRevision = existing.publishedRevisionId !== null;`; `:600-603` skips updating `contents.slug` when live revision exists; `:594-596` comment states draft metadata stays inside `newRev.metadataJson` until Publish; `workflow/service.ts:238` maps only `23505` to conflict at publish.
- **Preconditions:** Content has `publishedRevisionId`; editor drafts a primary/non-primary slug that collides with another content item's published slug.
- **Expected vs Actual:** Expected early validation on draft save; actual PATCH returns 200 and the conflict surfaces only at publish (after submit/approve) as 409.
- **Impact:** Wasted review cycle and confusing "Cannot publish" error for a change made much earlier.
- **Recommended Fix:** Validate draft slug collisions against `contents`/`content_localizations` (excluding self) during PATCH inside the same transaction, while still deferring actual column mutation.
- **Required Regression Tests:** Draft save with conflicting slug while live → 422/409; publish of non-conflicting draft → 200.
- **Verification Evidence:** Source verified.

### F-19 — Published content endpoint returns raw internal DB rows; `getById` fabricates a localization for unknown locale; duplicate block IDs accepted
- **Category:** Contract/Logic Defects | **Severity:** Low | **Confidence:** High | **Status:** CONFIRMED
- **Affected Files:** `apps/api/src/modules/seo/routes.ts:110-156`; `apps/api/src/modules/content/service.ts:395-441`; `packages/shared/src/schemas/blocks.ts:70-143`
- **Code Evidence:** `seo/routes.ts:155` returns `loc.content_localizations` and full `seo` row (exposing `organizationId`, `contentId`, internal UUIDs/status); `content/service.ts:418-441` returns `matchedLoc ?? (requestedLocale ? { locale: requestedLocale, title: '', slug: content.slug } : defaultLoc)`; `blocks.ts:77-79` only checks non-empty id, never uniqueness.
- **Impact:** Internal ID disclosure in public responses; requesting a valid but absent locale returns a synthetic mixed-language object instead of null/404; duplicate block IDs can break editor keying/updates.
- **Recommended Fix:** Project public DTO fields explicitly; return `localization: null` when requested locale is absent; enforce unique block IDs in `validateBlockDocument`.
- **Required Regression Tests:** Public response field allowlist; absent locale → null; duplicate block IDs → invalid.
- **Verification Evidence:** Source verified.

---

## 10. Database and Data Integrity Risks

### F-20 — `contents.currentRevisionId` / `publishedRevisionId` have no foreign keys
- **Category:** Data Integrity | **Severity:** Medium | **Confidence:** High | **Status:** CONFIRMED
- **Affected Files:** `apps/api/src/db/schema.ts:192-193,232-257`; `apps/api/src/db/migrations/0000_groovy_sharon_carter.sql:68-69,224`
- **Code Evidence:** `currentRevisionId: uuid('current_revision_id')`, `publishedRevisionId: uuid('published_revision_id')` with no `.references()`; `content_revisions` has `unique('uq_revisions_org_content_num')` but no unique `(id, organization_id, content_id)` target for a composite FK.
- **Root Cause:** Revision pointer columns unconstrained at DB level; application sets them in trusted code paths only.
- **Preconditions:** Manual SQL, buggy migration/import, or a privileged DB write sets an invalid/wrong-org/wrong-content revision UUID.
- **Expected vs Actual:** Expected pointers always reference an existing revision of the same content and organization; actual DB accepts nonexistent, cross-content, or cross-tenant revision IDs.
- **Impact:** Dangling pointers (F-17) or cross-tenant/cross-content document disclosure via ID-only lookups in `seo/routes.ts:143-150`, `content/service.ts:368-372`, `workflow/service.ts:61-66`.
- **Recommended Fix:** Add unique `(id, organization_id, content_id)` on `content_revisions` and composite FKs from `contents(current_revision_id, ...)` / `published_revision_id` (deferrable where needed for insert ordering); add `organizationId`/`contentId` predicates to revision lookups as defense in depth.
- **Required Regression Tests:** Attempt to set cross-tenant/cross-content/nonexistent revision pointer → FK violation.
- **Verification Evidence:** Schema + migration verified; live DB NOT VERIFIED.

### F-21 — `webhook_deliveries.endpoint_id` FK is not tenant-composite
- **Category:** Data Integrity / Tenant Isolation | **Severity:** Medium | **Confidence:** High | **Status:** CONFIRMED
- **Affected Files:** `apps/api/src/db/schema.ts:386-410`; `apps/api/src/db/migrations/0000_groovy_sharon_carter.sql:198-216,246`
- **Code Evidence:** `endpointId: uuid('endpoint_id').notNull().references(() => webhookEndpoints.id, { onDelete: 'cascade' })`; migration `:246` single-column FK; no `(id, organization_id)` unique on `webhook_endpoints`.
- **Root Cause:** Denormalized `organization_id` is RLS-checked but FK checks are not RLS-filtered.
- **Preconditions:** A `cms_app` transaction in tenant A inserts a delivery with `organization_id = A` and an endpoint UUID belonging to tenant B.
- **Expected vs Actual:** Expected delivery can only reference an endpoint in the same organization; actual DB permits cross-tenant linkage (with cascading deletes crossing tenant boundary).
- **Impact:** Cross-tenant relationship corruption; join/delete anomalies.
- **Recommended Fix:** Add `unique('uq_webhook_endpoints_id_org').on(id, organization_id)` and composite FK `(endpoint_id, organization_id) → webhook_endpoints(id, organization_id)`.
- **Required Regression Tests:** Cross-tenant endpoint_id insert → FK violation; same-tenant insert → success.
- **Verification Evidence:** Schema + migration verified.

### F-22 — RLS/grants/functions split from migration; global auth tables lack RLS; missing tenant indexes; weak DB invariants
- **Category:** Database Design / Performance / Defense-in-Depth | **Severity:** Medium | **Confidence:** High | **Status:** CONFIRMED
- **Affected Files:** `apps/api/src/db/rls.sql:11-59,187-218`; `apps/api/src/db/migrations/0000_groovy_sharon_carter.sql:248-253`; `apps/api/src/db/schema.ts:280-410`
- **Evidence:**
  - `sessions`, `password_reset_tokens` have no RLS but `GRANT SELECT, INSERT, UPDATE TO cms_app` (`rls.sql:195`) → any SQLi/buggy query can read/update all users' token hashes and revocation metadata. Tokens are hashed (`crypto.ts:39-42`), mitigating direct session takeover.
  - Only 5 non-unique indexes exist (`:248-253`); no tenant/FK indexes on `api_keys.organization_id`, `media_assets.organization_id`, `webhook_endpoints.organization_id`, `webhook_deliveries.(organization_id, endpoint_id)`, `member_roles.role_id`, `role_permissions.permission_id` → sequential scans and lock amplification as data grows.
  - No partial unique `(organization_id) WHERE is_default` for `locales` (`:77-83`), so multiple default locales per org are possible; `webhook_deliveries.status/attempts` lack CHECK constraints (`:204-205`).
- **Recommended Fix:** Add supporting indexes, partial unique index on default locale, CHECK constraints, and consider RLS/scoped views on global auth tables.
- **Verification Evidence:** Migration index inventory + RLS grants verified; query plans NOT VERIFIED (no live DB).

### F-23 — Seed script assumes owner privileges and logs demo password
- **Category:** Database Operations / Secrets | **Severity:** Low | **Confidence:** High | **Status:** CONFIRMED
- **Affected Files:** `apps/api/src/db/seed.ts:2,27-117,255-259`; `apps/api/src/db/index.ts:9-10`; `apps/api/src/db/rls.sql:192-193`
- **Code Evidence:** `seed.ts` imports runtime `db` defaulting to `cms_app`; `cms_app` has `REVOKE INSERT, UPDATE, DELETE ON organizations, permissions, users` and FORCE RLS on tenant tables without `withTenantContext`; `seed.ts:255-256` `console.log('Login password: SecureCms@2026!')`.
- **Impact:** Seed fails under default/least-privilege DSN; non-null assertions (`findFirst()!`) can throw; demo password leaks into CI/shared logs.
- **Recommended Fix:** Require owner DSN explicitly for seed, refuse non-owner DSN, and remove plaintext password logging.

---

## 11. Concurrency and Race Conditions

### F-24 — InMemoryRateLimiter evicts oldest-*inserted* bucket (not LRU) → attacker-triggered quota reset
- **Category:** Concurrency / Availability | **Severity:** Low | **Confidence:** High (logic), Medium (exploitability) | **Status:** CONFIRMED
- **Affected Files:** `apps/api/src/middleware/rate-limit.ts:19-33,53-55`
- **Code Evidence:** `if (this.buckets.size >= MAX_BUCKETS) { const oldestKey = this.buckets.keys().next().value; this.buckets.delete(oldestKey); }`; `this.buckets.set(key, timestamps)` does not refresh Map insertion order for existing keys; prune window uses 1 hour.
- **Impact:** Flooding ≥10,000 unique keys (unique login emails) can evict an active victim's bucket and reset their quota. Redis-backed mode avoids this when healthy.
- **Recommended Fix:** Use LRU ordering (delete+re-set on access) or evict by earliest expiry.

### F-25 — Redis failure degrades to per-instance in-memory limits; shutdown leaks Redis clients
- **Category:** Reliability / Availability | **Severity:** Low–Medium | **Confidence:** High | **Status:** CONFIRMED
- **Affected Files:** `apps/api/src/middleware/rate-limit.ts:120,146-154`; `apps/api/src/modules/auth/routes.ts:20,40-48`; `apps/api/src/index.ts:123-136`
- **Code Evidence:** `catch { res = routeLimiter.consume(...) }`; module-scoped `new Bun.RedisClient(...)` never closed; `shutdown` calls `app.stop()` and `sqlClient.end()` but not `redisClient.close()`, then `finally { process.exit(0); }` masks shutdown errors.
- **Impact:** With N replicas and Redis down, effective login/API limit is N× configured budget; connection leak on shutdown; false-success exit code.
- **Recommended Fix:** Close Redis clients on shutdown; propagate shutdown failures; choose explicit fail-closed (503) vs documented degraded policy for distributed rate limiting.

### F-26 — Fixed-window Redis limiter allows 2× boundary bursts
- **Category:** Rate Limiting / Availability | **Severity:** Low | **Confidence:** High | **Status:** CONFIRMED (matches documented algorithm)
- **Affected Files:** `apps/api/src/middleware/rate-limit.ts:70-92`
- **Evidence:** Atomic `INCR`/`PEXPIRE` fixed window; requests straddling a window boundary can yield ~2× `maxRequests` in a short interval. README explicitly documents "fixed-window", so this is behavior rather than a defect. Mentioned for completeness (P3).

---

## 12. Frontend and UX Defects

Additional confirmed Lower-severity defects (beyond F-11…F-15):

### F-27 — Frontend UX/routing gaps
- **Category:** Frontend Functional | **Severity:** Low | **Confidence:** High | **Status:** CONFIRMED
- **Affected Files:** `apps/web/src/App.tsx:38-44,103-107,237-239`; `apps/web/src/pages/LoginPage.tsx:14-26`; `apps/web/src/components/ProtectedRoute.tsx:10-27`; `apps/web/src/pages/ContentPage.tsx:126-145,442-449`
- **Evidence:** `pathToSection` defaults to `'content'` for any unknown URL (no 404); `/login` renders even when authenticated and `onSuccess={() => navigate('/')}` loses deep-link destination; `handleOpenPreview` has no per-item busy/in-flight guard (unlike edit's `loadingEditId`).
- **Impact:** Broken/typo URLs silently render Content; deep links lost; duplicate preview fetches and possible stale modal content.
- **Fix:** Explicit 404 route, authenticated redirect from `/login`, return-path preservation in `ProtectedRoute`, and preview busy state.

### F-28 — `apps/web/index.html` has no CSP meta tag; frontend relies entirely on backend headers
- **Category:** Security Misconfiguration | **Severity:** Info | **Confidence:** High | **Status:** CONFIRMED (low impact)
- **Evidence:** `apps/web/index.html:1-12` has only charset/viewport/title; no CSP meta. No `dangerouslySetInnerHTML`/`innerHTML`/`eval` found in `apps/web/src`. Backend sets strict CSP (`security-headers.ts:4-5`).
- **Note:** If the built web bundle is served separately from the API (as the current deployment topology implies), the strict CSP will **not** apply to web responses — see F-31.

---

## 13. API Contract Issues

| ID | Issue | Evidence | Severity | Status |
|---|---|---|---|---|
| F-29 | Media GET maps 400 (invalid/missing orgId) to 401, masking client/config errors | `modules/media/routes.ts:153-161` vs `seo/routes.ts:56-62` | Low | CONFIRMED |
| F-30 | `/api/v1/public/*` and `/api/v1/public/theme` implement divergent `REQUIRE_PUBLIC_API_KEY` policies; docs omit both `REQUIRE_PUBLIC_API_KEY` and `PUBLIC_BASE_URL`, and sitemap defaults to `https://example.com` | `ui-settings/routes.ts:136-176`, `seo/routes.ts:45,180`, `docs/DEPLOYMENT.md:4-10`, `.env.example:20-21` | Medium | CONFIRMED |
| F-31 | Frontend/backend API paths match (`/api/v1/*`), but `listOrganizations` sends unnecessary default `x-organization-id`; no OpenAPI contract file checked in; `/openapi` disabled in production | `apps/web/src/services/api.ts:70-72`, `apps/api/src/index.ts:63-84` | Info | CONFIRMED |
| F-32 | `RATE_LIMIT_RULES.passwordReset` is dead config; `password_reset_tokens` table exists but no registration/forgot/reset/change-password endpoints exist | `rate-limit.ts:10,54`, `schema.ts:87-96`, `modules/auth/routes.ts:30-210` | Info | CONFIRMED |

---

## 14. Performance Issues

| ID | Issue | Evidence | Expected Impact | Status |
|---|---|---|---|---|
| F-22b | Missing tenant/FK indexes on 8+ tables | `migration:248-253`; `schema.ts:280-410` | Sequential scans, lock amplification, slower deletes/joins at scale (NOT MEASURED) | CONFIRMED (static) |
| F-04b | Argon2id (`memoryCost: 65536`, `timeCost: 3`) executed for every unknown-email login attempt when absent (actually skipped for unknown → fast path), and for every valid-email wrong password → CPU/memory DoS under spraying | `crypto.ts:19-25`, `auth/routes.ts:65-82` | ~64 MiB + 3 passes per attempt; amplified by email sprays | CONFIRMED (static; NOT MEASURED) |
| F-33 | Unbounded `offset` on `GET /api/v1/contents` (limit clamped 1..100, offset only `>= 0`), `GET /api/v1/audit-logs`; non-integer float offset passed to Postgres | `content/service.ts:124-135`, `audit/routes.ts:33-57` | Deep-offset scans; potential 500 on out-of-range numeric offset | POTENTIAL |
| F-34 | `GET /api/v1/public/sitemap.xml` selects all published localizations without pagination or cap | `seo/routes.ts:189-202` | Unbounded XML response growth for large tenants | POTENTIAL |

---

## 15. Infrastructure and Deployment Risks

### F-35 — Health check is not readiness-aware; Dockerfile omits Web and durable storage; Compose exposes DB/Redis with hardcoded credentials; no TLS
- **Category:** Production Readiness / Security Misconfiguration | **Severity:** High | **Confidence:** High | **Status:** CONFIRMED
- **Affected Files:** `Dockerfile:16-30`; `docker-compose.yml:1-31`; `apps/api/src/index.ts:94-100`; `docs/DEPLOYMENT.md:21-25`; `.env.example:12-17`
- **Code Evidence:**
  - `Dockerfile:28-29` `HEALTHCHECK ... fetch('http://127.0.0.1:3000/api/v1/health')` hardcodes port 3000 (ignores `PORT`), while `index.ts:94-100` returns `{ status: 'ok' }` unconditionally — no DB/Redis check or required-secret gate (`crypto.ts:13-15` throws only on first session use).
  - `Dockerfile:22-24` copies only `apps/api/dist`, `migrations`, `rls.sql`; no `apps/web/dist`; `/app/.storage` created at `:21` but no `VOLUME` and no S3 enforcement.
  - `docker-compose.yml:7-10` `POSTGRES_PASSWORD: cms_owner_password` + host publish `5433:5432`; `:19-23` Redis with no `requirepass`/ACL + host publish `6380:6379`; no `restart`, resource limits, or log rotation.
  - `docs/DEPLOYMENT.md:21-25` prescribes `bun run dev:api` / `bun run dev:web` (Vite dev server) for staging.
  - No reverse-proxy/TLS artifact anywhere; `security-headers.ts:23-25` emits HSTS only if `NODE_ENV=production` (ignored over plaintext HTTP).
- **Impact:** Broken rollouts pass health checks; no reproducible API+Web production deployment; uploaded local media lost on container replacement; hardcoded credentials and unauthenticated services exposed on host ports; no TLS termination.
- **Recommended Fix:** Add readiness probe validating DB + required config; serve built web bundle behind TLS reverse proxy; move secrets to secret manager; bind DB/Redis to private network with Redis auth; enforce S3 or mount durable volume; add restart/resource/log limits.
- **Verification Evidence:** Static inspection; live container NOT VERIFIED.

### F-36 — Deployment migration is non-idempotent and diverges from CI; `.gitignore` misses non-`.local` env files; seed/CI hardcode owner password
- **Category:** DevOps / Secrets | **Severity:** Medium | **Confidence:** High | **Status:** CONFIRMED
- **Affected Files:** `docs/DEPLOYMENT.md:17`; `migrations/0000_groovy_sharon_carter.sql:1`; `.github/workflows/ci.yml:52,78`; `.gitignore:4-6`; `.dockerignore:3-5`; `apps/api/drizzle.config.ts:8`; `apps/api/package.json:20`
- **Evidence:** `CREATE TABLE "api_keys"` without `IF NOT EXISTS` → re-running documented `psql -f` fails; CI uses `drizzle-kit push --force` so migration SQL is never tested; `trivy-action@master` is a mutable ref; `.gitignore` covers `.env`, `.env.local`, `.env.*.local` but not `.env.production`/`.env.staging`; `@types/bun: "latest"`; no lint script.
- **Impact:** Non-idempotent deploy, untested migration path, secret-commit risk, supply-chain risk from mutable action ref, no lint gate.
- **Recommended Fix:** Use `drizzle-kit migrate` in both CI and deploy; pin actions to immutable SHAs; ignore `.env*` except `.env.example`; pin `@types/bun`; add lint + production-mode smoke test.

### F-37 — Documented backup/restore fails under least-privilege `cms_app`; no monitoring, structured logging, or backup automation
- **Category:** Production Readiness / Data Recovery | **Severity:** High (restore) / Medium (observability) | **Confidence:** High | **Status:** CONFIRMED
- **Affected Files:** `docs/DEPLOYMENT.md:27-36`; `apps/api/src/db/rls.sql:188,192-193`; `apps/api/src/index.ts:54`; `docker-compose.yml:30-31`
- **Evidence:** `pg_restore --dbname="$DATABASE_URL" --clean --if-exists ...` with `.env.example:7` `DATABASE_URL=cms_app` → `cms_app` has only `USAGE ON SCHEMA public` and `SELECT`, no `CREATE`/ownership to drop/create objects; logging is only `console.error('[API Error] requestId=... code=...')`; no metrics/alerting/backup job.
- **Impact:** Restore drill fails; undetected outages; unrecoverable data loss.
- **Recommended Fix:** Document/use owner DSN for restore (or separate backup/restore role), schedule automated backups with retention and tested restores, add structured logging + metrics/alerting.

### F-38 — Working tree contains the entire production-readiness work as uncommitted/untracked files
- **Category:** Process / Release Risk | **Severity:** Medium | **Confidence:** High | **Status:** CONFIRMED
- **Evidence:** `git status --short` shows `?? Dockerfile`, `?? apps/api/src/db/migrations/`, `?? apps/api/src/modules/ui-settings/`, `?? tests/e2e/ux-responsive.e2e.ts`, etc., plus 42 modified files; CI triggers on push/PR to `main`; `docs/PHASE-GATES.md:14` marks P9 "Done".
- **Impact:** CI and `main` do not contain the audited code; "Done" phase evidence does not apply to the committed branch until committed.
- **Note:** No commit was made (read-only audit).

---

## 16. Missing Tests

### F-39 — Weak / false-positive / self-referential tests
- **Category:** QA Evidence | **Severity:** Medium | **Confidence:** High | **Status:** CONFIRMED
- **Affected Files:** `apps/api/src/db/tenant-context.test.ts:20-40`; `apps/api/src/middleware/security.test.ts:113-123`; `apps/api/src/modules/workflow/state-machine.test.ts:27-37`; `apps/api/src/modules/webhooks/signer.test.ts:5-13`
- **Evidence:**
  - `tenant-context.test.ts:20-40` fake `execute: async () => { executed = true; return []; }` and asserts only `expect(executed).toBe(true)` — never verifies `set_config('app.organization_id', <uuid>, true)` SQL or arguments.
  - `security.test.ts:113-123` sends `GET /api/v1/contents/not-a-uuid` **without auth**; `content/routes.ts:180` validates `format: 'uuid'` before `resolveAuthContext`/DB, so the SQL-error-leak path is never reached and `not.toContain('Failed query')` is trivially true.
  - `state-machine.test.ts:27-37` test titled `'author cannot approve own content (separation of duties)'` uses `makeCtx('editor-1', 'editor')` — not an `author`; asserts forbidden due to missing `content:review`, not separation of duties. An `author` context with `content:review` is never tested.
  - `webhooks/signer.test.ts` tests `signer.ts`, which is imported nowhere else in production (grep shows only the test) — dead code with a passing test.
- **Impact:** False confidence in tenant-context `SET LOCAL`, SQL error leakage, separation-of-duties, and webhook signature verification.
- **Fix:** Assert exact `set_config` SQL/params via mock spy; hit a real DB error path in a disposable test DB; use an `author` role with review permission; either wire webhook signing into delivery or remove the dead module.

### F-40 — Missing HTTP-level and production-mode security test coverage
- **Category:** QA Evidence | **Severity:** Medium | **Confidence:** High | **Status:** CONFIRMED
- **Evidence:** `security.test.ts:16-23` tests `InMemoryRateLimiter` directly with synthetic time — no HTTP 429 test and no `RedisRateLimiter` test; no route tests for `auth/routes.ts` (cookie flags, login rate limit), `api-keys/routes.ts`, `media/storage.ts`/`routes.ts`, `ui-settings/routes.ts`, `cors.ts`; no tests for `REQUIRE_PUBLIC_API_KEY`, `PUBLIC_BASE_URL`, HSTS, or production `SESSION_SECRET` enforcement. `docs/TEST-STRATEGY.md:4,6` claims rate limiting and CSRF/401 are verified.
- **Coverage gap table:**

| Area | Existing | Missing |
|---|---|---|
| Auth cookie flags / rotation / logout | Integration `resolveAuthenticatedUser` only | HTTP `Secure`/`HttpOnly`/`SameSite`, rotation, logout-all |
| Rate limiting | Pure in-memory unit only | HTTP 429, Redis limiter, login spray, XFF spoof, error responses |
| RBAC / ownership | Policy unit + 1 E2E lifecycle | Every protected route negative test, suspended org/member, `*_own` resources |
| Workflow | State-machine unit + E2E happy path | Publish with null revision, concurrency conflict, deferred slug conflict |
| Media | Magic-byte validator unit | Tenant isolation, unsigned S3 fallback, upload rollback cleanup |
| Public/theme/seo | Validator + E2E theme | `REQUIRE_PUBLIC_API_KEY=true`, sitemap base URL, public DTO projection |
| Frontend | Component + 3 E2E | Locale-switch failure, workflow guard, logout failure, org-switch race |
| DB | 2-tenant RLS integration (skipped by default) | Revision pointer FK, webhook delivery composite FK, index plans |

### F-41 — Unsafe/flaky E2E fixtures and CI typing gaps
- **Category:** QA / CI | **Severity:** Medium | **Confidence:** High | **Status:** CONFIRMED
- **Affected Files:** `tests/e2e/security.e2e.ts:3-4,25-32,100-103`; `tests/e2e/ux-responsive.e2e.ts:25-26,60-61,68-94`; `playwright.config.ts:11-22`; `apps/web/tsconfig.json:9`; `packages/shared/tsconfig.json:7`
- **Evidence:** Hardcoded `SEEDED_ORG_ID = '5e1154b7-...'`, credentials `owner@acme.local`/`SecureCms@2026!`, theme and content mutations restored only on success (no `try/finally`), `reuseExistingServer: !process.env.CI` with no seed step; test files excluded from `tsc --noEmit` in `web` and `shared`; no lint script.
- **Impact:** Pointing E2E at a real/staging environment performs destructive deletes/theme changes; failed assertions pollute shared state; typecheck gate ignores test code.
- **Fix:** Per-test isolated fixtures with `try/finally` cleanup, environment guard refusing non-local base URLs, include tests in typecheck, add lint.

---

## 17. Documentation Mismatches

| ID | Document Claim | Actual Implementation | Severity |
|---|---|---|---|
| F-42 | `docs/PHASE-GATES.md:14` P9 "Production Readiness | Done" | No runnable production topology (F-35), non-idempotent migration (F-36), restore fails (F-37), `cms_app` password missing (F-01) | Medium |
| F-43 | `docs/TEST-STRATEGY.md:4,13` `bun run test`; `README.md:21` `RUN_DB_INTEGRATION=1 ... bun test` | `package.json:15` `"test": "bun test apps packages"`; CI runs `bun test`; both use `cms_app:cms_app_password` which does not exist (F-01) | Medium |
| F-44 | `README.md:17` uses `drizzle-kit push --force`; `docs/DEPLOYMENT.md:17` uses `psql -f 0000_...sql` | Two divergent schema paths; `push --force` in CI never exercises versioned migration | Medium |
| F-45 | `docs/DEPLOYMENT.md:4-10` lists env vars; `README.md:11` claims Redis rate limiting & public key policy | Omits `NODE_ENV=production` requirement, `REQUIRE_PUBLIC_API_KEY`, `PUBLIC_BASE_URL`; `PUBLIC_BASE_URL` defaults to `https://example.com` (`seo/routes.ts:180`); `/public/theme` ignores `REQUIRE_PUBLIC_API_KEY` | Medium |
| F-46 | `docs/TEST-STRATEGY.md:21` "0 unresolved Critical/High in `bun audit`, Semgrep, Trivy" | No severity-fail gate in `ci.yml:63` (`bun audit`) and `ci.yml:77-82` (Trivy is scan-only with no `exit-code`); dependency advisories NOT VERIFIED | Medium |

---

## 18. False Positive Review

Explicit counter-evidence evaluated to avoid over-reporting:

1. **Known `DEV_FALLBACK_SESSION_SECRET` alone is not session takeover (F-02):** HMAC-SHA256 is one-way; an attacker cannot derive a usable raw cookie from a DB `tokenHash` without an additional DB-write/SQLi primitive. Severity kept High (configuration/secret exposure) not Critical.
2. **`resolveClientIp` XFF issue requires `TRUSTED_PROXY=true` (F-03):** Default is `false` (`.env.example:22`), and a correctly configured appending proxy with `TRUSTED_PROXY_HOPS=1` is safe (`security.test.ts:46-78` passes). Severity High conditionally on documented deployment with `hops >= 2` or shorter chains.
3. **Suspended org access (F-09):** No documented contract explicitly states that `organizations.status` must deny direct API access; `status` may be intended only for org listing. Marked CONFIRMED behavior / LIKELY policy violation, Medium.
4. **Missing security headers on errors (F-10):** Error bodies are forced to JSON (`index.ts:25`) and never leak SQL/stack, so clickjacking/script-injection impact is limited → Low.
5. **Fixed-window boundary burst (F-26):** README explicitly documents fixed-window Redis limiting; treated as behavior, not a bug → informational.
6. **Public theme / media anonymous access (F-06):** May be intentional headless delivery; tenant isolation via `withTenantContext` + org-scoped queries remains enforced, and UUIDs are high-entropy → Medium, not Critical.
7. **Revision pointer FKs / webhook composite FK (F-20, F-21):** Current application code sets these pointers through trusted paths; exploitation requires corrupted/privileged DB state → Medium data-integrity risk, not confirmed exploitable tenant bypass.
8. **No XSS found:** `grep` over `apps/web/src` shows no `dangerouslySetInnerHTML`, `innerHTML`, `eval`, or inline scripts; `ContentPreviewModal.tsx:98-145` renders block text as React nodes. `applyTheme.ts:61-90` validates theme before DOM application, and `ui-theme.ts:70-146` constrains enums/hex/lengths.
9. **CSRF/CORS controls reviewed as sound:** `csrf.ts:17-43` exact `APP_ORIGIN` comparison (including `new URL(referer).origin`, prefix-spoof resistant); `cors.ts:5-13` exact match + `Vary: Origin` + credentials only on exact match.
10. **Global error boundary reviewed as sound:** `index.ts:23-61` returns generic messages + `requestId`, logs only `code`; no SQL/stack leakage.
11. **Media magic-byte validation & storage key safety reviewed as sound:** `storage.ts:4-11` UUID/uuid regex prevents path traversal; `validator.ts` restricts to allowlisted magic bytes and 10 MB; serve sets `CSP: default-src 'none'; sandbox` and `nosniff`.
12. **Sitemap XML escaping reviewed as sound:** `seo/validator.ts:45-65` escapes `& < > " '` and restricts canonical URLs to http/https.

---

## 19. Unverified Areas

| Area | Reason | Safe Owner Verification Plan |
|---|---|---|
| Live PostgreSQL RLS, FKs, grants, functions | No DB started; no migration applied (read-only audit) | On disposable DB: apply migration + `rls.sql`, run `RUN_DB_INTEGRATION=1` suite, assert `pg_class.rowsecurity/forcerowsecurity` and negative cross-tenant cases |
| `cms_app` password auth failure (F-01) | Static proof only | Apply `rls.sql` to disposable Postgres and attempt `cms_app` login |
| Runtime `app.handle()` header/rate-limit observations | Performed read-only by subagent (no real DB/network) | Repeat in isolated loopback with dummy DB/fixtures |
| Playwright E2E flows | Browser tests not executed (would require running dev servers + seeded DB) | Run `bunx playwright test` in isolated staging with seeded disposable DB |
| Dependency CVEs (`bun.lock`, 160 packages) | Network/OSV queries not authorized | Run `bun audit` / OSV scan with approval, then reachability triage |
| Deployed TLS, reverse proxy trust, secrets manager | Outside repository | Inspect infra config and confirm `TRUSTED_PROXY_HOPS` vs proxy XFF behavior |
| Performance / query plans | No production-scale data | `EXPLAIN ANALYZE` on seeded representative dataset |

---

## 20. Prioritized Remediation Roadmap

### P0 — Release blockers
1. **F-01** Provision `cms_app` password (secrets manager + CI) and add `current_user`/`NOBYPASSRLS` connection gate. *Blocks all P1 verification.*
2. **F-05** Fold `rls.sql` (RLS/policies/functions/grants) into versioned migrations and automate post-migration security assertions. *Must precede any DB integration/E2E CI.*
3. **F-35 / F-36** Fix health/readiness probe, pin CI action refs, make migration idempotent and unify CI/deploy schema path.

### P1 — High-risk security & data corruption
4. **F-02** Remove `NODE_ENV`-only fail-closed gating; enforce high-entropy `SESSION_SECRET` independent of `NODE_ENV`; reject placeholder; set `Secure` + HSTS unconditionally for HTTPS.
5. **F-03 + F-04** Proxy CIDR allowlist + safe XFF hop handling; add per-IP and per-account login limits (fixes rate-limit bypass and spraying together).
6. **F-11** Fix frontend locale-switch race/rollback to prevent wrong-locale data corruption.
7. **F-37** Fix backup/restore under least privilege and add automated backup/restore drill + observability.
8. **F-06 + F-30** Unify `REQUIRE_PUBLIC_API_KEY` policy across `/public/*`, `/public/theme`, and media GET; require API key for private media.

### P2 — Medium-risk functional, integrity, QA
9. **F-20 + F-21 + F-17 + F-22** Add revision-pointer and tenant-composite webhook FKs, default-locale partial unique, CHECK constraints, tenant indexes, and publish guard for null revision.
10. **F-16 + F-18** Require OCC precondition on PATCH; validate draft slug collisions early.
11. **F-07 + F-08 + F-09** Dummy Argon2id verify, configurable API key expiry + TS enforcement, `organizations.status` check in `resolveAuthContext`.
12. **F-12 + F-13 + F-14 + F-15** Frontend workflow guard, fail-closed logout, stale-response cancellation, org-sync-gated permissions.
13. **F-39 + F-40 + F-41** Repair weak tests, add HTTP-level/production-mode security regression suite, isolate E2E fixtures, include tests in typecheck + add lint.
14. **F-42…F-46** Reconcile docs with implementation; add CI severity-fail gates.

### P3 — Low-risk / improvements
15. **F-10, F-19, F-23, F-24, F-25, F-26, F-27, F-28, F-29, F-31, F-32, F-33, F-34** (headers on errors, public DTO projection, seed safety, LRU eviction, Redis shutdown, UX gaps, CSP meta, status codes, dead config, bounded offsets/sitemap).

### Dependencies & ordering risks
- **Do not** attempt F-01 by pointing runtime at `cms_owner`; that invalidates all RLS/immutability guarantees (worse than the outage).
- **F-05 must precede F-20/F-21/F-22 DB changes** so migration tooling and RLS verification are unified before adding FKs/indexes.
- **F-02 and F-03/F-04 should be deployed together with F-35 TLS/proxy config**; enabling `Secure` cookies before TLS breaks login, and enabling `TRUSTED_PROXY=true` without the CIDR allowlist opens rate-limit bypass.
- **F-16 (required OCC) requires F-11 frontend fix first**, otherwise failing locale switches plus required preconditions produce user-visible 409s.
- **F-40 regression tests should be written alongside each fix** to prevent regression; do not rely on the current 44 passing unit tests as evidence of security.

---

## 21. Final Verdict

**NOT READY FOR PRODUCTION (P0/P1 remediation required).**

The codebase demonstrates strong foundational tenant isolation and security engineering, but the current working tree has a release-blocking DB role provisioning defect (F-01), environment-dependent fail-closed controls with a public default secret (F-02), a proxy-trust rate-limit bypass (F-03), RLS controls split from migrations (F-05), an incomplete/non-readiness-aware deployment topology (F-35, F-37), and a confirmed high-severity frontend data-corruption bug (F-11). Typecheck and 44 unit tests pass, but the suite contains false-positive/self-referential tests (F-39) and lacks HTTP-level and production-mode security coverage (F-40); **passing tests are not evidence of absence of bugs**.

All findings above are grounded in verbatim source evidence from the audited working tree (`f5e8242` + uncommitted changes). No source code, configuration, schema, or database was modified during this audit.
