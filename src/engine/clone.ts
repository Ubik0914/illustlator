/**
 * コピースタンプ。コピー元に指定した場所の絵を、なぞった所へ写す。
 *
 * コピー元とコピー先のずれは、描き始めた位置で決めて以降は変えない。
 * 描くたびにコピー元へ戻ると、同じ所ばかりを何度も写すことになるため
 */

import { dabFalloff, type DabRect } from './mix';

export interface ClonePoint {
  x: number;
  y: number;
}

/** 描き始めた位置とコピー元から、写すときのずれを求める */
export function cloneOffset(source: ClonePoint, start: ClonePoint): ClonePoint {
  return { x: source.x - start.x, y: source.y - start.y };
}

/**
 * コピースタンプを 1 回置く。
 *
 * 写し取る絵は描き始める前の状態（source）から読む。描いている最中の
 * レイヤーから読むと、写したものをまた写して模様が繰り返してしまう
 *
 * @param region 筆の四角のうちレイヤーに収まる部分の画素（その場で書き換える）
 * @param rect 筆の四角
 * @param source コピー元の画素（レイヤー全体）
 * @param offset 写すときのずれ（コピー先 + ずれ = コピー元）
 * @param strength 写す濃さ（0〜1）
 * @param hardness 縁の硬さ（0〜1）。1 に近いほど縁までくっきり写す
 * @param weightAt 画素ごとの効きの掛け率（選択範囲など）
 */
export function cloneDab(
  region: Uint8ClampedArray,
  rect: DabRect,
  cx: number,
  cy: number,
  source: Uint8ClampedArray,
  sourceWidth: number,
  sourceHeight: number,
  offset: ClonePoint,
  strength: number,
  hardness = 0.5,
  weightAt?: (x: number, y: number) => number,
): void {
  const regionWidth = rect.x1 - rect.x0;
  const regionHeight = rect.y1 - rect.y0;
  const radius = rect.size / 2;
  const ox = Math.round(offset.x);
  const oy = Math.round(offset.y);
  const hard = Math.min(0.99, Math.max(0, hardness));
  for (let py = 0; py < regionHeight; py++) {
    for (let px = 0; px < regionWidth; px++) {
      const docX = rect.x0 + px;
      const docY = rect.y0 + py;
      const sx = docX + ox;
      const sy = docY + oy;
      if (sx < 0 || sy < 0 || sx >= sourceWidth || sy >= sourceHeight) {
        continue;
      }
      const falloff = dabFalloff(docX + 0.5 - cx, docY + 0.5 - cy, radius);
      if (falloff <= 0) {
        continue;
      }
      // 硬さのぶんだけ縁の手前まで効きを 1 に保つ
      let t = Math.min(1, falloff / (1 - hard)) * Math.min(1, Math.max(0, strength));
      if (weightAt) {
        t *= weightAt(docX, docY);
      }
      if (t <= 0) {
        continue;
      }
      const offsetDst = (py * regionWidth + px) * 4;
      const offsetSrc = (sy * sourceWidth + sx) * 4;
      // 写す絵を、濃さ t で今の絵の上に重ねる（ふつうの重ね方）
      const srcAlpha = (source[offsetSrc + 3] / 255) * t;
      const dstAlpha = region[offsetDst + 3] / 255;
      const outAlpha = srcAlpha + dstAlpha * (1 - srcAlpha);
      if (outAlpha <= 0) {
        continue;
      }
      for (let channel = 0; channel < 3; channel++) {
        const value =
          (source[offsetSrc + channel] * srcAlpha +
            region[offsetDst + channel] * dstAlpha * (1 - srcAlpha)) /
          outAlpha;
        region[offsetDst + channel] = value;
      }
      region[offsetDst + 3] = outAlpha * 255;
    }
  }
}
