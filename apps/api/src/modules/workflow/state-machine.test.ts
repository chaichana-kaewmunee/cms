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

  test('editor cannot approve own content (separation of duties)', () => {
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

  test('author cannot approve any content (RBAC)', () => {
    const author = makeCtx('author-1', 'author');
    const res = evaluateWorkflowTransition({
      ctx: author,
      action: 'approve',
      currentStatus: 'in_review',
      contentAuthorId: 'author-2',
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

  test('BUG-05: publisher can unpublish live content; author cannot', () => {
    const admin = makeCtx('admin-1', 'admin');
    expect(
      evaluateWorkflowTransition({
        ctx: admin,
        action: 'unpublish',
        currentStatus: 'published',
        contentAuthorId: 'author-1',
      })
    ).toEqual({ ok: true, nextStatus: 'draft' });

    const author = makeCtx('author-1', 'author');
    const denied = evaluateWorkflowTransition({
      ctx: author,
      action: 'unpublish',
      currentStatus: 'published',
      contentAuthorId: 'author-1',
    });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.code).toBe('FORBIDDEN');
  });

  test('BUG-05: unpublish of never-published draft is rejected; draft with live revision is allowed', () => {
    const admin = makeCtx('admin-1', 'admin');
    const neverPublished = evaluateWorkflowTransition({
      ctx: admin,
      action: 'unpublish',
      currentStatus: 'draft',
      contentAuthorId: 'author-1',
    });
    expect(neverPublished.ok).toBe(false);

    expect(
      evaluateWorkflowTransition({
        ctx: admin,
        action: 'unpublish',
        currentStatus: 'draft',
        contentAuthorId: 'author-1',
        hasPublishedRevision: true,
      })
    ).toEqual({ ok: true, nextStatus: 'draft' });
  });

  test('BUG-05: author can withdraw own submission; other author cannot', () => {
    const author = makeCtx('author-1', 'author');
    expect(
      evaluateWorkflowTransition({
        ctx: author,
        action: 'withdraw_review',
        currentStatus: 'in_review',
        contentAuthorId: 'author-1',
      })
    ).toEqual({ ok: true, nextStatus: 'draft' });

    const other = makeCtx('author-2', 'author');
    const denied = evaluateWorkflowTransition({
      ctx: other,
      action: 'withdraw_review',
      currentStatus: 'in_review',
      contentAuthorId: 'author-1',
    });
    expect(denied.ok).toBe(false);
  });
});
