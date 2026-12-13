import { describe, expect, it } from 'vitest';
import { computeFillMask } from '@/engine/fill';

const WHITE = [255, 255, 255, 255];
const BLACK = [0, 0, 0, 255];

function buildImage(rows: string[]): { data: Uint8ClampedArray; width: number; height: number } {
  const height = rows.length;
  const width = rows[0].length;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const pixel = rows[y][x] === '#' ? BLACK : WHITE;
      data.set(pixel, (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

function alphaAt(
  result: NonNullable<ReturnType<typeof computeFillMask>>,
  x: number,
  y: number,
): number {
  const { rect, alpha } = result;
  if (x < rect.x || y < rect.y || x >= rect.x + rect.width || y >= rect.y + rect.height) {
    return 0;
  }
  return alpha[(y - rect.y) * rect.width + (x - rect.x)];
}

describe('computeFillMask', () => {
  it('境界線で塗りが止まる', () => {
    const image = buildImage([
      '.....#....',
      '.....#....',
      '.....#....',
      '.....#....',
      '.....#....',
    ]);
    const result = computeFillMask(image.data, image.width, image.height, 1, 2, 0, 0)!;
    expect(result).not.toBeNull();
    expect(alphaAt(result, 0, 0)).toBe(255);
    expect(alphaAt(result, 4, 4)).toBe(255);
    expect(alphaAt(result, 7, 2)).toBe(0);
  });

  it('隙間閉じなしでは隙間から漏れる', () => {
    const image = buildImage([
      '.....#....',
      '.....#....',
      '..........',
      '.....#....',
      '.....#....',
    ]);
    const result = computeFillMask(image.data, image.width, image.height, 1, 0, 0, 0)!;
    expect(alphaAt(result, 9, 0)).toBe(255);
  });

  it('隙間閉じありでは漏れない', () => {
    const image = buildImage([
      '.....#....',
      '.....#....',
      '..........',
      '.....#....',
      '.....#....',
    ]);
    const result = computeFillMask(image.data, image.width, image.height, 1, 0, 0, 1)!;
    expect(alphaAt(result, 9, 0)).toBe(0);
    expect(alphaAt(result, 1, 4)).toBe(255);
  });

  it('許容誤差の範囲で近似色も塗る', () => {
    const image = buildImage(['....']);
    image.data.set([200, 200, 200, 255], 2 * 4);
    const strict = computeFillMask(image.data, image.width, image.height, 0, 0, 0, 0)!;
    expect(alphaAt(strict, 3, 0)).toBe(0);
    const loose = computeFillMask(image.data, image.width, image.height, 0, 0, 60, 0)!;
    expect(alphaAt(loose, 3, 0)).toBe(255);
  });

  it('境界の外側にアンチエイリアスのハローが付く', () => {
    const image = buildImage([
      '..#..',
      '..#..',
      '..#..',
    ]);
    const result = computeFillMask(image.data, image.width, image.height, 0, 1, 0, 0)!;
    const halo = alphaAt(result, 2, 1);
    expect(halo).toBeGreaterThan(0);
    expect(halo).toBeLessThan(255);
  });

  it('クリック位置が範囲を超える場合は null', () => {
    const image = buildImage(['...']);
    expect(computeFillMask(image.data, image.width, image.height, 5, 0, 0, 0)).toBeNull();
  });
});
