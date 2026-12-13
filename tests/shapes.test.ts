import { describe, expect, it } from 'vitest';
import { shapeOutline, snapLineEnd, constrainSquareEnd } from '@/engine/shapes';

describe('snapLineEnd', () => {
  it('45度単位に角度をスナップする', () => {
    const snapped = snapLineEnd({ x: 0, y: 0 }, { x: 100, y: 10 });
    expect(snapped.y).toBeCloseTo(0);
    expect(snapped.x).toBeCloseTo(Math.hypot(100, 10));
  });

  it('斜め方向は45度線に乗る', () => {
    const snapped = snapLineEnd({ x: 0, y: 0 }, { x: 90, y: 100 });
    expect(snapped.x).toBeCloseTo(snapped.y);
  });
});

describe('constrainSquareEnd', () => {
  it('長辺に合わせて正方形にする', () => {
    expect(constrainSquareEnd({ x: 0, y: 0 }, { x: 100, y: 30 })).toEqual({ x: 100, y: 100 });
  });

  it('各軸のドラッグ方向の符号を保つ', () => {
    expect(constrainSquareEnd({ x: 0, y: 0 }, { x: -50, y: 20 })).toEqual({ x: -50, y: 50 });
  });
});

describe('shapeOutline', () => {
  it('直線は始点と終点を返す', () => {
    const points = shapeOutline('line', { x: 1, y: 2 }, { x: 30, y: 40 }, null, false);
    expect(points).toEqual([
      { x: 1, y: 2 },
      { x: 30, y: 40 },
    ]);
  });

  it('矩形は閉じた5点を返す', () => {
    const points = shapeOutline('rect', { x: 0, y: 0 }, { x: 10, y: 20 }, null, false);
    expect(points).toHaveLength(5);
    expect(points[0]).toEqual(points[4]);
    expect(points[2]).toEqual({ x: 10, y: 20 });
  });

  it('楕円は閉じていて指定矩形に内接する', () => {
    const points = shapeOutline('ellipse', { x: 0, y: 0 }, { x: 100, y: 50 }, null, false);
    expect(points[0].x).toBeCloseTo(points[points.length - 1].x);
    expect(points[0].y).toBeCloseTo(points[points.length - 1].y);
    for (const point of points) {
      expect(point.x).toBeGreaterThanOrEqual(-0.001);
      expect(point.x).toBeLessThanOrEqual(100.001);
      expect(point.y).toBeGreaterThanOrEqual(-0.001);
      expect(point.y).toBeLessThanOrEqual(50.001);
    }
  });

  it('曲線は端点を通り制御点方向へ膨らむ', () => {
    const points = shapeOutline('curve', { x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 100 }, false);
    expect(points[0]).toEqual({ x: 0, y: 0 });
    expect(points[points.length - 1].x).toBeCloseTo(100);
    const mid = points[Math.floor(points.length / 2)];
    expect(mid.y).toBeGreaterThan(30);
  });

  it('矢印は軸と矢じりを一筆でつなぐ', () => {
    const points = shapeOutline('arrow', { x: 0, y: 0 }, { x: 200, y: 0 }, null, false);
    expect(points[0]).toEqual({ x: 0, y: 0 });
    // 先端を通り、矢じりの底辺中央に戻って閉じる
    expect(points[3]).toEqual({ x: 200, y: 0 });
    expect(points[1]).toEqual(points[points.length - 1]);
    expect(points[1].x).toBeLessThan(200);
    expect(points[1].y).toBeCloseTo(0);
    // 翼は軸を挟んで対称
    expect(points[2].x).toBeCloseTo(points[4].x);
    expect(points[2].y).toBeCloseTo(-points[4].y);
    expect(points[2].y).not.toBeCloseTo(0);
  });

  it('矢じりは軸より長くならない', () => {
    const points = shapeOutline('arrow', { x: 0, y: 0 }, { x: 4, y: 0 }, null, false);
    for (const point of points) {
      expect(point.x).toBeGreaterThanOrEqual(-0.001);
      expect(point.x).toBeLessThanOrEqual(4.001);
    }
  });

  it('矢印もShiftで角度がスナップする', () => {
    const points = shapeOutline('arrow', { x: 0, y: 0 }, { x: 100, y: 10 }, null, true);
    expect(points[3].y).toBeCloseTo(0);
    expect(points[3].x).toBeCloseTo(Math.hypot(100, 10));
  });

  it('制御点未指定の曲線は直線と一致する', () => {
    const points = shapeOutline('curve', { x: 0, y: 0 }, { x: 100, y: 0 }, null, false);
    for (const point of points) {
      expect(point.y).toBeCloseTo(0);
    }
  });
});
