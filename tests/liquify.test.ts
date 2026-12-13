import { describe, expect, it } from 'vitest';
import { liquifyPadding, liquifyRegion, type LiquifyStamp } from '@/engine/liquify';

const SIZE = 20;

function makeImage(paint: (x: number, y: number) => boolean): Uint8ClampedArray {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (paint(x, y)) {
        data.set([200, 50, 10, 255], (y * SIZE + x) * 4);
      }
    }
  }
  return data;
}

function alphaAt(data: Uint8ClampedArray, x: number, y: number): number {
  return data[(y * SIZE + x) * 4 + 3];
}

function opaqueCount(data: Uint8ClampedArray): number {
  let count = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] >= 128) {
      count++;
    }
  }
  return count;
}

const BASE: LiquifyStamp = { x: 10, y: 10, radius: 6, dx: 0, dy: 0, strength: 1, mode: 'push' };

describe('liquifyRegion', () => {
  it('pushes the image in the direction of movement', () => {
    const source = makeImage((x) => x === 5);
    const result = liquifyRegion(source, SIZE, SIZE, 0, 0, { ...BASE, x: 5.5, dx: 3 });
    expect(alphaAt(result, 5, 10)).toBe(0);
    expect(alphaAt(result, 7, 10)).toBeGreaterThan(0);
  });

  it('leaves pixels outside the brush unchanged', () => {
    const source = makeImage((x, y) => (x + y) % 3 === 0);
    const result = liquifyRegion(source, SIZE, SIZE, 0, 0, { ...BASE, dx: 4, dy: 2 });
    expect(alphaAt(result, 0, 0)).toBe(alphaAt(source, 0, 0));
    expect(Array.from(result.slice(0, 4 * SIZE))).toEqual(Array.from(source.slice(0, 4 * SIZE)));
  });

  it('bloat makes a dot bigger and pinch makes it smaller', () => {
    const source = makeImage((x, y) => Math.hypot(x + 0.5 - 10, y + 0.5 - 10) <= 3);
    const before = opaqueCount(source);
    const bloated = liquifyRegion(source, SIZE, SIZE, 0, 0, { ...BASE, radius: 10, mode: 'bloat' });
    const pinched = liquifyRegion(source, SIZE, SIZE, 0, 0, { ...BASE, radius: 10, mode: 'pinch' });
    expect(opaqueCount(bloated)).toBeGreaterThan(before);
    expect(opaqueCount(pinched)).toBeLessThan(before);
  });

  it('does nothing when the weight is 0', () => {
    const source = makeImage((x) => x === 5);
    const result = liquifyRegion(source, SIZE, SIZE, 0, 0, { ...BASE, x: 5.5, dx: 3 }, () => 0);
    expect(Array.from(result)).toEqual(Array.from(source));
  });

  it('keeps the color of the moved pixels instead of darkening them', () => {
    const source = makeImage((x) => x === 5);
    const result = liquifyRegion(source, SIZE, SIZE, 0, 0, { ...BASE, x: 5.5, dx: 3 });
    const offset = (10 * SIZE + 7) * 4;
    expect(result[offset]).toBeCloseTo(200, 0);
  });
});

describe('liquifyPadding', () => {
  it('reaches back as far as the push moves', () => {
    expect(liquifyPadding({ ...BASE, dx: 10 })).toBeGreaterThanOrEqual(10);
  });

  it('reaches outside the circle when pinching', () => {
    expect(liquifyPadding({ ...BASE, radius: 40, mode: 'pinch' })).toBeGreaterThanOrEqual(10);
  });
});
