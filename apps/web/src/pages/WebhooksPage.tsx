import { useState, type FormEvent } from 'react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { StatusBadge } from '../components/StatusBadge';
import type { NoticeMessage } from '../components/AlertBanner';
import {
  cmsApi,
  type WebhookDeliverySummary,
  type WebhookEndpointSummary,
} from '../services/api';

interface WebhooksPageProps {
  orgId: string;
  endpoints: WebhookEndpointSummary[];
  deliveries: WebhookDeliverySummary[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onNotify: (notice: NoticeMessage) => void;
}

export function WebhooksPage({
  orgId,
  endpoints,
  deliveries,
  loading,
  onRefresh,
  onNotify,
}: WebhooksPageProps) {
  const [url, setUrl] = useState('');
  const [onPublish, setOnPublish] = useState(true);
  const [onUnpublish, setOnUnpublish] = useState(true);
  const [creating, setCreating] = useState(false);
  const [dispatchingId, setDispatchingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<WebhookEndpointSummary | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    const events: Array<'workflow.publish' | 'workflow.unpublish'> = [];
    if (onPublish) events.push('workflow.publish');
    if (onUnpublish) events.push('workflow.unpublish');
    if (events.length === 0) {
      onNotify({ type: 'error', text: 'Select at least one webhook event.' });
      return;
    }
    setCreating(true);
    const res = await cmsApi.createWebhook(orgId, url.trim(), events);
    setCreating(false);
    if (!res.ok) {
      onNotify({ type: 'error', text: res.error });
      return;
    }
    setUrl('');
    onNotify({ type: 'success', text: 'Webhook endpoint created.' });
    await onRefresh();
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    const res = await cmsApi.deleteWebhook(orgId, deleteTarget.id);
    setDeleting(false);
    if (!res.ok) {
      onNotify({ type: 'error', text: res.error });
      setDeleteTarget(null);
      return;
    }
    onNotify({ type: 'success', text: 'Webhook endpoint deleted.' });
    setDeleteTarget(null);
    await onRefresh();
  };

  const handleDispatch = async (id: string) => {
    setDispatchingId(id);
    const res = await cmsApi.dispatchWebhookDelivery(orgId, id);
    setDispatchingId(null);
    if (!res.ok) {
      onNotify({ type: 'error', text: res.error });
      return;
    }
    onNotify({
      type: res.data.status === 'delivered' ? 'success' : 'error',
      text: `Delivery status: ${res.data.status} (attempt ${res.data.attempts}).`,
    });
    await onRefresh();
  };

  return (
    <>
      <div className="cms-page-header">
        <div>
          <h1 className="cms-page-title">Webhooks & outbox</h1>
          <p className="cms-page-desc">
            Receive HMAC-SHA256 signed notifications whenever content is published or unpublished.
          </p>
        </div>
      </div>

      <form onSubmit={handleCreate} className="cms-panel" style={{ display: 'grid', gap: 14 }}>
        <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>Register webhook endpoint</h2>
        <div className="cms-field">
          <label htmlFor="webhook-url" className="cms-label">
            Target URL <span style={{ color: 'var(--danger-ink)' }}>*</span>
          </label>
          <input
            id="webhook-url"
            type="url"
            required
            className="cms-input"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.com/webhooks/cms"
          />
        </div>
        <div className="cms-checkbox-group">
          <label className="cms-checkbox-label">
            <input type="checkbox" checked={onPublish} onChange={(e) => setOnPublish(e.target.checked)} />
            <span>workflow.publish</span>
          </label>
          <label className="cms-checkbox-label">
            <input
              type="checkbox"
              checked={onUnpublish}
              onChange={(e) => setOnUnpublish(e.target.checked)}
            />
            <span>workflow.unpublish</span>
          </label>
        </div>
        <div>
          <button type="submit" className="cms-btn cms-btn-primary" disabled={creating}>
            {creating ? 'Adding...' : 'Add endpoint'}
          </button>
        </div>
      </form>

      <div className="cms-panel cms-panel-flush">
        <div className="cms-toolbar">
          <h2 style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 700 }}>Endpoints</h2>
          <span className="cms-hint">{endpoints.length} total</span>
        </div>
        {loading ? (
          <div className="cms-empty-state" role="status">
            Loading webhooks...
          </div>
        ) : endpoints.length === 0 ? (
          <div className="cms-empty-state">
            <p className="cms-empty-title">No webhook endpoints configured</p>
          </div>
        ) : (
          <div className="cms-table-wrap">
            <table className="cms-table">
              <thead>
                <tr>
                  <th scope="col">URL</th>
                  <th scope="col">Events</th>
                  <th scope="col">Status</th>
                  <th scope="col" style={{ textAlign: 'right' }}>
                    Action
                  </th>
                </tr>
              </thead>
              <tbody>
                {endpoints.map((ep) => (
                  <tr key={ep.id}>
                    <td>
                      <code className="cms-code">{ep.url}</code>
                    </td>
                    <td>{ep.eventsJson.join(', ')}</td>
                    <td>
                      <StatusBadge status={ep.isActive ? 'active' : 'revoked'} />
                    </td>
                    <td>
                      <div className="cms-cell-actions">
                        <button
                          type="button"
                          className="cms-btn cms-btn-sm cms-btn-danger-outline"
                          onClick={() => setDeleteTarget(ep)}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="cms-panel cms-panel-flush">
        <div className="cms-toolbar">
          <h2 style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 700 }}>Outbox deliveries</h2>
          <button type="button" className="cms-btn cms-btn-sm" onClick={() => void onRefresh()}>
            Refresh
          </button>
        </div>
        {deliveries.length === 0 ? (
          <div className="cms-empty-state">
            <p className="cms-empty-title">No outbox events queued yet</p>
          </div>
        ) : (
          <div className="cms-table-wrap">
            <table className="cms-table">
              <thead>
                <tr>
                  <th scope="col">Event</th>
                  <th scope="col">Status</th>
                  <th scope="col">Attempts</th>
                  <th scope="col" style={{ textAlign: 'right' }}>
                    Action
                  </th>
                </tr>
              </thead>
              <tbody>
                {deliveries.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <code className="cms-code">{d.eventType}</code>
                    </td>
                    <td>
                      <StatusBadge status={d.status} />
                    </td>
                    <td>{d.attempts}</td>
                    <td>
                      <div className="cms-cell-actions">
                        <button
                          type="button"
                          className="cms-btn cms-btn-sm"
                          disabled={dispatchingId === d.id}
                          onClick={() => void handleDispatch(d.id)}
                        >
                          {dispatchingId === d.id ? 'Sending...' : 'Send / Retry'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete webhook endpoint?"
        description="Pending delivery records linked to this endpoint will also be removed."
        confirmLabel="Delete endpoint"
        danger
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </>
  );
}
