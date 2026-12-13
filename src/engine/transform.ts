export interface TransformPoint {
  x: number;
  y: number;
}

export interface Quad {
  tl: TransformPoint;
  tr: TransformPoint;
  br: TransformPoint;
  bl: TransformPoint;
}

export function quadFromRect(x: number, y: number, width: number, height: number): Quad {
  return {
    tl: { x, y },
    tr: { x: x + width, y },
    br: { x: x + width, y: y + height },
    bl: { x, y: y + height },
  };
}

export function quadCenter(quad: Quad): TransformPoint {
  return {
    x: (quad.tl.x + quad.tr.x + quad.br.x + quad.bl.x) / 4,
    y: (quad.tl.y + quad.tr.y + quad.br.y + quad.bl.y) / 4,
  };
}

export function quadBounds(quad: Quad): { x: number; y: number; width: number; height: number } {
  const xs = [quad.tl.x, quad.tr.x, quad.br.x, quad.bl.x];
  const ys = [quad.tl.y, quad.tr.y, quad.br.y, quad.bl.y];
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return { x: minX, y: minY, width: Math.max(...xs) - minX, height: Math.max(...ys) - minY };
}

export function rotateQuad(quad: Quad, center: TransformPoint, angle: number): Quad {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const rotate = (p: TransformPoint): TransformPoint => {
    const dx = p.x - center.x;
    const dy = p.y - center.y;
    return { x: center.x + dx * cos - dy * sin, y: center.y + dx * sin + dy * cos };
  };
  return { tl: rotate(quad.tl), tr: rotate(quad.tr), br: rotate(quad.br), bl: rotate(quad.bl) };
}

export function translateQuad(quad: Quad, dx: number, dy: number): Quad {
  const move = (p: TransformPoint): TransformPoint => ({ x: p.x + dx, y: p.y + dy });
  return { tl: move(quad.tl), tr: move(quad.tr), br: move(quad.br), bl: move(quad.bl) };
}

export function scaleQuadFrom(quad: Quad, origin: TransformPoint, factor: number): Quad {
  const scale = (p: TransformPoint): TransformPoint => ({
    x: origin.x + (p.x - origin.x) * factor,
    y: origin.y + (p.y - origin.y) * factor,
  });
  return { tl: scale(quad.tl), tr: scale(quad.tr), br: scale(quad.br), bl: scale(quad.bl) };
}

// 変形枠の横の長さを返す。回転していても、見た目どおりの幅になる
export function quadWidth(quad: Quad): number {
  return Math.hypot(quad.tr.x - quad.tl.x, quad.tr.y - quad.tl.y);
}

export function quadHeight(quad: Quad): number {
  return Math.hypot(quad.bl.x - quad.tl.x, quad.bl.y - quad.tl.y);
}

// 中心と向きはそのままに、幅と高さを指定の値に差し替える。
// 拡大縮小を数字で入力するために使う。
// 枠がゆがんでいる場合も、今の縦横の向きを基準にして長方形に整える
export function setQuadSize(quad: Quad, width: number, height: number): Quad {
  const center = quadCenter(quad);
  const uxRaw = { x: quad.tr.x - quad.tl.x, y: quad.tr.y - quad.tl.y };
  const uyRaw = { x: quad.bl.x - quad.tl.x, y: quad.bl.y - quad.tl.y };
  const uxLen = Math.hypot(uxRaw.x, uxRaw.y) || 1;
  const uyLen = Math.hypot(uyRaw.x, uyRaw.y) || 1;
  const ux = { x: uxRaw.x / uxLen, y: uxRaw.y / uxLen };
  const uy = { x: uyRaw.x / uyLen, y: uyRaw.y / uyLen };
  const hw = width / 2;
  const hh = height / 2;
  const corner = (sx: number, sy: number): TransformPoint => ({
    x: center.x + ux.x * sx * hw + uy.x * sy * hh,
    y: center.y + ux.y * sx * hw + uy.y * sy * hh,
  });
  return { tl: corner(-1, -1), tr: corner(1, -1), br: corner(1, 1), bl: corner(-1, 1) };
}

