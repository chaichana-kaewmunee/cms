import { describe, expect, test } from 'bun:test';
import {
  buildSitemapXml,
  isValidLocaleCode,
  validateSeoMetadata,
} from './validator';

describe('SEO & i18n Validators', () => {
  test('validates BCP-47 locale codes', () => {
    expect(isValidLocaleCode('en-US')).toBe(true);
    expect(isValidLocaleCode('th-TH')).toBe(true);
    expect(isValidLocaleCode('en')).toBe(true);
    expect(isValidLocaleCode('en_US')).toBe(false);
    expect(isValidLocaleCode('english')).toBe(false);
  });

  test('validates SEO metadata and rejects javascript: canonical URLs', () => {
    expect(
      validateSeoMetadata({
        metaTitle: 'Secure CMS',
        metaDescription: 'A secure multi-tenant headless CMS.',
        canonicalUrl: 'https://example.com/en-US/secure-cms',
        robots: 'index,follow',
      })
    ).toEqual({ valid: true });

    const xssUrl = validateSeoMetadata({
      metaTitle: 'Secure CMS',
      metaDescription: 'Desc',
      canonicalUrl: 'javascript:alert(1)',
    });
    expect(xssUrl.valid).toBe(false);
  });

  test('escapes XML characters in sitemap', () => {
    const xml = buildSitemapXml([{ loc: 'https://example.com/?a=1&b=2' }]);
    expect(xml).toContain('<loc>https://example.com/?a=1&amp;b=2</loc>');
  });
});
