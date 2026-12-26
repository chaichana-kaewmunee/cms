import { Elysia, t } from 'elysia';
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

const idParamSchema = t.Object({ id: t.String({ format: 'uuid' }) });

export const workflowRoutes = new Elysia({ prefix: '/api/v1/contents' })
  .post(
    '/:id/submit-review',
    ({ params, cookie, headers, set }) =>
      handleTransition(params.id, 'submit_review', cookie, headers, set),
    { detail: { tags: ['Workflow'], summary: 'Submit content for review' }, params: idParamSchema }
  )
  .post(
    '/:id/withdraw-review',
    ({ params, cookie, headers, set }) =>
      handleTransition(params.id, 'withdraw_review', cookie, headers, set),
    {
      detail: { tags: ['Workflow'], summary: 'Withdraw submitted content back to draft' },
      params: idParamSchema,
    }
  )
  .post(
    '/:id/approve',
    ({ params, cookie, headers, set }) =>
      handleTransition(params.id, 'approve', cookie, headers, set),
    { detail: { tags: ['Workflow'], summary: 'Approve content' }, params: idParamSchema }
  )
  .post(
    '/:id/request-changes',
    ({ params, cookie, headers, set }) =>
      handleTransition(params.id, 'request_changes', cookie, headers, set),
    {
      detail: { tags: ['Workflow'], summary: 'Request changes on content' },
      params: idParamSchema,
    }
  )
  .post(
    '/:id/publish',
    ({ params, cookie, headers, set }) =>
      handleTransition(params.id, 'publish', cookie, headers, set),
    { detail: { tags: ['Workflow'], summary: 'Publish approved content' }, params: idParamSchema }
  )
  .post(
    '/:id/unpublish',
    ({ params, cookie, headers, set }) =>
      handleTransition(params.id, 'unpublish', cookie, headers, set),
    {
      detail: { tags: ['Workflow'], summary: 'Unpublish live content back to draft' },
      params: idParamSchema,
    }
  );
