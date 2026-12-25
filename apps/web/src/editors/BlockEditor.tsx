import { useState } from 'react';
import type { BlockDocument, ContentBlock } from '@secure-cms/shared';
import { cmsApi } from '../services/api';

interface BlockEditorProps {
  orgId?: string;
  initialDocument?: BlockDocument;
  onSave?: (doc: BlockDocument, meta: { slug: string; locale: string }) => void;
}

export function BlockEditor({ orgId, initialDocument, onSave }: BlockEditorProps) {
  const [slug, setSlug] = useState('new-article');
  const [locale, setLocale] = useState<'en-US' | 'th-TH'>('en-US');
  const [metaTitle, setMetaTitle] = useState('');
  const [metaDescription, setMetaDescription] = useState('');
  const [canonicalUrl, setCanonicalUrl] = useState('');
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);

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
    setUploadStatus('Uploading...');
    const res = await cmsApi.uploadMedia(orgId, file);
    if (!res.ok) {
      setUploadStatus(res.error);
      return;
    }
    const mediaId = res.data.storageKey.split('/')[1] ?? crypto.randomUUID();
    setBlocks((prev) => [
      ...prev,
      { id: crypto.randomUUID(), type: 'image', data: { mediaId, alt: file.name } },
    ]);
    setUploadStatus(`Uploaded (${res.data.mime})`);
  };

  const updateText = (id: string, text: string) => {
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
  };

  const removeBlock = (id: string) => {
    setBlocks((prev) => prev.filter((b) => b.id !== id));
  };

  return (
    <section aria-label="Block Editor">
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" className="cms-btn" onClick={() => addBlock('heading')}>
          Add heading
        </button>
        <button type="button" className="cms-btn" onClick={() => addBlock('paragraph')}>
          Add paragraph
        </button>
        <label className="cms-btn" style={{ cursor: 'pointer' }}>
          Upload image
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            style={{ display: 'none' }}
            onChange={(e) => void handleImageUpload(e.target.files?.[0])}
          />
        </label>
        {uploadStatus && (
          <span style={{ fontSize: '0.8125rem', color: 'var(--ink-muted)' }}>{uploadStatus}</span>
        )}
        {onSave && (
          <button
            type="button"
            className="cms-btn cms-btn-primary"
            onClick={() => onSave({ schemaVersion: 1, blocks }, { slug, locale })}
            style={{ marginLeft: 'auto' }}
          >
            Save draft
          </button>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginBottom: 24 }}>
        {blocks.map((block) => (
          <div key={block.id} className="cms-block-card">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 8,
              }}
            >
              <span style={{ fontSize: '0.75rem', color: 'var(--ink-muted)', fontWeight: 500 }}>
                {block.type === 'heading'
                  ? `Heading H${block.data.level}`
                  : block.type === 'paragraph'
                    ? 'Paragraph'
                    : 'Image'}
              </span>
              <button
                type="button"
                className="cms-btn"
                style={{ padding: '4px 10px', fontSize: '0.75rem' }}
                onClick={() => removeBlock(block.id)}
              >
                Remove
              </button>
            </div>
            {block.type === 'heading' && (
              <input
                type="text"
                className="cms-block-input-heading"
                value={block.data.text}
                onChange={(e) => updateText(block.id, e.target.value)}
                placeholder="Write a heading..."
              />
            )}
            {block.type === 'paragraph' && (
              <textarea
                className="cms-block-input-body"
                value={block.data.text}
                onChange={(e) => updateText(block.id, e.target.value)}
                placeholder="Write paragraph content..."
                rows={3}
              />
            )}
            {block.type === 'image' && (
              <div style={{ fontSize: '0.875rem', color: 'var(--ink-muted)' }}>
                Media {block.data.mediaId} — {block.data.alt}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="cms-block-card" style={{ display: 'grid', gap: 12 }}>
        <h3 style={{ margin: 0, fontSize: '0.9375rem' }}>SEO & Localization</h3>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 140px', gap: 10 }}>
          <input
            type="text"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder="URL slug"
            style={{ padding: '8px 10px', border: '1px solid var(--border-subtle)', borderRadius: 6 }}
          />
          <select
            value={locale}
            onChange={(e) => setLocale(e.target.value as 'en-US' | 'th-TH')}
            style={{ padding: '8px 10px', border: '1px solid var(--border-subtle)', borderRadius: 6 }}
          >
            <option value="en-US">en-US</option>
            <option value="th-TH">th-TH</option>
          </select>
        </div>
        <input
          type="text"
          maxLength={70}
          value={metaTitle}
          onChange={(e) => setMetaTitle(e.target.value)}
          placeholder="Meta title (max 70 chars)"
          style={{ padding: '8px 10px', border: '1px solid var(--border-subtle)', borderRadius: 6 }}
        />
        <textarea
          maxLength={160}
          rows={2}
          value={metaDescription}
          onChange={(e) => setMetaDescription(e.target.value)}
          placeholder="Meta description (max 160 chars)"
          style={{ padding: '8px 10px', border: '1px solid var(--border-subtle)', borderRadius: 6 }}
        />
        <input
          type="url"
          value={canonicalUrl}
          onChange={(e) => setCanonicalUrl(e.target.value)}
          placeholder="Canonical URL (https://...)"
          style={{ padding: '8px 10px', border: '1px solid var(--border-subtle)', borderRadius: 6 }}
        />
      </div>
    </section>
  );
}
