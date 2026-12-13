import { describe, expect, it } from 'vitest';
import {
  BRUSH_CATEGORIES,
  categoryInfoOf,
  categoryOrderOf,
  groupByCategory,
} from '@/engine/brushCategories';
import { BUILTIN_BRUSH_SPECS } from '@/engine/brushes';
import type { BrushCategory } from '@/engine/brush';

describe('BRUSH_CATEGORIES', () => {
  it('id が重複していない', () => {
    const ids = BRUSH_CATEGORIES.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('見出しと説明がどれも入っている', () => {
    for (const entry of BRUSH_CATEGORIES) {
      expect(entry.label.length).toBeGreaterThan(0);
      expect(entry.note.length).toBeGreaterThan(0);
    }
  });
});

describe('categoryInfoOf', () => {
  it('カテゴリの見出しを返す', () => {
    expect(categoryInfoOf('pen').label).toBe('ペン');
    expect(categoryInfoOf('brush').label).toBe('筆');
    expect(categoryInfoOf('spray').label).toBe('スプレー');
  });

  // 古い保存データのブラシはカテゴリを持たない
  it('カテゴリを持たないブラシは「読み込んだブラシ」として扱う', () => {
    expect(categoryInfoOf(undefined).id).toBe('imported');
    expect(categoryInfoOf('bogus' as BrushCategory).id).toBe('imported');
  });
});

describe('categoryOrderOf', () => {
  it('一覧の並び順の番号を返す', () => {
    expect(categoryOrderOf('basic')).toBe(0);
    expect(categoryOrderOf('pen')).toBeLessThan(categoryOrderOf('spray'));
  });

  it('知らないカテゴリは末尾に回す', () => {
    expect(categoryOrderOf(undefined)).toBe(categoryOrderOf('imported'));
  });
});

describe('groupByCategory', () => {
  it('カテゴリの順にまとめる', () => {
    const groups = groupByCategory([
      { id: 'a', category: 'spray' as BrushCategory },
      { id: 'b', category: 'pen' as BrushCategory },
      { id: 'c', category: 'pen' as BrushCategory },
    ]);
    expect(groups.map((group) => group.info.id)).toEqual(['pen', 'spray']);
    expect(groups[0].items.map((item) => item.id)).toEqual(['b', 'c']);
  });

  it('中身のないカテゴリは返さない', () => {
    const groups = groupByCategory([{ id: 'a', category: 'pen' as BrushCategory }]);
    expect(groups).toHaveLength(1);
  });

  it('カテゴリを持たないブラシは「読み込んだブラシ」にまとまる', () => {
    const groups = groupByCategory([{ id: 'a' }, { id: 'b', category: 'pen' as BrushCategory }]);
    expect(groups.map((group) => group.info.id)).toEqual(['pen', 'imported']);
  });
});

describe('組み込みブラシのカテゴリ', () => {
  it('どのブラシもカテゴリを持っている', () => {
    for (const brush of BUILTIN_BRUSH_SPECS) {
      expect(brush.category, brush.name).toBeTruthy();
    }
  });

  it('組み込みブラシに「読み込んだブラシ」は使わない', () => {
    for (const brush of BUILTIN_BRUSH_SPECS) {
      expect(brush.category, brush.name).not.toBe('imported');
    }
  });

  // 一覧はこの並びのままカテゴリごとに区切って出すので、
  // 並びが混ざっていると同じ見出しが二度出てしまう
  it('一覧の並びがカテゴリの順にそろっている', () => {
    const orders = BUILTIN_BRUSH_SPECS.map((brush) => categoryOrderOf(brush.category));
    expect(orders).toEqual([...orders].sort((a, b) => a - b));
  });

  it('ペン・筆・スプレーはそれぞれ 2 本以上ある', () => {
    for (const category of ['pen', 'brush', 'spray'] as BrushCategory[]) {
      const matched = BUILTIN_BRUSH_SPECS.filter((brush) => brush.category === category);
      expect(matched.length, category).toBeGreaterThanOrEqual(2);
    }
  });

  it('使われていないカテゴリの見出しがない（imported を除く）', () => {
    const used = new Set(BUILTIN_BRUSH_SPECS.map((brush) => brush.category));
    for (const entry of BRUSH_CATEGORIES) {
      if (entry.id === 'imported') {
        continue;
      }
      expect(used.has(entry.id), entry.label).toBe(true);
    }
  });
});