export function flipQuad(quad: Quad, axis: 'horizontal' | 'vertical'): Quad {
  const center = quadCenter(quad);
  const flip = (p: TransformPoint): TransformPoint =>
    axis === 'horizontal'
      ? { x: 2 * center.x - p.x, y: p.y }
      : { x: p.x, y: 2 * center.y - p.y };
  return { tl: flip(quad.tl), tr: flip(quad.tr), br: flip(quad.br), bl: flip(quad.bl) };
}

export function bilinearPoint(quad: Quad, u: number, v: number): TransformPoint {
  const topX = quad.tl.x + (quad.tr.x - quad.tl.x) * u;
  const topY = quad.tl.y + (quad.tr.y - quad.tl.y) * u;
  const bottomX = quad.bl.x + (quad.br.x - quad.bl.x) * u;
  const bottomY = quad.bl.y + (quad.br.y - quad.bl.y) * u;
  return { x: topX + (bottomX - topX) * v, y: topY + (bottomY - topY) * v };
}

export function solveAffine(
  s0: TransformPoint,
  s1: TransformPoint,
  s2: TransformPoint,
  d0: TransformPoint,
  d1: TransformPoint,
  d2: TransformPoint,
): [number, number, number, number, number, number] | null {
  const denom =
    s0.x * (s1.y - s2.y) + s1.x * (s2.y - s0.y) + s2.x * (s0.y - s1.y);
  if (Math.abs(denom) < 1e-9) {
    return null;
  }
  const a =
    (d0.x * (s1.y - s2.y) + d1.x * (s2.y - s0.y) + d2.x * (s0.y - s1.y)) / denom;
  const c =
    (d0.x * (s2.x - s1.x) + d1.x * (s0.x - s2.x) + d2.x * (s1.x - s0.x)) / denom;
  const e = d0.x - a * s0.x - c * s0.y;
  const b =
    (d0.y * (s1.y - s2.y) + d1.y * (s2.y - s0.y) + d2.y * (s0.y - s1.y)) / denom;
  const d =
    (d0.y * (s2.x - s1.x) + d1.y * (s0.x - s2.x) + d2.y * (s1.x - s0.x)) / denom;
  const f = d0.y - b * s0.x - d * s0.y;
  return [a, b, c, d, e, f];
}

const DEFAULT_GRID = 16;

/**
 * 枠が平行四辺形か。
 *
 * 移動・回転・拡大縮小だけでできた枠は必ず平行四辺形になる。そのときは
 * 三角形に切らず 1 回で描けるので、つなぎ目そのものが生まれない。
 * 角を 1 つだけ動かして形をゆがめたときは平行四辺形にならない
 *
 * @param tolerance 許す食い違い（画素）。計算の丸め誤差ぶんは見逃す
 */
export function isParallelogram(quad: Quad, tolerance = 0.01): boolean {
  // 平行四辺形なら「向かい合う角の和」が両方とも同じ点になる
  const dx = quad.tl.x + quad.br.x - (quad.tr.x + quad.bl.x);
  const dy = quad.tl.y + quad.br.y - (quad.tr.y + quad.bl.y);
  return Math.abs(dx) <= tolerance && Math.abs(dy) <= tolerance;
}

