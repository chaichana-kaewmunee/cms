import { describe, expect, test } from 'bun:test';
import { switchEditorLocale } from './locale-switch';

describe('F-11: Locale switch consistency', () => {
  test('rolls back locale when loading the target localization fails (false result)', async () => {
    const outcome = await switchEditorLocale('en-US', 'th-TH', async () => false);
    expect(outcome.ok).toBe(false);
    expect(outcome.locale).toBe('en-US');
    expect(outcome.error).toContain('wrong-locale content');
  });

  test('rolls back locale when loading throws', async () => {
    const outcome = await switchEditorLocale('en-US', 'th-TH', async () => {
      throw new Error('network error');
    });
    expect(outcome.ok).toBe(false);
    expect(outcome.locale).toBe('en-US');
    expect(outcome.error).not.toBeNull();
  });

  test('adopts the new locale only after successful load', async () => {
    const outcome = await switchEditorLocale('en-US', 'th-TH', async () => true);
    expect(outcome.ok).toBe(true);
    expect(outcome.locale).toBe('th-TH');
    expect(outcome.error).toBeNull();
  });
});
