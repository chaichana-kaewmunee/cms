import { useState, type FormEvent } from 'react';
import { StatusBadge } from '../components/StatusBadge';
import { ConfirmDialog } from '../components/ConfirmDialog';
import type { NoticeMessage } from '../components/AlertBanner';
import { cmsApi, type ApiKeySummary } from '../services/api';

interface ApiKeysPageProps {
  orgId: string;
  apiKeys: ApiKeySummary[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onNotify: (notice: NoticeMessage) => void;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function ApiKeysPage({
  orgId,
  apiKeys,
  loading,
  onRefresh,
  onNotify,
}: ApiKeysPageProps) {
  const [name, setName] = useState('');
  const [readScope, setReadScope] = useState(true);
  const [writeScope, setWriteScope] = useState(false);
  const [expiresInDays, setExpiresInDays] = useState<string>('90');
  const [creating, setCreating] = useState(false);
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [revokeTarget, setRevokeTarget] = useState<ApiKeySummary | null>(null);
  const [revoking, setRevoking] = useState(false);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (creating) return;

    const trimmed = name.trim();
    if (!trimmed) {
      onNotify({ type: 'error', text: 'Enter a descriptive name for the API key.' });
      return;
    }

    const scopes: ('content:read' | 'content:write')[] = [];
    if (readScope) scopes.push('content:read');
    if (writeScope) scopes.push('content:write');
    if (scopes.length === 0) {
      onNotify({ type: 'error', text: 'Select at least one permission scope.' });
      return;
    }

    setCreating(true);
    const expiryNum = expiresInDays ? Number(expiresInDays) : undefined;
    const res = await cmsApi.createApiKey(
      orgId,
      trimmed,
      scopes,
      Number.isFinite(expiryNum) ? expiryNum : undefined
    );
    setCreating(false);

    if (!res.ok) {
      onNotify({ type: 'error', text: res.error });
      return;
    }

    setCreatedSecret(res.data.secret);
    setCopied(false);
    setName('');
    setWriteScope(false);
    onNotify({ type: 'success', text: `Created API key "${res.data.name}".` });
    await onRefresh();
  };

  const handleCopySecret = async () => {
    if (!createdSecret) return;
    try {
      await navigator.clipboard.writeText(createdSecret);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const handleConfirmRevoke = async () => {
    if (!revokeTarget) return;
    setRevoking(true);
    const res = await cmsApi.revokeApiKey(orgId, revokeTarget.id);
    setRevoking(false);

    if (!res.ok) {
      onNotify({ type: 'error', text: res.error });
      setRevokeTarget(null);
      return;
    }

    onNotify({ type: 'success', text: `Revoked API key "${revokeTarget.name}".` });
    setRevokeTarget(null);
    await onRefresh();
  };

  return (
    <>
      <div className="cms-page-header">
        <div>
          <h1 className="cms-page-title">API keys</h1>
          <p className="cms-page-desc">
            Issue scoped tokens for external headless frontends. Secrets are hashed with SHA-256 and
            displayed only once upon creation.
          </p>
        </div>
      </div>

      {createdSecret && (
        <div role="status" className="cms-alert cms-alert-info" style={{ alignItems: 'center' }}>
          <div style={{ display: 'grid', gap: 4, minWidth: 0 }}>
            <strong>Copy your new API key secret now (shown only once):</strong>
            <code
              className="cms-code"
              style={{ wordBreak: 'break-all', padding: '6px 8px', fontSize: '0.8125rem' }}
            >
              {createdSecret}
            </code>
          </div>
          <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
            <button type="button" className="cms-btn cms-btn-sm" onClick={() => void handleCopySecret()}>
              {copied ? 'Copied' : 'Copy secret'}
            </button>
            <button
              type="button"
              className="cms-btn cms-btn-sm"
              onClick={() => setCreatedSecret(null)}
            >
              Hide
            </button>
          </div>
        </div>
      )}

      <form onSubmit={handleCreate} className="cms-panel" style={{ display: 'grid', gap: 16 }}>
        <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>Create new API key</h2>

        <div className="cms-field">
          <label htmlFor="new-api-key-name" className="cms-label">
            Key name <span style={{ color: 'var(--danger-ink)' }}>*</span>
          </label>
          <input
            id="new-api-key-name"
            type="text"
            required
            maxLength={100}
            className="cms-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Public Marketing Portal"
          />
        </div>

        <div className="cms-field" style={{ maxWidth: 260 }}>
          <label htmlFor="new-api-key-expiry" className="cms-label">
            Expiration
          </label>
          <select
            id="new-api-key-expiry"
            className="cms-select"
            value={expiresInDays}
            onChange={(e) => setExpiresInDays(e.target.value)}
          >
            <option value="30">30 days</option>
            <option value="90">90 days (Recommended)</option>
            <option value="365">1 year</option>
            <option value="">No expiration</option>
          </select>
        </div>

        <fieldset style={{ border: 'none', margin: 0, padding: 0 }}>
          <legend className="cms-label" style={{ marginBottom: 6 }}>
            Allowed scopes
          </legend>
          <div className="cms-checkbox-group">
            <label className="cms-checkbox-label">
              <input
                type="checkbox"
                checked={readScope}
                onChange={(e) => setReadScope(e.target.checked)}
              />
              <span>Read published content (content:read)</span>
            </label>
            <label className="cms-checkbox-label">
              <input
                type="checkbox"
                checked={writeScope}
                onChange={(e) => setWriteScope(e.target.checked)}
              />
              <span>Write content drafts (content:write)</span>
            </label>
          </div>
        </fieldset>

        <div>
          <button type="submit" className="cms-btn cms-btn-primary" disabled={creating}>
            {creating ? 'Creating key...' : 'Create API key'}
          </button>
        </div>
      </form>

      <div className="cms-panel cms-panel-flush">
        <div className="cms-toolbar">
          <h2 style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 700 }}>Issued keys</h2>
          <span className="cms-hint">{apiKeys.length} total</span>
        </div>

        {loading ? (
          <div className="cms-empty-state" role="status">
            Loading API keys...
          </div>
        ) : apiKeys.length === 0 ? (
          <div className="cms-empty-state">
            <p className="cms-empty-title">No API keys issued yet</p>
            <p className="cms-empty-desc">
              Create a key above to authenticate external websites or applications.
            </p>
          </div>
        ) : (
          <div className="cms-table-wrap">
            <table className="cms-table">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Key prefix</th>
                  <th scope="col">Scopes</th>
                  <th scope="col">Status</th>
                  <th scope="col">Last used</th>
                  <th scope="col">Expires</th>
                  <th scope="col">Created</th>
                  <th scope="col" style={{ textAlign: 'right' }}>
                    Action
                  </th>
                </tr>
              </thead>
              <tbody>
                {apiKeys.map((key) => (
                  <tr key={key.id}>
                    <td style={{ fontWeight: 600 }}>{key.name}</td>
                    <td>
                      <code className="cms-code">{key.keyPrefix}...</code>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        {key.scopesJson.map((scope) => (
                          <code key={scope} className="cms-code">
                            {scope}
                          </code>
                        ))}
                      </div>
                    </td>
                    <td>
                      <StatusBadge status={key.revokedAt ? 'revoked' : 'active'} />
                    </td>
                    <td style={{ color: 'var(--ink-muted)', whiteSpace: 'nowrap' }}>
                      {key.lastUsedAt ? formatDate(key.lastUsedAt) : 'Never'}
                    </td>
                    <td style={{ color: 'var(--ink-muted)', whiteSpace: 'nowrap' }}>
                      {key.expiresAt ? formatDate(key.expiresAt) : 'Never'}
                    </td>
                    <td style={{ color: 'var(--ink-muted)', whiteSpace: 'nowrap' }}>
                      {formatDate(key.createdAt)}
                    </td>
                    <td>
                      <div className="cms-cell-actions">
                        {!key.revokedAt ? (
                          <button
                            type="button"
                            className="cms-btn cms-btn-sm cms-btn-danger-outline"
                            onClick={() => setRevokeTarget(key)}
                          >
                            Revoke
                          </button>
                        ) : (
                          <span className="cms-hint">Revoked</span>
                        )}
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
        open={revokeTarget !== null}
        title="Revoke API key?"
        description={
          revokeTarget
            ? `Immediately revoke "${revokeTarget.name}" (${revokeTarget.keyPrefix}...)? Any external application using this key will lose access right away.`
            : ''
        }
        confirmLabel="Revoke API key"
        danger
        busy={revoking}
        onCancel={() => setRevokeTarget(null)}
        onConfirm={() => void handleConfirmRevoke()}
      />
    </>
  );
}
