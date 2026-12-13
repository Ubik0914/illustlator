/**
 * 光沢レイヤー。
 *
 * つやのある髪や金属、瞳の照りといった「光の当たっているところ」を、
 * 元の絵を変えずに足す。使い方は普通のレイヤーと同じで、光らせたいところを
 * ざっと塗る。塗った形はそのまま出るのではなく、
 *
 *   1. 光の向きにずらす
 *   2. ぼかして境目をなじませる
 *   3. 選んだ色に置き換える
 *   4. 下に描かれているところだけに残す
 *
 * という順で作り直してから重ねる。4 があるので、絵の外へはみ出した照りが
 * 宙に浮くことがない。向きや強さを後から動かせるのがねらいで、
 * 描き直さずに光り方だけを詰められる。
 *
 * .clip の光沢レイヤーとの互換は目指していない（公開されていない仕様に
 * 依存するため）。表現としての光沢だけを、この形で用意する
 */

import { boxBlurRegion } from './blur';

/** 光沢の重ね方。どれも下を明るくする向きに働く */
export type GlossBlend = 'screen' | 'lighter' | 'overlay' | 'soft-light';

export const GLOSS_BLENDS: GlossBlend[] = ['screen', 'lighter', 'overlay', 'soft-light'];

export interface GlossConfig {
  /** 照りの色 */
  color: string;
  /** 強さ（0〜1）。重ねるときの濃さになる */
  intensity: number;
  /** 光の向き（度）。0 が右、90 が下 */
  angle: number;
  /** 光の向きへずらす量（画素） */
  distance: number;
  /** 境目のぼかし（画素）。0 で塗った形のまま */
  softness: number;
  blend: GlossBlend;
}

export const DEFAULT_GLOSS: GlossConfig = {
  color: '#ffffff',
  intensity: 0.8,
  // 斜め上から当たっているのが、いちばん形が分かりやすい
  angle: -45,
  distance: 8,
  softness: 12,
  blend: 'screen',
};

/**
 * 光の向きと量から、ずらす画素数を出す。
 *
 * 画面の座標は下が正なので、角度もそのまま下向きを正として扱う
 */
export function lightOffset(angle: number, distance: number): { dx: number; dy: number } {
  const radians = (angle * Math.PI) / 180;
  return {
    dx: Math.cos(radians) * distance,
    dy: Math.sin(radians) * distance,
  };
}

/** 読み込んだ値を、扱える範囲に収める。壊れた設定でも描けるようにするため */
export function normalizeGloss(raw: Partial<GlossConfig> | null | undefined): GlossConfig {
  const source = raw ?? {};
  return {
    color: typeof source.color === 'string' && source.color !== '' ? source.color : DEFAULT_GLOSS.color,
    intensity: clamp(source.intensity, 0, 1, DEFAULT_GLOSS.intensity),
    // 向きは一周して同じなので、-180〜180 に畳む
    angle: wrapAngle(clamp(source.angle, -3600, 3600, DEFAULT_GLOSS.angle)),
    distance: clamp(source.distance, 0, 200, DEFAULT_GLOSS.distance),
    softness: clamp(source.softness, 0, 200, DEFAULT_GLOSS.softness),
    blend:
      typeof source.blend === 'string' && (GLOSS_BLENDS as string[]).includes(source.blend)
        ? (source.blend as GlossBlend)
        : DEFAULT_GLOSS.blend,
  };
}

function clamp(raw: unknown, min: number, max: number, fallback: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, raw));
}

function wrapAngle(angle: number): number {
  const wrapped = ((angle + 180) % 360 + 360) % 360 - 180;
  // -180 と 180 は同じ向きなので、書き方を 180 側に寄せる
  return wrapped === -180 ? 180 : wrapped;
}

/**
 * 光沢の見た目を 1 枚に作る。
 *
 * @param target 書き込み先。呼び出し側で使い回す
 * @param mask 光らせたいところを塗った絵。透明でないところが照りになる
 * @param below ここまで重ねてきた下の結果。照りをこの形の中だけに残す
 */
export function renderGloss(
  target: HTMLCanvasElement,
  mask: HTMLCanvasElement,
  below: HTMLCanvasElement,
  config: GlossConfig,
  width: number,
  height: number,
): void {
  const ctx = target.getContext('2d', { willReadFrequently: true })!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, width, height);

  const { dx, dy } = lightOffset(config.angle, config.distance);
  ctx.drawImage(mask, dx, dy);

  if (config.softness >= 1) {
    const image = ctx.getImageData(0, 0, width, height);
    const blurred = boxBlurRegion(image.data, width, height, config.softness);
    image.data.set(blurred);
    ctx.putImageData(image, 0, 0);
  }

  // 塗った色は問わない。形だけを借りて、選んだ照りの色に置き換える
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = config.color;
  ctx.fillRect(0, 0, width, height);

  // 下に何も描かれていないところの照りは消す。宙に浮いて見えてしまうため
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(below, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
}
