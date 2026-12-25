import { Elysia } from 'elysia';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export const csrfOriginCheck = new Elysia({ name: 'csrf-origin-check' }).onBeforeHandle(
  { as: 'global' },
  ({ request, set }) => {
    if (!MUTATING_METHODS.has(request.method)) {
      return;
    }

    const origin = request.headers.get('origin');
    const allowedOrigin = process.env.APP_ORIGIN ?? 'http://localhost:5173';

    // If an Origin header is present (browser request), it must match APP_ORIGIN
    if (origin && origin !== allowedOrigin) {
      set.status = 403;
      return {
        success: false as const,
        error: { code: 'FORBIDDEN', message: 'CSRF origin mismatch' },
        meta: { requestId: crypto.randomUUID() },
      };
    }
  }
);
