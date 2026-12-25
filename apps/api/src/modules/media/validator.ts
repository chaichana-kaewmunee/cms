export type AllowedMediaMime = 'image/png' | 'image/jpeg' | 'image/webp' | 'application/pdf';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export function detectMediaMime(bytes: Uint8Array): AllowedMediaMime | null {
  if (bytes.length < 4) return null;

  // PNG: 89 50 4E 47
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // PDF: 25 50 44 46 (%PDF)
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    return 'application/pdf';
  }
  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
}

export function validateMediaUpload(
  bytes: Uint8Array
): { valid: true; mime: AllowedMediaMime } | { valid: false; error: string } {
  if (bytes.byteLength === 0) {
    return { valid: false, error: 'Empty file' };
  }
  if (bytes.byteLength > MAX_UPLOAD_BYTES) {
    return { valid: false, error: 'File exceeds 10 MB limit' };
  }
  const mime = detectMediaMime(bytes);
  if (!mime) {
    return { valid: false, error: 'Unsupported or invalid file signature' };
  }
  return { valid: true, mime };
}
