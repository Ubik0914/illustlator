import { describe, expect, it } from 'vitest';
import { StrokeCurve, type InputPoint } from '@/engine/stroke';

const draw = (inputs: [number, number][]) => {
  const curve = new StrokeCurve();
  const out: InputPoint[] = inputs.flatMap(([x, y]) => curve.addPoint({ x, y, pressure: 1 }));
  return [...out, ...curve.finish()];
};

describe('StrokeCurve', () => {
  it('入力した点をすべて通り、最後の点で終わる', () => {
    const inputs: [number, number][] = [[0, 0], [40, 30], [80, 40], [120, 30]];
    const out = draw(inputs);
    for (const [x, y] of inputs) {
      expect(out.some((p) => Math.hypot(p.x - x, p.y - y) < 1e-6)).toBe(true);
    }
    expect(out[out.length - 1]).toMatchObject({ x: 120, y: 30 });
  });

  it('円周上のまばらな点は、直線より円に近くなる', () => {
    const inputs = [0, 45, 90, 135, 180].map((deg): [number, number] => [
      100 * Math.cos((deg * Math.PI) / 180),
      100 * Math.sin((deg * Math.PI) / 180),
    ]);
    // 直線で結ぶと中点は半径 92.4。中ほどの区間で確かめる
    const middle = draw(inputs).filter((p) => p.x < 70 && p.x > -70);
    for (const p of middle) {
      expect(Math.abs(Math.hypot(p.x, p.y) - 100)).toBeLessThan(2);
    }
  });

  it('直線の入力は直線のまま、折り返しの角も膨らまない', () => {
    for (const p of draw([[0, 0], [50, 0], [100, 0], [50, 0]])) {
      expect(p.y).toBeCloseTo(0);
      expect(p.x).toBeGreaterThanOrEqual(-1e-6);
      expect(p.x).toBeLessThanOrEqual(100 + 1e-6);
    }
  });

  it('傾きと速度も、点の間でつないで引き継ぐ', () => {
    const curve = new StrokeCurve();
    curve.addPoint({ x: 0, y: 0, pressure: 1, tilt: 0, speed: 1 });
    curve.addPoint({ x: 20, y: 0, pressure: 1, tilt: 1, speed: 0 });
    const out = curve.finish();
    const middle = out[Math.floor(out.length / 2) - 1];
    expect(middle.tilt).toBeCloseTo(0.5);
    expect(middle.speed).toBeCloseTo(0.5);
  });

  it('2 点だけでも線になる', () => {
    const out = draw([[0, 0], [10, 0]]);
    expect(out[0]).toMatchObject({ x: 0, y: 0 });
    expect(out[out.length - 1]).toMatchObject({ x: 10, y: 0 });
  });
});
