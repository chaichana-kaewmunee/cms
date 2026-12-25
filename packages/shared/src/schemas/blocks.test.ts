import { describe, expect, test } from 'bun:test';
import { validateBlockDocument } from './blocks';

describe('Block Document Validator', () => {
  test('accepts valid heading, paragraph, and image blocks', () => {
    const result = validateBlockDocument({
      schemaVersion: 1,
      blocks: [
        { id: 'b1', type: 'heading', data: { text: 'Hello', level: 1 } },
        { id: 'b2', type: 'paragraph', data: { text: 'World' } },
        {
          id: 'b3',
          type: 'image',
          data: { mediaId: '550e8400-e29b-41d4-a716-446655440000', alt: 'Cover' },
        },
      ],
    });
    expect(result.valid).toBe(true);
  });

  test('rejects disallowed block types (e.g. raw_html or script)', () => {
    const result = validateBlockDocument({
      schemaVersion: 1,
      blocks: [{ id: 'b1', type: 'raw_html', data: { html: '<script>alert(1)</script>' } }],
    });
    expect(result.valid).toBe(false);
  });

  test('rejects unsupported schemaVersion', () => {
    const result = validateBlockDocument({ schemaVersion: 2, blocks: [] });
    expect(result.valid).toBe(false);
  });
});
