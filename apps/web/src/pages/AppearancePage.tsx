import { useState } from 'react';
import {
  DEFAULT_UI_THEME,
  type EditorialFontFamily,
  type UiColorMode,
  type UiDensity,
  type UiFontFamily,
  type UiFontScale,
  type UiRadius,
  type UiSidebarPosition,
  type UiSidebarStyle,
  type UiThemeSettings,
  type UiWorkspaceWidth,
} from '@secure-cms/shared';
import type { NoticeMessage } from '../components/AlertBanner';
import { StatusBadge } from '../components/StatusBadge';
import {
  exportThemeCssSnippet,
  getContrastWithWhite,
  type PersonalUiOverrides,
} from '../utils/applyTheme';

const ACCENT_PRESETS = [
  { name: 'Cobalt Blue', hex: '#1d4ed8' },
  { name: 'Emerald Green', hex: '#047857' },
  { name: 'Royal Indigo', hex: '#4338ca' },
  { name: 'Slate Ink', hex: '#334155' },
  { name: 'Crimson Rose', hex: '#be123c' },
  { name: 'Deep Plum', hex: '#7e22ce' },
] as const;

interface AppearancePageProps {
  orgId: string;
  orgTheme: UiThemeSettings;
  personalPrefs: PersonalUiOverrides;
  canManageOrgTheme: boolean;
  savingOrgTheme: boolean;
  onUpdatePersonalPrefs: (next: PersonalUiOverrides) => void;
  onResetPersonalPrefs: () => void;
  onChangeOrgDraft: (next: UiThemeSettings) => void;
  onSaveOrgTheme: (next: UiThemeSettings) => Promise<void>;
  onNotify: (notice: NoticeMessage) => void;
}

