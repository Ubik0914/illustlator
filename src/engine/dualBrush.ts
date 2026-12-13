/**
 * デュアルブラシ。2 種類目のブラシの先端で、1 種類目の先端をくり抜いて描く。
 *
 * 1 種類目の先端を置くたびに、その範囲へ 2 種類目の先端を何個か散らして置き、
 * 重なった所だけを残す。かすれや、毛先の割れた筆の感じを出すのに使う
 */

export interface DualBrushSettings {
  /** 2 種類目のブラシの先端 */
  tip: HTMLCanvasElement;
  /** 2 種類目の先端の大きさ（1 種類目に対する割合） */
  scale: number;
  /** 散らす広さ（1 種類目の大きさに対する割合） */
  scatter: number;
  /** 1 回に置く数 */
  count: number;
}

export interface DualPlacement {
  /** 1 種類目の先端の中心から見た位置 */
  dx: number;
  dy: number;
  size: number;
  angle: number;
}

/**
 * 2 種類目の先端を置く位置を決める。
 *
 * @param random 0〜1 を返す乱数
 * @param size 1 種類目の先端の大きさ（画素）
 */
export function dualPlacements(
  random: () => number,
  size: number,
  scale: number,
  scatter: number,
  count: number,
): DualPlacement[] {
  const placements: DualPlacement[] = [];
  const total = Math.max(1, Math.round(count));
  const dualSize = Math.max(1, size * Math.max(0.05, scale));
  const spread = (size * Math.max(0, scatter)) / 2;
  for (let i = 0; i < total; i++) {
    placements.push({
      dx: (random() * 2 - 1) * spread,
      dy: (random() * 2 - 1) * spread,
      size: dualSize,
      angle: random() * Math.PI * 2,
    });
  }
  return placements;
}
