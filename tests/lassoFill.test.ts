import { describe, expect, it } from 'vitest';
import { contourFillPixels, distanceToOutside, polygonCoverage } from '@/engine/lassoFill';

function alphaAt(result: NonNullable<ReturnType<typeof polygonCoverage>>, x: number, y: number) {
  const { rect, alpha } = result;
  if (x < rect.x || y < rect.y || x >= rect.x + rect.width || y >= rect.y + rect.height) {
    return 0;
  }
  return alpha[(y - rect.y) * rect.width + (x - rect.x)];
}

const SQUARE = [
  { x: 2, y: 2 },
  { x: 8, y: 2 },
  { x: 8, y: 8 },
  { x: 2, y: 8 },
];

describe('polygonCoverage', () => {
  it('returns null for fewer than 3 points', () => {
    expect(polygonCoverage(SQUARE.slice(0, 2), 10, 10)).toBeNull();
  });

  it('fills the inside of a square completely and leaves the outside empty', () => {
    const result = polygonCoverage(SQUARE, 10, 10)!;
    expect(result.rect).toEqual({ x: 2, y: 2, width: 6, height: 6 });
    expect(alphaAt(result, 2, 2)).toBe(255);
    expect(alphaAt(result, 7, 7)).toBe(255);
    expect(alphaAt(result, 1, 5)).toBe(0);
    expect(alphaAt(result, 8, 5)).toBe(0);
  });

  it('gives half coverage to pixels cut in half by an edge', () => {
    const result = polygonCoverage(
      [
        { x: 2.5, y: 2 },
        { x: 8, y: 2 },
        { x: 8, y: 8 },
        { x: 2.5, y: 8 },
      ],
      10,
      10,
    )!;
    expect(alphaAt(result, 2, 5)).toBeGreaterThanOrEqual(126);
    expect(alphaAt(result, 2, 5)).toBeLessThanOrEqual(129);
  });

  it('without antialias every pixel is either fully in or out', () => {
    const result = polygonCoverage(
      [
        { x: 1, y: 1 },
        { x: 9, y: 2 },
        { x: 4, y: 9 },
      ],
      10,
      10,
      false,
    )!;
    for (const value of result.alpha) {
      expect(value === 0 || value === 255).toBe(true);
    }
    expect(alphaAt(result, 4, 4)).toBe(255);
  });

  it('clips to the document', () => {
    const result = polygonCoverage(
      [
        { x: -5, y: -5 },
        { x: 4, y: -5 },
        { x: 4, y: 4 },
        { x: -5, y: 4 },
      ],
      10,
      10,
    )!;
    expect(result.rect).toEqual({ x: 0, y: 0, width: 4, height: 4 });
    expect(alphaAt(result, 0, 0)).toBe(255);
  });

  it('returns null when the shape is entirely outside the document', () => {
    expect(
      polygonCoverage(
        [
          { x: 20, y: 20 },
          { x: 30, y: 20 },
          { x: 30, y: 30 },
        ],
        10,
        10,
      ),
    ).toBeNull();
  });
});

describe('distanceToOutside', () => {
  it('grows toward the middle of a filled block', () => {
    const width = 7;
    const height = 7;
    const alpha = new Uint8Array(width * height).fill(255);
    const distance = distanceToOutside(alpha, width, height);
    expect(distance[0]).toBe(1);
    expect(distance[3 * width + 3]).toBe(4);
    expect(distance[3 * width + 1]).toBe(2);
  });

  it('is 0 outside', () => {
    const alpha = new Uint8Array(9);
    alpha[4] = 255;
    const distance = distanceToOutside(alpha, 3, 3);
    expect(distance[0]).toBe(0);
    expect(distance[4]).toBe(1);
  });
});

describe('contourFillPixels', () => {
  it('uses the from color at the edge and the to color at the deepest point', () => {
    const coverage = polygonCoverage(
      [
        { x: 0, y: 0 },
        { x: 9, y: 0 },
        { x: 9, y: 9 },
        { x: 0, y: 9 },
      ],
      9,
      9,
    )!;
    const pixels = contourFillPixels(coverage, [255, 0, 0, 255], [0, 0, 255, 255]);
    const width = coverage.rect.width;
    const edge = 0;
    const center = (4 * width + 4) * 4;
    expect(pixels[edge]).toBeGreaterThan(200);
    expect(pixels[edge + 2]).toBeLessThan(60);
    expect(pixels[center]).toBe(0);
    expect(pixels[center + 2]).toBe(255);
    expect(pixels[center + 3]).toBe(255);
  });

  it('fades to transparent when the to color has no alpha', () => {
    const coverage = polygonCoverage(SQUARE, 10, 10)!;
    const pixels = contourFillPixels(coverage, [10, 20, 30, 255], [10, 20, 30, 0]);
    const width = coverage.rect.width;
    const outerAlpha = pixels[3];
    const innerAlpha = pixels[(2 * width + 2) * 4 + 3];
    expect(outerAlpha).toBeGreaterThan(innerAlpha);
  });
});
