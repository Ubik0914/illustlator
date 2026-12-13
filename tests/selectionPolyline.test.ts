import { describe, expect, it } from 'vitest';
import { isPolylineClosing } from '@/engine/selection';

const TRIANGLE = [
  { x: 0, y: 0 },
  { x: 20, y: 0 },
  { x: 20, y: 20 },
];

describe('isPolylineClosing', () => {
  it('closes when the point is near the first point', () => {
    expect(isPolylineClosing(TRIANGLE, { x: 3, y: 4 }, 5)).toBe(true);
  });

  it('keeps going when the point is far from the first point', () => {
    expect(isPolylineClosing(TRIANGLE, { x: 4, y: 4 }, 5)).toBe(false);
  });

  it('does not close with fewer than 3 points', () => {
    expect(isPolylineClosing(TRIANGLE.slice(0, 2), { x: 0, y: 0 }, 5)).toBe(false);
  });
});
