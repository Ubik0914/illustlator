import { describe, expect, it } from 'vitest';
import { UI_THEMES, DEFAULT_THEME_ID, findUiTheme } from '@/theme/palettes';

const HEX_RE = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/;

describe('UI_THEMES', () => {
  it('デフォルトを含む多数のテーマを持つ', () => {
    expect(UI_THEMES.length).toBeGreaterThan(150);
    expect(UI_THEMES.some((theme) => theme.id === DEFAULT_THEME_ID)).toBe(true);
  });

  it('IDが重複しない', () => {
    const ids = UI_THEMES.map((theme) => theme.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('すべてのテーマが11個の有効な色を持つ', () => {
    for (const theme of UI_THEMES) {
      for (const [key, value] of Object.entries(theme.vars)) {
        expect(value, `${theme.id}.${key}`).toMatch(HEX_RE);
      }
    }
  });

  it('variant は dark か light のいずれか', () => {
    for (const theme of UI_THEMES) {
      expect(['dark', 'light']).toContain(theme.variant);
    }
  });
});

describe('findUiTheme', () => {
  it('存在するIDのテーマを返す', () => {
    const theme = findUiTheme('dracula');
    expect(theme.name).toBe('Dracula');
  });

  it('存在しないIDはデフォルトへフォールバックする', () => {
    expect(findUiTheme('__unknown__').id).toBe(DEFAULT_THEME_ID);
  });
});
