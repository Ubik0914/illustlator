export interface InputPoint {
  x: number;
  y: number;
  pressure: number;
  // 影響元に使う値（どれも 0〜1）。影響元を使わないときは持たない
  tilt?: number;
  speed?: number;
}

/**
 * 影響元の値を、筆圧と同じく 2 点の間で割合 ratio の所へ寄せる。
 * どちらかが値を持たなければ、持っているほうをそのまま使う
 */
function blendDynamics(from: InputPoint, to: InputPoint, ratio: number): Partial<InputPoint> {
  const result: Partial<InputPoint> = {};
  for (const key of ['tilt', 'speed'] as const) {
    const a = from[key];
    const b = to[key];
    if (a !== undefined && b !== undefined) {
      result[key] = a + (b - a) * ratio;
    } else if (b !== undefined) {
      result[key] = b;
    } else if (a !== undefined) {
      result[key] = a;
    }
  }
  return result;
}

export interface StampPoint {
  x: number;
  y: number;
  pressure: number;
  tilt?: number;
  speed?: number;
  // 影響元「ランダム」に使う乱数（0〜1）。向きと同じく、描き直しても
  // 同じ絵になるようスタンプへ記録しておく
  random?: number;
  // 入り抜きによるサイズ倍率（未指定は 1）
  taper?: number;
  // 先端を押すときの向き（ラジアン。未指定は 0）。
  // 入り抜きと同じく、確定時にストロークを描き直しても同じ絵になるよう、
  // その場で決めずにスタンプへ記録しておく
  angle?: number;
}

const CATCH_UP_EPSILON_PX = 0.4;
const CATCH_UP_MAX_STEPS = 200;

/**
 * 入り・抜きの長さは、線全体のこの割合までに抑える。
 *
 * 残り 2 割は、必ず設定した太さになる区間として空けておく
 */
const TAPER_MAX_RATIO = 0.4;

/**
 * 入り・抜きによる太さの倍率を、始点からの距離ごとに求める。
 *
 * 入り・抜きは長さ（画素）で指定するが、指定どおりに細らせると短い線が
 * 描けなくなる。入り・抜きを 200px にして 40px の線を引くと、いちばん太い
 * ところでも設定した太さの 1 割にしかならず、線が見えない。
 * 「短く速く引いた線だけ描かれない」という形で表に出る。
 *
 * そこで入り・抜きの長さを線の長さに合わせて縮め、どんなに短い線でも
 * 必ず設定した太さになる区間が残るようにする
 *
 * @param distances 始点からの距離。昇順で、最後の要素が線の長さ
 * @param taperIn 入りの長さ（画素）。0 なら入りを付けない
 * @param taperOut 抜きの長さ（画素）。0 なら抜きを付けない
 */
export function taperFactors(distances: number[], taperIn: number, taperOut: number): number[] {
  const total = distances.length > 0 ? distances[distances.length - 1] : 0;
  if (total <= 0) {
    return distances.map(() => 1);
  }
  const headLength = Math.min(taperIn, total * TAPER_MAX_RATIO);
  const tailLength = Math.min(taperOut, total * TAPER_MAX_RATIO);
  return distances.map((distance) => {
    const head = headLength > 0 ? Math.min(1, distance / headLength) : 1;
    const tail = tailLength > 0 ? Math.min(1, (total - distance) / tailLength) : 1;
    return Math.min(head, tail);
  });
}

export class StrokeStabilizer {
  private smoothed: InputPoint | null = null;
  private latest: InputPoint | null = null;
  private readonly followRatio: number;

  constructor(strength: number) {
    const clamped = Math.min(100, Math.max(0, strength));
    this.followRatio = 1 - (clamped / 100) * 0.92;
  }

  addPoint(point: InputPoint): InputPoint {
    this.latest = point;
    if (!this.smoothed || this.followRatio >= 1) {
      this.smoothed = point;
      return point;
    }
    this.smoothed = {
      x: this.smoothed.x + (point.x - this.smoothed.x) * this.followRatio,
      y: this.smoothed.y + (point.y - this.smoothed.y) * this.followRatio,
      pressure: this.smoothed.pressure + (point.pressure - this.smoothed.pressure) * this.followRatio,
      ...blendDynamics(this.smoothed, point, this.followRatio),
    };
    return this.smoothed;
  }

  finish(): InputPoint[] {
    if (!this.smoothed || !this.latest) {
      return [];
    }
    const points: InputPoint[] = [];
    for (let step = 0; step < CATCH_UP_MAX_STEPS; step++) {
      const distance = Math.hypot(this.latest.x - this.smoothed.x, this.latest.y - this.smoothed.y);
      if (distance <= CATCH_UP_EPSILON_PX) {
        break;
      }
      this.smoothed = {
        x: this.smoothed.x + (this.latest.x - this.smoothed.x) * this.followRatio,
        y: this.smoothed.y + (this.latest.y - this.smoothed.y) * this.followRatio,
        pressure:
          this.smoothed.pressure + (this.latest.pressure - this.smoothed.pressure) * this.followRatio,
        ...blendDynamics(this.smoothed, this.latest, this.followRatio),
      };
      points.push(this.smoothed);
    }
    points.push({ ...this.latest });
    return points;
  }
}

