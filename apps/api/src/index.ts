import { extname, join, resolve, sep } from 'node:path';
import { Elysia, t } from 'elysia';
import { openapi } from '@elysia/openapi';
import { sqlClient } from './db';
import { closeSharedRedisClient } from './redis/client';
import { checkReadiness } from './health/readiness';
import { isProductionMode } from './security/config';
import { securityHeaders } from './middleware/security-headers';
import { csrfOriginCheck } from './middleware/csrf';
import { corsAllowlist } from './middleware/cors';
import { apiRateLimitGuard } from './middleware/rate-limit';
import { authRoutes } from './modules/auth/routes';
import { contentRoutes } from './modules/content/routes';
import { workflowRoutes } from './modules/workflow/routes';
import { apiKeyRoutes } from './modules/api-keys/routes';
import { auditRoutes } from './modules/audit/routes';
import { publicSeoRoutes } from './modules/seo/routes';
import { mediaRoutes } from './modules/media/routes';
import { organizationRoutes } from './modules/organizations/routes';
import { uiSettingsRoutes } from './modules/ui-settings/routes';
import { webhookRoutes } from './modules/webhooks/routes';

export function createApp() {
const baseApp = new Elysia()
  .use(securityHeaders)
  .use(corsAllowlist)
  .use(csrfOriginCheck)
  .use(apiRateLimitGuard)
  .onError({ as: 'global' }, ({ code, set, request }) => {
    const requestId = crypto.randomUUID();
    set.headers['content-type'] = 'application/json; charset=utf-8';

    if (code === 'VALIDATION') {
      set.status = 422;
      return {
        success: false as const,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid request payload or parameters' },
        meta: { requestId },
      };
    }

    if (code === 'PARSE') {
      set.status = 400;
      return {
        success: false as const,
        error: { code: 'BAD_REQUEST', message: 'Malformed request body' },
        meta: { requestId },
      };
    }

    if (code === 'NOT_FOUND') {
      set.status = 404;
      return {
        success: false as const,
        error: { code: 'NOT_FOUND', message: 'Endpoint not found' },
        meta: { requestId },
      };
    }

    console.error(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'error',
        requestId,
        code: String(code),
        method: request.method,
        path: new URL(request.url).pathname,
      })
    );
    set.status = 500;
    return {
      success: false as const,
      error: { code: 'INTERNAL_ERROR', message: 'Internal server error' },
      meta: { requestId },
    };
  });

  const instance = (
  isProductionMode()
    ? baseApp
    : baseApp.use(
        openapi({
          documentation: {
            info: {
              title: 'Secure CMS API',
              version: '1.0.0',
              description: 'Secure Multi-tenant Headless CMS',
            },
            tags: [
              { name: 'System' },
              { name: 'Authentication' },
              { name: 'Content' },
              { name: 'Workflow' },
              { name: 'Security' },
            ],
          },
        })
      )
)
  .use(authRoutes)
  .use(contentRoutes)
  .use(workflowRoutes)
  .use(apiKeyRoutes)
  .use(auditRoutes)
  .use(publicSeoRoutes)
  .use(mediaRoutes)
  .use(organizationRoutes)
  .use(uiSettingsRoutes)
  .use(webhookRoutes)
  .get(
    '/api/v1/health',
    async ({ set }) => {
      try {
        await checkReadiness();
        return {
          success: true as const,
          data: { status: 'ok' },
          meta: { requestId: crypto.randomUUID() },
        };
      } catch {
        set.status = 503;
        return {
          success: false as const,
          error: { code: 'SERVICE_UNAVAILABLE', message: 'Service not ready' },
          meta: { requestId: crypto.randomUUID() },
        };
      }
    },
    {
      detail: {
        tags: ['System'],
        summary: 'Readiness-aware health check',
      },
      response: {
        200: t.Object({
          success: t.Literal(true),
          data: t.Object({ status: t.String() }),
          meta: t.Object({ requestId: t.String() }),
        }),
        503: t.Object({
          success: t.Literal(false),
          error: t.Object({ code: t.String(), message: t.String() }),
          meta: t.Object({ requestId: t.String() }),
        }),
      },
    }
  );

const webDistDir = process.env.WEB_DIST_DIR;
if (webDistDir) {
  const root = resolve(webDistDir);
  const mimeTypes: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.ico': 'image/x-icon',
    '.woff2': 'font/woff2',
  };

  instance.get('/*', async ({ params, set }) => {
    const requested = (params as Record<string, string>)['*'] ?? 'index.html';
    if (requested === 'api' || requested.startsWith('api/')) {
      set.status = 404;
      set.headers['content-type'] = 'application/json; charset=utf-8';
      return {
        success: false as const,
        error: { code: 'NOT_FOUND', message: 'Endpoint not found' },
        meta: { requestId: crypto.randomUUID() },
      };
    }
    const candidate = resolve(root, requested);
    if (candidate !== root && !candidate.startsWith(root + sep)) {
      set.status = 403;
      return new Response('Forbidden', { status: 403 });
    }
    let target = candidate;
    if (!(await Bun.file(target).exists()) || (await Bun.file(target).stat()).isDirectory()) {
      target = join(root, 'index.html');
    }
    const file = Bun.file(target);
    if (!(await file.exists())) {
      set.status = 404;
      return { success: false as const, error: { code: 'NOT_FOUND', message: 'Endpoint not found' } };
    }
    set.headers['content-type'] = mimeTypes[extname(target)] ?? 'application/octet-stream';
    return file;
  });
}

  return instance;
}

export const app = createApp();

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 3000);
  app.listen({
    port,
    maxRequestBodySize: 11 * 1024 * 1024, // Hard 11 MB HTTP body ceiling
  });
  console.log(`Secure CMS API listening on http://localhost:${port}`);

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}, shutting down Secure CMS API gracefully...`);
    try {
      await app.stop();
      await sqlClient.end({ timeout: 5 });
      await closeSharedRedisClient();
    } finally {
      process.exit(0);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}
