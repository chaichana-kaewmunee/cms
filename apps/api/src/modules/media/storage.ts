import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Stores uploaded media bytes.
 * Uses S3-compatible endpoint when `S3_ENDPOINT` is configured,
 * otherwise writes to a local private `.storage/` directory.
 */
export async function storeMediaObject(
  storageKey: string,
  bytes: Uint8Array,
  mimeType: string
): Promise<void> {
  const s3Endpoint = process.env.S3_ENDPOINT;
  if (s3Endpoint) {
    const bucket = process.env.S3_BUCKET ?? 'secure-cms-media';
    const res = await fetch(`${s3Endpoint}/${bucket}/${storageKey}`, {
      method: 'PUT',
      headers: { 'Content-Type': mimeType },
      body: bytes,
    });
    if (!res.ok) {
      throw new Error(`Object storage upload failed (${res.status})`);
    }
    return;
  }

  const baseDir = join(process.cwd(), '.storage');
  const targetPath = join(baseDir, storageKey);
  await mkdir(join(targetPath, '..'), { recursive: true });
  await writeFile(targetPath, bytes);
}
