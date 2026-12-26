import { Elysia, t } from 'elysia';
import { and, asc, eq, sql } from 'drizzle-orm';
import { db } from '../../db';
import {
  auditLogs,
  contentTypes,
  locales,
  memberRoles,
  organizationMembers,
  roles,
  users,
} from '../../db/schema';
import { withTenantContext } from '../../db/tenant-context';
import { resolveAuthContext, resolveAuthenticatedUser } from '../../middleware/auth';
import { hasPermission } from '../rbac/policy';
import { isValidLocaleCode } from '../seo/validator';

export const organizationRoutes = new Elysia({ prefix: '/api/v1/organizations' })
  .get(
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
  )
  .get(
    '/locales',
    async ({ cookie, headers, set }) => {
      const requestId = crypto.randomUUID();
      const ctx = await resolveAuthContext(cookie, headers);
      if (!ctx) {
        set.status = 401;
        return {
          success: false as const,
          error: { code: 'UNAUTHORIZED', message: 'Authentication and tenant context required' },
          meta: { requestId },
        };
      }
      if (!hasPermission(ctx, 'content:read')) {
        set.status = 403;
        return {
          success: false as const,
          error: { code: 'FORBIDDEN', message: 'Insufficient permissions' },
          meta: { requestId },
        };
      }
      const rows = await withTenantContext(db, ctx.organizationId, (tx) =>
        tx
          .select({
            id: locales.id,
            localeCode: locales.localeCode,
            isDefault: locales.isDefault,
          })
          .from(locales)
          .where(eq(locales.organizationId, ctx.organizationId))
          .orderBy(asc(locales.localeCode))
      );
      return { success: true as const, data: rows, meta: { requestId } };
    },
    { detail: { tags: ['System'], summary: 'List configured locales for organization' } }
  )
  .post(
    '/locales',
    async ({ body, cookie, headers, set }) => {
      const requestId = crypto.randomUUID();
      const ctx = await resolveAuthContext(cookie, headers);
      if (!ctx) {
        set.status = 401;
        return {
          success: false as const,
          error: { code: 'UNAUTHORIZED', message: 'Authentication and tenant context required' },
          meta: { requestId },
        };
      }
      if (!hasPermission(ctx, 'org:manage')) {
        set.status = 403;
        return {
          success: false as const,
          error: { code: 'FORBIDDEN', message: 'Insufficient permissions' },
          meta: { requestId },
        };
      }
      const code = body.localeCode.trim();
      if (!isValidLocaleCode(code)) {
        set.status = 422;
        return {
          success: false as const,
          error: { code: 'VALIDATION_ERROR', message: 'Invalid BCP-47 locale code' },
          meta: { requestId },
        };
      }
      const inserted = await withTenantContext(db, ctx.organizationId, async (tx) => {
        const [row] = await tx
          .insert(locales)
          .values({
            organizationId: ctx.organizationId,
            localeCode: code,
            isDefault: false,
          })
          .onConflictDoNothing()
          .returning({
            id: locales.id,
            localeCode: locales.localeCode,
            isDefault: locales.isDefault,
          });
        if (row) {
          await tx.insert(auditLogs).values({
            organizationId: ctx.organizationId,
            actorId: ctx.userId,
            action: 'locale.create',
            resourceType: 'locale',
            resourceId: row.id,
            metadataJson: { localeCode: code },
          });
        }
        return row ?? null;
      });
      if (!inserted) {
        set.status = 409;
        return {
          success: false as const,
          error: { code: 'CONFLICT', message: 'Locale already exists for this organization' },
          meta: { requestId },
        };
      }
      set.status = 201;
      return { success: true as const, data: inserted, meta: { requestId } };
    },
    {
      detail: { tags: ['System'], summary: 'Add a BCP-47 locale to organization' },
      body: t.Object({ localeCode: t.String({ minLength: 2, maxLength: 10 }) }),
    }
  )
  .get(
    '/members',
    async ({ cookie, headers, set }) => {
      const requestId = crypto.randomUUID();
      const ctx = await resolveAuthContext(cookie, headers);
      if (!ctx) {
        set.status = 401;
        return {
          success: false as const,
          error: { code: 'UNAUTHORIZED', message: 'Authentication and tenant context required' },
          meta: { requestId },
        };
      }
      if (!hasPermission(ctx, 'user:manage') && !hasPermission(ctx, 'role:manage')) {
        set.status = 403;
        return {
          success: false as const,
          error: { code: 'FORBIDDEN', message: 'Insufficient permissions' },
          meta: { requestId },
        };
      }

      const data = await withTenantContext(db, ctx.organizationId, async (tx) => {
        const members = await tx
          .select({
            id: organizationMembers.id,
            userId: organizationMembers.userId,
            email: users.email,
            status: organizationMembers.status,
            createdAt: organizationMembers.createdAt,
          })
          .from(organizationMembers)
          .innerJoin(users, eq(organizationMembers.userId, users.id))
          .where(eq(organizationMembers.organizationId, ctx.organizationId))
          .orderBy(asc(users.email));

        const assignments = await tx
          .select({
            memberId: memberRoles.organizationMemberId,
            roleId: roles.id,
            roleName: roles.name,
          })
          .from(memberRoles)
          .innerJoin(roles, eq(memberRoles.roleId, roles.id))
          .where(eq(memberRoles.organizationId, ctx.organizationId));

        const roleMap = new Map<string, Array<{ id: string; name: string }>>();
        for (const a of assignments) {
          const list = roleMap.get(a.memberId) ?? [];
          list.push({ id: a.roleId, name: a.roleName });
          roleMap.set(a.memberId, list);
        }

        const availableRoles = await tx
          .select({ id: roles.id, name: roles.name, isSystem: roles.isSystem })
          .from(roles)
          .where(eq(roles.organizationId, ctx.organizationId))
          .orderBy(asc(roles.name));

        return {
          members: members.map((m) => ({ ...m, roles: roleMap.get(m.id) ?? [] })),
          roles: availableRoles,
        };
      });

      return { success: true as const, data, meta: { requestId } };
    },
    { detail: { tags: ['Security'], summary: 'List organization members and roles' } }
  )
  .put(
    '/members/:memberId/role',
    async ({ params, body, cookie, headers, set }) => {
      const requestId = crypto.randomUUID();
      const ctx = await resolveAuthContext(cookie, headers);
      if (!ctx) {
        set.status = 401;
        return {
          success: false as const,
          error: { code: 'UNAUTHORIZED', message: 'Authentication and tenant context required' },
          meta: { requestId },
        };
      }
      if (!hasPermission(ctx, 'role:manage')) {
        set.status = 403;
        return {
          success: false as const,
          error: { code: 'FORBIDDEN', message: 'Insufficient permissions' },
          meta: { requestId },
        };
      }

      const result = await withTenantContext(db, ctx.organizationId, async (tx) => {
        const [member] = await tx
          .select({ id: organizationMembers.id, userId: organizationMembers.userId })
          .from(organizationMembers)
          .where(
            and(
              eq(organizationMembers.id, params.memberId),
              eq(organizationMembers.organizationId, ctx.organizationId)
            )
          )
          .limit(1);
        if (!member) {
          return { ok: false as const, status: 404 as const, code: 'NOT_FOUND', message: 'Member not found' };
        }
        const [role] = await tx
          .select({ id: roles.id, name: roles.name })
          .from(roles)
          .where(and(eq(roles.id, body.roleId), eq(roles.organizationId, ctx.organizationId)))
          .limit(1);
        if (!role) {
          return { ok: false as const, status: 404 as const, code: 'NOT_FOUND', message: 'Role not found' };
        }

        await tx
          .delete(memberRoles)
          .where(
            and(
              eq(memberRoles.organizationId, ctx.organizationId),
              eq(memberRoles.organizationMemberId, member.id)
            )
          );
        await tx.insert(memberRoles).values({
          organizationId: ctx.organizationId,
          organizationMemberId: member.id,
          roleId: role.id,
        });
        await tx.insert(auditLogs).values({
          organizationId: ctx.organizationId,
          actorId: ctx.userId,
          action: 'member.role.update',
          resourceType: 'organization_member',
          resourceId: member.id,
          metadataJson: { roleId: role.id, roleName: role.name },
        });
        return { ok: true as const, data: { memberId: member.id, roleId: role.id, roleName: role.name } };
      });

      if (!result.ok) {
        set.status = result.status;
        return {
          success: false as const,
          error: { code: result.code, message: result.message },
          meta: { requestId },
        };
      }
      return { success: true as const, data: result.data, meta: { requestId } };
    },
    {
      detail: { tags: ['Security'], summary: 'Assign role to organization member' },
      params: t.Object({ memberId: t.String({ format: 'uuid' }) }),
      body: t.Object({ roleId: t.String({ format: 'uuid' }) }),
    }
  )
  .post(
    '/content-types',
    async ({ body, cookie, headers, set }) => {
      const requestId = crypto.randomUUID();
      const ctx = await resolveAuthContext(cookie, headers);
      if (!ctx) {
        set.status = 401;
        return {
          success: false as const,
          error: { code: 'UNAUTHORIZED', message: 'Authentication and tenant context required' },
          meta: { requestId },
        };
      }
      if (!hasPermission(ctx, 'org:manage')) {
        set.status = 403;
        return {
          success: false as const,
          error: { code: 'FORBIDDEN', message: 'Insufficient permissions' },
          meta: { requestId },
        };
      }
      const name = body.name.trim();
      const created = await withTenantContext(db, ctx.organizationId, async (tx) => {
        const [row] = await tx
          .insert(contentTypes)
          .values({
            organizationId: ctx.organizationId,
            name,
            schemaJson: { allowedBlocks: ['heading', 'paragraph', 'image'] },
          })
          .onConflictDoNothing()
          .returning({ id: contentTypes.id, name: contentTypes.name });
        if (row) {
          await tx.insert(auditLogs).values({
            organizationId: ctx.organizationId,
            actorId: ctx.userId,
            action: 'content_type.create',
            resourceType: 'content_type',
            resourceId: row.id,
            metadataJson: { name },
          });
        }
        return row ?? null;
      });
      if (!created) {
        set.status = 409;
        return {
          success: false as const,
          error: { code: 'CONFLICT', message: 'Content type with this name already exists' },
          meta: { requestId },
        };
      }
      set.status = 201;
      return { success: true as const, data: created, meta: { requestId } };
    },
    {
      detail: { tags: ['Content'], summary: 'Create content type for organization' },
      body: t.Object({ name: t.String({ minLength: 1, maxLength: 80 }) }),
    }
  );
