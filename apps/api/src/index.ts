import { Elysia, t } from 'elysia';
import { openapi } from '@elysia/openapi';
import { securityHeaders } from './middleware/security-headers';
import { csrfOriginCheck } from './middleware/csrf';
import { corsAllowlist } from './middleware/cors';
import { authRoutes } from './modules/auth/routes';
import { contentRoutes } from './modules/content/routes';
import { workflowRoutes } from './modules/workflow/routes';
import { apiKeyRoutes } from './modules/api-keys/routes';
import { auditRoutes } from './modules/audit/routes';
import { publicSeoRoutes } from './modules/seo/routes';
import { mediaRoutes } from './modules/media/routes';
import { organizationRoutes } from './modules/organizations/routes';

const baseApp = new Elysia()
  .use(securityHeaders)
  .use(corsAllowlist)
  .use(csrfOriginCheck);

export const app = (
  process.env.NODE_ENV === 'production'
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
  .get(
    '/api/v1/health',
    () => ({
      success: true as const,
      data: { status: 'ok' },
      meta: { requestId: crypto.randomUUID() },
    }),
    {
      detail: {
        tags: ['System'],
        summary: 'Health check',
      },
      response: t.Object({
        success: t.Literal(true),
        data: t.Object({ status: t.String() }),
        meta: t.Object({ requestId: t.String() }),
      }),
    }
  );

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 3000);
  app.listen(port);
  console.log(`Secure CMS API listening on http://localhost:${port}`);
}
