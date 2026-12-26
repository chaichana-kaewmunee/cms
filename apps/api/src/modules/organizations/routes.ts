import { Elysia } from 'elysia';
import { sql } from 'drizzle-orm';
import { db } from '../../db';
import { resolveAuthenticatedUser } from '../../middleware/auth';

export const organizationRoutes = new Elysia({ prefix: '/api/v1/organizations' }).get(
  '/',
  async ({ cookie, set }) => {
    const requestId = crypto.randomUUID();
    const session = await resolveAuthenticatedUser(cookie);

    if (!session) {
      set.status = 401;
      return {
        success: false as const,
        error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
        meta: { requestId },
      };
    }

    const orgs = await db.execute(
      sql`SELECT id, name, slug FROM list_user_organizations(${session.userId}::uuid)`
    );

    return { success: true as const, data: orgs, meta: { requestId } };
  },
  { detail: { tags: ['System'], summary: 'List organizations for current user' } }
);
