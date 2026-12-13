import { describe, expect, it } from 'vitest';
import { cloneDab, cloneOffset } from '@/engine/clone';
import { dabRect } from '@/engine/mix';

describe('cloneOffset', () => {
  it('コピー元から描き始めた位置を引いたずれになる', () => {
    expect(cloneOffset({ x: 10, y: 20 }, { x: 50, y: 25 })).toEqual({ x: -40, y: -5 });
  });
});

describe('cloneDab', () => {
  const width = 40;
  const height = 20;

  function makeSource() {
    // 左 10 列だけが赤、ほかは透明
    const source = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < 10; x++) {
        source.set([255, 0, 0, 255], (y * width + x) * 4);
      }
    }
    return source;
  }

  it('ずれの先にある絵を中心へ写す', () => {
    const source = makeSource();
    const rect = dabRect(30, 10, 8, width, height);
    const region = new Uint8ClampedArray((rect.x1 - rect.x0) * (rect.y1 - rect.y0) * 4);
    cloneDab(region, rect, 30, 10, source, width, height, { x: -25, y: 0 }, 1, 0.5);
    const regionWidth = rect.x1 - rect.x0;
    const center = ((10 - rect.y0) * regionWidth + (30 - rect.x0)) * 4;
    expect(Array.from(region.subarray(center, center + 4))).toEqual([255, 0, 0, 255]);
  });

  it('濃さに応じて今の絵と重ねる', () => {
    const source = makeSource();
    const rect = dabRect(30, 10, 8, width, height);
    const regionWidth = rect.x1 - rect.x0;
    const region = new Uint8ClampedArray(regionWidth * (rect.y1 - rect.y0) * 4);
    for (let i = 0; i < region.length; i += 4) {
      region.set([0, 0, 255, 255], i);
    }
    cloneDab(region, rect, 30, 10, source, width, height, { x: -25, y: 0 }, 0.5, 0.5);
    const center = ((10 - rect.y0) * regionWidth + (30 - rect.x0)) * 4;
    expect(region[center]).toBeGreaterThan(100);
    expect(region[center]).toBeLessThan(160);
    expect(region[center + 2]).toBeGreaterThan(100);
    expect(region[center + 3]).toBe(255);
  });

  it('コピー元がレイヤーの外なら何もしない', () => {
    const source = makeSource();
    const rect = dabRect(30, 10, 8, width, height);
    const region = new Uint8ClampedArray((rect.x1 - rect.x0) * (rect.y1 - rect.y0) * 4);
    cloneDab(region, rect, 30, 10, source, width, height, { x: 100, y: 0 }, 1, 0.5);
    expect(region.every((value) => value === 0)).toBe(true);
  });

  it('効きの掛け率が 0 なら写さない', () => {
    const source = makeSource();
    const rect = dabRect(30, 10, 8, width, height);
    const region = new Uint8ClampedArray((rect.x1 - rect.x0) * (rect.y1 - rect.y0) * 4);
    cloneDab(region, rect, 30, 10, source, width, height, { x: -25, y: 0 }, 1, 0.5, () => 0);
    expect(region.every((value) => value === 0)).toBe(true);
  });
});
