export type SystemRole = 'owner' | 'admin' | 'editor' | 'author' | 'viewer';

export type PermissionCode =
  | 'org:manage'
  | 'user:manage'
  | 'role:manage'
  | 'content:read'
  | 'content:create'
  | 'content:update'
  | 'content:update_own'
  | 'content:delete'
  | 'content:delete_own'
  | 'content:review'
  | 'content:publish'
  | 'revision:restore'
  | 'revision:restore_own'
  | 'audit:read'
  | 'apikey:manage'
  | 'seo:manage'
  | 'seo:manage_own';

export const SYSTEM_ROLE_PERMISSIONS: Record<SystemRole, readonly PermissionCode[]> = {
  owner: [
    'org:manage',
    'user:manage',
    'role:manage',
    'content:read',
    'content:create',
    'content:update',
    'content:delete',
    'content:review',
    'content:publish',
    'revision:restore',
    'audit:read',
    'apikey:manage',
    'seo:manage',
  ],
  admin: [
    'user:manage',
    'content:read',
    'content:create',
    'content:update',
    'content:delete',
    'content:review',
    'content:publish',
    'revision:restore',
    'audit:read',
    'seo:manage',
  ],
  editor: [
    'content:read',
    'content:create',
    'content:update',
    'content:review',
    'seo:manage',
  ],
  author: [
    'content:read',
    'content:create',
    'content:update_own',
    'seo:manage_own',
  ],
  viewer: ['content:read'],
};

export interface AuthContext {
  userId: string;
  organizationId: string;
  permissions: ReadonlySet<PermissionCode>;
}

export function hasPermission(
  ctx: AuthContext | null | undefined,
  required: PermissionCode,
  resourceOwnerId?: string
): boolean {
  if (!ctx || !ctx.userId || !ctx.organizationId) {
    return false;
  }

  if (ctx.permissions.has(required)) {
    return true;
  }

  // Ownership fallback for *_own permissions
  if (required === 'content:update' && ctx.permissions.has('content:update_own')) {
    return resourceOwnerId === ctx.userId;
  }
  if (required === 'content:delete' && ctx.permissions.has('content:delete_own')) {
    return resourceOwnerId === ctx.userId;
  }
  if (required === 'revision:restore' && ctx.permissions.has('revision:restore_own')) {
    return resourceOwnerId === ctx.userId;
  }
  if (required === 'seo:manage' && ctx.permissions.has('seo:manage_own')) {
    return resourceOwnerId === ctx.userId;
  }

  return false;
}

/**
 * Separation of duties: an author cannot approve their own content.
 */
export function canApproveContent(
  ctx: AuthContext | null | undefined,
  contentAuthorId: string
): boolean {
  if (!hasPermission(ctx, 'content:review')) {
    return false;
  }
  return ctx!.userId !== contentAuthorId;
}
