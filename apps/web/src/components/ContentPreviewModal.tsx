import { useEffect, useRef } from 'react';
import type { BlockDocument } from '@secure-cms/shared';
import { API_BASE } from '../services/api';

interface ContentPreviewModalProps {
  orgId?: string;
  preview: {
    title: string;
    slug: string;
    locale: string;
    document: BlockDocument | null;
  } | null;
  onClose: () => void;
}

export function ContentPreviewModal({ orgId, preview, onClose }: ContentPreviewModalProps) {
  const modalRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!preview) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'Tab' && modalRef.current) {
        const focusable = Array.from(
          modalRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusable.length === 0) return;
        const first = focusable[0]!;
        const last = focusable[focusable.length - 1]!;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      previousFocus?.focus?.();
    };
  }, [preview, onClose]);

  if (!preview) return null;

  return (
    <div
      className="cms-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={modalRef}
        className="cms-modal cms-modal-lg"
        role="dialog"
        aria-modal="true"
        aria-labelledby="preview-modal-title"
      >
        <div className="cms-field-row" style={{ marginBottom: 16 }}>
          <div>
            <h2 id="preview-modal-title" className="cms-modal-title" style={{ marginBottom: 2 }}>
              {preview.title}
            </h2>
            <span className="cms-hint">
              Public endpoint: /{preview.locale}/{preview.slug}
            </span>
          </div>
          <button ref={closeRef} type="button" className="cms-btn cms-btn-sm" onClick={onClose}>
            Close preview
          </button>
        </div>

        <article
          style={{
            borderTop: '1px solid var(--border-subtle)',
            paddingTop: 16,
            fontFamily: 'var(--font-editorial)',
            lineHeight: 1.7,
          }}
        >
          {!preview.document || preview.document.blocks.length === 0 ? (
            <p style={{ color: 'var(--ink-muted)', fontFamily: 'var(--font-ui)' }}>
              This published revision has no content blocks.
            </p>
          ) : (
            preview.document.blocks.map((block) => {
              if (block.type === 'heading') {
                const Tag = (`h${block.data.level}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6');
                return (
                  <Tag key={block.id} style={{ marginTop: '1.25em', marginBottom: '0.5em' }}>
                    {block.data.text}
                  </Tag>
                );
              }
              if (block.type === 'paragraph') {
                return (
                  <p key={block.id} style={{ margin: '0 0 1em', maxWidth: '70ch' }}>
                    {block.data.text}
                  </p>
                );
              }
              return (
                <figure
                  key={block.id}
                  style={{
                    margin: '1em 0',
                    padding: 12,
                    background: 'var(--bg-subtle)',
                    borderRadius: 6,
                    fontFamily: 'var(--font-ui)',
                    fontSize: '0.875rem',
                  }}
                >
                  <img
                    src={`${API_BASE}/api/v1/media/${block.data.mediaId}${orgId ? `?orgId=${encodeURIComponent(orgId)}` : ''}`}
                    alt={block.data.alt}
                    loading="lazy"
                    style={{
                      display: 'block',
                      maxWidth: '100%',
                      maxHeight: 360,
                      borderRadius: 4,
                      marginBottom: 8,
                    }}
                  />
                  <figcaption style={{ color: 'var(--ink-muted)' }}>
                    {block.data.alt} (<code className="cms-code">{block.data.mediaId}</code>)
                  </figcaption>
                </figure>
              );
            })
          )}
        </article>
      </div>
    </div>
  );
}
