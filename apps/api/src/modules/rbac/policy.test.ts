import { describe, expect, test } from 'bun:test';
import {
  canApproveContent,
  hasPermission,
  SYSTEM_ROLE_PERMISSIONS,
  type AuthContext,
} from './policy';

function makeCtx(
  userId: string,
  role: keyof typeof SYSTEM_ROLE_PERMISSIONS
): AuthContext {
  return {
    userId,
    organizationId: '550e8400-e29b-41d4-a716-446655440000',
    permissions: new Set(SYSTEM_ROLE_PERMISSIONS[role]),
  };
}

describe('RBAC Policy', () => {
  test('fails closed when context is missing', () => {
    expect(hasPermission(null, 'content:read')).toBe(false);
    expect(hasPermission(undefined, 'content:read')).toBe(false);
  });

  test('enforces ownership for author role', () => {
    const author = makeCtx('author-1', 'author');
    expect(hasPermission(author, 'content:update', 'author-1')).toBe(true);
    expect(hasPermission(author, 'content:update', 'author-2')).toBe(false);
    expect(hasPermission(author, 'content:publish')).toBe(false);
  });

  test('enforces separation of duties for content approval', () => {
    const editor = makeCtx('editor-1', 'editor');
    const author = makeCtx('author-1', 'author');

    expect(canApproveContent(editor, 'author-1')).toBe(true);
    expect(canApproveContent(editor, 'editor-1')).toBe(false);
    expect(canApproveContent(author, 'author-2')).toBe(false);
  });
});
