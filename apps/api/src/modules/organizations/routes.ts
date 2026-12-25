import { Elysia } from 'elysia';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { db } from '../../db';
import { organizationMembers, organizations, sessions, users } from '../../db/schema';
import { hashToken } from '../../security/crypto';

export const organizationRoutes = new Elysia({ prefix: '/api/v1/organizations' }).get(
  '/',
  async ({ cookie, set }) => {
    const requestId = crypto.randomUUID();
    const rawToken = cookie['cms_session']?.value;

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
      .select({ userId: users.id })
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

    if (!session) {
      set.status = 401;
      return {
        success: false as const,
        error: { code: 'UNAUTHORIZED', message: 'Invalid session' },
        meta: { requestId },
      };
    }

    const orgs = await db
      .select({ id: organizations.id, name: organizations.name, slug: organizations.slug })
      .from(organizationMembers)
      .innerJoin(organizations, eq(organizationMembers.organizationId, organizations.id))
      .where(
        and(
          eq(organizationMembers.userId, session.userId),
          eq(organizationMembers.status, 'active')
        )
      );

    return { success: true as const, data: orgs, meta: { requestId } };
  },
  { detail: { tags: ['System'], summary: 'List organizations for current user' } }
);
