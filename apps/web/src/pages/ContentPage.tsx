import { useMemo, useState } from 'react';
import type { BlockDocument } from '@secure-cms/shared';
import { BlockEditor } from '../editors/BlockEditor';
import { StatusBadge } from '../components/StatusBadge';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ContentPreviewModal } from '../components/ContentPreviewModal';
import type { NoticeMessage } from '../components/AlertBanner';
import {
  cmsApi,
  type ContentStatusCounts,
  type ContentSummary,
  type MediaAssetSummary,
  type OrgLocale,
} from '../services/api';

interface ContentPageProps {
  orgId: string;
  currentUserId?: string;
  contentTypeId: string | null;
  availableLocales: OrgLocale[];
  mediaLibrary: MediaAssetSummary[];
  contents: ContentSummary[];
  counts: ContentStatusCounts | null;
  search: string;
  statusFilter: string;
  page: number;
  hasMore: boolean;
  loading: boolean;
  canCreateContent: boolean;
  canUpdateAny: boolean;
  canUpdateOwn: boolean;
  canDeleteAny: boolean;
  canDeleteOwn: boolean;
  showStats?: boolean;
  onSearchChange: (q: string) => void;
  onStatusFilterChange: (status: string) => void;
  onPageChange: (nextPage: number) => void;
  onRefresh: () => Promise<void>;
  onNotify: (notice: NoticeMessage) => void;
}

