import { describe, expect, it } from 'vitest';
import {
  directionPoint,
  lineAngleDeg,
  lineRulerSnap,
  nearestOnLine,
  nearestOnQuadratic,
  parallelRulerSnap,
} from '@/engine/rulers';

describe('nearestOnLine', () => {
  it('水平な直線の上へ、真上の点を下ろす', () => {
    const result = nearestOnLine({ x: 0, y: 100 }, { x: 200, y: 100 }, 50, 70);
    expect(result.x).toBeCloseTo(50, 5);
    expect(result.y).toBeCloseTo(100, 5);
    expect(result.distance).toBeCloseTo(30, 5);
  });

  it('線分の外側でも直線を伸ばして下ろす', () => {
    const result = nearestOnLine({ x: 0, y: 0 }, { x: 10, y: 10 }, 100, 100);
    expect(result.x).toBeCloseTo(100, 5);
    expect(result.y).toBeCloseTo(100, 5);
    expect(result.distance).toBeCloseTo(0, 5);
  });

  it('2 点が重なっているときはその点を返す', () => {
    const result = nearestOnLine({ x: 5, y: 5 }, { x: 5, y: 5 }, 8, 9);
    expect(result).toEqual({ x: 5, y: 5, distance: 5 });
  });
});

describe('nearestOnQuadratic', () => {
  const p0 = { x: 0, y: 0 };
  const p1 = { x: 50, y: 100 };
  const p2 = { x: 100, y: 0 };

  it('曲線の頂点の真上の点は頂点へ下ろす', () => {
    // t = 0.5 のとき (50, 50)
    const result = nearestOnQuadratic(p0, p1, p2, 50, 80);
    expect(result.x).toBeCloseTo(50, 2);
    expect(result.y).toBeCloseTo(50, 2);
    expect(result.distance).toBeCloseTo(30, 2);
  });

  it('端より外の点は端へ下ろす', () => {
    const result = nearestOnQuadratic(p0, p1, p2, -40, -30);
    expect(result.x).toBeCloseTo(0, 3);
    expect(result.y).toBeCloseTo(0, 3);
  });

  it('制御点が一直線なら直線定規と同じ結果になる', () => {
    const result = nearestOnQuadratic({ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 100, y: 0 }, 30, 20);
    expect(result.x).toBeCloseTo(30, 2);
    expect(result.y).toBeCloseTo(0, 2);
  });
});

describe('lineRulerSnap', () => {
  const points = [
    { x: 0, y: 100 },
    { x: 300, y: 100 },
  ];

  it('描き始めが定規の近くなら、以降の点を定規の上へ沿わせる', () => {
    const snap = lineRulerSnap('line', points, { x: 10, y: 120 }, 40);
    expect(snap).not.toBeNull();
    expect(snap!(150, 60)).toEqual({ x: 150, y: 100 });
  });

  it('描き始めが定規から離れていれば沿わせない', () => {
    expect(lineRulerSnap('line', points, { x: 10, y: 200 }, 40)).toBeNull();
  });

  it('曲線定規の点が足りないときは沿わせない', () => {
    expect(lineRulerSnap('curve', points, { x: 10, y: 100 }, 40)).toBeNull();
  });

  it('曲線定規でも以降の点を曲線の上へ沿わせる', () => {
    const curve = [
      { x: 0, y: 0 },
      { x: 50, y: 100 },
      { x: 100, y: 0 },
    ];
    const snap = lineRulerSnap('curve', curve, { x: 0, y: 5 }, 40);
    expect(snap).not.toBeNull();
    const point = snap!(50, 90);
    expect(point.x).toBeCloseTo(50, 2);
    expect(point.y).toBeCloseTo(50, 2);
  });
});

describe('parallelRulerSnap', () => {
  it('水平の流線定規では、描き始めた高さの水平線へ沿わせる', () => {
    const snap = parallelRulerSnap(0, { x: 40, y: 70 });
    const point = snap(200, 120);
    expect(point.x).toBeCloseTo(200, 5);
    expect(point.y).toBeCloseTo(70, 5);
  });

  it('45 度の流線定規では、描き始めを通る斜めの線へ沿わせる', () => {
    const snap = parallelRulerSnap(45, { x: 0, y: 0 });
    const point = snap(10, 0);
    expect(point.x).toBeCloseTo(5, 5);
    expect(point.y).toBeCloseTo(5, 5);
  });
});

describe('lineAngleDeg / directionPoint', () => {
  it('向きを 0 以上 180 未満にそろえる', () => {
    expect(lineAngleDeg({ x: 0, y: 0 }, { x: -10, y: 0 })).toBeCloseTo(0, 5);
    expect(lineAngleDeg({ x: 0, y: 0 }, { x: 0, y: -10 })).toBeCloseTo(90, 5);
    expect(lineAngleDeg({ x: 0, y: 0 }, { x: 10, y: 10 })).toBeCloseTo(45, 5);
  });

  it('角度と長さから点を求める', () => {
    const point = directionPoint({ x: 10, y: 10 }, 90, 20);
    expect(point.x).toBeCloseTo(10, 5);
    expect(point.y).toBeCloseTo(30, 5);
  });
});
