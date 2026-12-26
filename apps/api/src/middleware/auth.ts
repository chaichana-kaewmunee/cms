import { and, eq, gt, isNull } from 'drizzle-orm';
import { db } from '../db';
import {
  memberRoles,
  organizationMembers,
  organizations,
  permissions,
  rolePermissions,
  sessions,
  users,
} from '../db/schema';
import { assertValidTenantId, withTenantContext } from '../db/tenant-context';
import { hashSessionToken } from '../security/crypto';
import type { AuthContext, PermissionCode } from '../modules/rbac/policy';

export const SESSION_COOKIE_NAME = 'cms_session';

export interface AuthenticatedSessionUser {
  userId: string;
  email: string;
}

/**
 * Validates the `cms_session` cookie using HMAC-SHA256 (`SESSION_SECRET`) and
 * strictly enforces `users.status === 'active'`, non-revoked, and non-expired state.
 */
export async function resolveAuthenticatedUser(
  cookie: Record<string, { value?: unknown } | undefined>
): Promise<AuthenticatedSessionUser | null> {
  const rawToken = cookie[SESSION_COOKIE_NAME]?.value;
  if (typeof rawToken !== 'string' || rawToken.length === 0) {
    return null;
  }

  const tokenHash = hashSessionToken(rawToken);
  const [session] = await db
    .select({
      userId: users.id,
      email: users.email,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(
      and(
        eq(sessions.tokenHash, tokenHash),
        eq(users.status, 'active'),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, new Date())
      )
    )
    .limit(1);

  return session ?? null;
}

/**
 * Immediately revokes all active sessions for a user (e.g. on credential/account status change or logout-all).
 */
export async function revokeAllUserSessions(userId: string): Promise<void> {
  await db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
}

/**
 * Resolves a verified AuthContext from the `cms_session` cookie and `x-organization-id` header.
 * Fails closed (returns null) if session is missing/expired/revoked, user is suspended,
 * tenant ID is invalid, or user is not an active member of the organization.
 */
export async function resolveAuthContext(
  cookie: Record<string, { value?: unknown } | undefined>,
  headers: Record<string, string | undefined>
): Promise<AuthContext | null> {
  const orgId = headers['x-organization-id'];
  if (!orgId) {
    return null;
  }

  try {
    assertValidTenantId(orgId);
  } catch {
    return null;
  }

  const session = await resolveAuthenticatedUser(cookie);
  if (!session) {
    return null;
  }

  const memberPermissions = await withTenantContext(db, orgId, async (tx) => {
    const [member] = await tx
      .select({
        id: organizationMembers.id,
        status: organizationMembers.status,
        orgStatus: organizations.status,
      })
      .from(organizationMembers)
      .innerJoin(organizations, eq(organizationMembers.organizationId, organizations.id))
      .where(
        and(
          eq(organizationMembers.organizationId, orgId),
          eq(organizationMembers.userId, session.userId)
        )
      )
      .limit(1);

    if (!member || member.status !== 'active' || member.orgStatus !== 'active') {
      return null;
    }

    const rows = await tx
      .select({ code: permissions.code })
      .from(memberRoles)
      .innerJoin(rolePermissions, eq(memberRoles.roleId, rolePermissions.roleId))
      .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
      .where(
        and(
          eq(memberRoles.organizationId, orgId),
          eq(rolePermissions.organizationId, orgId),
          eq(memberRoles.organizationMemberId, member.id)
        )
      );

    return new Set(rows.map((r) => r.code as PermissionCode));
  });

  if (!memberPermissions) {
    return null;
  }

  return {
    userId: session.userId,
    organizationId: orgId,
    permissions: memberPermissions,
  };
}
