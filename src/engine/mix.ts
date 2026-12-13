/**
 * 色混ぜ。描いてある色を、なぞった所で混ぜる。
 *
 * - ぼかし: 周りの色をならす（engine/blur.ts を使う）
 * - 指先: 前に触れていた色を引きずって、次の場所へ伸ばす
 * - 色混ぜ: 筆の範囲にある色を平均へ寄せて、なじませる
 *
 * どれも「筆の範囲のうち、レイヤーからはみ出していない四角」だけを受け取って
 * その場で書き換える。レイヤー全体を毎回読み書きすると重いため
 */

export type MixKind = 'blur' | 'smudge' | 'blend';

/** 筆の中心からの距離に応じた効き方。中心で 1、縁で 0 */
export function dabFalloff(dx: number, dy: number, radius: number): number {
  if (radius <= 0) {
    return 0;
  }
  const value = 1 - (dx * dx + dy * dy) / (radius * radius);
  return value > 0 ? value : 0;
}

/** 筆の範囲を、レイヤーの中に収まる四角として求める */
export interface DabRect {
  /** 筆の四角の左上（レイヤーからはみ出していてもよい） */
  left: number;
  top: number;
  /** 筆の四角の一辺 */
  size: number;
  /** レイヤーに収まる部分 */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function dabRect(cx: number, cy: number, size: number, width: number, height: number): DabRect {
  const side = Math.max(1, Math.round(size));
  const left = Math.round(cx - side / 2);
  const top = Math.round(cy - side / 2);
  return {
    left,
    top,
    size: side,
    x0: Math.max(0, left),
    y0: Math.max(0, top),
    x1: Math.min(width, left + side),
    y1: Math.min(height, top + side),
  };
}

/**
 * 指先で引きずっている色。筆の四角と同じ大きさで、透明度を掛けた形で持つ。
 * 透明なところの色が混ざって、縁が黒ずむのを防ぐため
 */
export interface SmudgeCarry {
  size: number;
  data: Float32Array;
  /** まだ何も拾っていないか */
  empty: boolean;
}

export function createSmudgeCarry(size: number): SmudgeCarry {
  const side = Math.max(1, Math.round(size));
  return { size: side, data: new Float32Array(side * side * 4), empty: true };
}

/**
 * 指先を 1 回置く。
 *
 * 引きずっている色を今の場所へ混ぜ、そのあと今の場所の色を少し拾い直す。
 * 拾い直す割合が小さいほど、色が遠くまで伸びる
 *
 * @param region 筆の四角のうちレイヤーに収まる部分の画素（その場で書き換える）
 * @param rect dabRect で求めた四角
 * @param cx 筆の中心
 * @param strength 伸ばす強さ（0〜1）
 * @param weightAt 画素ごとの効きの掛け率（選択範囲など）。省略すると 1
 */
export function smudgeDab(
  region: Uint8ClampedArray,
  rect: DabRect,
  cx: number,
  cy: number,
  carry: SmudgeCarry,
  strength: number,
  weightAt?: (x: number, y: number) => number,
): void {
  const regionWidth = rect.x1 - rect.x0;
  const regionHeight = rect.y1 - rect.y0;
  const radius = rect.size / 2;
  const side = carry.size;
  const pickup = 1 - Math.min(0.95, Math.max(0, strength));
  const wasEmpty = carry.empty;
  for (let py = 0; py < regionHeight; py++) {
    for (let px = 0; px < regionWidth; px++) {
      const docX = rect.x0 + px;
      const docY = rect.y0 + py;
      const cxIndex = docX - rect.left;
      const cyIndex = docY - rect.top;
      if (cxIndex < 0 || cyIndex < 0 || cxIndex >= side || cyIndex >= side) {
        continue;
      }
      const offset = (py * regionWidth + px) * 4;
      const carryOffset = (cyIndex * side + cxIndex) * 4;
      const alpha = region[offset + 3];
      const scale = alpha / 255;
      const r = region[offset] * scale;
      const g = region[offset + 1] * scale;
      const b = region[offset + 2] * scale;
      if (wasEmpty) {
        carry.data[carryOffset] = r;
        carry.data[carryOffset + 1] = g;
        carry.data[carryOffset + 2] = b;
        carry.data[carryOffset + 3] = alpha;
        continue;
      }
      let t = Math.min(1, strength) * dabFalloff(docX + 0.5 - cx, docY + 0.5 - cy, radius);
      if (weightAt) {
        t *= weightAt(docX, docY);
      }
      let nr = r;
      let ng = g;
      let nb = b;
      let na = alpha;
      if (t > 0) {
        nr = r + (carry.data[carryOffset] - r) * t;
        ng = g + (carry.data[carryOffset + 1] - g) * t;
        nb = b + (carry.data[carryOffset + 2] - b) * t;
        na = alpha + (carry.data[carryOffset + 3] - alpha) * t;
        if (na > 0) {
          const back = 255 / na;
          region[offset] = nr * back;
          region[offset + 1] = ng * back;
          region[offset + 2] = nb * back;
        }
        region[offset + 3] = na;
      }
      carry.data[carryOffset] += (nr - carry.data[carryOffset]) * pickup;
      carry.data[carryOffset + 1] += (ng - carry.data[carryOffset + 1]) * pickup;
      carry.data[carryOffset + 2] += (nb - carry.data[carryOffset + 2]) * pickup;
      carry.data[carryOffset + 3] += (na - carry.data[carryOffset + 3]) * pickup;
    }
  }
  carry.empty = false;
}

/**
 * 色混ぜを 1 回置く。筆の範囲の色の平均へ、各画素を寄せる。
 *
 * ぼかしと違って模様の細かさに関係なく色をまとめるので、
 * 塗り分けた境目を絵の具を混ぜたようになじませられる
 */
export function blendDab(
  region: Uint8ClampedArray,
  rect: DabRect,
  cx: number,
  cy: number,
  strength: number,
  weightAt?: (x: number, y: number) => number,
): void {
  const regionWidth = rect.x1 - rect.x0;
  const regionHeight = rect.y1 - rect.y0;
  const radius = rect.size / 2;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumA = 0;
  let sumWeight = 0;
  for (let py = 0; py < regionHeight; py++) {
    for (let px = 0; px < regionWidth; px++) {
      const weight = dabFalloff(rect.x0 + px + 0.5 - cx, rect.y0 + py + 0.5 - cy, radius);
      if (weight <= 0) {
        continue;
      }
      const offset = (py * regionWidth + px) * 4;
      const alpha = region[offset + 3];
      const scale = alpha / 255;
      sumR += region[offset] * scale * weight;
      sumG += region[offset + 1] * scale * weight;
      sumB += region[offset + 2] * scale * weight;
      sumA += alpha * weight;
      sumWeight += weight;
    }
  }
  if (sumWeight <= 0) {
    return;
  }
  const avgR = sumR / sumWeight;
  const avgG = sumG / sumWeight;
  const avgB = sumB / sumWeight;
  const avgA = sumA / sumWeight;
  for (let py = 0; py < regionHeight; py++) {
    for (let px = 0; px < regionWidth; px++) {
      const docX = rect.x0 + px;
      const docY = rect.y0 + py;
      let t = Math.min(1, strength) * dabFalloff(docX + 0.5 - cx, docY + 0.5 - cy, radius);
      if (weightAt) {
        t *= weightAt(docX, docY);
      }
      if (t <= 0) {
        continue;
      }
      const offset = (py * regionWidth + px) * 4;
      const alpha = region[offset + 3];
      const scale = alpha / 255;
      const r = region[offset] * scale;
      const g = region[offset + 1] * scale;
      const b = region[offset + 2] * scale;
      const na = alpha + (avgA - alpha) * t;
      if (na > 0) {
        const back = 255 / na;
        region[offset] = (r + (avgR - r) * t) * back;
        region[offset + 1] = (g + (avgG - g) * t) * back;
        region[offset + 2] = (b + (avgB - b) * t) * back;
      }
      region[offset + 3] = na;
    }
  }
}
