import { describe, expect, it } from 'vitest';
import {
  deletePoint,
  eraseStrokesNear,
  hitTestStroke,
  insertPoint,
  joinStrokes,
  movePoint,
  nearestPointIndex,
  normalizeVectorContent,
  pointOnSegment,
  redrawStroke,
  sampleStroke,
  setPointWidth,
  setStrokeColor,
  setStrokeWidth,
  simplifyContent,
  simplifyPoints,
  strokeMaxWidth,
  translateVectorContent,
  type VectorContent,
  type VectorStroke,
} from '@/engine/vector';

function stroke(id: string, coords: Array<[number, number, number?]>): VectorStroke {
  return {
    id,
    color: '#112233',
    opacity: 1,
    points: coords.map(([x, y, w]) => ({ x, y, w: w ?? 4 })),
  };
}

function content(...strokes: VectorStroke[]): VectorContent {
  return { strokes };
}

describe('normalizeVectorContent', () => {
  it('正しい形をそのまま読む', () => {
    const raw = { strokes: [stroke('a', [[0, 0], [10, 0]])] };
    expect(normalizeVectorContent(raw)).toEqual(raw);
  });

  it('形が違えば undefined を返す', () => {
    expect(normalizeVectorContent(undefined)).toBeUndefined();
    expect(normalizeVectorContent({ strokes: 'x' })).toBeUndefined();
  });

  it('読めない点・線を捨て、色と不透明度を整える', () => {
    const result = normalizeVectorContent({
      strokes: [
        { id: 'a', color: 'red', opacity: 3, points: [{ x: 1, y: 2, w: 3 }, { x: 'n', y: 0, w: 1 }] },
        { id: 'b', color: '#000000', opacity: 1, points: [] },
        null,
      ],
    });
    expect(result?.strokes).toHaveLength(1);
    expect(result?.strokes[0]).toMatchObject({ color: '#000000', opacity: 1, points: [{ x: 1, y: 2, w: 3 }] });
  });
});

describe('曲線の形', () => {
  it('制御点を必ず通る', () => {
    const points = stroke('a', [[0, 0], [10, 10], [20, 0]]).points;
    expect(pointOnSegment(points, 0, 0)).toMatchObject({ x: 0, y: 0 });
    expect(pointOnSegment(points, 1, 0)).toMatchObject({ x: 10, y: 10 });
    const samples = sampleStroke(points, 4);
    expect(samples).toHaveLength(9);
    expect(samples[samples.length - 1]).toMatchObject({ x: 20, y: 0 });
  });

  it('線幅は 2 点の間でまっすぐ移る', () => {
    const points = stroke('a', [[0, 0, 2], [10, 0, 6]]).points;
    expect(pointOnSegment(points, 0, 0.5).w).toBe(4);
  });
});

describe('当たり判定', () => {
  const data = content(stroke('a', [[0, 0], [100, 0]]), stroke('b', [[0, 50], [100, 50]]));

  it('近い線を見つける', () => {
    expect(hitTestStroke(data, 50, 3, 2)?.strokeId).toBe('a');
    expect(hitTestStroke(data, 50, 48, 2)?.strokeId).toBe('b');
  });

  it('遠ければ null', () => {
    expect(hitTestStroke(data, 50, 25, 2)).toBeNull();
  });

  it('制御点を見つける', () => {
    expect(nearestPointIndex(data.strokes[0], 98, 1, 5)).toBe(1);
    expect(nearestPointIndex(data.strokes[0], 50, 0, 5)).toBe(-1);
  });
});

describe('制御点と線幅の編集', () => {
  const base = content(stroke('a', [[0, 0], [10, 0], [20, 0]]));

  it('点を動かす', () => {
    const moved = movePoint(base, 'a', 1, 10, 5);
    expect(moved.strokes[0].points[1]).toMatchObject({ x: 10, y: 5 });
    expect(base.strokes[0].points[1].y).toBe(0);
  });

  it('点を足すと線の上に入る', () => {
    const { content: added, index } = insertPoint(base, 'a', 0, 0.5);
    expect(index).toBe(1);
    expect(added.strokes[0].points).toHaveLength(4);
    expect(added.strokes[0].points[1].y).toBeCloseTo(0);
    expect(added.strokes[0].points[1].x).toBeGreaterThan(0);
    expect(added.strokes[0].points[1].x).toBeLessThan(10);
  });

  it('点を消す。最後の 1 点を消すと線ごと消える', () => {
    expect(deletePoint(base, 'a', 1).strokes[0].points).toHaveLength(2);
    const single = content(stroke('s', [[0, 0]]));
    expect(deletePoint(single, 's', 0).strokes).toHaveLength(0);
  });

  it('点の線幅を変える', () => {
    expect(setPointWidth(base, 'a', 0, 9).strokes[0].points[0].w).toBe(9);
  });

  it('線全体の太さは入り抜きの比を保って変わる', () => {
    const tapered = content(stroke('t', [[0, 0, 2], [10, 0, 8]]));
    const result = setStrokeWidth(tapered, 't', 16).strokes[0];
    expect(strokeMaxWidth(result)).toBe(16);
    expect(result.points[0].w).toBe(4);
  });

  it('色を変える', () => {
    expect(setStrokeColor(base, 'a', '#ff0000').strokes[0].color).toBe('#ff0000');
  });

  it('平行に動かす', () => {
    expect(translateVectorContent(base, 5, -2).strokes[0].points[0]).toMatchObject({ x: 5, y: -2 });
  });
});

