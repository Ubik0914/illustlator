import { describe, expect, it } from 'vitest';
import {
  quadFromRect,
  quadCenter,
  quadBounds,
  rotateQuad,
  translateQuad,
  scaleQuadFrom,
  flipQuad,
  bilinearPoint,
  solveAffine,
  quadWidth,
  isParallelogram,
  growTriangle,
  quadHeight,
  setQuadSize,
  createMeshGrid,
  meshBounds,
  translateMesh,
  flipMesh,
} from '@/engine/transform';

describe('quad 操作', () => {
  const quad = quadFromRect(10, 20, 100, 50);

  it('矩形から四隅を作る', () => {
    expect(quad.tl).toEqual({ x: 10, y: 20 });
    expect(quad.br).toEqual({ x: 110, y: 70 });
  });

  it('中心とバウンディングボックスを計算する', () => {
    expect(quadCenter(quad)).toEqual({ x: 60, y: 45 });
    expect(quadBounds(quad)).toEqual({ x: 10, y: 20, width: 100, height: 50 });
  });

  it('平行移動する', () => {
    const moved = translateQuad(quad, 5, -10);
    expect(moved.tl).toEqual({ x: 15, y: 10 });
    expect(moved.br).toEqual({ x: 115, y: 60 });
  });

  it('原点指定で拡大する', () => {
    const scaled = scaleQuadFrom(quad, quad.tl, 2);
    expect(scaled.tl).toEqual({ x: 10, y: 20 });
    expect(scaled.br).toEqual({ x: 210, y: 120 });
  });

  it('90度回転で幅と高さが入れ替わる', () => {
    const rotated = rotateQuad(quad, quadCenter(quad), Math.PI / 2);
    const bounds = quadBounds(rotated);
    expect(bounds.width).toBeCloseTo(50);
    expect(bounds.height).toBeCloseTo(100);
  });

  it('左右反転で tl と tr が入れ替わる', () => {
    const flipped = flipQuad(quad, 'horizontal');
    expect(flipped.tl.x).toBeCloseTo(quad.tr.x);
    expect(flipped.tl.y).toBeCloseTo(quad.tr.y);
  });
});

describe('quad の数値サイズ指定', () => {
  it('幅・高さを取得する', () => {
    const quad = quadFromRect(10, 20, 100, 50);
    expect(quadWidth(quad)).toBeCloseTo(100);
    expect(quadHeight(quad)).toBeCloseTo(50);
  });

  it('中心を保ったままサイズを変更する', () => {
    const quad = quadFromRect(0, 0, 100, 50);
    const resized = setQuadSize(quad, 200, 100);
    expect(quadCenter(resized).x).toBeCloseTo(50);
    expect(quadCenter(resized).y).toBeCloseTo(25);
    expect(quadWidth(resized)).toBeCloseTo(200);
    expect(quadHeight(resized)).toBeCloseTo(100);
  });

  it('回転済みの quad でも向きを保ってサイズを変更する', () => {
    const quad = quadFromRect(0, 0, 100, 50);
    const rotated = rotateQuad(quad, quadCenter(quad), Math.PI / 2);
    const resized = setQuadSize(rotated, 40, 20);
    expect(quadWidth(resized)).toBeCloseTo(40);
    expect(quadHeight(resized)).toBeCloseTo(20);
    // 90度回転しているので、見た目のバウンディングボックスは幅と高さが入れ替わる
    const bounds = quadBounds(resized);
    expect(bounds.width).toBeCloseTo(20);
    expect(bounds.height).toBeCloseTo(40);
  });
});

describe('メッシュグリッド', () => {
  const bounds = { x: 0, y: 0, width: 90, height: 60 };

  it('3x3グリッドを均等に作る', () => {
    const mesh = createMeshGrid(bounds, 3, 3);
    expect(mesh.points).toHaveLength(9);
    expect(mesh.points[0]).toEqual({ x: 0, y: 0 });
    expect(mesh.points[4]).toEqual({ x: 45, y: 30 });
    expect(mesh.points[8]).toEqual({ x: 90, y: 60 });
  });

  it('バウンディングボックスを計算する', () => {
    const mesh = createMeshGrid(bounds, 3, 3);
    expect(meshBounds(mesh)).toEqual({ x: 0, y: 0, width: 90, height: 60 });
  });

  it('平行移動する', () => {
    const mesh = createMeshGrid(bounds, 3, 3);
    const moved = translateMesh(mesh, 5, -5);
    expect(moved.points[0]).toEqual({ x: 5, y: -5 });
    expect(moved.points[8]).toEqual({ x: 95, y: 55 });
  });

  it('左右反転すると点の並びも反転し、左端が0列目のままになる', () => {
    const mesh = createMeshGrid(bounds, 3, 3);
    mesh.points[1] = { x: 45, y: -10 }; // 上辺中央だけ持ち上げて非対称にする
    const flipped = flipMesh(mesh, 'horizontal');
    // 反転後も0列目(points[0], points[3], points[6])が左端であるべき
    expect(flipped.points[0].x).toBeLessThan(flipped.points[2].x);
    // 元の右上(points[2] = x:90,y:0)が反転後は左上(points[0])に来る
    expect(flipped.points[0]).toEqual({ x: 0, y: 0 });
    expect(flipped.points[2]).toEqual({ x: 90, y: 0 });
    // 持ち上げた中央上部の点は反転後も中央列(points[1])に残る
    expect(flipped.points[1].y).toBeCloseTo(-10);
  });
});

