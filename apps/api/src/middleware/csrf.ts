import { Elysia } from 'elysia';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export const csrfOriginCheck = new Elysia({ name: 'csrf-origin-check' }).onBeforeHandle(
  { as: 'global' },
  ({ request, set }) => {
    if (!MUTATING_METHODS.has(request.method)) {
      return;
    }

    const origin = request.headers.get('origin');
    const referer = request.headers.get('referer');
    const hasSessionCookie = (request.headers.get('cookie') ?? '').includes('cms_session=');
    const allowedOrigin = process.env.APP_ORIGIN ?? 'http://localhost:5173';

    if (origin && origin !== allowedOrigin) {
      set.status = 403;
      return {
        success: false as const,
        error: { code: 'FORBIDDEN', message: 'CSRF origin mismatch' },
        meta: { requestId: crypto.randomUUID() },
      };
    }

    if (!origin && hasSessionCookie) {
      let refererValid = false;
      if (referer) {
        try {
          refererValid = new URL(referer).origin === allowedOrigin;
        } catch {
          refererValid = false;
        }
      }
      if (!refererValid) {
        set.status = 403;
        return {
          success: false as const,
          error: { code: 'FORBIDDEN', message: 'CSRF origin or referer required' },
          meta: { requestId: crypto.randomUUID() },
        };
      }
    }
  }
);
