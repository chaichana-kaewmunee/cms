import { useMemo, useState } from 'react';
import { StatusBadge } from '../components/StatusBadge';
import type { NoticeMessage } from '../components/AlertBanner';
import { cmsApi, type ContentSummary } from '../services/api';

interface WorkflowPageProps {
  orgId: string;
  currentUserId?: string;
  contents: ContentSummary[];
  page: number;
  hasMore: boolean;
  loading: boolean;
  canSubmitAny: boolean;
  canSubmitOwn: boolean;
  canReview: boolean;
  canPublish: boolean;
  onPageChange: (nextPage: number) => void;
  onRefresh: () => Promise<void>;
  onNotify: (notice: NoticeMessage) => void;
}

type WorkflowAction =
  | 'submit-review'
  | 'withdraw-review'
  | 'approve'
  | 'request-changes'
  | 'publish'
  | 'unpublish';

export function WorkflowPage({
  orgId,
  currentUserId,
  contents,
  page,
  hasMore,
  loading,
  canSubmitAny,
  canSubmitOwn,
  canReview,
  canPublish,
  onPageChange,
  onRefresh,
  onNotify,
}: WorkflowPageProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'actionable' | 'all'>('all');

  const items = useMemo(() => {
    if (filter === 'all') return contents;
    return contents.filter((c) => c.status !== 'published');
  }, [contents, filter]);

  const handleTransition = async (item: ContentSummary, action: WorkflowAction, label: string) => {
    setBusyId(item.id);
    const res = await cmsApi.transitionWorkflow(orgId, item.id, action);
    setBusyId(null);
    if (!res.ok) {
      onNotify({ type: 'error', text: res.error });
      return;
    }
    onNotify({
      type: 'success',
      text: `${label} completed for "${item.slug}" (now ${res.data.status.replace('_', ' ')}).`,
    });
    await onRefresh();
  };

  return (
    <>
      <div className="cms-page-header">
        <div>
          <h1 className="cms-page-title">Approval queue</h1>
          <p className="cms-page-desc">
            Review submitted drafts, request revisions, and publish approved content. Authors cannot
            approve their own submissions.
          </p>
        </div>
      </div>

      <div className="cms-panel cms-panel-flush">
        <div className="cms-toolbar">
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className={`cms-btn cms-btn-sm ${filter === 'all' ? 'cms-btn-primary' : ''}`}
              onClick={() => setFilter('all')}
            >
              All items ({contents.length})
            </button>
            <button
              type="button"
              className={`cms-btn cms-btn-sm ${filter === 'actionable' ? 'cms-btn-primary' : ''}`}
              onClick={() => setFilter('actionable')}
            >
              Unpublished ({contents.filter((c) => c.status !== 'published').length})
            </button>
          </div>
        </div>

        {loading ? (
          <div className="cms-empty-state" role="status">
            Loading approval queue...
          </div>
        ) : items.length === 0 ? (
          <div className="cms-empty-state">
            <p className="cms-empty-title">No items waiting in queue</p>
            <p className="cms-empty-desc">
              {filter === 'actionable'
                ? 'All content items are currently published.'
                : 'Create a draft in the Content section to begin the review workflow.'}
            </p>
          </div>
        ) : (
          <div className="cms-table-wrap">
            <table className="cms-table">
              <thead>
                <tr>
                  <th scope="col">Content slug</th>
                  <th scope="col">Current stage</th>
                  <th scope="col" style={{ textAlign: 'right' }}>
                    Available transition
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const isBusy = busyId === item.id;
                  const isOwner = Boolean(currentUserId && item.createdBy === currentUserId);
                  const canSubmitItem = canSubmitAny || (canSubmitOwn && isOwner);
                  const canSubmitNow =
                    canSubmitItem &&
                    (item.status === 'draft' || item.status === 'changes_requested');
                  const canWithdrawNow = canSubmitItem && item.status === 'in_review';
                  const canReviewNow = canReview && item.status === 'in_review';
                  const canApproveNow = canReviewNow && !isOwner;
                  const canPublishNow = canPublish && item.status === 'approved';
                  const canUnpublishNow =
                    canPublish &&
                    (item.status === 'published' || Boolean(item.publishedRevisionId));

                  return (
                    <tr key={item.id}>
                      <td style={{ fontWeight: 600 }}>{item.slug}</td>
                      <td>
                        <StatusBadge status={item.status} />
                      </td>
                      <td>
                        <div className="cms-cell-actions">
                          {canSubmitNow && (
                            <button
                              type="button"
                              className="cms-btn cms-btn-sm"
                              disabled={isBusy}
                              onClick={() =>
                                void handleTransition(item, 'submit-review', 'Submit for review')
                              }
                            >
                              Submit for review
                            </button>
                          )}

                          {canWithdrawNow && !canReviewNow && (
                            <button
                              type="button"
                              className="cms-btn cms-btn-sm"
                              disabled={isBusy}
                              onClick={() =>
                                void handleTransition(
                                  item,
                                  'withdraw-review',
                                  'Withdraw submission'
                                )
                              }
                            >
                              Withdraw review
                            </button>
                          )}

                          {canReviewNow && (
                            <>
                              <button
                                type="button"
                                className="cms-btn cms-btn-sm"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleTransition(item, 'request-changes', 'Request changes')
                                }
                              >
                                Request changes
                              </button>
                              {canApproveNow ? (
                                <button
                                  type="button"
                                  className="cms-btn cms-btn-sm cms-btn-primary"
                                  disabled={isBusy}
                                  onClick={() => void handleTransition(item, 'approve', 'Approval')}
                                >
                                  Approve
                                </button>
                              ) : (
                                <span className="cms-hint" title="Authors cannot approve their own content">
                                  Needs peer review
                                </span>
                              )}
                            </>
                          )}

                          {canPublishNow && (
                            <button
                              type="button"
                              className="cms-btn cms-btn-sm cms-btn-primary"
                              disabled={isBusy}
                              onClick={() => void handleTransition(item, 'publish', 'Publish')}
                            >
                              Publish
                            </button>
                          )}

                          {canUnpublishNow && (
                            <button
                              type="button"
                              className="cms-btn cms-btn-sm cms-btn-danger-outline"
                              disabled={isBusy}
                              onClick={() => void handleTransition(item, 'unpublish', 'Unpublish')}
                            >
                              Unpublish
                            </button>
                          )}

                          {!canSubmitNow &&
                            !canWithdrawNow &&
                            !canReviewNow &&
                            !canPublishNow &&
                            !canUnpublishNow && (
                              <span className="cms-hint">
                                {item.status === 'published'
                                  ? 'Live — edit content to create a new draft'
                                  : item.status === 'in_review'
                                    ? 'Awaiting reviewer'
                                    : item.status === 'approved'
                                      ? 'Awaiting publisher'
                                      : 'No action available'}
                              </span>
                            )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {(page > 0 || hasMore) && (
          <div
            className="cms-toolbar"
            style={{ borderTop: '1px solid var(--border-subtle)', borderBottom: 'none' }}
          >
            <span className="cms-hint">Page {page + 1}</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="cms-btn cms-btn-sm"
                disabled={loading || page === 0}
                onClick={() => onPageChange(page - 1)}
              >
                Previous
              </button>
              <button
                type="button"
                className="cms-btn cms-btn-sm"
                disabled={loading || !hasMore}
                onClick={() => onPageChange(page + 1)}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
