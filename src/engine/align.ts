/**
 * 整列・分布の計算。
 *
 * 絵の位置は画素の並びそのものなので、ここでは「描かれている範囲」を囲む四角形と、
 * それをどれだけずらすかだけを扱う。実際に画素を動かすのは呼び出し側
 */

export interface AlignRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AlignOffset {
  dx: number;
  dy: number;
}

export type AlignKind = 'left' | 'centerX' | 'right' | 'top' | 'centerY' | 'bottom';

export type DistributeKind = 'horizontal' | 'vertical';

export const ALIGN_LABELS: Record<AlignKind, string> = {
  left: '左揃え',
  centerX: '左右中央揃え',
  right: '右揃え',
  top: '上揃え',
  centerY: '上下中央揃え',
  bottom: '下揃え',
};

export const DISTRIBUTE_LABELS: Record<DistributeKind, string> = {
  horizontal: '左右に均等配置',
  vertical: '上下に均等配置',
};

/** 透明でない画素を囲む四角形。何も描かれていなければ null */
export function contentBounds(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): AlignRect | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    const row = y * width * 4;
    for (let x = 0; x < width; x += 1) {
      if (data[row + x * 4 + 3] === 0) {
        continue;
      }
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) {
    return null;
  }
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/** すべてを囲む四角形。空の一覧なら null */
export function unionRect(rects: AlignRect[]): AlignRect | null {
  if (rects.length === 0) {
    return null;
  }
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const rect of rects) {
    left = Math.min(left, rect.x);
    top = Math.min(top, rect.y);
    right = Math.max(right, rect.x + rect.width);
    bottom = Math.max(bottom, rect.y + rect.height);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** 基準の四角形に合わせるための、それぞれのずらし量 */
export function alignOffsets(
  bounds: AlignRect[],
  reference: AlignRect,
  kind: AlignKind,
): AlignOffset[] {
  return bounds.map((rect) => {
    if (kind === 'left') {
      return { dx: reference.x - rect.x, dy: 0 };
    }
    if (kind === 'right') {
      return { dx: reference.x + reference.width - (rect.x + rect.width), dy: 0 };
    }
    if (kind === 'centerX') {
      const target = reference.x + reference.width / 2 - rect.width / 2;
      return { dx: Math.round(target - rect.x), dy: 0 };
    }
    if (kind === 'top') {
      return { dx: 0, dy: reference.y - rect.y };
    }
    if (kind === 'bottom') {
      return { dx: 0, dy: reference.y + reference.height - (rect.y + rect.height) };
    }
    if (kind === 'centerY') {
      const target = reference.y + reference.height / 2 - rect.height / 2;
      return { dx: 0, dy: Math.round(target - rect.y) };
    }
    throw new Error(`unknown align kind: ${String(kind)}`);
  });
}

/**
 * 中心どうしの間隔がそろうように並べ直すずらし量。
 * 両端のものは動かさず、間のものだけを動かす。3 つ未満では何も動かさない
 */
export function distributeOffsets(bounds: AlignRect[], kind: DistributeKind): AlignOffset[] {
  const offsets: AlignOffset[] = bounds.map(() => ({ dx: 0, dy: 0 }));
  if (bounds.length < 3) {
    return offsets;
  }
  const centerOf = (rect: AlignRect) =>
    kind === 'horizontal' ? rect.x + rect.width / 2 : rect.y + rect.height / 2;
  // 並び順は今の中心の位置で決める。同じ位置なら元の順を保つ
  const order = bounds
    .map((rect, index) => ({ index, center: centerOf(rect) }))
    .sort((a, b) => a.center - b.center || a.index - b.index);
  const first = order[0].center;
  const last = order[order.length - 1].center;
  const step = (last - first) / (order.length - 1);
  order.forEach((entry, position) => {
    if (position === 0 || position === order.length - 1) {
      return;
    }
    const shift = Math.round(first + step * position - entry.center);
    offsets[entry.index] = kind === 'horizontal' ? { dx: shift, dy: 0 } : { dx: 0, dy: shift };
  });
  return offsets;
}
