# syntax=docker/dockerfile:1
FROM oven/bun:1.4.2-alpine AS base
WORKDIR /app

FROM base AS deps
COPY package.json bun.lock ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY packages/shared/package.json ./packages/shared/package.json
RUN bun install --frozen-lockfile

FROM deps AS builder
COPY . .
RUN bun run typecheck && bun run build

FROM oven/bun:1.4.2-alpine AS api-runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV WEB_DIST_DIR=/app/web-dist

RUN addgroup -S cms && adduser -S -G cms cms && mkdir -p /app/.storage && chown -R cms:cms /app
COPY --from=builder --chown=cms:cms /app/apps/api/dist ./dist
COPY --from=builder --chown=cms:cms /app/apps/api/src/db/migrations ./migrations
COPY --from=builder --chown=cms:cms /app/apps/api/src/db/rls.sql ./rls.sql
COPY --from=builder --chown=cms:cms /app/apps/api/src/db/verify-security.sql ./verify-security.sql
COPY --from=builder --chown=cms:cms /app/apps/web/dist ./web-dist

VOLUME ["/app/.storage"]
USER cms
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --retries=3 \
  CMD bun -e "fetch('http://127.0.0.1:' + (process.env.PORT || '3000') + '/api/v1/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["bun", "run", "dist/index.js"]
