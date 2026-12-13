import { describe, expect, it } from 'vitest';
import { DEFAULT_GLOSS, GLOSS_BLENDS, lightOffset, normalizeGloss } from '@/engine/gloss';

describe('lightOffset', () => {
  it('0 度は右へずらす', () => {
    const { dx, dy } = lightOffset(0, 10);
    expect(dx).toBeCloseTo(10);
    expect(dy).toBeCloseTo(0);
  });

  it('90 度は下へずらす（画面の座標は下が正）', () => {
    const { dx, dy } = lightOffset(90, 10);
    expect(dx).toBeCloseTo(0);
    expect(dy).toBeCloseTo(10);
  });

  it('-45 度は右上へずらす', () => {
    const { dx, dy } = lightOffset(-45, Math.SQRT2);
    expect(dx).toBeCloseTo(1);
    expect(dy).toBeCloseTo(-1);
  });

  it('量が 0 ならずれない', () => {
    const { dx, dy } = lightOffset(123, 0);
    expect(dx).toBeCloseTo(0);
    expect(dy).toBeCloseTo(0);
  });

  it('一周すると同じ向きになる', () => {
    const a = lightOffset(30, 20);
    const b = lightOffset(390, 20);
    expect(a.dx).toBeCloseTo(b.dx);
    expect(a.dy).toBeCloseTo(b.dy);
  });
});

describe('normalizeGloss', () => {
  it('何も渡さなければ既定の光り方', () => {
    expect(normalizeGloss(undefined)).toEqual(DEFAULT_GLOSS);
    expect(normalizeGloss(null)).toEqual(DEFAULT_GLOSS);
  });

  it('書いてある値はそのまま残す', () => {
    const config = {
      color: '#ffcc00',
      intensity: 0.5,
      angle: 30,
      distance: 4,
      softness: 2,
      blend: 'overlay' as const,
    };
    expect(normalizeGloss(config)).toEqual(config);
  });

  it('強さは 0〜1 に収める', () => {
    expect(normalizeGloss({ intensity: 5 }).intensity).toBe(1);
    expect(normalizeGloss({ intensity: -1 }).intensity).toBe(0);
  });

  it('ずれとぼかしは負にならない', () => {
    expect(normalizeGloss({ distance: -10 }).distance).toBe(0);
    expect(normalizeGloss({ softness: -10 }).softness).toBe(0);
  });

  it('向きは -180〜180 に畳む', () => {
    expect(normalizeGloss({ angle: 450 }).angle).toBe(90);
    expect(normalizeGloss({ angle: -450 }).angle).toBe(-90);
    expect(normalizeGloss({ angle: 180 }).angle).toBe(180);
    expect(normalizeGloss({ angle: -180 }).angle).toBe(180);
  });

  it('知らない重ね方は既定に戻す', () => {
    expect(normalizeGloss({ blend: 'あやしい' as never }).blend).toBe(DEFAULT_GLOSS.blend);
  });

  it('用意した重ね方はすべて通す', () => {
    for (const blend of GLOSS_BLENDS) {
      expect(normalizeGloss({ blend }).blend).toBe(blend);
    }
  });

  it('数でない値や欠けた値は既定に戻す', () => {
    const broken = normalizeGloss({
      intensity: Number.NaN,
      angle: 'ななめ' as never,
      distance: undefined,
      color: '',
    });
    expect(broken).toEqual(DEFAULT_GLOSS);
  });
});
