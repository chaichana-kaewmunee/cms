import { Elysia } from 'elysia';

function getCorsHeaders(origin: string | null): Record<string, string> {
  const allowedOrigin = process.env.APP_ORIGIN ?? 'http://localhost:5173';
  if (origin && origin === allowedOrigin) {
    return {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers':
        'Content-Type, Authorization, If-Match, X-Organization-ID, X-Request-ID',
      Vary: 'Origin',
    };
  }
  return { Vary: 'Origin' };
}

export const corsAllowlist = new Elysia({ name: 'cors-allowlist' })
  .onRequest(({ request }) => {
    if (request.method === 'OPTIONS') {
      const headers = getCorsHeaders(request.headers.get('origin'));
      return new Response(null, { status: 204, headers });
    }
  })
  .onAfterHandle({ as: 'global' }, ({ request, set }) => {
    const headers = getCorsHeaders(request.headers.get('origin'));
    for (const [key, value] of Object.entries(headers)) {
      set.headers[key] = value;
    }
  })
  .onError({ as: 'global' }, ({ request, set }) => {
    const headers = getCorsHeaders(request.headers.get('origin'));
    for (const [key, value] of Object.entries(headers)) {
      set.headers[key] = value;
    }
  });
