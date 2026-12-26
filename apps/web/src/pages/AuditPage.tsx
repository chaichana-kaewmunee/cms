import { useMemo, useState } from 'react';
import type { AuditLogRow } from '../services/api';

interface AuditPageProps {
  logs: AuditLogRow[];
  page: number;
  pageSize: number;
  loading: boolean;
  onPageChange: (nextPage: number) => void;
  onRefresh: () => Promise<void>;
}

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function summarizeMetadata(meta?: Record<string, unknown>): string {
  if (!meta) return '—';
  const parts: string[] = [];
  if (typeof meta.fromStatus === 'string' && typeof meta.toStatus === 'string') {
    parts.push(`${meta.fromStatus} -> ${meta.toStatus}`);
  }
  if (typeof meta.slug === 'string') {
    parts.push(`slug: ${meta.slug}`);
  }
  if (typeof meta.revisionNumber === 'number') {
    parts.push(`rev ${meta.revisionNumber}`);
  }
  if (typeof meta.name === 'string') {
    parts.push(meta.name);
  }
  return parts.length > 0 ? parts.join(' · ') : '—';
}

export function AuditPage({
  logs,
  page,
  pageSize,
  loading,
  onPageChange,
  onRefresh,
}: AuditPageProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (l) =>
        l.action.toLowerCase().includes(q) ||
        l.resourceType.toLowerCase().includes(q) ||
        l.resourceId.toLowerCase().includes(q) ||
        (l.actorEmail ?? '').toLowerCase().includes(q)
    );
  }, [logs, query]);

  return (
    <>
      <div className="cms-page-header">
        <div>
          <h1 className="cms-page-title">Audit log</h1>
          <p className="cms-page-desc">
            Immutable, append-only record of security and content lifecycle events in this
            organization.
          </p>
        </div>
        <div className="cms-page-actions">
          <button
            type="button"
            className="cms-btn"
            disabled={loading}
            onClick={() => void onRefresh()}
          >
            Refresh log
          </button>
        </div>
      </div>

      <div className="cms-panel cms-panel-flush">
        <div className="cms-toolbar">
          <div style={{ flex: '1 1 240px', maxWidth: 360 }}>
            <label htmlFor="audit-search" className="sr-only">
              Filter audit events
            </label>
            <input
              id="audit-search"
              type="search"
              className="cms-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by action or resource ID..."
            />
          </div>
          <span className="cms-hint">Showing {filtered.length} events</span>
        </div>

        {loading ? (
          <div className="cms-empty-state" role="status">
            Loading audit trail...
          </div>
        ) : filtered.length === 0 ? (
          <div className="cms-empty-state">
            <p className="cms-empty-title">No audit events found</p>
            <p className="cms-empty-desc">
              {logs.length === 0
                ? 'Security and workflow actions will appear here automatically.'
                : 'No events match your current filter.'}
            </p>
          </div>
        ) : (
          <div className="cms-table-wrap">
            <table className="cms-table">
              <thead>
                <tr>
                  <th scope="col">Action</th>
                  <th scope="col">Actor</th>
                  <th scope="col">Resource</th>
                  <th scope="col">Details</th>
                  <th scope="col">Recorded at</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((log) => (
                  <tr key={log.id}>
                    <td>
                      <code className="cms-code">{log.action}</code>
                    </td>
                    <td>{log.actorEmail ?? log.actorId ?? 'System'}</td>
                    <td>
                      <span style={{ color: 'var(--ink-muted)' }}>{log.resourceType}:</span>{' '}
                      <code className="cms-code">{log.resourceId}</code>
                    </td>
                    <td style={{ color: 'var(--ink-muted)', fontSize: '0.8125rem' }}>
                      {summarizeMetadata(log.metadataJson)}
                    </td>
                    <td style={{ color: 'var(--ink-muted)', whiteSpace: 'nowrap' }}>
                      {formatTimestamp(log.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {(page > 0 || logs.length >= pageSize) && (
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
                disabled={loading || logs.length < pageSize}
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
