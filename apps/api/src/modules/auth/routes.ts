import { Elysia, t } from 'elysia';
import { eq, and, isNull, gt } from 'drizzle-orm';
import { db } from '../../db';
import { users, sessions } from '../../db/schema';
import { generateSessionToken, hashToken, verifyPassword } from '../../security/crypto';
import {
  InMemoryRateLimiter,
  RATE_LIMIT_RULES,
  RedisRateLimiter,
} from '../../middleware/rate-limit';
import { resolveAuthContext } from '../../middleware/auth';

const inMemoryLimiter = new InMemoryRateLimiter();
const redisClient = process.env.REDIS_URL ? new Bun.RedisClient(process.env.REDIS_URL) : null;
const redisLimiter = redisClient
  ? new RedisRateLimiter({
      eval: (script, numkeys, ...args) =>
        redisClient.send('EVAL', [script, String(numkeys), ...args.map(String)]),
    })
  : null;

const SESSION_COOKIE_NAME = 'cms_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export const authRoutes = new Elysia({ prefix: '/api/v1/auth' })
  .post(
    '/login',
    async ({ body, cookie, headers, set }) => {
      const requestId = crypto.randomUUID();
      const normalizedEmail = body.email.trim().toLowerCase();
      const clientIp =
        process.env.TRUSTED_PROXY === 'true'
          ? (headers['x-forwarded-for']?.split(',')[0]?.trim() ?? 'local')
          : 'local';
      const rateKey = `login:${clientIp}:${normalizedEmail}`;
      const limitResult = redisLimiter
        ? await redisLimiter.consume(rateKey, RATE_LIMIT_RULES.login)
        : inMemoryLimiter.consume(rateKey, RATE_LIMIT_RULES.login);

      if (!limitResult.allowed) {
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

      const rawToken = generateSessionToken();
      const tokenHash = hashToken(rawToken);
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
        secure: process.env.NODE_ENV === 'production',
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
        email: t.String({ format: 'email' }),
        password: t.String({ minLength: 8 }),
      }),
    }
  )
  .post(
    '/logout',
    async ({ cookie }) => {
      const requestId = crypto.randomUUID();
      const rawToken = cookie[SESSION_COOKIE_NAME]?.value;

      if (typeof rawToken === 'string' && rawToken.length > 0) {
        const tokenHash = hashToken(rawToken);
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
  .get(
    '/me',
    async ({ cookie, headers, set }) => {
      const requestId = crypto.randomUUID();
      const rawToken = cookie[SESSION_COOKIE_NAME]?.value;

      if (typeof rawToken !== 'string' || rawToken.length === 0) {
        set.status = 401;
        return {
          success: false as const,
          error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
          meta: { requestId },
        };
      }

      const tokenHash = hashToken(rawToken);
      const [session] = await db
        .select({
          userId: users.id,
          email: users.email,
          status: users.status,
        })
        .from(sessions)
        .innerJoin(users, eq(sessions.userId, users.id))
        .where(
          and(
            eq(sessions.tokenHash, tokenHash),
            isNull(sessions.revokedAt),
            gt(sessions.expiresAt, new Date())
          )
        )
        .limit(1);

      if (!session || session.status !== 'active') {
        set.status = 401;
        return {
          success: false as const,
          error: { code: 'UNAUTHORIZED', message: 'Invalid or expired session' },
          meta: { requestId },
        };
      }

      const ctx = await resolveAuthContext(cookie, headers);

      return {
        success: true as const,
        data: {
          userId: session.userId,
          email: session.email,
          permissions: ctx ? [...ctx.permissions] : [],
        },
        meta: { requestId },
      };
    },
    {
      detail: { tags: ['Authentication'], summary: 'Get current authenticated user' },
    }
  );
