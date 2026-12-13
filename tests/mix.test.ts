import { describe, expect, it } from 'vitest';
import { blendDab, createSmudgeCarry, dabFalloff, dabRect, smudgeDab } from '@/engine/mix';

function solid(width: number, height: number, rgba: [number, number, number, number]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data.set(rgba, i * 4);
  }
  return data;
}

function regionOf(layer: Uint8ClampedArray, layerWidth: number, rect: ReturnType<typeof dabRect>) {
  const width = rect.x1 - rect.x0;
  const height = rect.y1 - rect.y0;
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const src = ((rect.y0 + y) * layerWidth + rect.x0 + x) * 4;
      out.set(layer.subarray(src, src + 4), (y * width + x) * 4);
    }
  }
  return out;
}

function writeBack(
  layer: Uint8ClampedArray,
  layerWidth: number,
  rect: ReturnType<typeof dabRect>,
  region: Uint8ClampedArray,
) {
  const width = rect.x1 - rect.x0;
  const height = rect.y1 - rect.y0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const src = (y * width + x) * 4;
      layer.set(region.subarray(src, src + 4), ((rect.y0 + y) * layerWidth + rect.x0 + x) * 4);
    }
  }
}

describe('dabFalloff', () => {
  it('中心で 1、縁の外で 0', () => {
    expect(dabFalloff(0, 0, 10)).toBe(1);
    expect(dabFalloff(10, 0, 10)).toBe(0);
    expect(dabFalloff(20, 0, 10)).toBe(0);
    expect(dabFalloff(5, 0, 10)).toBeCloseTo(0.75);
  });

  it('半径 0 では効かない', () => {
    expect(dabFalloff(0, 0, 0)).toBe(0);
  });
});

describe('dabRect', () => {
  it('レイヤーからはみ出した部分を切り詰める', () => {
    const rect = dabRect(2, 3, 10, 100, 100);
    expect(rect.left).toBe(-3);
    expect(rect.top).toBe(-2);
    expect(rect.x0).toBe(0);
    expect(rect.y0).toBe(0);
    expect(rect.x1).toBe(7);
    expect(rect.y1).toBe(8);
  });
});

describe('smudgeDab', () => {
  it('最初の 1 回は色を拾うだけで絵を変えない', () => {
    const layer = solid(20, 20, [255, 0, 0, 255]);
    const rect = dabRect(10, 10, 8, 20, 20);
    const region = regionOf(layer, 20, rect);
    const original = region.slice();
    const carry = createSmudgeCarry(8);
    smudgeDab(region, rect, 10, 10, carry, 0.8);
    expect(region).toEqual(original);
    expect(carry.empty).toBe(false);
  });

  it('引きずった色が次の場所へ伸びる', () => {
    // 左半分が赤、右半分が青
    const width = 40;
    const layer = solid(width, 20, [0, 0, 255, 255]);
    for (let y = 0; y < 20; y++) {
      for (let x = 0; x < 20; x++) {
        layer.set([255, 0, 0, 255], (y * width + x) * 4);
      }
    }
    const carry = createSmudgeCarry(10);
    for (const cx of [12, 16, 20, 24]) {
      const rect = dabRect(cx, 10, 10, width, 20);
      const region = regionOf(layer, width, rect);
      smudgeDab(region, rect, cx, 10, carry, 0.8);
      writeBack(layer, width, rect, region);
    }
    // 右側（もとは青）の中心に赤が入り込んでいる
    const index = (10 * width + 24) * 4;
    expect(layer[index]).toBeGreaterThan(60);
    expect(layer[index + 2]).toBeLessThan(255);
  });

  it('効きの掛け率が 0 の画素は変えない', () => {
    const width = 30;
    const layer = solid(width, 20, [0, 0, 255, 255]);
    for (let y = 0; y < 20; y++) {
      for (let x = 0; x < 10; x++) {
        layer.set([255, 0, 0, 255], (y * width + x) * 4);
      }
    }
    const carry = createSmudgeCarry(10);
    for (const cx of [8, 14]) {
      const rect = dabRect(cx, 10, 10, width, 20);
      const region = regionOf(layer, width, rect);
      smudgeDab(region, rect, cx, 10, carry, 0.9, () => 0);
      writeBack(layer, width, rect, region);
    }
    const index = (10 * width + 14) * 4;
    expect(Array.from(layer.subarray(index, index + 4))).toEqual([0, 0, 255, 255]);
  });

  it('透明なところを伸ばしても縁が黒ずまない', () => {
    const width = 30;
    const layer = new Uint8ClampedArray(width * 20 * 4);
    for (let y = 0; y < 20; y++) {
      for (let x = 0; x < 10; x++) {
        layer.set([255, 255, 255, 255], (y * width + x) * 4);
      }
    }
    const carry = createSmudgeCarry(10);
    for (const cx of [8, 12, 16]) {
      const rect = dabRect(cx, 10, 10, width, 20);
      const region = regionOf(layer, width, rect);
      smudgeDab(region, rect, cx, 10, carry, 0.8);
      writeBack(layer, width, rect, region);
    }
    for (let x = 8; x < 20; x++) {
      const index = (10 * width + x) * 4;
      if (layer[index + 3] > 10) {
        expect(layer[index]).toBeGreaterThan(240);
      }
    }
  });
});

describe('blendDab', () => {
  it('一様な色は変わらない', () => {
    const layer = solid(20, 20, [10, 200, 30, 255]);
    const rect = dabRect(10, 10, 10, 20, 20);
    const region = regionOf(layer, 20, rect);
    blendDab(region, rect, 10, 10, 1);
    for (let i = 0; i < region.length; i += 4) {
      expect(Array.from(region.subarray(i, i + 4))).toEqual([10, 200, 30, 255]);
    }
  });

  it('2 色の境目を平均の色へ寄せる', () => {
    const width = 20;
    const layer = solid(width, 20, [0, 0, 255, 255]);
    for (let y = 0; y < 20; y++) {
      for (let x = 0; x < 10; x++) {
        layer.set([255, 0, 0, 255], (y * width + x) * 4);
      }
    }
    const rect = dabRect(10, 10, 12, width, 20);
    const region = regionOf(layer, width, rect);
    blendDab(region, rect, 10, 10, 1);
    writeBack(layer, width, rect, region);
    const left = (10 * width + 9) * 4;
    const right = (10 * width + 10) * 4;
    // 赤だった所に青が、青だった所に赤が混ざる
    expect(layer[left + 2]).toBeGreaterThan(50);
    expect(layer[right]).toBeGreaterThan(50);
    // 筆の外は変わらない
    expect(Array.from(layer.subarray(0, 4))).toEqual([255, 0, 0, 255]);
  });
});
