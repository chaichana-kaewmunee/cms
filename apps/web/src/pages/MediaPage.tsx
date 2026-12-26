import { useRef, useState } from 'react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { StatusBadge } from '../components/StatusBadge';
import type { NoticeMessage } from '../components/AlertBanner';
import { API_BASE, cmsApi, type MediaAssetSummary } from '../services/api';

interface MediaPageProps {
  orgId: string;
  assets: MediaAssetSummary[];
  loading: boolean;
  canUpload: boolean;
  canDelete: boolean;
  onRefresh: () => Promise<void>;
  onNotify: (notice: NoticeMessage) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function MediaPage({
  orgId,
  assets,
  loading,
  canUpload,
  canDelete,
  onRefresh,
  onNotify,
}: MediaPageProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<MediaAssetSummary | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    const res = await cmsApi.uploadMedia(orgId, file);
    setUploading(false);
    if (fileRef.current) fileRef.current.value = '';
    if (!res.ok) {
      onNotify({ type: 'error', text: res.error });
      return;
    }
    onNotify({ type: 'success', text: `Uploaded media asset (${res.data.mime}).` });
    await onRefresh();
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    const res = await cmsApi.deleteMedia(orgId, deleteTarget.id);
    setDeleting(false);
    if (!res.ok) {
      onNotify({ type: 'error', text: res.error });
      setDeleteTarget(null);
      return;
    }
    onNotify({ type: 'success', text: 'Deleted unused media asset.' });
    setDeleteTarget(null);
    await onRefresh();
  };

  return (
    <>
      <div className="cms-page-header">
        <div>
          <h1 className="cms-page-title">Media library</h1>
          <p className="cms-page-desc">
            Manage validated images and documents scoped to this organization. Assets referenced by
            published content cannot be deleted.
          </p>
        </div>
        <div className="cms-page-actions">
          {canUpload && (
            <>
              <button
                type="button"
                className="cms-btn cms-btn-primary"
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
              >
                {uploading ? 'Uploading...' : 'Upload media'}
              </button>
              <input
                ref={fileRef}
                type="file"
                className="sr-only"
                accept="image/png,image/jpeg,image/webp,application/pdf"
                onChange={(e) => void handleUpload(e.target.files?.[0])}
              />
            </>
          )}
        </div>
      </div>

      <div className="cms-panel cms-panel-flush">
        <div className="cms-toolbar">
          <h2 style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 700 }}>Uploaded assets</h2>
          <span className="cms-hint">{assets.length} total</span>
        </div>

        {loading ? (
          <div className="cms-empty-state" role="status">
            Loading media library...
          </div>
        ) : assets.length === 0 ? (
          <div className="cms-empty-state">
            <p className="cms-empty-title">No media assets uploaded yet</p>
            <p className="cms-empty-desc">
              Upload PNG, JPEG, WebP images or PDF documents to reuse them across your content.
            </p>
          </div>
        ) : (
          <div className="cms-table-wrap">
            <table className="cms-table">
              <thead>
                <tr>
                  <th scope="col">Preview</th>
                  <th scope="col">Media ID</th>
                  <th scope="col">Type</th>
                  <th scope="col">Size</th>
                  <th scope="col">Usage</th>
                  <th scope="col" style={{ textAlign: 'right' }}>
                    Action
                  </th>
                </tr>
              </thead>
              <tbody>
                {assets.map((asset) => {
                  const isImage = asset.mimeType.startsWith('image/');
                  const url = `${API_BASE}/api/v1/media/${asset.id}?orgId=${encodeURIComponent(orgId)}`;
                  return (
                    <tr key={asset.id}>
                      <td>
                        {isImage ? (
                          <img
                            src={url}
                            alt=""
                            loading="lazy"
                            style={{
                              width: 56,
                              height: 40,
                              objectFit: 'cover',
                              borderRadius: 6,
                              border: '1px solid var(--border-subtle)',
                              background: 'var(--bg-subtle)',
                            }}
                          />
                        ) : (
                          <span className="cms-hint">PDF</span>
                        )}
                      </td>
                      <td>
                        <code className="cms-code">{asset.id}</code>
                      </td>
                      <td>{asset.mimeType}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{formatBytes(asset.sizeBytes)}</td>
                      <td>
                        <StatusBadge status={asset.publishedInUse ? 'published' : 'draft'} />
                      </td>
                      <td>
                        <div className="cms-cell-actions">
                          {canDelete && !asset.publishedInUse ? (
                            <button
                              type="button"
                              className="cms-btn cms-btn-sm cms-btn-danger-outline"
                              onClick={() => setDeleteTarget(asset)}
                            >
                              Delete
                            </button>
                          ) : asset.publishedInUse ? (
                            <span className="cms-hint">In use</span>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete media asset?"
        description="Permanently delete this unused media file from storage and database? This cannot be undone."
        confirmLabel="Delete media"
        danger
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </>
  );
}
