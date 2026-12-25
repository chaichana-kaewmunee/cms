import { and, eq, gt, isNull } from 'drizzle-orm';
import { db } from '../db';
import {
  memberRoles,
  organizationMembers,
  permissions,
  rolePermissions,
  sessions,
  users,
} from '../db/schema';
import { assertValidTenantId, withTenantContext } from '../db/tenant-context';
import { hashToken } from '../security/crypto';
import type { AuthContext, PermissionCode } from '../modules/rbac/policy';

const SESSION_COOKIE_NAME = 'cms_session';

/**
 * Resolves a verified AuthContext from the `cms_session` cookie and `x-organization-id` header.
 * Fails closed (returns null) if session is missing/expired/revoked, tenant ID is invalid,
 * or user is not an active member of the organization.
 */
export async function resolveAuthContext(
  cookie: Record<string, { value?: unknown } | undefined>,
  headers: Record<string, string | undefined>
): Promise<AuthContext | null> {
  const rawToken = cookie[SESSION_COOKIE_NAME]?.value;
  const orgId = headers['x-organization-id'];

  if (typeof rawToken !== 'string' || rawToken.length === 0 || !orgId) {
    return null;
  }

  try {
    assertValidTenantId(orgId);
  } catch {
    return null;
  }

  const tokenHash = hashToken(rawToken);
  const [session] = await db
    .select({
      userId: users.id,
      userStatus: users.status,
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

  if (!session || session.userStatus !== 'active') {
    return null;
  }

  const memberPermissions = await withTenantContext(db, orgId, async (tx) => {
    const [member] = await tx
      .select({ id: organizationMembers.id, status: organizationMembers.status })
      .from(organizationMembers)
      .where(
        and(
          eq(organizationMembers.organizationId, orgId),
          eq(organizationMembers.userId, session.userId)
        )
      )
      .limit(1);

    if (!member || member.status !== 'active') {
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
