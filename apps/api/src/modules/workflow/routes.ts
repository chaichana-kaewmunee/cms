import { Elysia } from 'elysia';
import { db } from '../../db';
import { WorkflowService } from './service';
import type { WorkflowAction } from './state-machine';
import { resolveAuthContext } from '../../middleware/auth';

const workflowService = new WorkflowService(db);

async function handleTransition(
  contentId: string,
  action: WorkflowAction,
  cookie: Record<string, { value?: unknown } | undefined>,
  headers: Record<string, string | undefined>,
  set: { status?: number | string }
) {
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

  const res = await workflowService.transition(ctx, contentId, action);
  if (!res.ok) {
    set.status = res.code === 'FORBIDDEN' ? 403 : res.code === 'NOT_FOUND' ? 404 : 409;
    return {
      success: false as const,
      error: { code: res.code, message: res.message },
      meta: { requestId },
    };
  }

  return { success: true as const, data: res.data, meta: { requestId } };
}

export const workflowRoutes = new Elysia({ prefix: '/api/v1/contents' })
  .post(
    '/:id/submit-review',
    ({ params, cookie, headers, set }) =>
      handleTransition(params.id, 'submit_review', cookie, headers, set),
    { detail: { tags: ['Workflow'], summary: 'Submit content for review' } }
  )
  .post(
    '/:id/approve',
    ({ params, cookie, headers, set }) =>
      handleTransition(params.id, 'approve', cookie, headers, set),
    { detail: { tags: ['Workflow'], summary: 'Approve content' } }
  )
  .post(
    '/:id/request-changes',
    ({ params, cookie, headers, set }) =>
      handleTransition(params.id, 'request_changes', cookie, headers, set),
    { detail: { tags: ['Workflow'], summary: 'Request changes on content' } }
  )
  .post(
    '/:id/publish',
    ({ params, cookie, headers, set }) =>
      handleTransition(params.id, 'publish', cookie, headers, set),
    { detail: { tags: ['Workflow'], summary: 'Publish approved content' } }
  );
