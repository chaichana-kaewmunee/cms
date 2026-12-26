import { useId, useRef, useState } from 'react';
import type { BlockDocument, ContentBlock } from '@secure-cms/shared';
import { API_BASE, cmsApi } from '../services/api';
import { switchEditorLocale, type EditorLocale } from './locale-switch';

export interface BlockEditorSaveMeta {
  slug: string;
  locale: string;
  metaTitle?: string;
  metaDescription?: string;
  canonicalUrl?: string | null;
}

interface BlockEditorProps {
  orgId?: string;
  initialSlug?: string;
  initialLocale?: string;
  availableLocales?: string[];
  mediaLibrary?: Array<{ id: string; mimeType: string }>;
  initialSeo?: {
    metaTitle?: string;
    metaDescription?: string;
    canonicalUrl?: string | null;
  } | null;
  initialDocument?: BlockDocument;
  saving?: boolean;
  onLocaleChange?: (nextLocale: EditorLocale) => void | Promise<boolean | void>;
  onCancel?: () => void;
  onSave?: (doc: BlockDocument, meta: BlockEditorSaveMeta) => void | Promise<void>;
}

function formatSlug(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-\s]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

export function BlockEditor({
  orgId,
  initialSlug,
  initialLocale,
  availableLocales,
  mediaLibrary = [],
  initialSeo,
  initialDocument,
  saving = false,
  onLocaleChange,
  onCancel,
  onSave,
}: BlockEditorProps) {
  const formId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);

  const localeOptions = Array.from(
    new Set([...(availableLocales ?? ['en-US', 'th-TH']), initialLocale ?? 'en-US'])
  );

  const [slug, setSlug] = useState(initialSlug ?? 'new-article');
  const [slugTouched, setSlugTouched] = useState(Boolean(initialSlug));
  const [slugError, setSlugError] = useState<string | null>(null);
  const [locale, setLocale] = useState<EditorLocale>(initialLocale ?? 'en-US');
  const [localeChanging, setLocaleChanging] = useState(false);
  const [localeError, setLocaleError] = useState<string | null>(null);
  const [metaTitle, setMetaTitle] = useState(initialSeo?.metaTitle ?? '');
  const [metaDescription, setMetaDescription] = useState(initialSeo?.metaDescription ?? '');
  const [canonicalUrl, setCanonicalUrl] = useState(initialSeo?.canonicalUrl ?? '');
  const [uploadStatus, setUploadStatus] = useState<{
    type: 'info' | 'error' | 'success';
    text: string;
  } | null>(null);

  const [blocks, setBlocks] = useState<ContentBlock[]>(
    initialDocument?.blocks ?? [
      {
        id: crypto.randomUUID(),
        type: 'heading',
        data: { text: 'Security Architecture Overview', level: 1 },
      },
      {
        id: crypto.randomUUID(),
        type: 'paragraph',
        data: {
          text: 'Every document is stored as an immutable revision with strict block-type allowlisting and tenant isolation.',
        },
      },
    ]
  );

  const addBlock = (type: 'heading' | 'paragraph') => {
    const newBlock: ContentBlock =
      type === 'heading'
        ? { id: crypto.randomUUID(), type: 'heading', data: { text: '', level: 2 } }
        : { id: crypto.randomUUID(), type: 'paragraph', data: { text: '' } };
    setBlocks((prev) => [...prev, newBlock]);
  };

  const handleImageUpload = async (file: File | undefined) => {
    if (!file || !orgId) return;
    setUploadStatus({ type: 'info', text: 'Uploading image...' });
    const res = await cmsApi.uploadMedia(orgId, file);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    if (!res.ok) {
      setUploadStatus({ type: 'error', text: res.error });
      return;
    }
    const mediaId = res.data.id;
    setBlocks((prev) => [
      ...prev,
      { id: crypto.randomUUID(), type: 'image', data: { mediaId, alt: file.name } },
    ]);
    setUploadStatus({ type: 'success', text: `Image added (${res.data.mime})` });
  };

  const updateText = (id: string, text: string, index: number) => {
    setBlocks((prev) =>
      prev.map((b) => {
        if (b.id !== id) return b;
        if (b.type === 'heading') {
          return { ...b, data: { ...b.data, text } };
        }
        if (b.type === 'paragraph') {
          return { ...b, data: { ...b.data, text } };
        }
        return b;
      })
    );
    if (!slugTouched && index === 0 && text.trim().length > 0) {
      const auto = formatSlug(text);
      if (auto.length > 0) setSlug(auto);
    }
  };

  const updateHeadingLevel = (id: string, level: 1 | 2 | 3 | 4 | 5 | 6) => {
    setBlocks((prev) =>
      prev.map((b) => (b.id === id && b.type === 'heading' ? { ...b, data: { ...b.data, level } } : b))
    );
  };

  const updateImageAlt = (id: string, alt: string) => {
    setBlocks((prev) =>
      prev.map((b) => (b.id === id && b.type === 'image' ? { ...b, data: { ...b.data, alt } } : b))
    );
  };

  const moveBlock = (index: number, direction: -1 | 1) => {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= blocks.length) return;
    setBlocks((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      if (moved) copy.splice(nextIndex, 0, moved);
      return copy;
    });
  };

  const removeBlock = (id: string) => {
    setBlocks((prev) => prev.filter((b) => b.id !== id));
  };

  const handleSaveClick = () => {
    if (!onSave || saving || localeChanging) return;
    const cleanedSlug = formatSlug(slug);
    if (!cleanedSlug) {
      setSlugError('Enter a valid URL slug using letters, numbers, or hyphens.');
      return;
    }
    setSlugError(null);
    setSlug(cleanedSlug);
    void onSave(
      { schemaVersion: 1, blocks },
      {
        slug: cleanedSlug,
        locale,
        metaTitle: metaTitle.trim(),
        metaDescription: metaDescription.trim(),
        canonicalUrl: canonicalUrl.trim() ? canonicalUrl.trim() : null,
      }
    );
  };

  return (
    <section aria-label="Block Editor">
      <div
        className="cms-panel"
        style={{
          padding: '12px 16px',
          marginBottom: 16,
          display: 'flex',
          gap: 8,
          flexWrap: 'wrap',
          alignItems: 'center',
        }}
      >
        <button type="button" className="cms-btn" onClick={() => addBlock('heading')}>
          Add heading
        </button>
        <button type="button" className="cms-btn" onClick={() => addBlock('paragraph')}>
          Add paragraph
        </button>
        {orgId && (
          <>
            <button
              type="button"
              className="cms-btn"
              onClick={() => fileInputRef.current?.click()}
            >
              Upload image
            </button>
            <input
              ref={fileInputRef}
              id={`${formId}-file`}
              type="file"
              className="sr-only"
              tabIndex={-1}
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => void handleImageUpload(e.target.files?.[0])}
            />
            {mediaLibrary.length > 0 && (
              <button
                type="button"
                className="cms-btn"
                onClick={() => setLibraryOpen((o) => !o)}
              >
                {libraryOpen ? 'Close library' : 'Insert from library'}
              </button>
            )}
          </>
        )}

        {uploadStatus && (
          <span
            role={uploadStatus.type === 'error' ? 'alert' : 'status'}
            style={{
              fontSize: '0.8125rem',
              color:
                uploadStatus.type === 'error'
                  ? 'var(--danger-ink)'
                  : uploadStatus.type === 'success'
                    ? 'var(--success-ink)'
                    : 'var(--ink-muted)',
            }}
          >
            {uploadStatus.text}
          </span>
        )}

        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {onCancel && (
            <button type="button" className="cms-btn" disabled={saving} onClick={onCancel}>
              Cancel
            </button>
          )}
          {onSave && (
            <button
              type="button"
              className="cms-btn cms-btn-primary"
              disabled={saving || localeChanging || blocks.length === 0}
              onClick={handleSaveClick}
            >
              {saving ? 'Saving...' : initialSlug ? 'Save new revision' : 'Save draft'}
            </button>
          )}
        </div>
      </div>

      <div className="cms-editor-layout">
        <div className="cms-editor-canvas">
          {libraryOpen && orgId && (
            <div className="cms-panel" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {mediaLibrary
                .filter((m) => m.mimeType.startsWith('image/'))
                .map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className="cms-btn cms-btn-sm"
                    style={{ padding: 4, display: 'grid', gap: 4 }}
                    onClick={() => {
                      setBlocks((prev) => [
                        ...prev,
                        { id: crypto.randomUUID(), type: 'image', data: { mediaId: m.id, alt: 'Library image' } },
                      ]);
                      setLibraryOpen(false);
                    }}
                  >
                    <img
                      src={`${API_BASE}/api/v1/media/${m.id}?orgId=${encodeURIComponent(orgId)}`}
                      alt=""
                      style={{ width: 64, height: 48, objectFit: 'cover', borderRadius: 4 }}
                    />
                  </button>
                ))}
            </div>
          )}
          {blocks.length === 0 ? (
            <div className="cms-panel cms-empty-state">
              <p className="cms-empty-title">Document has no blocks</p>
              <p className="cms-empty-desc">
                Add a heading or paragraph above to start writing.
              </p>
              <button type="button" className="cms-btn" onClick={() => addBlock('heading')}>
                Add first heading
              </button>
            </div>
          ) : (
            blocks.map((block, index) => (
              <div key={block.id} className="cms-block-card">
                <div className="cms-block-header">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="cms-hint" style={{ fontWeight: 600 }}>
                      {block.type === 'heading'
                        ? `Heading`
                        : block.type === 'paragraph'
                          ? 'Paragraph'
                          : 'Image'}
                    </span>
                    {block.type === 'heading' && (
                      <select
                        aria-label={`Heading level for block ${index + 1}`}
                        className="cms-select"
                        style={{ minHeight: 28, padding: '2px 8px', width: 'auto', fontSize: '0.75rem' }}
                        value={block.data.level}
                        onChange={(e) =>
                          updateHeadingLevel(
                            block.id,
                            Number(e.target.value) as 1 | 2 | 3 | 4 | 5 | 6
                          )
                        }
                      >
                        <option value={1}>H1</option>
                        <option value={2}>H2</option>
                        <option value={3}>H3</option>
                        <option value={4}>H4</option>
                      </select>
                    )}
                  </div>

                  <div className="cms-block-controls">
                    <button
                      type="button"
                      className="cms-btn cms-btn-sm"
                      disabled={index === 0}
                      aria-label={`Move block ${index + 1} up`}
                      onClick={() => moveBlock(index, -1)}
                    >
                      Up
                    </button>
                    <button
                      type="button"
                      className="cms-btn cms-btn-sm"
                      disabled={index === blocks.length - 1}
                      aria-label={`Move block ${index + 1} down`}
                      onClick={() => moveBlock(index, 1)}
                    >
                      Down
                    </button>
                    <button
                      type="button"
                      className="cms-btn cms-btn-sm cms-btn-danger-outline"
                      aria-label={`Remove block ${index + 1}`}
                      onClick={() => removeBlock(block.id)}
                    >
                      Remove
                    </button>
                  </div>
                </div>

                {block.type === 'heading' && (
                  <input
                    type="text"
                    aria-label={`Heading text for block ${index + 1}`}
                    className="cms-block-input-heading"
                    value={block.data.text}
                    onChange={(e) => updateText(block.id, e.target.value, index)}
                    placeholder="Write a clear heading..."
                  />
                )}

                {block.type === 'paragraph' && (
                  <textarea
                    aria-label={`Paragraph text for block ${index + 1}`}
                    className="cms-block-input-body"
                    value={block.data.text}
                    onChange={(e) => updateText(block.id, e.target.value, index)}
                    placeholder="Write paragraph content..."
                    rows={4}
                  />
                )}

                {block.type === 'image' && (
                  <div style={{ display: 'grid', gap: 8 }}>
                    {orgId && (
                      <img
                        src={`${API_BASE}/api/v1/media/${block.data.mediaId}?orgId=${encodeURIComponent(orgId)}`}
                        alt={block.data.alt}
                        loading="lazy"
                        style={{
                          maxWidth: '100%',
                          maxHeight: 220,
                          objectFit: 'contain',
                          borderRadius: 6,
                          background: 'var(--bg-subtle)',
                        }}
                      />
                    )}
                    <div className="cms-hint">
                      Media ID: <code className="cms-code">{block.data.mediaId}</code>
                    </div>
                    <div className="cms-field">
                      <label htmlFor={`${formId}-alt-${block.id}`} className="cms-label">
                        Alt text (for screen readers)
                      </label>
                      <input
                        id={`${formId}-alt-${block.id}`}
                        type="text"
                        className="cms-input"
                        value={block.data.alt}
                        onChange={(e) => updateImageAlt(block.id, e.target.value)}
                        placeholder="Describe what this image shows"
                      />
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        <aside className="cms-panel" aria-label="Document settings" style={{ display: 'grid', gap: 14 }}>
          <h3 style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 700 }}>
            Document & SEO settings
          </h3>

          <div className="cms-field">
            <label htmlFor={`${formId}-slug`} className="cms-label">
              URL slug <span style={{ color: 'var(--danger-ink)' }}>*</span>
            </label>
            <input
              id={`${formId}-slug`}
              type="text"
              required
              className="cms-input"
              aria-invalid={slugError ? 'true' : undefined}
              value={slug}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(e.target.value);
                if (slugError) setSlugError(null);
              }}
              placeholder="e.g. security-guide"
            />
            {slugError ? (
              <span role="alert" className="cms-hint" style={{ color: 'var(--danger-ink)' }}>
                {slugError}
              </span>
            ) : (
              <span className="cms-hint">Lowercase letters, numbers, and hyphens.</span>
            )}
          </div>

          <div className="cms-field">
            <label htmlFor={`${formId}-locale`} className="cms-label">
              Language locale
            </label>
            <select
              id={`${formId}-locale`}
              className="cms-select"
              value={locale}
              disabled={localeChanging}
              onChange={(e) => {
                const next = e.target.value as EditorLocale;
                setLocaleChanging(true);
                setLocaleError(null);
                void switchEditorLocale(locale, next, onLocaleChange).then((outcome) => {
                  setLocaleChanging(false);
                  setLocale(outcome.locale);
                  setLocaleError(outcome.error);
                });
              }}
            >
              {localeOptions.map((code) => (
                <option key={code} value={code}>
                  {code === 'en-US' ? 'English (en-US)' : code === 'th-TH' ? 'Thai (th-TH)' : code}
                </option>
              ))}
            </select>
            {localeError ? (
              <span role="alert" className="cms-hint" style={{ color: 'var(--danger-ink)' }}>
                {localeError}
              </span>
            ) : null}
          </div>

          <div className="cms-field">
            <div className="cms-field-row">
              <label htmlFor={`${formId}-meta-title`} className="cms-label">
                SEO title
              </label>
              <span className="cms-hint">{metaTitle.length}/70</span>
            </div>
            <input
              id={`${formId}-meta-title`}
              type="text"
              maxLength={70}
              className="cms-input"
              value={metaTitle}
              onChange={(e) => setMetaTitle(e.target.value)}
              placeholder="Search result title"
            />
          </div>

          <div className="cms-field">
            <div className="cms-field-row">
              <label htmlFor={`${formId}-meta-desc`} className="cms-label">
                SEO description
              </label>
              <span className="cms-hint">{metaDescription.length}/160</span>
            </div>
            <textarea
              id={`${formId}-meta-desc`}
              maxLength={160}
              rows={3}
              className="cms-textarea"
              value={metaDescription}
              onChange={(e) => setMetaDescription(e.target.value)}
              placeholder="Short summary for search engines"
            />
          </div>

          <div className="cms-field">
            <label htmlFor={`${formId}-canonical`} className="cms-label">
              Canonical URL
            </label>
            <input
              id={`${formId}-canonical`}
              type="url"
              className="cms-input"
              value={canonicalUrl}
              onChange={(e) => setCanonicalUrl(e.target.value)}
              placeholder="https://example.com/article"
            />
          </div>
        </aside>
      </div>
    </section>
  );
}
