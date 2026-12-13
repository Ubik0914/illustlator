export interface Point2D {
  x: number;
  y: number;
}

// 3 点が作る三角形の面積の 2 倍を、向き（表裏）の符号付きで返す。
// 三角形の中のどのあたりに点があるかを求めるのに使う
export function signedArea2(p1: Point2D, p2: Point2D, p3: Point2D): number {
  return (p2.x - p1.x) * (p3.y - p1.y) - (p2.y - p1.y) * (p3.x - p1.x);
}

// 色あいの角度から、三角形の 3 つの頂点（その色あい・白・黒）の位置を求める
export function svTriangleVertices(
  cx: number,
  cy: number,
  triRadius: number,
  hueDeg: number,
): [Point2D, Point2D, Point2D] {
  const hueRad = (hueDeg * Math.PI) / 180;
  const angles = [hueRad, hueRad + (2 * Math.PI) / 3, hueRad - (2 * Math.PI) / 3];
  return angles.map((angle) => ({
    x: cx + Math.cos(angle) * triRadius,
    y: cy + Math.sin(angle) * triRadius,
  })) as [Point2D, Point2D, Point2D];
}
