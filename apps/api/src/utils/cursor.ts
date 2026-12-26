export interface CursorValue {
  timestamp: string;
  id: string;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function encodeCursor(timestamp: Date | string, id: string): string {
  const iso = timestamp instanceof Date ? timestamp.toISOString() : new Date(timestamp).toISOString();
  return Buffer.from(`${iso}|${id}`, 'utf8').toString('base64url');
}

export function decodeCursor(raw?: string | null): CursorValue | null {
  if (!raw || raw.length > 256) return null;
  try {
    const decoded = Buffer.from(raw, 'base64url').toString('utf8');
    const sep = decoded.indexOf('|');
    if (sep <= 0) return null;
    const iso = decoded.slice(0, sep);
    const id = decoded.slice(sep + 1);
    const date = new Date(iso);
    if (Number.isNaN(date.getTime()) || !UUID_RE.test(id)) return null;
    return { timestamp: date.toISOString(), id };
  } catch {
    return null;
  }
}
