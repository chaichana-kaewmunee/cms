import {
  DEFAULT_UI_THEME,
  validateUiThemeSettings,
  type UiColorMode,
  type UiDensity,
  type UiFontScale,
  type UiThemeSettings,
} from '@secure-cms/shared';

const PERSONAL_PREFS_KEY = 'cms_personal_ui_v1';

export interface PersonalUiOverrides {
  colorMode?: UiColorMode;
  density?: UiDensity;
  fontScale?: UiFontScale;
  sidebarCollapsed?: boolean;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex.slice(1) : '1d4ed8';
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return [r, g, b];
}

function darkenHex(hex: string, factor = 0.16): string {
  const [r, g, b] = parseHexRgb(hex);
  const dr = Math.max(0, Math.round(r * (1 - factor)));
  const dg = Math.max(0, Math.round(g * (1 - factor)));
  const db = Math.max(0, Math.round(b * (1 - factor)));
  return `#${[dr, dg, db].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = parseHexRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Calculates WCAG 2.2 contrast ratio between the given hex background and white (#FFFFFF) button text.
 */
export function getContrastWithWhite(hex: string): number {
  const [r, g, b] = parseHexRgb(hex).map((channel) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const whiteLuminance = 1.0;
  return Number(((whiteLuminance + 0.05) / (luminance + 0.05)).toFixed(2));
}

export function resolveEffectiveColorMode(mode: UiColorMode): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') return mode;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export function applyUiThemeToDom(rawSettings: UiThemeSettings): void {
  if (typeof document === 'undefined') return;

  const check = validateUiThemeSettings(rawSettings);
  const settings = check.valid ? check.settings : DEFAULT_UI_THEME;

  const root = document.documentElement;
  const resolvedMode = resolveEffectiveColorMode(settings.colorMode);

  root.dataset.theme = resolvedMode;
  root.dataset.sidebarStyle = settings.sidebarStyle;
  root.dataset.sidebarPos = settings.sidebarPosition;
  root.dataset.density = settings.density;
  root.dataset.radius = settings.radius;
  root.dataset.uiFont = settings.uiFont;
  root.dataset.editorialFont = settings.editorialFont;
  root.dataset.fontScale = settings.fontScale;
  root.dataset.workspaceWidth = settings.workspaceWidth;

  root.style.setProperty('--accent-primary', settings.accentColor);
  root.style.setProperty('--accent-hover', darkenHex(settings.accentColor, 0.16));
  root.style.setProperty(
    '--accent-subtle',
    hexToRgba(settings.accentColor, resolvedMode === 'dark' ? 0.2 : 0.1)
  );
  root.style.setProperty(
    '--accent-border',
    hexToRgba(settings.accentColor, resolvedMode === 'dark' ? 0.4 : 0.28)
  );
}

export function loadPersonalOverrides(): PersonalUiOverrides {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PERSONAL_PREFS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as PersonalUiOverrides;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function savePersonalOverrides(prefs: PersonalUiOverrides): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PERSONAL_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore restricted storage modes
  }
}

export function clearPersonalOverrides(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PERSONAL_PREFS_KEY);
  } catch {
    // Ignore restricted storage modes
  }
}

export function exportThemeCssSnippet(settings: UiThemeSettings): string {
  return `:root {
  /* ${settings.brandName} — Headless Design Tokens */
  --cms-accent-primary: ${settings.accentColor};
  --cms-accent-hover: ${darkenHex(settings.accentColor, 0.16)};
  --cms-radius: ${settings.radius === 'sharp' ? '0px' : settings.radius === 'rounded' ? '12px' : '8px'};
  --cms-font-scale: ${settings.fontScale === 'sm' ? '15px' : settings.fontScale === 'lg' ? '17px' : '16px'};
}`;
}
