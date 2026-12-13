import { describe, expect, it } from 'vitest';
import {
  clampFloatPosition,
  clampThickness,
  DEFAULT_TOOLBAR_LAYOUT,
  dockFromPoint,
  moveToolbarItem,
  normalizeToolbarLayout,
  normalizeToolbarOrder,
  TOOLBAR_ITEM_IDS,
  TOOLBAR_THICKNESS_MAX,
  TOOLBAR_THICKNESS_MIN,
  toolbarLines,
} from '@/state/toolbarLayout';
import { normalizePanelLayout } from '@/storage/persistence';
import { DEFAULT_PANEL_LAYOUT } from '@/state/store';

describe('moveToolbarItem', () => {
  const order = ['pen', 'blur', 'clone', 'liquify'] as const;

  it('取り除いたあとの並びで指定の位置へ差し込む', () => {
    expect(moveToolbarItem([...order], 'liquify', 0)).toEqual(['liquify', 'pen', 'blur', 'clone']);
    expect(moveToolbarItem([...order], 'pen', 2)).toEqual(['blur', 'clone', 'pen', 'liquify']);
  });

  it('範囲外は端に丸め、無い項目は並びを変えない', () => {
    expect(moveToolbarItem([...order], 'pen', 99)).toEqual(['blur', 'clone', 'liquify', 'pen']);
    expect(moveToolbarItem([...order], 'pen', -3)).toEqual([...order]);
    expect(moveToolbarItem([...order], 'hand', 0)).toEqual([...order]);
  });
});

describe('normalizeToolbarOrder', () => {
  it('知らない項目・重なりを落とし、欠けた項目を末尾に足す', () => {
    const order = normalizeToolbarOrder(['hand', 'bogus', 'hand', 'pen', 3]);
    expect(order.slice(0, 2)).toEqual(['hand', 'pen']);
    expect(order).toHaveLength(TOOLBAR_ITEM_IDS.length);
    expect(new Set(order).size).toBe(TOOLBAR_ITEM_IDS.length);
  });

  it('配列でなければ既定の並び', () => {
    expect(normalizeToolbarOrder(undefined)).toEqual(TOOLBAR_ITEM_IDS);
  });
});

describe('normalizeToolbarLayout', () => {
  it('壊れた値は既定値にする', () => {
    expect(normalizeToolbarLayout(null)).toEqual(DEFAULT_TOOLBAR_LAYOUT);
    expect(
      normalizeToolbarLayout({ dock: 'middle', floatX: 'a', floatY: Number.NaN, thickness: 'x' }),
    ).toEqual(DEFAULT_TOOLBAR_LAYOUT);
  });

  it('保存された配置を読み、太さは範囲に収める', () => {
    const layout = normalizeToolbarLayout({
      dock: 'float',
      floatX: 300.4,
      floatY: 40,
      order: ['fill'],
      thickness: 999,
    });
    expect(layout.dock).toBe('float');
    expect(layout.floatX).toBe(300);
    expect(layout.floatY).toBe(40);
    expect(layout.order[0]).toBe('fill');
    expect(layout.thickness).toBe(TOOLBAR_THICKNESS_MAX);
  });
});

describe('normalizePanelLayout の道具箱', () => {
  it('道具箱の配置を持たない前の版の保存は既定の配置で読む', () => {
    const layout = normalizePanelLayout({ left: ['color'], right: ['layer'] });
    expect(layout.toolbar).toEqual(DEFAULT_TOOLBAR_LAYOUT);
  });

  it('保存された道具箱の配置を引き継ぐ', () => {
    const layout = normalizePanelLayout({
      ...DEFAULT_PANEL_LAYOUT,
      toolbar: { ...DEFAULT_TOOLBAR_LAYOUT, dock: 'bottom', thickness: 100 },
    });
    expect(layout.toolbar.dock).toBe('bottom');
    expect(layout.toolbar.thickness).toBe(100);
  });
});

describe('toolbarLines / clampThickness', () => {
  it('太さに応じて 1〜3 列に折り返す', () => {
    expect(toolbarLines(TOOLBAR_THICKNESS_MIN)).toBe(1);
    expect(toolbarLines(98)).toBe(2);
    expect(toolbarLines(140)).toBe(3);
    expect(toolbarLines(TOOLBAR_THICKNESS_MAX)).toBe(3);
  });

  it('太さを範囲に収める', () => {
    expect(clampThickness(10)).toBe(TOOLBAR_THICKNESS_MIN);
    expect(clampThickness(1000)).toBe(TOOLBAR_THICKNESS_MAX);
    expect(clampThickness(80.6)).toBe(81);
  });
});

describe('dockFromPoint', () => {
  const area = { left: 0, top: 80, right: 1000, bottom: 700 };

  it('近い端に寄せる', () => {
    expect(dockFromPoint(10, 400, area)).toBe('left');
    expect(dockFromPoint(990, 400, area)).toBe('right');
    expect(dockFromPoint(500, 90, area)).toBe('top');
    expect(dockFromPoint(500, 690, area)).toBe('bottom');
  });

  it('範囲の外（上のメニューの上）でも近い端に寄せる', () => {
    expect(dockFromPoint(500, 20, area)).toBe('top');
  });

  it('どの端からも遠ければ浮かせる', () => {
    expect(dockFromPoint(500, 400, area)).toBe('float');
  });
});

describe('clampFloatPosition', () => {
  it('窓の外へ出ないように収める', () => {
    const viewport = { width: 800, height: 600 };
    const size = { width: 50, height: 300 };
    expect(clampFloatPosition(-20, -5, size, viewport)).toEqual({ x: 0, y: 0 });
    expect(clampFloatPosition(900, 500, size, viewport)).toEqual({ x: 750, y: 300 });
    expect(clampFloatPosition(100.4, 200.6, size, viewport)).toEqual({ x: 100, y: 201 });
  });
});
