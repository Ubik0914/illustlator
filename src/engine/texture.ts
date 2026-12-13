/**
 * 紙質。描いた線に乗せる紙の凹凸の模様。
 *
 * 模様はキャンバスに固定して敷き詰めるので、上下左右がつながるように作る。
 * 中身は濃さ（0〜255）だけの配列で、凹んで絵の具が乗らない所ほど小さい
 */

import { createPaperGrain, seededRandom } from './brush';

/**
 * 紙質の選び方。
 * brush はブラシごとの設定のまま（鉛筆や水彩だけに紙の目が乗る）
 */
export type PaperTextureKind = 'brush' | 'none' | 'grain' | 'canvas' | 'rough';

export const PAPER_TEXTURES: Array<{ kind: PaperTextureKind; label: string }> = [
  { kind: 'brush', label: 'ブラシの設定' },
  { kind: 'none', label: 'なし' },
  { kind: 'grain', label: '画用紙' },
  { kind: 'canvas', label: 'キャンバス地' },
  { kind: 'rough', label: '粗目' },
];

/**
 * キャンバス地（布目）の濃さ。縦糸と横糸が交互に浮き沈みする織り目を作る
 */
export function canvasWeaveAlpha(size = 128, period = 8): Uint8ClampedArray {
  const out = new Uint8ClampedArray(size * size);
  const random = seededRandom(0x2c1b3c6d);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cellX = Math.floor(x / period);
      const cellY = Math.floor(y / period);
      const u = (x % period) / period;
      const v = (y % period) / period;
      // 糸の丸み。糸の真ん中が高く、糸と糸の間が低い
      const threadX = Math.sin(Math.PI * u);
      const threadY = Math.sin(Math.PI * v);
      // 縦糸が上に来るか横糸が上に来るかを、升目ごとに入れ替える
      const over = (cellX + cellY) % 2 === 0 ? threadX : threadY;
      const height = 0.35 + 0.55 * over + 0.1 * random();
      out[y * size + x] = Math.round(Math.min(1, Math.max(0, height)) * 255);
    }
  }
  return out;
}

/**
 * 粗目の濃さ。大きめの凹みが不規則に散らばる、目の粗い紙
 */
export function roughAlpha(size = 256): Uint8ClampedArray {
  const random = seededRandom(0x5bd1e995);
  const heights = new Float32Array(size * size).fill(1);
  // 凹みを散らす。端をまたいだ凹みは反対側へ回り込ませて、継ぎ目を出さない
  const pits = Math.round((size * size) / 90);
  for (let i = 0; i < pits; i++) {
    const cx = random() * size;
    const cy = random() * size;
    const radius = 1.5 + random() * 4;
    const depth = 0.3 + random() * 0.5;
    const reach = Math.ceil(radius);
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const distance = Math.hypot(dx, dy);
        if (distance > radius) {
          continue;
        }
        const x = (Math.floor(cx) + dx + size) % size;
        const y = (Math.floor(cy) + dy + size) % size;
        const index = y * size + x;
        heights[index] = Math.min(heights[index], 1 - depth * (1 - distance / radius));
      }
    }
  }
  const out = new Uint8ClampedArray(size * size);
  for (let i = 0; i < heights.length; i++) {
    out[i] = Math.round(Math.max(0, heights[i]) * 255);
  }
  return out;
}

/**
 * 食い込む強さを効かせた濃さ。強さ 0 で模様が消え（全部 255）、1 で模様のまま
 */
export function softenAlpha(alpha: number, strength: number): number {
  const clamped = Math.min(1, Math.max(0, strength));
  return Math.round((1 - clamped * (1 - alpha / 255)) * 255);
}

function alphaToCanvas(alpha: Uint8ClampedArray, size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(size, size);
  for (let i = 0; i < alpha.length; i++) {
    image.data[i * 4 + 3] = alpha[i];
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** 紙質の模様のタイルを作る。brush と none は模様を持たないので null */
export function createTextureTile(kind: PaperTextureKind): HTMLCanvasElement | null {
  if (kind === 'grain') {
    return createPaperGrain();
  }
  if (kind === 'canvas') {
    return alphaToCanvas(canvasWeaveAlpha(128), 128);
  }
  if (kind === 'rough') {
    return alphaToCanvas(roughAlpha(256), 256);
  }
  return null;
}
