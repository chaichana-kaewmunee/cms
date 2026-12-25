import { useState } from 'react';
import type { BlockDocument, ContentBlock } from '@secure-cms/shared';

interface BlockEditorProps {
  initialDocument?: BlockDocument;
  onSave?: (doc: BlockDocument) => void;
}

export function BlockEditor({ initialDocument, onSave }: BlockEditorProps) {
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
      <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
        <button type="button" className="cms-btn" onClick={() => addBlock('heading')}>
          Add heading
        </button>
        <button type="button" className="cms-btn" onClick={() => addBlock('paragraph')}>
          Add paragraph
        </button>
        {onSave && (
          <button
            type="button"
            className="cms-btn cms-btn-primary"
            onClick={() => onSave({ schemaVersion: 1, blocks })}
            style={{ marginLeft: 'auto' }}
          >
            Save draft
          </button>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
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
    </section>
  );
}