export function drawWarped(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement,
  quad: Quad,
  grid = DEFAULT_GRID,
): void {
  const width = source.width;
  const height = source.height;
  if (width === 0 || height === 0) {
    return;
  }

  // 平行四辺形なら 1 回で描ける。三角形に切らないので、つなぎ目に
  // 隙間が出ることもない。移動・回転・拡大縮小はすべてここを通る
  if (isParallelogram(quad)) {
    const matrix = solveAffine(
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: width, y: height },
      quad.tl,
      quad.tr,
      quad.br,
    );
    if (matrix) {
      ctx.save();
      ctx.transform(matrix[0], matrix[1], matrix[2], matrix[3], matrix[4], matrix[5]);
      ctx.drawImage(source, 0, 0);
      ctx.restore();
      return;
    }
  }

  for (let row = 0; row < grid; row++) {
    for (let col = 0; col < grid; col++) {
      const u0 = col / grid;
      const u1 = (col + 1) / grid;
      const v0 = row / grid;
      const v1 = (row + 1) / grid;
      const s00 = { x: u0 * width, y: v0 * height };
      const s10 = { x: u1 * width, y: v0 * height };
      const s11 = { x: u1 * width, y: v1 * height };
      const s01 = { x: u0 * width, y: v1 * height };
      const d00 = bilinearPoint(quad, u0, v0);
      const d10 = bilinearPoint(quad, u1, v0);
      const d11 = bilinearPoint(quad, u1, v1);
      const d01 = bilinearPoint(quad, u0, v1);
      drawTexturedTriangle(ctx, source, s00, s10, s11, d00, d10, d11);
      drawTexturedTriangle(ctx, source, s00, s11, s01, d00, d11, d01);
    }
  }
}

// メッシュ変形で使う、縦横に並んだつまみの位置。points には上の行から順に入れる
export interface MeshGrid {
  cols: number;
  rows: number;
  points: TransformPoint[];
}

export function createMeshGrid(
  bounds: { x: number; y: number; width: number; height: number },
  cols = 3,
  rows = 3,
): MeshGrid {
  const points: TransformPoint[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      points.push({
        x: bounds.x + (bounds.width * c) / (cols - 1),
        y: bounds.y + (bounds.height * r) / (rows - 1),
      });
    }
  }
  return { cols, rows, points };
}

export function meshBounds(mesh: MeshGrid): { x: number; y: number; width: number; height: number } {
  const xs = mesh.points.map((p) => p.x);
  const ys = mesh.points.map((p) => p.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return { x: minX, y: minY, width: Math.max(...xs) - minX, height: Math.max(...ys) - minY };
}

export function translateMesh(mesh: MeshGrid, dx: number, dy: number): MeshGrid {
  return { ...mesh, points: mesh.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) };
}

export function flipMesh(mesh: MeshGrid, axis: 'horizontal' | 'vertical'): MeshGrid {
  const bounds = meshBounds(mesh);
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;
  const { cols, rows, points } = mesh;
  const flipped: TransformPoint[] = new Array(points.length);
  // 反転しても「左上が 0 番目」という並びが保たれるよう、格納する順番も一緒に入れ替える
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const p = points[r * cols + c];
      const flippedPoint =
        axis === 'horizontal' ? { x: 2 * cx - p.x, y: p.y } : { x: p.x, y: 2 * cy - p.y };
      const dstCol = axis === 'horizontal' ? cols - 1 - c : c;
      const dstRow = axis === 'vertical' ? rows - 1 - r : r;
      flipped[dstRow * cols + dstCol] = flippedPoint;
    }
  }
  return { cols, rows, points: flipped };
}

export function drawMeshWarped(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement,
  mesh: MeshGrid,
): void {
  const { cols, rows, points } = mesh;
  const width = source.width;
  const height = source.height;
  if (width === 0 || height === 0 || cols < 2 || rows < 2) {
    return;
  }
  const cellW = width / (cols - 1);
  const cellH = height / (rows - 1);
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const s00 = { x: c * cellW, y: r * cellH };
      const s10 = { x: (c + 1) * cellW, y: r * cellH };
      const s01 = { x: c * cellW, y: (r + 1) * cellH };
      const s11 = { x: (c + 1) * cellW, y: (r + 1) * cellH };
      const d00 = points[r * cols + c];
      const d10 = points[r * cols + (c + 1)];
      const d01 = points[(r + 1) * cols + c];
      const d11 = points[(r + 1) * cols + (c + 1)];
      drawTexturedTriangle(ctx, source, s00, s10, s11, d00, d10, d11);
      drawTexturedTriangle(ctx, source, s00, s11, s01, d00, d11, d01);
    }
  }
}


