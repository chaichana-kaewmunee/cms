import { Elysia } from 'elysia';

export const corsAllowlist = new Elysia({ name: 'cors-allowlist' }).onAfterHandle(
  { as: 'global' },
  ({ request, set }) => {
    const origin = request.headers.get('origin');
    const allowedOrigin = process.env.APP_ORIGIN ?? 'http://localhost:5173';

    if (origin && origin === allowedOrigin) {
      set.headers['Access-Control-Allow-Origin'] = allowedOrigin;
      set.headers['Access-Control-Allow-Credentials'] = 'true';
      set.headers['Access-Control-Allow-Methods'] = 'GET, POST, PATCH, DELETE, OPTIONS';
      set.headers['Access-Control-Allow-Headers'] = 'Content-Type, X-Organization-ID, X-Request-ID';
      set.headers['Vary'] = 'Origin';
    }
  }
);
