import { Elysia } from 'elysia';
import { isSecureTransportMode } from '../security/config';

export const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

function applySecurityHeaders(
  request: Request,
  set: { headers: Record<string, string | number | undefined> }
) {
  const pathname = new URL(request.url).pathname;
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    set.headers[key] = value;
  }
  if (pathname.startsWith('/openapi')) {
    set.headers['Content-Security-Policy'] =
      "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; img-src 'self' data: https:; font-src 'self' data: https:";
  }
  if (isSecureTransportMode()) {
    set.headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }
}

export const securityHeaders = new Elysia({ name: 'security-headers' })
  .onAfterHandle({ as: 'global' }, ({ request, set }) => {
    applySecurityHeaders(request, set);
  })
  .onError({ as: 'global' }, ({ request, set }) => {
    applySecurityHeaders(request, set);
  });
