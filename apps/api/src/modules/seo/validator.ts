const LOCALE_REGEX = /^[a-z]{2}(-[A-Z]{2})?$/;
const ALLOWED_ROBOTS = new Set([
  'index,follow',
  'noindex,follow',
  'index,nofollow',
  'noindex,nofollow',
]);

export function isValidLocaleCode(locale: string): boolean {
  return LOCALE_REGEX.test(locale);
}

export interface SeoInput {
  metaTitle: string;
  metaDescription: string;
  canonicalUrl?: string | null;
  robots?: string;
}

export function validateSeoMetadata(
  input: SeoInput
): { valid: true } | { valid: false; error: string } {
  if (!input.metaTitle || input.metaTitle.length > 70) {
    return { valid: false, error: 'metaTitle must be 1-70 characters' };
  }
  if (!input.metaDescription || input.metaDescription.length > 160) {
    return { valid: false, error: 'metaDescription must be 1-160 characters' };
  }
  if (input.canonicalUrl) {
    try {
      const url = new URL(input.canonicalUrl);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        return { valid: false, error: 'canonicalUrl must use http or https' };
      }
    } catch {
      return { valid: false, error: 'canonicalUrl must be a valid URL' };
    }
  }
  if (input.robots && !ALLOWED_ROBOTS.has(input.robots)) {
    return { valid: false, error: 'Invalid robots directive' };
  }
  return { valid: true };
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function buildSitemapXml(
  entries: Array<{ loc: string; lastmod?: string }>
): string {
  const urls = entries
    .map((e) => {
      const loc = `<loc>${escapeXml(e.loc)}</loc>`;
      const lastmod = e.lastmod ? `<lastmod>${escapeXml(e.lastmod)}</lastmod>` : '';
      return `<url>${loc}${lastmod}</url>`;
    })
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`;
}