/**
 * 三角形どうしのつなぎ目を重ねる幅（画素）。
 *
 * 切り抜きの縁はなめらかに描かれるため、隣り合う三角形が同じ辺を
 * 半分ずつしか塗らず、細い筋になって見える。少し重ねて塗りつぶす
 */
const SEAM_OVERLAP = 0.5;

/** 2 本の直線が交わる点。平行なときは null */
function lineIntersection(
  p: TransformPoint,
  u: TransformPoint,
  q: TransformPoint,
  v: TransformPoint,
): TransformPoint | null {
  const denom = u.x * v.y - u.y * v.x;
  if (Math.abs(denom) < 1e-9) {
    return null;
  }
  const t = ((q.x - p.x) * v.y - (q.y - p.y) * v.x) / denom;
  return { x: p.x + u.x * t, y: p.y + u.y * t };
}

/**
 * 三角形を、どの辺からも同じ幅だけ外へ広げる。
 *
 * 重心から放射状に伸ばすと、細長い三角形では辺に対して斜めに動くだけで、
 * 肝心の辺がほとんど外へ出ない。辺ごとに垂直な向きへ押し出してから、
 * 押し出した辺どうしの交点を新しい角にする
 */
export function growTriangle(
  p0: TransformPoint,
  p1: TransformPoint,
  p2: TransformPoint,
  amount: number,
): [TransformPoint, TransformPoint, TransformPoint] {
  // 辺を外側へ押し出す。外側は「向かい合う角から離れる向き」
  const push = (
    a: TransformPoint,
    b: TransformPoint,
    away: TransformPoint,
  ): { point: TransformPoint; direction: TransformPoint } | null => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (length < 1e-9) {
      return null;
    }
    let nx = -dy / length;
    let ny = dx / length;
    if (nx * (away.x - a.x) + ny * (away.y - a.y) > 0) {
      nx = -nx;
      ny = -ny;
    }
    return {
      point: { x: a.x + nx * amount, y: a.y + ny * amount },
      direction: { x: dx, y: dy },
    };
  };

  const edgeA = push(p0, p1, p2);
  const edgeB = push(p1, p2, p0);
  const edgeC = push(p2, p0, p1);
  if (!edgeA || !edgeB || !edgeC) {
    // つぶれた三角形は広げようがない。そのまま返す
    return [p0, p1, p2];
  }

  // 角はそれぞれ、そこで交わる 2 辺の交点になる
  const corner = (
    first: { point: TransformPoint; direction: TransformPoint },
    second: { point: TransformPoint; direction: TransformPoint },
    fallback: TransformPoint,
  ): TransformPoint =>
    lineIntersection(first.point, first.direction, second.point, second.direction) ?? fallback;

  return [
    corner(edgeC, edgeA, p0),
    corner(edgeA, edgeB, p1),
    corner(edgeB, edgeC, p2),
  ];
}

function drawTexturedTriangle(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement,
  s0: TransformPoint,
  s1: TransformPoint,
  s2: TransformPoint,
  d0: TransformPoint,
  d1: TransformPoint,
  d2: TransformPoint,
): void {
  const matrix = solveAffine(s0, s1, s2, d0, d1, d2);
  if (!matrix) {
    return;
  }
  ctx.save();
  ctx.beginPath();
  const [e0, e1, e2] = growTriangle(d0, d1, d2, SEAM_OVERLAP);
  ctx.moveTo(e0.x, e0.y);
  ctx.lineTo(e1.x, e1.y);
  ctx.lineTo(e2.x, e2.y);
  ctx.closePath();
  ctx.clip();
  ctx.transform(matrix[0], matrix[1], matrix[2], matrix[3], matrix[4], matrix[5]);
  ctx.drawImage(source, 0, 0);
  ctx.restore();
}
