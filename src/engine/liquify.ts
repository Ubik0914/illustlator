// 液状化。なぞった所の画像を、押し流す・ふくらませる・縮める
export type LiquifyMode = 'push' | 'bloat' | 'pinch';

// ふくらませる・縮めるときに、1 回で中心から動かす割合の上限
const SCALE_RATE = 0.25;

export interface LiquifyStamp {
  // ブラシの中心（絵の中の位置）
  x: number;
  y: number;
  radius: number;
  // 押し流すときの、前のスタンプからの動き
  dx: number;
  dy: number;
  // 0〜1
  strength: number;
  mode: LiquifyMode;
}

// スタンプで動かす範囲を読み込むときに、周りへ広げておく幅。
// 縮めるときは円の外側の色を引き込み、押し流すときは動いた向きの後ろの色を引き込むため
export function liquifyPadding(stamp: LiquifyStamp): number {
  if (stamp.mode === 'push') {
    return Math.ceil(Math.hypot(stamp.dx, stamp.dy) * stamp.strength) + 2;
  }
  if (stamp.mode === 'pinch') {
    return Math.ceil(stamp.radius * SCALE_RATE * stamp.strength) + 2;
  }
  return 2;
}

// 絵の一部（左上が originX, originY、大きさ width × height）にスタンプを 1 回かけた結果を返す。
// 円の外は元のまま。weight を渡すと、その位置の効き目（0〜1）を掛ける（選択範囲に使う）
export function liquifyRegion(
  source: Uint8ClampedArray,
  width: number,
  height: number,
  originX: number,
  originY: number,
  stamp: LiquifyStamp,
  weight?: (docX: number, docY: number) => number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(source);
  const { radius } = stamp;
  if (radius <= 0 || stamp.strength <= 0) {
    return out;
  }
  const sample = new Float64Array(4);
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const docX = originX + px + 0.5;
      const docY = originY + py + 0.5;
      const offsetX = docX - stamp.x;
      const offsetY = docY - stamp.y;
      const ratio = (offsetX * offsetX + offsetY * offsetY) / (radius * radius);
      if (ratio >= 1) {
        continue;
      }
      let falloff = (1 - ratio) * (1 - ratio) * stamp.strength;
      if (weight) {
        falloff *= weight(originX + px, originY + py);
      }
      if (falloff <= 0) {
        continue;
      }
      let sourceX: number;
      let sourceY: number;
      if (stamp.mode === 'push') {
        sourceX = docX - stamp.dx * falloff;
        sourceY = docY - stamp.dy * falloff;
      } else {
        // ふくらませるときは中心寄りの色を外へ広げ、縮めるときは外寄りの色を中へ寄せる
        const scale = stamp.mode === 'bloat' ? 1 - SCALE_RATE * falloff : 1 + SCALE_RATE * falloff;
        sourceX = stamp.x + offsetX * scale;
        sourceY = stamp.y + offsetY * scale;
      }
      sampleBilinear(source, width, height, sourceX - originX - 0.5, sourceY - originY - 0.5, sample);
      const offset = (py * width + px) * 4;
      out[offset] = sample[0];
      out[offset + 1] = sample[1];
      out[offset + 2] = sample[2];
      out[offset + 3] = sample[3];
    }
  }
  return out;
}

// 透明な所の色が混ざって縁が黒ずまないよう、濃さを掛けた色で補間してから戻す。
// 範囲の外は、いちばん近い端のピクセルを使う
function sampleBilinear(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  out: Float64Array,
): void {
  const clampedX = Math.min(width - 1, Math.max(0, x));
  const clampedY = Math.min(height - 1, Math.max(0, y));
  const x0 = Math.floor(clampedX);
  const y0 = Math.floor(clampedY);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const fx = clampedX - x0;
  const fy = clampedY - y0;
  let red = 0;
  let green = 0;
  let blue = 0;
  let alpha = 0;
  const corners: Array<[number, number, number]> = [
    [x0, y0, (1 - fx) * (1 - fy)],
    [x1, y0, fx * (1 - fy)],
    [x0, y1, (1 - fx) * fy],
    [x1, y1, fx * fy],
  ];
  for (const [cx, cy, w] of corners) {
    if (w === 0) {
      continue;
    }
    const offset = (cy * width + cx) * 4;
    const a = data[offset + 3] * w;
    red += data[offset] * a;
    green += data[offset + 1] * a;
    blue += data[offset + 2] * a;
    alpha += a;
  }
  if (alpha <= 0) {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    out[3] = 0;
    return;
  }
  out[0] = red / alpha;
  out[1] = green / alpha;
  out[2] = blue / alpha;
  out[3] = alpha;
}
