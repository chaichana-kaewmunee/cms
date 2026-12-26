import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const SAFE_STORAGE_KEY_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertSafeStorageKey(storageKey: string): void {
  if (!SAFE_STORAGE_KEY_RE.test(storageKey)) {
    throw new Error('Invalid media storage key format');
  }
}

function getS3Client(): Bun.S3Client | null {
  const endpoint = process.env.S3_ENDPOINT;
  if (!endpoint) {
    return null;
  }
  const accessKeyId = process.env.S3_ACCESS_KEY_ID;
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY;
  if (!accessKeyId || !secretAccessKey) {
    throw new Error(
      'S3_ENDPOINT is configured without S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY (refusing unauthenticated object storage access)'
    );
  }
  return new Bun.S3Client({
    endpoint,
    bucket: process.env.S3_BUCKET ?? 'secure-cms-media',
    region: process.env.S3_REGION ?? 'us-east-1',
    accessKeyId,
    secretAccessKey,
  });
}

/**
 * Stores uploaded media bytes using AWS SigV4-authenticated S3/MinIO when configured,
 * otherwise writes to a private local `.storage/` directory outside any public web root.
 */
export async function storeMediaObject(
  storageKey: string,
  bytes: Uint8Array,
  mimeType: string
): Promise<void> {
  assertSafeStorageKey(storageKey);

  const s3 = getS3Client();
  if (s3) {
    await s3.write(storageKey, bytes, { type: mimeType });
    return;
  }

  const baseDir = join(process.cwd(), '.storage');
  const targetPath = join(baseDir, storageKey);
  await mkdir(join(targetPath, '..'), { recursive: true });
  await writeFile(targetPath, bytes);
}

/**
 * Reads stored media bytes from S3/MinIO or local `.storage/`.
 */
export async function readMediaObject(storageKey: string): Promise<Uint8Array | null> {
  assertSafeStorageKey(storageKey);

  const s3 = getS3Client();
  if (s3) {
    const file = s3.file(storageKey);
    if (!(await file.exists())) return null;
    return new Uint8Array(await file.arrayBuffer());
  }

  const targetPath = join(process.cwd(), '.storage', storageKey);
  try {
    const buf = await readFile(targetPath);
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

/**
 * Best-effort cleanup of an uploaded object if the subsequent DB transaction rolls back.
 */
export async function deleteMediaObject(storageKey: string): Promise<void> {
  assertSafeStorageKey(storageKey);

  const s3 = getS3Client();
  if (s3) {
    await s3.delete(storageKey);
    return;
  }

  const targetPath = join(process.cwd(), '.storage', storageKey);
  await rm(targetPath, { force: true });
}
