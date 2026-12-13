import { describe, expect, it } from 'vitest';
import { StrokeStabilizer } from '@/engine/stroke';

describe('StrokeStabilizer', () => {
  it('強度 0 は入力をそのまま通す', () => {
    const stabilizer = new StrokeStabilizer(0);
    stabilizer.addPoint({ x: 0, y: 0, pressure: 1 });
    const point = stabilizer.addPoint({ x: 100, y: 50, pressure: 0.5 });
    expect(point).toEqual({ x: 100, y: 50, pressure: 0.5 });
  });

  it('強度を上げると入力への追従が遅れる', () => {
    const weak = new StrokeStabilizer(20);
    const strong = new StrokeStabilizer(80);
    weak.addPoint({ x: 0, y: 0, pressure: 1 });
    strong.addPoint({ x: 0, y: 0, pressure: 1 });
    const weakPoint = weak.addPoint({ x: 100, y: 0, pressure: 1 });
    const strongPoint = strong.addPoint({ x: 100, y: 0, pressure: 1 });
    expect(weakPoint.x).toBeGreaterThan(strongPoint.x);
    expect(strongPoint.x).toBeGreaterThan(0);
    expect(strongPoint.x).toBeLessThan(100);
  });

  it('finish で最終入力位置まで追いつく', () => {
    const stabilizer = new StrokeStabilizer(90);
    stabilizer.addPoint({ x: 0, y: 0, pressure: 1 });
    stabilizer.addPoint({ x: 200, y: 100, pressure: 0.3 });
    const points = stabilizer.finish();
    expect(points.length).toBeGreaterThan(0);
    const last = points[points.length - 1];
    expect(last.x).toBe(200);
    expect(last.y).toBe(100);
  });

  it('入力がなければ finish は空を返す', () => {
    const stabilizer = new StrokeStabilizer(50);
    expect(stabilizer.finish()).toEqual([]);
  });
});
