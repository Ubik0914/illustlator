import { describe, expect, it } from 'vitest';
import { PAPER_TEXTURES, canvasWeaveAlpha, roughAlpha, softenAlpha } from '@/engine/texture';

describe('softenAlpha', () => {
  it('強さ 0 で模様が消え、1 で模様のまま', () => {
    expect(softenAlpha(100, 0)).toBe(255);
    expect(softenAlpha(100, 1)).toBe(100);
    expect(softenAlpha(0, 0.5)).toBe(128);
  });
});

describe('canvasWeaveAlpha', () => {
  it('同じ模様を毎回作り、濃淡がある', () => {
    const a = canvasWeaveAlpha(64, 8);
    const b = canvasWeaveAlpha(64, 8);
    expect(a).toEqual(b);
    expect(Math.min(...a)).toBeLessThan(150);
    expect(Math.max(...a)).toBeGreaterThan(200);
  });

  it('織り目の周期が大きさを割り切るので敷き詰めてもずれない', () => {
    const size = 64;
    const a = canvasWeaveAlpha(size, 8);
    // 左端と右端の列の平均が近い（継ぎ目に段差が無い）
    let left = 0;
    let right = 0;
    for (let y = 0; y < size; y++) {
      left += a[y * size];
      right += a[y * size + size - 1];
    }
    expect(Math.abs(left - right) / size).toBeLessThan(40);
  });
});

describe('roughAlpha', () => {
  it('凹みが散らばる', () => {
    const a = roughAlpha(64);
    expect(a).toHaveLength(64 * 64);
    const pits = a.filter((value) => value < 200).length;
    expect(pits).toBeGreaterThan(64 * 64 * 0.05);
    expect(pits).toBeLessThan(64 * 64 * 0.9);
  });
});

describe('PAPER_TEXTURES', () => {
  it('ブラシの設定となしを含み、種類が重ならない', () => {
    const kinds = PAPER_TEXTURES.map((entry) => entry.kind);
    expect(kinds).toContain('brush');
    expect(kinds).toContain('none');
    expect(new Set(kinds).size).toBe(kinds.length);
  });
});
