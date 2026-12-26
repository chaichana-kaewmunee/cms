import { describe, expect, test } from 'bun:test';
import { DEFAULT_UI_THEME, validateUiThemeSettings } from './ui-theme';

describe('UI Theme Settings Validator', () => {
  test('accepts valid theme settings and normalizes hex color', () => {
    const res = validateUiThemeSettings({
      ...DEFAULT_UI_THEME,
      brandName: 'Acme Studio',
      accentColor: '#047857',
      density: 'compact',
      radius: 'sharp',
    });
    expect(res.valid).toBe(true);
    if (res.valid) {
      expect(res.settings.brandName).toBe('Acme Studio');
      expect(res.settings.accentColor).toBe('#047857');
      expect(res.settings.density).toBe('compact');
    }
  });

  test('rejects CSS injection payloads in accentColor and enum fields', () => {
    const cssInjection = validateUiThemeSettings({
      ...DEFAULT_UI_THEME,
      accentColor: '#1d4ed8; background: url(javascript:alert(1))',
    });
    expect(cssInjection.valid).toBe(false);

    const invalidEnum = validateUiThemeSettings({
      ...DEFAULT_UI_THEME,
      density: 'ultra-dense" onload="alert(1)',
    });
    expect(invalidEnum.valid).toBe(false);
  });

  test('rejects empty or excessively long brandName', () => {
    expect(validateUiThemeSettings({ ...DEFAULT_UI_THEME, brandName: '   ' }).valid).toBe(false);
    expect(
      validateUiThemeSettings({ ...DEFAULT_UI_THEME, brandName: 'A'.repeat(61) }).valid
    ).toBe(false);
  });
});
