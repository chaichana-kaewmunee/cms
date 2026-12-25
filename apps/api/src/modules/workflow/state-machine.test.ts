import { describe, expect, test } from 'bun:test';
import { evaluateWorkflowTransition } from './state-machine';
import { SYSTEM_ROLE_PERMISSIONS, type AuthContext } from '../rbac/policy';

const orgId = '550e8400-e29b-41d4-a716-446655440000';

function makeCtx(userId: string, role: keyof typeof SYSTEM_ROLE_PERMISSIONS): AuthContext {
  return {
    userId,
    organizationId: orgId,
    permissions: new Set(SYSTEM_ROLE_PERMISSIONS[role]),
  };
}

describe('Workflow State Machine', () => {
  test('author can submit own draft for review', () => {
    const author = makeCtx('author-1', 'author');
    const res = evaluateWorkflowTransition({
      ctx: author,
      action: 'submit_review',
      currentStatus: 'draft',
      contentAuthorId: 'author-1',
    });
    expect(res).toEqual({ ok: true, nextStatus: 'in_review' });
  });

  test('author cannot approve own content (separation of duties)', () => {
    const editor = makeCtx('editor-1', 'editor');
    const res = evaluateWorkflowTransition({
      ctx: editor,
      action: 'approve',
      currentStatus: 'in_review',
      contentAuthorId: 'editor-1',
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe('FORBIDDEN');
  });

  test('rejects publishing directly from draft', () => {
    const admin = makeCtx('admin-1', 'admin');
    const res = evaluateWorkflowTransition({
      ctx: admin,
      action: 'publish',
      currentStatus: 'draft',
      contentAuthorId: 'author-1',
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe('CONFLICT');
  });

  test('admin can publish approved content', () => {
    const admin = makeCtx('admin-1', 'admin');
    const res = evaluateWorkflowTransition({
      ctx: admin,
      action: 'publish',
      currentStatus: 'approved',
      contentAuthorId: 'author-1',
    });
    expect(res).toEqual({ ok: true, nextStatus: 'published' });
  });
});