function formatDate(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function ContentPage({
  orgId,
  currentUserId,
  contentTypeId,
  availableLocales,
  mediaLibrary,
  contents,
  counts,
  search,
  statusFilter,
  page,
  hasMore,
  loading,
  canCreateContent,
  canUpdateAny,
  canUpdateOwn,
  canDeleteAny,
  canDeleteOwn,
  showStats = true,
  onSearchChange,
  onStatusFilterChange,
  onPageChange,
  onRefresh,
  onNotify,
}: ContentPageProps) {
  const [mode, setMode] = useState<'list' | 'create' | 'edit'>('list');
  const [editing, setEditing] = useState<{
    id: string;
    slug: string;
    locale: string;
    seo: { metaTitle: string; metaDescription: string; canonicalUrl: string | null } | null;
    document: BlockDocument;
    revisionNumber: number;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadingEditId, setLoadingEditId] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<ContentSummary | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [previewData, setPreviewData] = useState<{
    title: string;
    slug: string;
    locale: string;
    document: BlockDocument | null;
  } | null>(null);

  const stats = useMemo(() => {
    if (counts) return counts;
    let published = 0;
    let inReview = 0;
    let drafts = 0;
    for (const item of contents) {
      if (item.status === 'published') published++;
      else if (item.status === 'in_review' || item.status === 'approved') inReview++;
      else drafts++;
    }
    return { total: contents.length, published, inReview, drafts };
  }, [contents, counts]);

  const filteredContents = contents;
  const hasActiveFilter = search.trim().length > 0 || statusFilter !== 'all';

  const handleOpenEdit = async (item: ContentSummary, targetLocale?: string) => {
    setLoadingEditId(item.id);
    const res = await cmsApi.getContent(orgId, item.id, targetLocale);
    setLoadingEditId(null);
    if (!res.ok) {
      onNotify({ type: 'error', text: res.error });
      return;
    }
    if (!res.data.document || !res.data.revisionNumber) {
      onNotify({ type: 'error', text: 'Unable to load content revision.' });
      return;
    }
    setEditing({
      id: item.id,
      slug: res.data.localization?.slug ?? item.slug,
      locale: res.data.localization?.locale ?? targetLocale ?? 'en-US',
      seo: res.data.seo ?? null,
      document: res.data.document,
      revisionNumber: res.data.revisionNumber,
    });
    setMode('edit');
  };

  const handleOpenPreview = async (item: ContentSummary) => {
    let res = await cmsApi.getPublicContent(orgId, 'en-US', item.slug);
    let activeLocale = 'en-US';
    if (!res.ok) {
      const thRes = await cmsApi.getPublicContent(orgId, 'th-TH', item.slug);
      if (thRes.ok) {
        res = thRes;
        activeLocale = 'th-TH';
      }
    }
    if (!res.ok) {
      onNotify({ type: 'error', text: res.error });
      return;
    }
    setPreviewData({
      title: res.data.localization.title,
      slug: res.data.localization.slug,
      locale: activeLocale,
      document: res.data.document,
    });
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    const res = await cmsApi.deleteContent(orgId, deleteTarget.id);
    setDeleting(false);
    if (!res.ok) {
      onNotify({ type: 'error', text: res.error });
      setDeleteTarget(null);
      return;
    }
    onNotify({ type: 'success', text: `Deleted "${deleteTarget.slug}".` });
    setDeleteTarget(null);
    await onRefresh();
  };

  if (mode === 'create' || (mode === 'edit' && editing)) {
    const isEdit = mode === 'edit' && editing !== null;
    return (
      <>
        <div className="cms-page-header">
          <div>
            <h1 className="cms-page-title">
              {isEdit ? `Edit "${editing.slug}"` : 'Create new content'}
            </h1>
            <p className="cms-page-desc">
              {isEdit
                ? `Editing revision ${editing.revisionNumber}. Saving creates a new immutable revision.`
                : 'Compose structured blocks and configure search metadata before saving.'}
            </p>
          </div>
          <div className="cms-page-actions">
            <button
              type="button"
              className="cms-btn"
              disabled={saving}
              onClick={() => {
                setEditing(null);
                setMode('list');
              }}
            >
              Back to content list
            </button>
          </div>
        </div>

        <BlockEditor
          key={
            isEdit
              ? `${editing.id}-${editing.revisionNumber}-${editing.locale}`
              : 'create-new'
          }
          orgId={orgId}
          initialSlug={isEdit ? editing.slug : ''}
          initialLocale={isEdit ? editing.locale : 'en-US'}
          availableLocales={availableLocales.map((l) => l.localeCode)}
          mediaLibrary={mediaLibrary}
          initialSeo={isEdit ? editing.seo : null}
          initialDocument={isEdit ? editing.document : undefined}
          saving={saving}
          onLocaleChange={
            isEdit
              ? async (nextLocale) => {
                  const res = await cmsApi.getContent(orgId, editing.id, nextLocale);
                  if (res.ok && res.data.document && res.data.revisionNumber != null) {
                    setEditing({
                      id: editing.id,
                      slug: res.data.localization?.slug ?? editing.slug,
                      locale: nextLocale,
                      seo: res.data.seo ?? null,
                      document: res.data.document,
                      revisionNumber: res.data.revisionNumber,
                    });
                    return true;
                  }
                  onNotify({
                    type: 'error',
                    text: res.ok
                      ? `No "${nextLocale}" localization exists for this content yet.`
                      : res.error,
                  });
                  return false;
                }
              : undefined
          }
          onCancel={() => {
            setEditing(null);
            setMode('list');
          }}
          onSave={async (doc, meta) => {
            if (!isEdit && !contentTypeId) {
              onNotify({
                type: 'error',
                text: 'No content type is configured for this organization yet.',
              });
              return;
            }
            setSaving(true);
            const res = isEdit
              ? await cmsApi.updateContent(orgId, editing.id, {
                  slug: meta.slug,
                  locale: meta.locale,
                  metaTitle: meta.metaTitle,
                  metaDescription: meta.metaDescription,
                  canonicalUrl: meta.canonicalUrl,
                  document: doc,
                  expectedRevisionNumber: editing.revisionNumber,
                })
              : await cmsApi.createContent(orgId, {
                  contentTypeId: contentTypeId!,
                  slug: meta.slug,
                  locale: meta.locale,
                  metaTitle: meta.metaTitle,
                  metaDescription: meta.metaDescription,
                  canonicalUrl: meta.canonicalUrl,
                  document: doc,
                });
            setSaving(false);

            if (!res.ok) {
              onNotify({ type: 'error', text: res.error });
              return;
            }

            onNotify({
              type: 'success',
              text: `Saved "${meta.slug}" as revision ${res.data.revisionNumber}.`,
            });
            setEditing(null);
            setMode('list');
            await onRefresh();
          }}
        />
      </>
    );
  }

  const sitemapUrl = `${import.meta.env.VITE_API_URL ?? 'http://localhost:3000'}/api/v1/public/sitemap.xml?orgId=${orgId}`;

  return (
    <>
      <div className="cms-page-header">
        <div>
          <h1 className="cms-page-title">Content</h1>
          <p className="cms-page-desc">
            Manage structured articles, review publication status, and preview live endpoints.
          </p>
        </div>
        <div className="cms-page-actions">
          <a href={sitemapUrl} target="_blank" rel="noreferrer" className="cms-btn">
            View sitemap.xml
          </a>
          {canCreateContent && (
            <button
              type="button"
              className="cms-btn cms-btn-primary"
              disabled={!contentTypeId}
              onClick={() => {
                setEditing(null);
                setMode('create');
              }}
            >
              Create content
            </button>
          )}
        </div>
      </div>

      {showStats && (
        <div className="cms-stat-strip" aria-label="Content summary">
          <div className="cms-stat-item">
            <div className="cms-stat-label">Total items</div>
            <div className="cms-stat-value">{stats.total}</div>
          </div>
          <div className="cms-stat-item">
            <div className="cms-stat-label">Published</div>
            <div className="cms-stat-value">{stats.published}</div>
          </div>
          <div className="cms-stat-item">
            <div className="cms-stat-label">In workflow</div>
            <div className="cms-stat-value">{stats.inReview}</div>
          </div>
          <div className="cms-stat-item">
            <div className="cms-stat-label">Drafts</div>
            <div className="cms-stat-value">{stats.drafts}</div>
          </div>
        </div>
      )}

      <div className="cms-panel cms-panel-flush">
        <div className="cms-toolbar">
          <div style={{ flex: '1 1 220px', maxWidth: 340 }}>
            <label htmlFor="content-search" className="sr-only">
              Search content by slug
            </label>
            <input
              id="content-search"
              type="search"
              className="cms-input"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search by slug..."
            />
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <label htmlFor="content-status-filter" className="cms-hint">
              Status
            </label>
            <select
              id="content-status-filter"
              className="cms-select"
              style={{ width: 'auto' }}
              value={statusFilter}
              onChange={(e) => onStatusFilterChange(e.target.value)}
            >
              <option value="all">All statuses</option>
              <option value="draft">Draft</option>
              <option value="in_review">In review</option>
              <option value="changes_requested">Changes requested</option>
              <option value="approved">Approved</option>
              <option value="published">Published</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="cms-empty-state" role="status">
            Loading content items...
          </div>
        ) : filteredContents.length === 0 ? (
          <div className="cms-empty-state">
            <p className="cms-empty-title">
              {!hasActiveFilter ? 'No content items yet' : 'No matching content'}
            </p>
            <p className="cms-empty-desc">
              {!hasActiveFilter
                ? 'Start by creating your first structured document for this organization.'
                : 'Try adjusting your search query or status filter.'}
            </p>
            {!hasActiveFilter && canCreateContent ? (
              <button
                type="button"
                className="cms-btn cms-btn-primary"
                disabled={!contentTypeId}
                onClick={() => setMode('create')}
              >
                Create first content
              </button>
            ) : hasActiveFilter ? (
              <button
                type="button"
                className="cms-btn"
                onClick={() => {
                  onSearchChange('');
                  onStatusFilterChange('all');
                }}
              >
                Clear filters
              </button>
            ) : null}
          </div>
        ) : (
          <div className="cms-table-wrap">
            <table className="cms-table">
              <thead>
                <tr>
                  <th scope="col">Slug</th>
                  <th scope="col">Status</th>
                  <th scope="col">Updated</th>
                  <th scope="col" style={{ textAlign: 'right' }}>
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredContents.map((item) => {
                  const isOwner = Boolean(currentUserId && item.createdBy === currentUserId);
                  const canEditItem = canUpdateAny || (canUpdateOwn && isOwner);
                  const canDeleteItem = canDeleteAny || (canDeleteOwn && isOwner);
                  const hasLivePublished =
                    item.status === 'published' || Boolean(item.publishedRevisionId);
                  const isLockedForEdit =
                    item.status === 'in_review' || item.status === 'approved';
                  return (
                    <tr key={item.id}>
                      <td>
                        <span style={{ fontWeight: 600 }}>{item.slug}</span>
                      </td>
                      <td>
                        <StatusBadge status={item.status} />
                      </td>
                      <td style={{ color: 'var(--ink-muted)', whiteSpace: 'nowrap' }}>
                        {formatDate(item.updatedAt)}
                      </td>
                      <td>
                        <div className="cms-cell-actions">
                          {canEditItem && !isLockedForEdit && (
                            <button
                              type="button"
                              className="cms-btn cms-btn-sm"
                              disabled={loadingEditId === item.id}
                              onClick={() => void handleOpenEdit(item)}
                            >
                              {loadingEditId === item.id ? 'Loading...' : 'Edit'}
                            </button>
                          )}
                          {hasLivePublished && (
                            <button
                              type="button"
                              className="cms-btn cms-btn-sm"
                              onClick={() => void handleOpenPreview(item)}
                            >
                              Preview
                            </button>
                          )}
                          {canDeleteItem && (
                            <button
                              type="button"
                              className="cms-btn cms-btn-sm cms-btn-danger-outline"
                              onClick={() => setDeleteTarget(item)}
                            >
                              Delete
                            </button>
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

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete content item?"
        description={
          deleteTarget
            ? `Permanently delete "${deleteTarget.slug}" and all of its revisions? This action cannot be undone.`
            : ''
        }
        confirmLabel="Delete content"
        danger
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />

      <ContentPreviewModal orgId={orgId} preview={previewData} onClose={() => setPreviewData(null)} />
    </>
  );
}
