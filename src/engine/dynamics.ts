/**
 * 影響元。筆圧のほかに、ペンの傾き・動かす速さ・ランダムで
 * ブラシのサイズと不透明度を変える。
 *
 * 筆圧の効き方は道具ごとの書き味（BrushFeel）が持つので、ここでは
 * 筆圧を除いた 3 つだけを扱い、筆圧の倍率に掛け合わせて使う
 */

export interface DynamicsSources {
  tilt: boolean;
  speed: boolean;
  random: boolean;
}

export interface BrushDynamics {
  size: DynamicsSources;
  opacity: DynamicsSources;
}

export const NO_DYNAMICS: BrushDynamics = {
  size: { tilt: false, speed: false, random: false },
  opacity: { tilt: false, speed: false, random: false },
};

/** 影響元から読み取った値。どれも 0〜1 */
export interface DynamicsInput {
  /** 傾き。0 でペンが紙に垂直、1 で寝かせきった状態 */
  tilt: number;
  /** 速さ。0 で止まっている、1 で SPEED_FULL_PX_PER_MS 以上 */
  speed: number;
  /** 置くたびに決める乱数 */
  random: number;
}

/** この速さ（画素／ミリ秒）で速さの効きが最大になる */
export const SPEED_FULL_PX_PER_MS = 3;

/**
 * 影響元ごとの効き方。値が最大のときの倍率を持つ。
 * 傾けると太く薄く（鉛筆を寝かせたときの感じ）、速いと細く薄く（筆を払ったときの感じ）なる
 */
const SIZE_AT_FULL = { tilt: 2, speed: 0.4, random: 0.5 };
const OPACITY_AT_FULL = { tilt: 0.4, speed: 0.4, random: 0.5 };

/**
 * ペンの傾きを 0〜1 にする。
 * tiltX・tiltY は −90〜90 度。両方とも 0 ならペンが紙に垂直
 */
export function tiltAmount(tiltX: number | undefined, tiltY: number | undefined): number {
  const x = Number.isFinite(tiltX) ? (tiltX as number) : 0;
  const y = Number.isFinite(tiltY) ? (tiltY as number) : 0;
  if (x === 0 && y === 0) {
    return 0;
  }
  // 2 方向の傾きから、垂直からどれだけ倒れているかを求める
  const tanX = Math.tan((Math.min(89.9, Math.abs(x)) * Math.PI) / 180);
  const tanY = Math.tan((Math.min(89.9, Math.abs(y)) * Math.PI) / 180);
  const angle = Math.atan(Math.hypot(tanX, tanY));
  return Math.min(1, Math.max(0, angle / (Math.PI / 2)));
}

/** 移動した距離とかかった時間から、速さを 0〜1 にする */
export function speedAmount(distancePx: number, elapsedMs: number): number {
  if (elapsedMs <= 0) {
    return distancePx > 0 ? 1 : 0;
  }
  return Math.min(1, Math.max(0, distancePx / elapsedMs / SPEED_FULL_PX_PER_MS));
}

function scaleFor(
  sources: DynamicsSources,
  input: DynamicsInput,
  atFull: { tilt: number; speed: number; random: number },
): number {
  let scale = 1;
  if (sources.tilt) {
    scale *= 1 + (atFull.tilt - 1) * clamp01(input.tilt);
  }
  if (sources.speed) {
    scale *= 1 + (atFull.speed - 1) * clamp01(input.speed);
  }
  if (sources.random) {
    scale *= 1 + (atFull.random - 1) * clamp01(input.random);
  }
  return scale;
}

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

/** サイズに掛ける倍率 */
export function dynamicsSizeScale(dynamics: BrushDynamics, input: DynamicsInput): number {
  return scaleFor(dynamics.size, input, SIZE_AT_FULL);
}

/** 不透明度に掛ける倍率 */
export function dynamicsOpacityScale(dynamics: BrushDynamics, input: DynamicsInput): number {
  return scaleFor(dynamics.opacity, input, OPACITY_AT_FULL);
}

/** どれか 1 つでも影響元が有効か */
export function hasDynamics(dynamics: BrushDynamics): boolean {
  const any = (sources: DynamicsSources) => sources.tilt || sources.speed || sources.random;
  return any(dynamics.size) || any(dynamics.opacity);
}
