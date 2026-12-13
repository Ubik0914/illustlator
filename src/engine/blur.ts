/**
 * ぼかし。
 *
 * 端から端まで足し引きしながら進む（積算窓）ので、どれだけ大きくぼかしても
 * 1 画素あたりの手間は変わらない。時間がかかるのは計算そのものより、
 * 何百万画素ぶんのメモリを何度も往復することのほう。だから
 *
 *   - 途中の入れ物を毎回作らず、2 本を交互に使い回す
 *   - 透明度を掛ける・戻す作業は、通しで 1 回だけにする
 *   - 4 つの色を別々に走らずに、1 度の走査でまとめて運ぶ
 *
 * の 3 つで往復を減らしてある。とくに縦方向の走査は 1 画素進むたびに
 * 横幅ぶん飛ぶので、色ごとに 4 回走ると取りこぼしが 4 倍になる
 */

/** 透明度を色に掛けた形へ移す。透明なところとの境目で色がにごらないようにするため */
function premultiplyInto(out: Float32Array, source: Uint8ClampedArray, count: number): void {
  for (let i = 0; i < count; i++) {
    const index = i * 4;
    const alpha = source[index + 3];
    const scale = alpha / 255;
    out[index] = source[index] * scale;
    out[index + 1] = source[index + 1] * scale;
    out[index + 2] = source[index + 2] * scale;
    out[index + 3] = alpha;
  }
}

/** 掛けてあった透明度を戻して、画素の形にする */
function unpremultiplyInto(out: Uint8ClampedArray, source: Float32Array, count: number): void {
  for (let i = 0; i < count; i++) {
    const index = i * 4;
    const alpha = source[index + 3];
    if (alpha > 0) {
      const scale = 255 / alpha;
      out[index] = source[index] * scale;
      out[index + 1] = source[index + 1] * scale;
      out[index + 2] = source[index + 2] * scale;
    }
    out[index + 3] = alpha;
  }
}

/**
 * 1 方向ぶんならす。
 *
 * 窓を 1 つずらすたびに、外れた画素を引いて入った画素を足すだけなので、
 * ぼかしの大きさを変えても手間は増えない
 */
function blurPass(
  src: Float32Array,
  dst: Float32Array,
  width: number,
  height: number,
  radius: number,
  horizontal: boolean,
): void {
  const lineLength = horizontal ? width : height;
  const lineCount = horizontal ? height : width;
  const stride = (horizontal ? 1 : width) * 4;
  const lineStride = (horizontal ? width : 1) * 4;
  const start = Math.min(radius, lineLength - 1);

  for (let line = 0; line < lineCount; line++) {
    const base = line * lineStride;
    // 4 つの色を同時に持つので、1 本の線を 1 回歩くだけで済む
    let sum0 = 0;
    let sum1 = 0;
    let sum2 = 0;
    let sum3 = 0;
    let count = 0;
    for (let i = 0; i <= start; i++) {
      const p = base + i * stride;
      sum0 += src[p];
      sum1 += src[p + 1];
      sum2 += src[p + 2];
      sum3 += src[p + 3];
      count++;
    }
    for (let i = 0; i < lineLength; i++) {
      const p = base + i * stride;
      const inv = 1 / count;
      dst[p] = sum0 * inv;
      dst[p + 1] = sum1 * inv;
      dst[p + 2] = sum2 * inv;
      dst[p + 3] = sum3 * inv;
      const addIndex = i + radius + 1;
      if (addIndex < lineLength) {
        const q = base + addIndex * stride;
        sum0 += src[q];
        sum1 += src[q + 1];
        sum2 += src[q + 2];
        sum3 += src[q + 3];
        count++;
      }
      const removeIndex = i - radius;
      if (removeIndex >= 0) {
        const q = base + removeIndex * stride;
        sum0 -= src[q];
        sum1 -= src[q + 1];
        sum2 -= src[q + 2];
        sum3 -= src[q + 3];
        count--;
      }
    }
  }
}

/**
 * 平均でならすぼかしを、指定の回数だけ重ねる。
 *
 * 重ねるほど自然なぼけ方（ガウス）に近づく。回数ぶんの往復を 1 か所に
 * まとめてあるので、透明度の掛け戻しは何回重ねても 1 回で済む
 */
function blurTimes(
  source: Uint8ClampedArray,
  width: number,
  height: number,
  radius: number,
  times: number,
): Uint8ClampedArray {
  const count = width * height;
  const out = new Uint8ClampedArray(source.length);
  if (count === 0) {
    return out;
  }
  const r = Math.max(1, Math.floor(radius));
  // 入れ物は 2 本だけ用意して、往復のたびに役を入れ替える
  let src = new Float32Array(count * 4);
  let dst = new Float32Array(count * 4);
  premultiplyInto(src, source, count);
  for (let pass = 0; pass < times; pass++) {
    blurPass(src, dst, width, height, r, true);
    blurPass(dst, src, width, height, r, false);
  }
  unpremultiplyInto(out, src, count);
  return out;
}

export function boxBlurRegion(
  source: Uint8ClampedArray,
  width: number,
  height: number,
  radius: number,
): Uint8ClampedArray {
  return blurTimes(source, width, height, radius, 1);
}

/**
 * 自然なぼけ方に近いぼかし。
 *
 * 平均のぼかしを 3 回重ねると、見た目はほぼガウスになる。
 * 3 回ぶんをまとめて行うので、掛け戻しも入れ物の用意も 1 度で済む
 */
export function gaussianBlurRegion(
  source: Uint8ClampedArray,
  width: number,
  height: number,
  radius: number,
): Uint8ClampedArray {
  return blurTimes(source, width, height, Math.max(1, Math.round(radius / 2)), 3);
}
