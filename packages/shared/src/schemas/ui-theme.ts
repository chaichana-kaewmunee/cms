export const ALLOWED_COLOR_MODES = ['light', 'dark', 'system'] as const;
export type UiColorMode = (typeof ALLOWED_COLOR_MODES)[number];

export const ALLOWED_SIDEBAR_STYLES = ['midnight', 'slate', 'surface'] as const;
export type UiSidebarStyle = (typeof ALLOWED_SIDEBAR_STYLES)[number];

export const ALLOWED_SIDEBAR_POSITIONS = ['left', 'right'] as const;
export type UiSidebarPosition = (typeof ALLOWED_SIDEBAR_POSITIONS)[number];

export const ALLOWED_DENSITIES = ['compact', 'comfortable', 'spacious'] as const;
export type UiDensity = (typeof ALLOWED_DENSITIES)[number];

export const ALLOWED_RADII = ['sharp', 'moderate', 'rounded'] as const;
export type UiRadius = (typeof ALLOWED_RADII)[number];

export const ALLOWED_UI_FONTS = ['jakarta', 'system', 'mono'] as const;
export type UiFontFamily = (typeof ALLOWED_UI_FONTS)[number];

export const ALLOWED_EDITORIAL_FONTS = ['newsreader', 'sans', 'georgia'] as const;
export type EditorialFontFamily = (typeof ALLOWED_EDITORIAL_FONTS)[number];

export const ALLOWED_FONT_SCALES = ['sm', 'md', 'lg'] as const;
export type UiFontScale = (typeof ALLOWED_FONT_SCALES)[number];

export const ALLOWED_WORKSPACE_WIDTHS = ['focused', 'standard', 'wide'] as const;
export type UiWorkspaceWidth = (typeof ALLOWED_WORKSPACE_WIDTHS)[number];

export interface UiThemeSettings {
  brandName: string;
  brandSubtitle: string;
  accentColor: string;
  colorMode: UiColorMode;
  sidebarStyle: UiSidebarStyle;
  sidebarPosition: UiSidebarPosition;
  density: UiDensity;
  radius: UiRadius;
  uiFont: UiFontFamily;
  editorialFont: EditorialFontFamily;
  fontScale: UiFontScale;
  workspaceWidth: UiWorkspaceWidth;
  showContentStats: boolean;
}

export const DEFAULT_UI_THEME: UiThemeSettings = {
  brandName: 'Secure CMS',
  brandSubtitle: 'Headless Governance',
  accentColor: '#1d4ed8',
  colorMode: 'light',
  sidebarStyle: 'midnight',
  sidebarPosition: 'left',
  density: 'comfortable',
  radius: 'moderate',
  uiFont: 'jakarta',
  editorialFont: 'newsreader',
  fontScale: 'md',
  workspaceWidth: 'standard',
  showContentStats: true,
};

const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

function isOneOf<T extends string>(val: unknown, list: readonly T[]): val is T {
  return typeof val === 'string' && list.includes(val as T);
}

export type UiThemeValidationResult =
  | { valid: true; settings: UiThemeSettings }
  | { valid: false; error: string };

export function validateUiThemeSettings(input: unknown): UiThemeValidationResult {
  if (!input || typeof input !== 'object') {
    return { valid: false, error: 'Theme settings must be an object' };
  }

  const raw = input as Record<string, unknown>;

  if (typeof raw.brandName !== 'string') {
    return { valid: false, error: 'brandName must be a string' };
  }
  const brandName = raw.brandName.trim();
  if (brandName.length < 1 || brandName.length > 60) {
    return { valid: false, error: 'brandName must be between 1 and 60 characters' };
  }

  if (typeof raw.brandSubtitle !== 'string') {
    return { valid: false, error: 'brandSubtitle must be a string' };
  }
  const brandSubtitle = raw.brandSubtitle.trim();
  if (brandSubtitle.length > 80) {
    return { valid: false, error: 'brandSubtitle must be 80 characters or fewer' };
  }

  if (typeof raw.accentColor !== 'string' || !HEX_COLOR_REGEX.test(raw.accentColor)) {
    return { valid: false, error: 'accentColor must be a 6-digit hex color (e.g. #1d4ed8)' };
  }

  if (!isOneOf(raw.colorMode, ALLOWED_COLOR_MODES)) {
    return { valid: false, error: 'Invalid colorMode' };
  }
  if (!isOneOf(raw.sidebarStyle, ALLOWED_SIDEBAR_STYLES)) {
    return { valid: false, error: 'Invalid sidebarStyle' };
  }
  if (!isOneOf(raw.sidebarPosition, ALLOWED_SIDEBAR_POSITIONS)) {
    return { valid: false, error: 'Invalid sidebarPosition' };
  }
  if (!isOneOf(raw.density, ALLOWED_DENSITIES)) {
    return { valid: false, error: 'Invalid density' };
  }
  if (!isOneOf(raw.radius, ALLOWED_RADII)) {
    return { valid: false, error: 'Invalid radius' };
  }
  if (!isOneOf(raw.uiFont, ALLOWED_UI_FONTS)) {
    return { valid: false, error: 'Invalid uiFont' };
  }
  if (!isOneOf(raw.editorialFont, ALLOWED_EDITORIAL_FONTS)) {
    return { valid: false, error: 'Invalid editorialFont' };
  }
  if (!isOneOf(raw.fontScale, ALLOWED_FONT_SCALES)) {
    return { valid: false, error: 'Invalid fontScale' };
  }
  if (!isOneOf(raw.workspaceWidth, ALLOWED_WORKSPACE_WIDTHS)) {
    return { valid: false, error: 'Invalid workspaceWidth' };
  }
  if (typeof raw.showContentStats !== 'boolean') {
    return { valid: false, error: 'showContentStats must be a boolean' };
  }

  return {
    valid: true,
    settings: {
      brandName,
      brandSubtitle,
      accentColor: raw.accentColor.toLowerCase(),
      colorMode: raw.colorMode,
      sidebarStyle: raw.sidebarStyle,
      sidebarPosition: raw.sidebarPosition,
      density: raw.density,
      radius: raw.radius,
      uiFont: raw.uiFont,
      editorialFont: raw.editorialFont,
      fontScale: raw.fontScale,
      workspaceWidth: raw.workspaceWidth,
      showContentStats: raw.showContentStats,
    },
  };
}
