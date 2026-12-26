export type EditorLocale = 'en-US' | 'th-TH';

export interface LocaleSwitchOutcome {
  locale: EditorLocale;
  ok: boolean;
  error: string | null;
}

export async function switchEditorLocale(
  currentLocale: EditorLocale,
  nextLocale: EditorLocale,
  onLocaleChange?: (next: EditorLocale) => void | Promise<boolean | void>
): Promise<LocaleSwitchOutcome> {
  if (nextLocale === currentLocale) {
    return { locale: currentLocale, ok: true, error: null };
  }
  try {
    const result = await onLocaleChange?.(nextLocale);
    if (result === false) {
      return {
        locale: currentLocale,
        ok: false,
        error: 'Failed to load the selected locale. Save is blocked to prevent wrong-locale content.',
      };
    }
    return { locale: nextLocale, ok: true, error: null };
  } catch {
    return {
      locale: currentLocale,
      ok: false,
      error: 'Failed to load the selected locale. Save is blocked to prevent wrong-locale content.',
    };
  }
}
