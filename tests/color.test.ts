import { describe, expect, it } from 'vitest';
import { rgbToHsv, hsvToHex, hexToHsv, interpolateColors, approximateColors } from '@/util/color';

describe('rgbToHsv', () => {
  it('純色を変換する', () => {
    expect(rgbToHsv(255, 0, 0)).toEqual({ h: 0, s: 1, v: 1 });
    expect(rgbToHsv(0, 255, 0)).toEqual({ h: 120, s: 1, v: 1 });
    expect(rgbToHsv(0, 0, 255)).toEqual({ h: 240, s: 1, v: 1 });
  });

  it('無彩色は彩度 0 になる', () => {
    expect(rgbToHsv(0, 0, 0)).toEqual({ h: 0, s: 0, v: 0 });
    expect(rgbToHsv(255, 255, 255)).toEqual({ h: 0, s: 0, v: 1 });
    expect(rgbToHsv(128, 128, 128).s).toBe(0);
  });

  it('hex との往復が一致する', () => {
    const hex = '#3fa7d6';
    expect(hsvToHex(hexToHsv(hex)!)).toBe(hex);
  });
});

describe('interpolateColors', () => {
  it('2色の両端を含み、中間は補間される', () => {
    const result = interpolateColors(['#000000', '#ffffff'], 3);
    expect(result[0]).toBe('#000000');
    expect(result[2]).toBe('#ffffff');
    expect(result[1]).toBe('#808080');
  });

  it('3色を通る区分線形補間になる', () => {
    const result = interpolateColors(['#ff0000', '#00ff00', '#0000ff'], 5);
    expect(result[0]).toBe('#ff0000');
    expect(result[2]).toBe('#00ff00');
    expect(result[4]).toBe('#0000ff');
  });

  it('停止色が1つ以下なら count に丸めてそのまま返す', () => {
    expect(interpolateColors(['#123456'], 4)).toEqual(['#123456']);
  });
});

describe('approximateColors', () => {
  it('色相方向にずらした候補を返す', () => {
    const color = { h: 180, s: 0.5, v: 0.5 };
    const result = approximateColors(color, 'h', 5, 30);
    expect(result).toHaveLength(5);
    expect(result[2].h).toBeCloseTo(180, 5);
    expect(result[0].h).toBeCloseTo(150, 5);
    expect(result[4].h).toBeCloseTo(210, 5);
  });

  it('彩度・明度は 0〜1 にクランプされる', () => {
    const color = { h: 0, s: 0.05, v: 0.95 };
    const sat = approximateColors(color, 's', 3, 50);
    const val = approximateColors(color, 'v', 3, 50);
    expect(sat[0].s).toBe(0);
    expect(val[2].v).toBe(1);
  });
});