describe('単純化', () => {
  it('ほぼ直線の点を減らし、端は残す', () => {
    const points = stroke('a', [[0, 0], [1, 0.1], [2, -0.1], [3, 0], [10, 0]]).points;
    const result = simplifyPoints(points, 0.5);
    expect(result.map((point) => point.x)).toEqual([0, 10]);
  });

  it('角は残す', () => {
    const points = stroke('a', [[0, 0], [5, 0], [10, 0], [10, 5], [10, 10]]).points;
    expect(simplifyPoints(points, 0.5).map((point) => [point.x, point.y])).toEqual([
      [0, 0],
      [10, 0],
      [10, 10],
    ]);
  });

  it('指定した線だけ減らす', () => {
    const data = content(stroke('a', [[0, 0], [5, 0], [10, 0]]), stroke('b', [[0, 0], [5, 0], [10, 0]]));
    const result = simplifyContent(data, 1, 'a');
    expect(result.strokes[0].points).toHaveLength(2);
    expect(result.strokes[1].points).toHaveLength(3);
  });
});

describe('つなぎ', () => {
  it('近い端どうしをつなぎ、向きをそろえる', () => {
    const data = content(stroke('a', [[0, 0], [10, 0]]), stroke('b', [[30, 0], [12, 0]]));
    const result = joinStrokes(data, 'a', 'b');
    expect(result.strokes).toHaveLength(1);
    expect(result.strokes[0].id).toBe('a');
    expect(result.strokes[0].points.map((point) => point.x)).toEqual([0, 10, 12, 30]);
  });

  it('重なった端は 1 つにまとめる', () => {
    const data = content(stroke('a', [[0, 0], [10, 0]]), stroke('b', [[10, 0], [20, 0]]));
    expect(joinStrokes(data, 'a', 'b').strokes[0].points.map((point) => point.x)).toEqual([0, 10, 20]);
  });

  it('始点側でつなぐ', () => {
    const data = content(stroke('a', [[10, 0], [20, 0]]), stroke('b', [[0, 0], [8, 0]]));
    expect(joinStrokes(data, 'a', 'b').strokes[0].points.map((point) => point.x)).toEqual([0, 8, 10, 20]);
  });

  it('同じ線どうしは何もしない', () => {
    const data = content(stroke('a', [[0, 0], [10, 0]]));
    expect(joinStrokes(data, 'a', 'a')).toBe(data);
  });
});

describe('描き直し', () => {
  const base = content(
    stroke('a', [
      [0, 0, 2],
      [10, 0, 4],
      [20, 0, 6],
      [30, 0, 8],
      [40, 0, 10],
    ]),
  );

  it('両端が線に近ければ、その間を置き換える', () => {
    const drawn = [
      { x: 10, y: 1 },
      { x: 20, y: 10 },
      { x: 30, y: 1 },
    ];
    const points = redrawStroke(base, 'a', drawn, 5).strokes[0].points;
    expect(points.map((point) => [point.x, point.y])).toEqual([
      [0, 0],
      [10, 1],
      [20, 10],
      [30, 1],
      [40, 0],
    ]);
    expect(points[1].w).toBe(4);
    expect(points[3].w).toBe(8);
  });

  it('逆向きになぞっても同じになる', () => {
    const drawn = [
      { x: 30, y: 1 },
      { x: 20, y: 10 },
      { x: 10, y: 1 },
    ];
    const points = redrawStroke(base, 'a', drawn, 5).strokes[0].points;
    expect(points.map((point) => point.x)).toEqual([0, 10, 20, 30, 40]);
    expect(points[2].y).toBe(10);
  });

  it('終点から外へ描くと線が延びる', () => {
    const drawn = [
      { x: 41, y: 0 },
      { x: 60, y: 0 },
    ];
    const points = redrawStroke(base, 'a', drawn, 5).strokes[0].points;
    expect(points.map((point) => point.x)).toEqual([0, 10, 20, 30, 41, 60]);
  });

  it('始点から外へ描くと手前に延びる', () => {
    const drawn = [
      { x: -1, y: 0 },
      { x: -20, y: 0 },
    ];
    const points = redrawStroke(base, 'a', drawn, 5).strokes[0].points;
    expect(points.map((point) => point.x)).toEqual([-20, -1, 10, 20, 30, 40]);
  });

  it('線から遠ければ何もしない', () => {
    const drawn = [
      { x: 0, y: 100 },
      { x: 40, y: 100 },
    ];
    expect(redrawStroke(base, 'a', drawn, 5)).toBe(base);
  });
});

describe('ベクター消去', () => {
  it('なぞった所を通る線だけを消す', () => {
    const data = content(stroke('a', [[0, 0], [100, 0]]), stroke('b', [[0, 50], [100, 50]]));
    const result = eraseStrokesNear(data, [{ x: 50, y: 2 }], 2);
    expect(result.strokes.map((entry) => entry.id)).toEqual(['b']);
    expect(eraseStrokesNear(data, [{ x: 50, y: 25 }], 2)).toBe(data);
  });
});
