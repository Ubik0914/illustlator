import { describe, expect, it } from 'vitest';
import {
  gaussianBlurRegion,
  sharpenRegion,
  addNoiseRegion,
  mosaicRegion,
  applyFilterWithinSelection,
} from '@/engine/filters';

function solidImage(size: number, r: number, g: number, b: number, a = 255): Uint8ClampedArray {
  const data = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    data.set([r, g, b, a], i * 4);
  }
  return data;
}

describe('gaussianBlurRegion', () => {
  it('一様な領域は変化しない', () => {
    const data = solidImage(6, 120, 80, 40);
    const blurred = gaussianBlurRegion(data, 6, 6, 3);
    expect(blurred[0]).toBe(120);
    expect(blurred[1]).toBe(80);
    expect(blurred[2]).toBe(40);
  });

  it('単独の点が周囲へにじむ', () => {
    const size = 9;
    const data = solidImage(size, 0, 0, 0);
    const center = ((size >> 1) * size + (size >> 1)) * 4;
    data[center] = 255;
    data[center + 1] = 255;
    data[center + 2] = 255;
    const blurred = gaussianBlurRegion(data, size, size, 4);
    expect(blurred[center]).toBeLessThan(255);
    const neighbor = center + 4;
    expect(blurred[neighbor]).toBeGreaterThan(0);
  });
});

describe('sharpenRegion', () => {
  it('一様な領域は変化しない', () => {
    const data = solidImage(6, 100, 100, 100);
    const sharpened = sharpenRegion(data, 6, 6, 100);
    expect(sharpened[0]).toBe(100);
  });

  it('透明ピクセルは変更しない', () => {
    const data = solidImage(4, 100, 100, 100, 0);
    const sharpened = sharpenRegion(data, 4, 4, 100);
    expect(Array.from(sharpened.slice(0, 4))).toEqual([100, 100, 100, 0]);
  });
});

describe('addNoiseRegion', () => {
  it('量 0 では変化しない', () => {
    const data = solidImage(4, 128, 128, 128);
    const result = addNoiseRegion(data, 0);
    expect(Array.from(result)).toEqual(Array.from(data));
  });

  it('透明ピクセルは変更しない', () => {
    const data = solidImage(4, 128, 128, 128, 0);
    const result = addNoiseRegion(data, 100);
    expect(Array.from(result)).toEqual(Array.from(data));
  });

  it('量を増やすと値が散らばる', () => {
    const data = solidImage(8, 128, 128, 128);
    const result = addNoiseRegion(data, 100);
    const unique = new Set<number>();
    for (let i = 0; i < result.length; i += 4) {
      unique.add(result[i]);
    }
    expect(unique.size).toBeGreaterThan(1);
  });
});

describe('mosaicRegion', () => {
  it('ブロック内が同一色になる', () => {
    const size = 4;
    const data = new Uint8ClampedArray(size * size * 4);
    data.set([0, 0, 0, 255], 0);
    data.set([255, 255, 255, 255], 4);
    data.set([255, 255, 255, 255], size * 4);
    data.set([0, 0, 0, 255], (size + 1) * 4);
    const result = mosaicRegion(data, size, size, 2);
    expect(result[0]).toBe(result[4]);
    expect(result[0]).toBe(result[size * 4]);
    expect(result[0]).toBe(128);
  });
});

function fakeImageData(width: number, height: number): ImageData {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) } as unknown as ImageData;
}

describe('applyFilterWithinSelection', () => {
  it('選択範囲がなければ全体に適用する', () => {
    const width = 4;
    const height = 4;
    const original = fakeImageData(width, height);
    for (let i = 0; i < width * height; i++) {
      original.data.set([100, 100, 100, 255], i * 4);
    }
    const result = applyFilterWithinSelection(original, null, 'noise', 0);
    expect(Array.from(result)).toEqual(Array.from(original.data));
  });

  it('選択範囲の外側は元の値のまま保たれる', () => {
    const width = 4;
    const height = 4;
    const original = fakeImageData(width, height);
    for (let i = 0; i < width * height; i++) {
      original.data.set([10, 20, 30, 255], i * 4);
    }
    const alpha = new Uint8Array(width * height);
    // 左半分だけを選択
    for (let y = 0; y < height; y++) {
      alpha[y * width + 0] = 255;
      alpha[y * width + 1] = 255;
    }
    const selection = { bounds: { x: 0, y: 0, width: 2, height }, alpha };
    const result = applyFilterWithinSelection(original, selection, 'mosaic', 2);
    // 右半分（選択外）は変化しない
    for (let y = 0; y < height; y++) {
      const idx = (y * width + 3) * 4;
      expect(result[idx]).toBe(10);
      expect(result[idx + 1]).toBe(20);
      expect(result[idx + 2]).toBe(30);
    }
  });
});

describe('FilterRunner', () => {
  const image = (w: number, h: number) => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      data.set([200, 100, 50, 255], i * 4);
    }
    return { data, width: w, height: h, colorSpace: 'srgb' } as ImageData;
  };

  it('Worker を作れない場所では、その場で計算して結果を返す', async () => {
    const { FilterRunner } = await import('@/engine/filterRunner');
    const runner = new FilterRunner();
    const source = image(8, 8);
    runner.setSource(source, null);
    let got: Uint8ClampedArray | null = null;
    runner.onDone((data) => {
      got = data;
    });
    runner.request('blur', 2);
    expect(got).not.toBe(null);
    expect(got!.length).toBe(source.data.length);
    runner.dispose();
  });

  it('元の絵を預ける前に頼まれても壊れない', async () => {
    const { FilterRunner } = await import('@/engine/filterRunner');
    const runner = new FilterRunner();
    let called = false;
    runner.onDone(() => {
      called = true;
    });
    expect(() => runner.request('blur', 2)).not.toThrow();
    expect(called).toBe(false);
    runner.dispose();
  });

  it('掛けても元の絵は変わらない（何度でも掛け直せる）', async () => {
    const { FilterRunner } = await import('@/engine/filterRunner');
    const runner = new FilterRunner();
    const source = image(8, 8);
    const copy = new Uint8ClampedArray(source.data);
    runner.setSource(source, null);
    runner.onDone(() => {});
    runner.request('blur', 3);
    runner.request('blur', 6);
    expect(Array.from(source.data)).toEqual(Array.from(copy));
    runner.dispose();
  });
});
