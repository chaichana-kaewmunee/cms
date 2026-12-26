import { Elysia, t } from 'elysia';
import { eq, and, isNull } from 'drizzle-orm';
import { db } from '../../db';
import { users, sessions } from '../../db/schema';
import { generateSessionToken, hashPassword, hashSessionToken, verifyPassword } from '../../security/crypto';
import { getSharedRedisClient } from '../../redis/client';
import { isSecureTransportMode } from '../../security/config';
import {
  InMemoryRateLimiter,
  RATE_LIMIT_RULES,
  RedisRateLimiter,
  consumeRateLimit,
  resolveClientIp,
} from '../../middleware/rate-limit';
import {
  SESSION_COOKIE_NAME,
  resolveAuthContext,
  resolveAuthenticatedUser,
  revokeAllUserSessions,
} from '../../middleware/auth';

const inMemoryLimiter = new InMemoryRateLimiter();
const redisClient = getSharedRedisClient();
const redisLimiter = redisClient
  ? new RedisRateLimiter({
      eval: (script, numkeys, ...args) =>
        redisClient.send('EVAL', [script, String(numkeys), ...args.map(String)]),
    })
  : null;

const dummyHashPromise = hashPassword('dummy-timing-equalization-password-never-valid');

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export const authRoutes = new Elysia({ prefix: '/api/v1/auth' })
  .post(
    '/login',
    async ({ request, body, cookie, headers, set, server }) => {
      const requestId = crypto.randomUUID();
      const normalizedEmail = body.email.trim().toLowerCase();
      const clientIp = resolveClientIp(request, headers, server);
      const rateChecks = await Promise.all([
        consumeRateLimit(`logini:${clientIp}`, RATE_LIMIT_RULES.loginIp, redisLimiter, inMemoryLimiter),
        consumeRateLimit(`loginacct:${normalizedEmail}`, RATE_LIMIT_RULES.loginAccount, redisLimiter, inMemoryLimiter),
        consumeRateLimit(`login:${clientIp}:${normalizedEmail}`, RATE_LIMIT_RULES.login, redisLimiter, inMemoryLimiter),
      ]);

      if (rateChecks.some((result) => !result.allowed)) {
        set.status = 429;
        return {
          success: false as const,
          error: { code: 'RATE_LIMITED', message: 'Too many login attempts' },
          meta: { requestId },
        };
      }

      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.email, normalizedEmail))
        .limit(1);

      if (!user || user.status !== 'active') {
        await verifyPassword(body.password, await dummyHashPromise);
        set.status = 401;
        return {
          success: false as const,
          error: { code: 'UNAUTHORIZED', message: 'Invalid credentials' },
          meta: { requestId },
        };
      }

      const valid = await verifyPassword(body.password, user.passwordHash);
      if (!valid) {
        set.status = 401;
        return {
          success: false as const,
          error: { code: 'UNAUTHORIZED', message: 'Invalid credentials' },
          meta: { requestId },
        };
      }

      // Session rotation: revoke any pre-existing session cookie before issuing a new token
      const previousRawToken = cookie[SESSION_COOKIE_NAME]?.value;
      if (typeof previousRawToken === 'string' && previousRawToken.length > 0) {
        const previousHash = hashSessionToken(previousRawToken);
        await db
          .update(sessions)
          .set({ revokedAt: new Date() })
          .where(and(eq(sessions.tokenHash, previousHash), isNull(sessions.revokedAt)));
      }

      const rawToken = generateSessionToken();
      const tokenHash = hashSessionToken(rawToken);
      const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

      await db.insert(sessions).values({
        userId: user.id,
        tokenHash,
        expiresAt,
      });

      cookie[SESSION_COOKIE_NAME]?.set({
        value: rawToken,
        httpOnly: true,
        sameSite: 'lax',
        secure: isSecureTransportMode(),
        path: '/',
        expires: expiresAt,
      });

      return {
        success: true as const,
        data: { userId: user.id, email: user.email },
        meta: { requestId },
      };
    },
    {
      detail: { tags: ['Authentication'], summary: 'Login with email and password' },
      body: t.Object({
        email: t.String({ format: 'email', maxLength: 254 }),
        password: t.String({ minLength: 8, maxLength: 128 }),
      }),
    }
  )
  .post(
    '/logout',
    async ({ cookie }) => {
      const requestId = crypto.randomUUID();
      const rawToken = cookie[SESSION_COOKIE_NAME]?.value;

      if (typeof rawToken === 'string' && rawToken.length > 0) {
        const tokenHash = hashSessionToken(rawToken);
        await db
          .update(sessions)
          .set({ revokedAt: new Date() })
          .where(eq(sessions.tokenHash, tokenHash));
      }

      cookie[SESSION_COOKIE_NAME]?.remove();

      return {
        success: true as const,
        data: { loggedOut: true },
        meta: { requestId },
      };
    },
    {
      detail: { tags: ['Authentication'], summary: 'Logout and revoke session' },
    }
  )
  .post(
    '/logout-all',
    async ({ cookie, set }) => {
      const requestId = crypto.randomUUID();
      const user = await resolveAuthenticatedUser(cookie);
      if (!user) {
        set.status = 401;
        return {
          success: false as const,
          error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
          meta: { requestId },
        };
      }

      await revokeAllUserSessions(user.userId);
      cookie[SESSION_COOKIE_NAME]?.remove();

      return {
        success: true as const,
        data: { loggedOutAll: true },
        meta: { requestId },
      };
    },
    {
      detail: { tags: ['Authentication'], summary: 'Revoke all active sessions for current user' },
    }
  )
  .get(
    '/me',
    async ({ cookie, headers, set }) => {
      const requestId = crypto.randomUUID();
      const sessionUser = await resolveAuthenticatedUser(cookie);

      if (!sessionUser) {
        set.status = 401;
        return {
          success: false as const,
          error: { code: 'UNAUTHORIZED', message: 'Invalid or expired session' },
          meta: { requestId },
        };
      }

      const ctx = headers['x-organization-id'] ? await resolveAuthContext(cookie, headers) : null;

      return {
        success: true as const,
        data: {
          userId: sessionUser.userId,
          email: sessionUser.email,
          permissions: ctx ? [...ctx.permissions] : [],
        },
        meta: { requestId },
      };
    },
    {
      detail: { tags: ['Authentication'], summary: 'Get current authenticated user' },
    }
  );
