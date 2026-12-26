import { describe, expect, test } from 'bun:test';
import { decodeCursor, encodeCursor } from './cursor';

describe('Keyset Cursor Pagination', () => {
  test('encodes and decodes timestamp + UUID deterministically', () => {
    const id = '5e1154b7-f78b-48b6-b5ff-f8b1387eddc2';
    const ts = new Date('2026-12-26T12:00:00.000Z');
    const encoded = encodeCursor(ts, id);
    expect(decodeCursor(encoded)).toEqual({ timestamp: ts.toISOString(), id });
  });

  test('rejects malformed, oversized, or non-UUID cursors safely', () => {
    expect(decodeCursor('')).toBeNull();
    expect(decodeCursor('not-valid-base64')).toBeNull();
    expect(decodeCursor(Buffer.from('bad-date|5e1154b7-f78b-48b6-b5ff-f8b1387eddc2').toString('base64url'))).toBeNull();
    expect(decodeCursor(Buffer.from('2026-12-26T12:00:00.000Z|not-a-uuid').toString('base64url'))).toBeNull();
    expect(decodeCursor('a'.repeat(300))).toBeNull();
  });
});
