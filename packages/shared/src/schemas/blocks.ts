export const ALLOWED_BLOCK_TYPES = ['heading', 'paragraph', 'image'] as const;
export type AllowedBlockType = (typeof ALLOWED_BLOCK_TYPES)[number];

export const MAX_BLOCKS_PER_DOCUMENT = 200;
export const MAX_TEXT_LENGTH = 20_000;

export interface HeadingBlock {
  id: string;
  type: 'heading';
  data: {
    text: string;
    level: 1 | 2 | 3 | 4 | 5 | 6;
  };
}

export interface ParagraphBlock {
  id: string;
  type: 'paragraph';
  data: {
    text: string;
  };
}

export interface ImageBlock {
  id: string;
  type: 'image';
  data: {
    mediaId: string;
    alt: string;
  };
}

export type ContentBlock = HeadingBlock | ParagraphBlock | ImageBlock;

export interface BlockDocument {
  schemaVersion: 1;
  blocks: ContentBlock[];
}

export type BlockValidationResult =
  | { valid: true; document: BlockDocument }
  | { valid: false; error: string };

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function validateBlockDocument(input: unknown): BlockValidationResult {
  if (!input || typeof input !== 'object') {
    return { valid: false, error: 'Document must be an object' };
  }

  const doc = input as Record<string, unknown>;
  if (doc.schemaVersion !== 1) {
    return { valid: false, error: 'Unsupported schemaVersion (expected 1)' };
  }

  if (!Array.isArray(doc.blocks)) {
    return { valid: false, error: 'blocks must be an array' };
  }

  if (doc.blocks.length > MAX_BLOCKS_PER_DOCUMENT) {
    return {
      valid: false,
      error: `Document exceeds maximum of ${MAX_BLOCKS_PER_DOCUMENT} blocks`,
    };
  }

  const validatedBlocks: ContentBlock[] = [];

  for (let i = 0; i < doc.blocks.length; i++) {
    const raw = doc.blocks[i];
    if (!raw || typeof raw !== 'object') {
      return { valid: false, error: `Block at index ${i} must be an object` };
    }

    const block = raw as Record<string, unknown>;
    if (typeof block.id !== 'string' || block.id.trim().length === 0) {
      return { valid: false, error: `Block at index ${i} requires a non-empty id` };
    }

    if (
      typeof block.type !== 'string' ||
      !ALLOWED_BLOCK_TYPES.includes(block.type as AllowedBlockType)
    ) {
      return {
        valid: false,
        error: `Block at index ${i} has disallowed type: ${String(block.type)}`,
      };
    }

    if (!block.data || typeof block.data !== 'object') {
      return { valid: false, error: `Block at index ${i} requires a data object` };
    }

    const data = block.data as Record<string, unknown>;

    if (block.type === 'heading') {
      if (typeof data.text !== 'string' || data.text.length > MAX_TEXT_LENGTH) {
        return { valid: false, error: `Heading block ${block.id} has invalid text` };
      }
      const level = data.level;
      if (
        typeof level !== 'number' ||
        !Number.isInteger(level) ||
        level < 1 ||
        level > 6
      ) {
        return { valid: false, error: `Heading block ${block.id} level must be 1-6` };
      }
      validatedBlocks.push({
        id: block.id,
        type: 'heading',
        data: { text: data.text, level: level as 1 | 2 | 3 | 4 | 5 | 6 },
      });
    } else if (block.type === 'paragraph') {
      if (typeof data.text !== 'string' || data.text.length > MAX_TEXT_LENGTH) {
        return { valid: false, error: `Paragraph block ${block.id} has invalid text` };
      }
      validatedBlocks.push({
        id: block.id,
        type: 'paragraph',
        data: { text: data.text },
      });
    } else if (block.type === 'image') {
      if (typeof data.mediaId !== 'string' || !UUID_REGEX.test(data.mediaId)) {
        return { valid: false, error: `Image block ${block.id} requires a valid mediaId UUID` };
      }
      if (typeof data.alt !== 'string' || data.alt.length > 500) {
        return { valid: false, error: `Image block ${block.id} has invalid alt text` };
      }
      validatedBlocks.push({
        id: block.id,
        type: 'image',
        data: { mediaId: data.mediaId, alt: data.alt },
      });
    }
  }

  return {
    valid: true,
    document: { schemaVersion: 1, blocks: validatedBlocks },
  };
}