export class StrokeSpacer {
  private previous: InputPoint | null = null;
  private distanceUntilNext = 0;

  constructor(private readonly spacingPx: number) {
    if (spacingPx <= 0) {
      throw new Error('spacingPx は正の値が必要');
    }
  }

  addPoint(point: InputPoint): StampPoint[] {
    if (!this.previous) {
      this.previous = point;
      this.distanceUntilNext = this.spacingPx;
      return [{ ...point }];
    }
    const stamps: StampPoint[] = [];
    const from = this.previous;
    const dx = point.x - from.x;
    const dy = point.y - from.y;
    const segmentLength = Math.hypot(dx, dy);
    if (segmentLength === 0) {
      return stamps;
    }
    let traveled = 0;
    while (traveled + this.distanceUntilNext <= segmentLength) {
      traveled += this.distanceUntilNext;
      const ratio = traveled / segmentLength;
      stamps.push({
        x: from.x + dx * ratio,
        y: from.y + dy * ratio,
        pressure: from.pressure + (point.pressure - from.pressure) * ratio,
        ...blendDynamics(from, point, ratio),
      });
      this.distanceUntilNext = this.spacingPx;
    }
    this.distanceUntilNext -= segmentLength - traveled;
    this.previous = point;
    return stamps;
  }
}

/** 曲線を折れ線にするときの、1 区間の細かさ（画素） */
const CURVE_STEP_PX = 2;
const CURVE_MAX_STEPS = 128;

const mirror = (center: InputPoint, other: InputPoint): InputPoint => ({
  x: 2 * center.x - other.x,
  y: 2 * center.y - other.y,
  pressure: center.pressure,
});

/** a→b と b→c の向きが 90 度を超えて変わる（折り返している） */
const isSharpTurn = (a: InputPoint, b: InputPoint, c: InputPoint) =>
  (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) < 0;

/** p1 から p2 までを、前後の点 p0・p3 を使った求心 Catmull-Rom 曲線でたどる。p1 は含まない */
function curveSegment(p0: InputPoint, p1: InputPoint, p2: InputPoint, p3: InputPoint): InputPoint[] {
  const knot = (a: InputPoint, b: InputPoint) =>
    Math.max(1e-3, Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y)));
  const t1 = knot(p0, p1);
  const t2 = t1 + knot(p1, p2);
  const t3 = t2 + knot(p2, p3);
  const length = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  const steps = Math.min(CURVE_MAX_STEPS, Math.max(1, Math.ceil(length / CURVE_STEP_PX)));
  const points: InputPoint[] = [];
  for (let step = 1; step < steps; step++) {
    const ratio = step / steps;
    const t = t1 + (t2 - t1) * ratio;
    const axis = (key: 'x' | 'y') => {
      const mix = (a: number, b: number, from: number, to: number) =>
        a + (b - a) * ((t - from) / (to - from));
      const a1 = mix(p0[key], p1[key], 0, t1);
      const a2 = mix(p1[key], p2[key], t1, t2);
      const a3 = mix(p2[key], p3[key], t2, t3);
      return mix(mix(a1, a2, 0, t2), mix(a2, a3, t1, t3), t1, t2);
    };
    points.push({
      x: axis('x'),
      y: axis('y'),
      pressure: p1.pressure + (p2.pressure - p1.pressure) * ratio,
      ...blendDynamics(p1, p2, ratio),
    });
  }
  points.push({ ...p2 });
  return points;
}

/**
 * まばらな入力点の間を曲線でつなぐ。直線で結ぶと、速く動かしたときに線が角張る。
 *
 * 曲がり具合は次の点を見ないと決まらないので、線は入力より 1 点遅れて伸びる。
 * 残りの 1 区間は finish で受け取る
 */
export class StrokeCurve {
  private points: InputPoint[] = [];

  addPoint(point: InputPoint): InputPoint[] {
    const last = this.points[this.points.length - 1];
    if (!last) {
      this.points = [point];
      return [point];
    }
    if (Math.hypot(point.x - last.x, point.y - last.y) < 0.01) {
      return [];
    }
    this.points.push(point);
    if (this.points.length < 3) {
      return [];
    }
    if (this.points.length === 3) {
      const [p1, p2, p3] = this.points;
      return this.segment(mirror(p1, p2), p1, p2, p3);
    }
    const [p0, p1, p2, p3] = this.points;
    this.points.shift();
    return this.segment(p0, p1, p2, p3);
  }

  finish(): InputPoint[] {
    const count = this.points.length;
    if (count < 2) {
      return [];
    }
    const p1 = this.points[count - 2];
    const p2 = this.points[count - 1];
    const p0 = count > 2 ? this.points[count - 3] : mirror(p1, p2);
    this.points = [p2];
    return this.segment(p0, p1, p2, mirror(p2, p1));
  }

  // 折り返しの角は丸めず、そのまま残す
  private segment(p0: InputPoint, p1: InputPoint, p2: InputPoint, p3: InputPoint): InputPoint[] {
    return curveSegment(
      isSharpTurn(p0, p1, p2) ? mirror(p1, p2) : p0,
      p1,
      p2,
      isSharpTurn(p1, p2, p3) ? mirror(p2, p1) : p3,
    );
  }
}