export function AppearancePage({
  orgId,
  orgTheme,
  personalPrefs,
  canManageOrgTheme,
  savingOrgTheme,
  onUpdatePersonalPrefs,
  onResetPersonalPrefs,
  onChangeOrgDraft,
  onSaveOrgTheme,
  onNotify,
}: AppearancePageProps) {
  const [copiedCss, setCopiedCss] = useState(false);

  const contrastRatio = getContrastWithWhite(orgTheme.accentColor);
  const contrastPassesAA = contrastRatio >= 4.5;
  const publicThemeUrl = `${import.meta.env.VITE_API_URL ?? 'http://localhost:3000'}/api/v1/public/theme?orgId=${orgId}`;

  const updateDraft = <K extends keyof UiThemeSettings>(key: K, value: UiThemeSettings[K]) => {
    onChangeOrgDraft({ ...orgTheme, [key]: value });
  };

  const handleCopyCss = async () => {
    try {
      await navigator.clipboard.writeText(exportThemeCssSnippet(orgTheme));
      setCopiedCss(true);
      onNotify({ type: 'success', text: 'Copied CSS design tokens to clipboard.' });
    } catch {
      setCopiedCss(false);
    }
  };

  const hasPersonalOverrides =
    personalPrefs.colorMode !== undefined ||
    personalPrefs.density !== undefined ||
    personalPrefs.fontScale !== undefined;

  return (
    <>
      <div className="cms-page-header">
        <div>
          <h1 className="cms-page-title">Appearance & UX studio</h1>
          <p className="cms-page-desc">
            Tailor your personal workspace comfort or customize organization-wide branding, layout,
            and headless design tokens with live preview.
          </p>
        </div>
        <div className="cms-page-actions">
          <a href={publicThemeUrl} target="_blank" rel="noreferrer" className="cms-btn">
            Public theme JSON
          </a>
          <button type="button" className="cms-btn" onClick={() => void handleCopyCss()}>
            {copiedCss ? 'Copied CSS tokens' : 'Copy CSS variables'}
          </button>
        </div>
      </div>

      {/* 1. Personal Workspace Preferences (Available to ALL roles) */}
      <section className="cms-panel" aria-labelledby="personal-ux-heading" style={{ display: 'grid', gap: 16 }}>
        <div className="cms-field-row" style={{ flexWrap: 'wrap' }}>
          <div>
            <h2 id="personal-ux-heading" style={{ margin: 0, fontSize: '1.0625rem', fontWeight: 700 }}>
              Personal workspace preferences
            </h2>
            <p className="cms-hint" style={{ margin: '2px 0 0' }}>
              Applies immediately on this browser for your account without affecting other team
              members.
            </p>
          </div>
          {hasPersonalOverrides && (
            <button
              type="button"
              className="cms-btn cms-btn-sm"
              onClick={() => {
                onResetPersonalPrefs();
                onNotify({
                  type: 'info',
                  text: 'Restored personal preferences to organization defaults.',
                });
              }}
            >
              Use organization defaults
            </button>
          )}
        </div>

        <div className="cms-studio-grid">
          <div className="cms-field">
            <label htmlFor="personal-color-mode" className="cms-label">
              Color mode override
            </label>
            <select
              id="personal-color-mode"
              className="cms-select"
              value={personalPrefs.colorMode ?? ''}
              onChange={(e) => {
                const val = e.target.value;
                onUpdatePersonalPrefs({
                  ...personalPrefs,
                  colorMode: val ? (val as UiColorMode) : undefined,
                });
              }}
            >
              <option value="">Organization default ({orgTheme.colorMode})</option>
              <option value="light">Light mode</option>
              <option value="dark">Dark mode</option>
              <option value="system">Match OS system setting</option>
            </select>
          </div>

          <div className="cms-field">
            <label htmlFor="personal-density" className="cms-label">
              Interface density
            </label>
            <select
              id="personal-density"
              className="cms-select"
              value={personalPrefs.density ?? ''}
              onChange={(e) => {
                const val = e.target.value;
                onUpdatePersonalPrefs({
                  ...personalPrefs,
                  density: val ? (val as UiDensity) : undefined,
                });
              }}
            >
              <option value="">Organization default ({orgTheme.density})</option>
              <option value="compact">Compact (dense tables)</option>
              <option value="comfortable">Comfortable (balanced)</option>
              <option value="spacious">Spacious (relaxed reading)</option>
            </select>
          </div>

          <div className="cms-field">
            <label htmlFor="personal-font-scale" className="cms-label">
              Text size scale
            </label>
            <select
              id="personal-font-scale"
              className="cms-select"
              value={personalPrefs.fontScale ?? ''}
              onChange={(e) => {
                const val = e.target.value;
                onUpdatePersonalPrefs({
                  ...personalPrefs,
                  fontScale: val ? (val as UiFontScale) : undefined,
                });
              }}
            >
              <option value="">Organization default ({orgTheme.fontScale})</option>
              <option value="sm">Small (15px)</option>
              <option value="md">Standard (16px)</option>
              <option value="lg">Large (17px — high legibility)</option>
            </select>
          </div>
        </div>
      </section>

      {/* 2. Organization-wide Brand & Design System */}
      <section className="cms-panel" aria-labelledby="org-theme-heading" style={{ display: 'grid', gap: 20 }}>
        <div className="cms-field-row" style={{ flexWrap: 'wrap' }}>
          <div>
            <h2 id="org-theme-heading" style={{ margin: 0, fontSize: '1.0625rem', fontWeight: 700 }}>
              Organization brand & design system
            </h2>
            <p className="cms-hint" style={{ margin: '2px 0 0' }}>
              {canManageOrgTheme
                ? 'Saved to PostgreSQL for all members of this organization and exposed via /api/v1/public/theme.'
                : 'Preview mode — only organization owners (org:manage) can persist changes for the whole organization.'}
            </p>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="cms-btn cms-btn-sm"
              disabled={savingOrgTheme}
              onClick={() => onChangeOrgDraft(DEFAULT_UI_THEME)}
            >
              Reset draft to default
            </button>
            {canManageOrgTheme && (
              <button
                type="button"
                className="cms-btn cms-btn-primary"
                disabled={savingOrgTheme}
                onClick={() => void onSaveOrgTheme(orgTheme)}
              >
                {savingOrgTheme ? 'Saving theme...' : 'Save organization theme'}
              </button>
            )}
          </div>
        </div>

        <div className="cms-studio-grid">
          {/* Brand Identity */}
          <div className="cms-field">
            <label htmlFor="org-brand-name" className="cms-label">
              Workspace brand name
            </label>
            <input
              id="org-brand-name"
              type="text"
              maxLength={60}
              className="cms-input"
              value={orgTheme.brandName}
              onChange={(e) => updateDraft('brandName', e.target.value)}
            />
          </div>

          <div className="cms-field">
            <label htmlFor="org-brand-subtitle" className="cms-label">
              Workspace subtitle
            </label>
            <input
              id="org-brand-subtitle"
              type="text"
              maxLength={80}
              className="cms-input"
              value={orgTheme.brandSubtitle}
              onChange={(e) => updateDraft('brandSubtitle', e.target.value)}
            />
          </div>

          {/* Primary Accent Color + WCAG Contrast Checker */}
          <div className="cms-field" style={{ gridColumn: '1 / -1' }}>
            <div className="cms-field-row" style={{ flexWrap: 'wrap' }}>
              <label htmlFor="org-accent-hex" className="cms-label">
                Primary accent color
              </label>
              <span
                className={`cms-badge ${contrastPassesAA ? 'cms-badge-success' : 'cms-badge-warning'}`}
              >
                Contrast with white text: {contrastRatio}:1{' '}
                {contrastPassesAA ? '(WCAG AA Pass)' : '(Low contrast — prefer darker shade)'}
              </span>
            </div>

            <div className="cms-swatch-row" style={{ marginTop: 4 }}>
              {ACCENT_PRESETS.map((preset) => (
                <button
                  key={preset.hex}
                  type="button"
                  className="cms-swatch"
                  style={{ background: preset.hex }}
                  aria-label={`Select ${preset.name} (${preset.hex})`}
                  aria-pressed={orgTheme.accentColor.toLowerCase() === preset.hex}
                  onClick={() => updateDraft('accentColor', preset.hex)}
                />
              ))}

              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginLeft: 8 }}>
                <input
                  type="color"
                  aria-label="Custom accent color picker"
                  value={
                    /^#[0-9a-fA-F]{6}$/.test(orgTheme.accentColor)
                      ? orgTheme.accentColor
                      : '#1d4ed8'
                  }
                  onChange={(e) => updateDraft('accentColor', e.target.value)}
                  style={{ width: 38, height: 36, padding: 2, border: '1px solid var(--border-strong)', borderRadius: 6, cursor: 'pointer', background: 'var(--bg-surface)' }}
                />
                <input
                  id="org-accent-hex"
                  type="text"
                  maxLength={7}
                  className="cms-input"
                  style={{ width: 110, fontFamily: 'var(--font-mono)' }}
                  value={orgTheme.accentColor}
                  onChange={(e) => updateDraft('accentColor', e.target.value)}
                  placeholder="#1d4ed8"
                />
              </div>
            </div>
          </div>

          {/* Color Mode & Sidebar */}
          <div className="cms-field">
            <label htmlFor="org-color-mode" className="cms-label">
              Default color mode
            </label>
            <select
              id="org-color-mode"
              className="cms-select"
              value={orgTheme.colorMode}
              onChange={(e) => updateDraft('colorMode', e.target.value as UiColorMode)}
            >
              <option value="light">Light mode</option>
              <option value="dark">Dark mode</option>
              <option value="system">System preference</option>
            </select>
          </div>

          <div className="cms-field">
            <label htmlFor="org-sidebar-style" className="cms-label">
              Sidebar surface style
            </label>
            <select
              id="org-sidebar-style"
              className="cms-select"
              value={orgTheme.sidebarStyle}
              onChange={(e) => updateDraft('sidebarStyle', e.target.value as UiSidebarStyle)}
            >
              <option value="midnight">Midnight Navy (#0F172A)</option>
              <option value="slate">Charcoal Slate (#1E293B)</option>
              <option value="surface">Clean Bordered Surface</option>
            </select>
          </div>

          <div className="cms-field">
            <label htmlFor="org-sidebar-pos" className="cms-label">
              Sidebar position (Desktop)
            </label>
            <select
              id="org-sidebar-pos"
              className="cms-select"
              value={orgTheme.sidebarPosition}
              onChange={(e) => updateDraft('sidebarPosition', e.target.value as UiSidebarPosition)}
            >
              <option value="left">Left rail (standard)</option>
              <option value="right">Right rail</option>
            </select>
          </div>

          {/* Typography */}
          <div className="cms-field">
            <label htmlFor="org-ui-font" className="cms-label">
              Interface typeface
            </label>
            <select
              id="org-ui-font"
              className="cms-select"
              value={orgTheme.uiFont}
              onChange={(e) => updateDraft('uiFont', e.target.value as UiFontFamily)}
            >
              <option value="jakarta">Plus Jakarta Sans</option>
              <option value="system">Native System Sans</option>
              <option value="mono">Technical Monospace</option>
            </select>
          </div>

          <div className="cms-field">
            <label htmlFor="org-editorial-font" className="cms-label">
              Editorial content typeface
            </label>
            <select
              id="org-editorial-font"
              className="cms-select"
              value={orgTheme.editorialFont}
              onChange={(e) =>
                updateDraft('editorialFont', e.target.value as EditorialFontFamily)
              }
            >
              <option value="newsreader">Newsreader (Editorial Serif)</option>
              <option value="georgia">Classic Georgia Serif</option>
              <option value="sans">Match Interface Sans</option>
            </select>
          </div>

          <div className="cms-field">
            <label htmlFor="org-font-scale" className="cms-label">
              Default text scale
            </label>
            <select
              id="org-font-scale"
              className="cms-select"
              value={orgTheme.fontScale}
              onChange={(e) => updateDraft('fontScale', e.target.value as UiFontScale)}
            >
              <option value="sm">Small (15px)</option>
              <option value="md">Standard (16px)</option>
              <option value="lg">Large (17px)</option>
            </select>
          </div>

          {/* Layout, Radius & Density */}
          <div className="cms-field">
            <label htmlFor="org-radius" className="cms-label">
              Corner geometry (Border radius)
            </label>
            <select
              id="org-radius"
              className="cms-select"
              value={orgTheme.radius}
              onChange={(e) => updateDraft('radius', e.target.value as UiRadius)}
            >
              <option value="sharp">Sharp architectural (0px)</option>
              <option value="moderate">Moderate enterprise (6px / 8px)</option>
              <option value="rounded">Soft rounded (10px / 14px)</option>
            </select>
          </div>

          <div className="cms-field">
            <label htmlFor="org-density" className="cms-label">
              Default table & form density
            </label>
            <select
              id="org-density"
              className="cms-select"
              value={orgTheme.density}
              onChange={(e) => updateDraft('density', e.target.value as UiDensity)}
            >
              <option value="compact">Compact</option>
              <option value="comfortable">Comfortable</option>
              <option value="spacious">Spacious</option>
            </select>
          </div>

          <div className="cms-field">
            <label htmlFor="org-width" className="cms-label">
              Workspace container width
            </label>
            <select
              id="org-width"
              className="cms-select"
              value={orgTheme.workspaceWidth}
              onChange={(e) => updateDraft('workspaceWidth', e.target.value as UiWorkspaceWidth)}
            >
              <option value="focused">Focused (840px)</option>
              <option value="standard">Standard (1040px)</option>
              <option value="wide">Wide (1280px)</option>
            </select>
          </div>
        </div>

        <label className="cms-checkbox-label">
          <input
            type="checkbox"
            checked={orgTheme.showContentStats}
            onChange={(e) => updateDraft('showContentStats', e.target.checked)}
          />
          <span>Show content summary metric cards above the content table</span>
        </label>
      </section>

      {/* 3. Live Component & Editorial Specimen */}
      <section className="cms-panel" aria-labelledby="specimen-heading" style={{ display: 'grid', gap: 14 }}>
        <div className="cms-field-row">
          <h2 id="specimen-heading" style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>
            Live design specimen
          </h2>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <StatusBadge status="draft" />
            <StatusBadge status="in_review" />
            <StatusBadge status="published" />
          </div>
        </div>

        <div
          style={{
            padding: 16,
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-md)',
            background: 'var(--bg-canvas)',
          }}
        >
          <h3
            style={{
              margin: '0 0 6px',
              fontFamily: 'var(--font-editorial)',
              fontSize: '1.35rem',
            }}
          >
            {orgTheme.brandName} Editorial Specimen
          </h3>
          <p
            style={{
              margin: '0 0 14px',
              fontFamily: 'var(--font-editorial)',
              lineHeight: 1.65,
              maxWidth: '68ch',
            }}
          >
            Typography, spacing density, corner geometry, and primary actions update live across the
            console and can be consumed by external headless portals via the public theme endpoint.
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="cms-btn cms-btn-primary">
              Primary action
            </button>
            <button type="button" className="cms-btn">
              Secondary action
            </button>
          </div>
        </div>
      </section>
    </>
  );
}