describe('bilinearPoint', () => {
  const quad = quadFromRect(0, 0, 100, 100);

  it('四隅と中心を正しく補間する', () => {
    expect(bilinearPoint(quad, 0, 0)).toEqual({ x: 0, y: 0 });
    expect(bilinearPoint(quad, 1, 1)).toEqual({ x: 100, y: 100 });
    expect(bilinearPoint(quad, 0.5, 0.5)).toEqual({ x: 50, y: 50 });
  });
});

describe('solveAffine', () => {
  it('恒等変換を解く', () => {
    const matrix = solveAffine(
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 0, y: 10 },
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 0, y: 10 },
    )!;
    expect(matrix[0]).toBeCloseTo(1);
    expect(matrix[3]).toBeCloseTo(1);
    expect(matrix[1]).toBeCloseTo(0);
    expect(matrix[2]).toBeCloseTo(0);
  });

  it('平行移動＋拡大を解いて点を写す', () => {
    const matrix = solveAffine(
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 0, y: 10 },
      { x: 5, y: 7 },
      { x: 25, y: 7 },
      { x: 5, y: 27 },
    )!;
    const map = (x: number, y: number) => ({
      x: matrix[0] * x + matrix[2] * y + matrix[4],
      y: matrix[1] * x + matrix[3] * y + matrix[5],
    });
    expect(map(10, 10)).toEqual({ x: 25, y: 27 });
  });

  it('退化した三角形は null', () => {
    expect(
      solveAffine(
        { x: 0, y: 0 },
        { x: 1, y: 1 },
        { x: 2, y: 2 },
        { x: 0, y: 0 },
        { x: 1, y: 1 },
        { x: 2, y: 2 },
      ),
    ).toBeNull();
  });
});

describe('isParallelogram', () => {
  it('そのままの四角は平行四辺形', () => {
    expect(isParallelogram(quadFromRect(10, 20, 100, 50))).toBe(true);
  });

  it('回しても拡大しても平行四辺形のまま', () => {
    const quad = quadFromRect(0, 0, 100, 50);
    expect(isParallelogram(rotateQuad(quad, quadCenter(quad), 0.7))).toBe(true);
    expect(isParallelogram(scaleQuadFrom(quad, quadCenter(quad), 2.5))).toBe(true);
    expect(isParallelogram(setQuadSize(quad, 333.3, 77.7))).toBe(true);
    expect(isParallelogram(translateQuad(quad, 13, -7))).toBe(true);
    expect(isParallelogram(flipQuad(quad, 'horizontal'))).toBe(true);
  });

  it('回し続けても平行四辺形のまま（丸め誤差が積もっても外れない）', () => {
    let quad = quadFromRect(0, 0, 4441, 6213);
    for (let i = 0; i < 500; i++) {
      quad = rotateQuad(quad, quadCenter(quad), 0.037);
    }
    expect(isParallelogram(quad)).toBe(true);
  });

  it('角を 1 つだけ動かすと平行四辺形でなくなる', () => {
    const quad = quadFromRect(0, 0, 100, 50);
    const distorted = { ...quad, tr: { x: quad.tr.x + 20, y: quad.tr.y - 10 } };
    expect(isParallelogram(distorted)).toBe(false);
  });

  it('丸め誤差ぶんの食い違いは見逃す', () => {
    const quad = quadFromRect(0, 0, 100, 50);
    const drifted = { ...quad, br: { x: quad.br.x + 0.001, y: quad.br.y } };
    expect(isParallelogram(drifted)).toBe(true);
    expect(isParallelogram(drifted, 0.0001)).toBe(false);
  });
});

describe('growTriangle', () => {
  const distanceToLine = (
    p: { x: number; y: number },
    a: { x: number; y: number },
    b: { x: number; y: number },
  ) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    return Math.abs(dx * (a.y - p.y) - (a.x - p.x) * dy) / Math.hypot(dx, dy);
  };

  it('どの辺も同じ幅だけ外へ出る', () => {
    const p0 = { x: 0, y: 0 };
    const p1 = { x: 100, y: 0 };
    const p2 = { x: 0, y: 80 };
    const [g0, g1, g2] = growTriangle(p0, p1, p2, 0.5);
    // 広げた三角形の辺が、元の辺から 0.5 だけ離れている
    expect(distanceToLine(g0, p0, p1)).toBeCloseTo(0.5);
    expect(distanceToLine(g1, p1, p2)).toBeCloseTo(0.5);
    expect(distanceToLine(g2, p2, p0)).toBeCloseTo(0.5);
  });

  it('細長い三角形でも辺が同じだけ外へ出る（重心から伸ばすと足りなくなる形）', () => {
    const p0 = { x: 0, y: 0 };
    const p1 = { x: 400, y: 1 };
    const p2 = { x: 200, y: 3 };
    const [g0, g1] = growTriangle(p0, p1, p2, 0.5);
    expect(distanceToLine(g0, p0, p1)).toBeCloseTo(0.5);
    expect(distanceToLine(g1, p1, p2)).toBeCloseTo(0.5);
  });

  it('広げた三角形は元の三角形を包む', () => {
    const p0 = { x: 10, y: 10 };
    const p1 = { x: 60, y: 20 };
    const p2 = { x: 20, y: 70 };
    const grown = growTriangle(p0, p1, p2, 0.5);
    const area = (a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }) =>
      Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2;
    expect(area(grown[0], grown[1], grown[2])).toBeGreaterThan(area(p0, p1, p2));
  });

  it('つぶれた三角形はそのまま返す', () => {
    const p = { x: 5, y: 5 };
    expect(growTriangle(p, p, p, 0.5)).toEqual([p, p, p]);
  });
});
