import { canApproveContent, hasPermission, type AuthContext } from '../rbac/policy';

export type WorkflowStatus =
  | 'draft'
  | 'in_review'
  | 'changes_requested'
  | 'approved'
  | 'published';

export type WorkflowAction =
  | 'submit_review'
  | 'withdraw_review'
  | 'approve'
  | 'request_changes'
  | 'publish'
  | 'unpublish';

const ALLOWED_TRANSITIONS: Record<
  WorkflowAction,
  { from: readonly WorkflowStatus[]; to: WorkflowStatus }
> = {
  submit_review: { from: ['draft', 'changes_requested'], to: 'in_review' },
  withdraw_review: { from: ['in_review'], to: 'draft' },
  approve: { from: ['in_review'], to: 'approved' },
  request_changes: { from: ['in_review'], to: 'changes_requested' },
  publish: { from: ['approved'], to: 'published' },
  unpublish: {
    from: ['published', 'draft', 'in_review', 'changes_requested', 'approved'],
    to: 'draft',
  },
};

export type TransitionResult =
  | { ok: true; nextStatus: WorkflowStatus }
  | { ok: false; code: 'FORBIDDEN' | 'CONFLICT'; message: string };

export function evaluateWorkflowTransition(params: {
  ctx: AuthContext;
  action: WorkflowAction;
  currentStatus: WorkflowStatus;
  contentAuthorId: string;
  hasPublishedRevision?: boolean;
}): TransitionResult {
  const { ctx, action, currentStatus, contentAuthorId, hasPublishedRevision = false } = params;
  const rule = ALLOWED_TRANSITIONS[action];

  if (action === 'unpublish' && currentStatus !== 'published' && !hasPublishedRevision) {
    return {
      ok: false,
      code: 'CONFLICT',
      message: 'Content is not currently published',
    };
  }

  if (!rule.from.includes(currentStatus)) {
    return {
      ok: false,
      code: 'CONFLICT',
      message: `Cannot perform ${action} from status ${currentStatus}`,
    };
  }

  if (action === 'submit_review' || action === 'withdraw_review') {
    if (!hasPermission(ctx, 'content:update', contentAuthorId)) {
      return {
        ok: false,
        code: 'FORBIDDEN',
        message: `Insufficient permissions to ${action.replace('_', ' ')}`,
      };
    }
  } else if (action === 'approve') {
    if (!canApproveContent(ctx, contentAuthorId)) {
      return {
        ok: false,
        code: 'FORBIDDEN',
        message: 'Forbidden: reviewer must have content:review and cannot approve own content',
      };
    }
  } else if (action === 'request_changes') {
    if (!hasPermission(ctx, 'content:review')) {
      return { ok: false, code: 'FORBIDDEN', message: 'Insufficient permissions to request changes' };
    }
  } else if (action === 'publish' || action === 'unpublish') {
    if (!hasPermission(ctx, 'content:publish')) {
      return {
        ok: false,
        code: 'FORBIDDEN',
        message: `Insufficient permissions to ${action}`,
      };
    }
  }

  return { ok: true, nextStatus: rule.to };
}
