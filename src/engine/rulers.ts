/**
 * 直線定規・曲線定規・流線定規の計算。
 *
 * どれも「描き始めた点から、線をどこへ沿わせるか」を決めるだけで、
 * 描画そのものには関わらない。キャンバス側はここで作った関数に
 * 入力点を通してから手ブレ補正へ渡す
 */

export interface RulerPoint {
  x: number;
  y: number;
}

export interface NearestResult extends RulerPoint {
  // 元の点から沿わせた先までの距離
  distance: number;
}

/** 線を沿わせる関数。入力点を受け取り、定規の上の点を返す */
export type RulerSnap = (x: number, y: number) => RulerPoint;

// a と b を通る直線（線分の外へも伸ばす）の上で、(x, y) にいちばん近い点を返す
export function nearestOnLine(a: RulerPoint, b: RulerPoint, x: number, y: number): NearestResult {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) {
    return { x: a.x, y: a.y, distance: Math.hypot(x - a.x, y - a.y) };
  }
  const t = ((x - a.x) * dx + (y - a.y) * dy) / lengthSq;
  const px = a.x + dx * t;
  const py = a.y + dy * t;
  return { x: px, y: py, distance: Math.hypot(x - px, y - py) };
}

function quadraticAt(p0: RulerPoint, p1: RulerPoint, p2: RulerPoint, t: number): RulerPoint {
  const u = 1 - t;
  return {
    x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
    y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
  };
}

const CURVE_SAMPLES = 64;

/**
 * 2 次ベジェ曲線（始点 p0・制御点 p1・終点 p2）の上で、(x, y) にいちばん近い点を返す。
 * 端より外へは伸ばさない。粗く刻んで当たりを付け、その前後を細かく詰める
 */
export function nearestOnQuadratic(
  p0: RulerPoint,
  p1: RulerPoint,
  p2: RulerPoint,
  x: number,
  y: number,
): NearestResult {
  let bestT = 0;
  let bestDist = Infinity;
  for (let i = 0; i <= CURVE_SAMPLES; i++) {
    const t = i / CURVE_SAMPLES;
    const point = quadraticAt(p0, p1, p2, t);
    const dist = Math.hypot(point.x - x, point.y - y);
    if (dist < bestDist) {
      bestDist = dist;
      bestT = t;
    }
  }
  let low = Math.max(0, bestT - 1 / CURVE_SAMPLES);
  let high = Math.min(1, bestT + 1 / CURVE_SAMPLES);
  for (let i = 0; i < 30; i++) {
    const t1 = low + (high - low) / 3;
    const t2 = high - (high - low) / 3;
    const a = quadraticAt(p0, p1, p2, t1);
    const b = quadraticAt(p0, p1, p2, t2);
    if (Math.hypot(a.x - x, a.y - y) < Math.hypot(b.x - x, b.y - y)) {
      high = t2;
    } else {
      low = t1;
    }
  }
  const point = quadraticAt(p0, p1, p2, (low + high) / 2);
  return { x: point.x, y: point.y, distance: Math.hypot(point.x - x, point.y - y) };
}

export type LineRulerKind = 'line' | 'curve';

/** 直線定規は 2 点（始点・終点）、曲線定規は 3 点（始点・曲がり具合・終点）を持つ */
export function nearestOnRuler(
  kind: LineRulerKind,
  points: RulerPoint[],
  x: number,
  y: number,
): NearestResult | null {
  if (kind === 'line' && points.length >= 2) {
    return nearestOnLine(points[0], points[1], x, y);
  }
  if (kind === 'curve' && points.length >= 3) {
    return nearestOnQuadratic(points[0], points[1], points[2], x, y);
  }
  return null;
}

/**
 * 直線定規・曲線定規へ線を沿わせる関数を作る。
 * 描き始めた点が定規から snapDistance より離れていれば沿わせない（null）
 */
export function lineRulerSnap(
  kind: LineRulerKind,
  points: RulerPoint[],
  start: RulerPoint,
  snapDistance: number,
): RulerSnap | null {
  const first = nearestOnRuler(kind, points, start.x, start.y);
  if (!first || first.distance > snapDistance) {
    return null;
  }
  return (x, y) => {
    const nearest = nearestOnRuler(kind, points, x, y)!;
    return { x: nearest.x, y: nearest.y };
  };
}

/**
 * 流線定規へ線を沿わせる関数を作る。
 * 描き始めた点を通り、決めた角度（度）を向く直線の上へ沿わせるので、
 * どこから描いても同じ向きの平行な線になる
 */
export function parallelRulerSnap(angleDeg: number, start: RulerPoint): RulerSnap {
  return (x, y) => nearestOnLine(start, directionPoint(start, angleDeg, 1), x, y);
}

/** origin から angleDeg の向きへ length だけ進んだ点 */
export function directionPoint(origin: RulerPoint, angleDeg: number, length: number): RulerPoint {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: origin.x + Math.cos(rad) * length, y: origin.y + Math.sin(rad) * length };
}

/** origin から見た point の向きを、0 以上 180 未満の度で返す（流線は向きの裏表を区別しない） */
export function lineAngleDeg(origin: RulerPoint, point: RulerPoint): number {
  const deg = (Math.atan2(point.y - origin.y, point.x - origin.x) * 180) / Math.PI;
  return ((deg % 180) + 180) % 180;
}
