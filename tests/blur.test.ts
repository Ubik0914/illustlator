import { describe, expect, it } from 'vitest';
import { boxBlurRegion } from '@/engine/blur';

describe('boxBlurRegion', () => {
  it('一様な領域は変化しない', () => {
    const size = 5;
    const data = new Uint8ClampedArray(size * size * 4);
    for (let i = 0; i < size * size; i++) {
      data.set([100, 150, 200, 255], i * 4);
    }
    const blurred = boxBlurRegion(data, size, size, 1);
    for (let i = 0; i < size * size; i++) {
      expect(blurred[i * 4]).toBe(100);
      expect(blurred[i * 4 + 1]).toBe(150);
      expect(blurred[i * 4 + 2]).toBe(200);
      expect(blurred[i * 4 + 3]).toBe(255);
    }
  });

  it('単独の点が周囲へ広がる', () => {
    const size = 5;
    const data = new Uint8ClampedArray(size * size * 4);
    for (let i = 0; i < size * size; i++) {
      data.set([0, 0, 0, 255], i * 4);
    }
    const center = (2 * size + 2) * 4;
    data[center] = 255;
    const blurred = boxBlurRegion(data, size, size, 1);
    expect(blurred[center]).toBeLessThan(255);
    const neighbor = (2 * size + 3) * 4;
    expect(blurred[neighbor]).toBeGreaterThan(0);
  });

  it('完全透明の領域は透明のまま', () => {
    const size = 3;
    const data = new Uint8ClampedArray(size * size * 4);
    const blurred = boxBlurRegion(data, size, size, 1);
    expect(Math.max(...blurred)).toBe(0);
  });
});
