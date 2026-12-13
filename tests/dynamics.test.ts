import { describe, expect, it } from 'vitest';
import {
  NO_DYNAMICS,
  dynamicsOpacityScale,
  dynamicsSizeScale,
  hasDynamics,
  speedAmount,
  tiltAmount,
  type BrushDynamics,
} from '@/engine/dynamics';

const input = { tilt: 1, speed: 1, random: 1 };

function only(target: 'size' | 'opacity', key: 'tilt' | 'speed' | 'random'): BrushDynamics {
  return {
    ...NO_DYNAMICS,
    [target]: { ...NO_DYNAMICS[target], [key]: true },
  };
}

describe('tiltAmount', () => {
  it('垂直なら 0、寝かせきると 1 に近い', () => {
    expect(tiltAmount(0, 0)).toBe(0);
    expect(tiltAmount(90, 0)).toBeGreaterThan(0.99);
    expect(tiltAmount(45, 0)).toBeCloseTo(0.5, 2);
  });

  it('値が無いときは 0', () => {
    expect(tiltAmount(undefined, undefined)).toBe(0);
    expect(tiltAmount(Number.NaN, 0)).toBe(0);
  });

  it('向きに関係なく倒れ具合だけを見る', () => {
    expect(tiltAmount(-30, 0)).toBeCloseTo(tiltAmount(30, 0));
    expect(tiltAmount(0, 30)).toBeCloseTo(tiltAmount(30, 0));
  });
});

describe('speedAmount', () => {
  it('速さを 0〜1 に収める', () => {
    expect(speedAmount(0, 10)).toBe(0);
    expect(speedAmount(15, 10)).toBeCloseTo(0.5);
    expect(speedAmount(1000, 10)).toBe(1);
  });

  it('時間が 0 のときは動いていれば最大', () => {
    expect(speedAmount(5, 0)).toBe(1);
    expect(speedAmount(0, 0)).toBe(0);
  });
});

describe('dynamicsSizeScale / dynamicsOpacityScale', () => {
  it('影響元を使わなければ 1', () => {
    expect(dynamicsSizeScale(NO_DYNAMICS, input)).toBe(1);
    expect(dynamicsOpacityScale(NO_DYNAMICS, input)).toBe(1);
    expect(hasDynamics(NO_DYNAMICS)).toBe(false);
  });

  it('傾けると太く、薄くなる', () => {
    expect(dynamicsSizeScale(only('size', 'tilt'), input)).toBeCloseTo(2);
    expect(dynamicsOpacityScale(only('opacity', 'tilt'), input)).toBeCloseTo(0.4);
    expect(dynamicsSizeScale(only('size', 'tilt'), { ...input, tilt: 0 })).toBe(1);
  });

  it('速いと細くなる', () => {
    expect(dynamicsSizeScale(only('size', 'speed'), input)).toBeCloseTo(0.4);
    expect(dynamicsSizeScale(only('size', 'speed'), { ...input, speed: 0.5 })).toBeCloseTo(0.7);
  });

  it('ランダムは乱数に応じて半分まで下がる', () => {
    expect(dynamicsSizeScale(only('size', 'random'), { ...input, random: 0 })).toBe(1);
    expect(dynamicsSizeScale(only('size', 'random'), input)).toBeCloseTo(0.5);
  });

  it('サイズの設定は不透明度に効かない', () => {
    const dynamics = only('size', 'tilt');
    expect(hasDynamics(dynamics)).toBe(true);
    expect(dynamicsOpacityScale(dynamics, input)).toBe(1);
  });

  it('複数の影響元は掛け合わせる', () => {
    const dynamics: BrushDynamics = {
      ...NO_DYNAMICS,
      size: { tilt: true, speed: true, random: false },
    };
    expect(dynamicsSizeScale(dynamics, input)).toBeCloseTo(0.8);
  });
});
