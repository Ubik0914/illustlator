/**
 * ベクターレイヤーの線。
 *
 * 線は「制御点の並び」として持ち、各点に線幅を持たせる。曲線は制御点を必ず
 * 通る形（Catmull-Rom）で結ぶので、点を動かせばそのまま線の形が変わる。
 *
 * レイヤーの絵（canvas）はこの線から描き直したものになる。保存や書き出し、
 * 合成は普通のレイヤーと同じ絵を使い、線の編集だけがこのデータを使う
 */

export interface VectorPoint {
  x: number;
  y: number;
  /** この点での線幅（px） */
  w: number;
}

export interface VectorStroke {
  id: string;
  color: string;
  /** 0〜1 */
  opacity: number;
  points: VectorPoint[];
}

export interface VectorContent {
  strokes: VectorStroke[];
}

export const EMPTY_VECTOR: VectorContent = { strokes: [] };

const MIN_WIDTH = 0.1;
const MAX_WIDTH = 2000;
// 1 区間を何本の小さな直線に分けて描くか
const SAMPLES_PER_SEGMENT = 12;

let strokeCounter = 0;

/** 線の ID を振る。保存し直しても重ならなければよいので、時刻と通し番号で作る */
export function newStrokeId(): string {
  strokeCounter += 1;
  return `vs-${Date.now().toString(36)}-${strokeCounter.toString(36)}`;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function clampWidth(width: number): number {
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width));
}

/**
 * 保存データから読んだ値を、扱える形に整える。
 * 読めない点・線は捨てる。形そのものが違うときは undefined を返す
 */
export function normalizeVectorContent(raw: unknown): VectorContent | undefined {
  if (typeof raw !== 'object' || raw === null) {
    return undefined;
  }
  const strokesRaw = (raw as Record<string, unknown>).strokes;
  if (!Array.isArray(strokesRaw)) {
    return undefined;
  }
  const strokes: VectorStroke[] = [];
  for (const entry of strokesRaw) {
    if (typeof entry !== 'object' || entry === null) {
      continue;
    }
    const stroke = entry as Record<string, unknown>;
    if (!Array.isArray(stroke.points)) {
      continue;
    }
    const points: VectorPoint[] = [];
    for (const pointRaw of stroke.points) {
      if (typeof pointRaw !== 'object' || pointRaw === null) {
        continue;
      }
      const point = pointRaw as Record<string, unknown>;
      if (isFiniteNumber(point.x) && isFiniteNumber(point.y) && isFiniteNumber(point.w)) {
        points.push({ x: point.x, y: point.y, w: clampWidth(point.w) });
      }
    }
    if (points.length === 0) {
      continue;
    }
    strokes.push({
      id: typeof stroke.id === 'string' && stroke.id ? stroke.id : newStrokeId(),
      color:
        typeof stroke.color === 'string' && /^#[0-9a-f]{6}$/i.test(stroke.color)
          ? stroke.color
          : '#000000',
      opacity: isFiniteNumber(stroke.opacity) ? Math.min(1, Math.max(0, stroke.opacity)) : 1,
      points,
    });
  }
  return { strokes };
}

// ---- 曲線の形 ----

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

/**
 * 区間 index（点 index と index+1 の間）の、割合 t の位置を求める。
 * 線幅は 2 点の間でまっすぐ移り変わる
 */
export function pointOnSegment(points: VectorPoint[], index: number, t: number): VectorPoint {
  const p1 = points[index];
  const p2 = points[Math.min(points.length - 1, index + 1)];
  const p0 = points[Math.max(0, index - 1)];
  const p3 = points[Math.min(points.length - 1, index + 2)];
  return {
    x: catmullRom(p0.x, p1.x, p2.x, p3.x, t),
    y: catmullRom(p0.y, p1.y, p2.y, p3.y, t),
    w: p1.w + (p2.w - p1.w) * t,
  };
}

/** 線を細かな点の並びにする。描くときと、線の近くを押したかを調べるときに使う */
export function sampleStroke(
  points: VectorPoint[],
  samplesPerSegment = SAMPLES_PER_SEGMENT,
): VectorPoint[] {
  if (points.length <= 1) {
    return points.map((point) => ({ ...point }));
  }
  const result: VectorPoint[] = [];
  for (let index = 0; index < points.length - 1; index += 1) {
    for (let step = 0; step < samplesPerSegment; step += 1) {
      result.push(pointOnSegment(points, index, step / samplesPerSegment));
    }
  }
  result.push({ ...points[points.length - 1] });
  return result;
}

/**
 * Catmull-Rom の区間を、同じ形の 3 次ベジェの制御点に置き換える。
 * SVG の書き出しで使う
 */
export function segmentToBezier(
  points: VectorPoint[],
  index: number,
): { c1: { x: number; y: number }; c2: { x: number; y: number }; end: VectorPoint } {
  const p1 = points[index];
  const p2 = points[index + 1];
  const p0 = points[Math.max(0, index - 1)];
  const p3 = points[Math.min(points.length - 1, index + 2)];
  return {
    c1: { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 },
    c2: { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 },
    end: p2,
  };
}

// ---- 当たり判定 ----

function distanceToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): { distance: number; t: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / lengthSq));
  return { distance: Math.hypot(px - (ax + dx * t), py - (ay + dy * t)), t };
}

export interface StrokeHit {
  strokeId: string;
  distance: number;
  /** いちばん近い区間（点 segment と segment+1 の間） */
  segment: number;
  /** 区間の中の位置（0〜1） */
  t: number;
}

/**
 * 位置にいちばん近い線を探す。線の太さの半分に tolerance を足した距離までを当たりとする。
 * 上に描いた線（あとの線）を先に調べる
 */
export function hitTestStroke(
  content: VectorContent,
  x: number,
  y: number,
  tolerance: number,
): StrokeHit | null {
  let best: StrokeHit | null = null;
  for (let strokeIndex = content.strokes.length - 1; strokeIndex >= 0; strokeIndex -= 1) {
    const stroke = content.strokes[strokeIndex];
    const hit = nearestOnStroke(stroke, x, y);
    if (!hit) {
      continue;
    }
    const reach = hit.width / 2 + tolerance;
    if (hit.distance <= reach && (!best || hit.distance < best.distance)) {
      best = { strokeId: stroke.id, distance: hit.distance, segment: hit.segment, t: hit.t };
    }
  }
  return best;
}

/** 線の上でいちばん近い位置。区間とその中の割合で返す */
export function nearestOnStroke(
  stroke: VectorStroke,
  x: number,
  y: number,
): { distance: number; segment: number; t: number; width: number } | null {
  const points = stroke.points;
  if (points.length === 0) {
    return null;
  }
  if (points.length === 1) {
    return { distance: Math.hypot(x - points[0].x, y - points[0].y), segment: 0, t: 0, width: points[0].w };
  }
  let best = { distance: Number.POSITIVE_INFINITY, segment: 0, t: 0, width: points[0].w };
  for (let segment = 0; segment < points.length - 1; segment += 1) {
    let previous = pointOnSegment(points, segment, 0);
    for (let step = 1; step <= SAMPLES_PER_SEGMENT; step += 1) {
      const current = pointOnSegment(points, segment, step / SAMPLES_PER_SEGMENT);
      const result = distanceToSegment(x, y, previous.x, previous.y, current.x, current.y);
      if (result.distance < best.distance) {
        best = {
          distance: result.distance,
          segment,
          t: (step - 1 + result.t) / SAMPLES_PER_SEGMENT,
          width: previous.w + (current.w - previous.w) * result.t,
        };
      }
      previous = current;
    }
  }
  return best;
}

/** 位置から radius 以内にある制御点のうち、いちばん近いものの番号。無ければ -1 */
export function nearestPointIndex(stroke: VectorStroke, x: number, y: number, radius: number): number {
  let bestIndex = -1;
  let bestDistance = radius;
  stroke.points.forEach((point, index) => {
    const distance = Math.hypot(point.x - x, point.y - y);
    if (distance <= bestDistance) {
      bestDistance = distance;
      bestIndex = index;
    }
  });
  return bestIndex;
}

// ---- 編集 ----

function replaceStroke(content: VectorContent, stroke: VectorStroke): VectorContent {
  return { strokes: content.strokes.map((entry) => (entry.id === stroke.id ? stroke : entry)) };
}

export function findStroke(content: VectorContent, strokeId: string): VectorStroke | undefined {
  return content.strokes.find((stroke) => stroke.id === strokeId);
}

export function addStroke(content: VectorContent, stroke: VectorStroke): VectorContent {
  return { strokes: [...content.strokes, stroke] };
}

export function removeStroke(content: VectorContent, strokeId: string): VectorContent {
  return { strokes: content.strokes.filter((stroke) => stroke.id !== strokeId) };
}

/** 制御点を動かす */
export function movePoint(
  content: VectorContent,
  strokeId: string,
  index: number,
  x: number,
  y: number,
): VectorContent {
  const stroke = findStroke(content, strokeId);
  if (!stroke || !stroke.points[index]) {
    return content;
  }
  const points = stroke.points.map((point, pointIndex) =>
    pointIndex === index ? { ...point, x, y } : point,
  );
  return replaceStroke(content, { ...stroke, points });
}

/**
 * 区間 segment の割合 t の位置に制御点を足す。足した点は線の上に置くので、
 * 足しただけでは形がほとんど変わらない
 *
 * @return 足したあとの内容と、足した点の番号
 */
export function insertPoint(
  content: VectorContent,
  strokeId: string,
  segment: number,
  t: number,
): { content: VectorContent; index: number } {
  const stroke = findStroke(content, strokeId);
  if (!stroke || stroke.points.length < 2 || segment < 0 || segment >= stroke.points.length - 1) {
    return { content, index: -1 };
  }
  const added = pointOnSegment(stroke.points, segment, Math.min(1, Math.max(0, t)));
  const points = [...stroke.points];
  points.splice(segment + 1, 0, added);
  return { content: replaceStroke(content, { ...stroke, points }), index: segment + 1 };
}

/** 制御点を消す。点が 1 つも残らなければ線ごと消す */
export function deletePoint(content: VectorContent, strokeId: string, index: number): VectorContent {
  const stroke = findStroke(content, strokeId);
  if (!stroke || !stroke.points[index]) {
    return content;
  }
  const points = stroke.points.filter((_, pointIndex) => pointIndex !== index);
  if (points.length === 0) {
    return removeStroke(content, strokeId);
  }
  return replaceStroke(content, { ...stroke, points });
}

/** 1 つの制御点の線幅を変える */
export function setPointWidth(
  content: VectorContent,
  strokeId: string,
  index: number,
  width: number,
): VectorContent {
  const stroke = findStroke(content, strokeId);
  if (!stroke || !stroke.points[index]) {
    return content;
  }
  const points = stroke.points.map((point, pointIndex) =>
    pointIndex === index ? { ...point, w: clampWidth(width) } : point,
  );
  return replaceStroke(content, { ...stroke, points });
}

/** 線の中でいちばん太いところの幅 */
export function strokeMaxWidth(stroke: VectorStroke): number {
  return stroke.points.reduce((max, point) => Math.max(max, point.w), 0);
}

/**
 * 線全体の太さを変える。いちばん太いところが width になるよう、
 * 各点の幅を同じ割合で変えるので、入り抜きの形は保たれる
 */
export function setStrokeWidth(content: VectorContent, strokeId: string, width: number): VectorContent {
  const stroke = findStroke(content, strokeId);
  if (!stroke) {
    return content;
  }
  const max = strokeMaxWidth(stroke);
  if (max <= 0) {
    return content;
  }
  const ratio = clampWidth(width) / max;
  const points = stroke.points.map((point) => ({ ...point, w: clampWidth(point.w * ratio) }));
  return replaceStroke(content, { ...stroke, points });
}

/** 線の色を変える */
export function setStrokeColor(content: VectorContent, strokeId: string, color: string): VectorContent {
  const stroke = findStroke(content, strokeId);
  if (!stroke) {
    return content;
  }
  return replaceStroke(content, { ...stroke, color });
}

/** すべての線を平行に動かす。キャンバスの大きさを変えたときに使う */
export function translateVectorContent(content: VectorContent, dx: number, dy: number): VectorContent {
  if (dx === 0 && dy === 0) {
    return content;
  }
  return {
    strokes: content.strokes.map((stroke) => ({
      ...stroke,
      points: stroke.points.map((point) => ({ ...point, x: point.x + dx, y: point.y + dy })),
    })),
  };
}

// ---- 単純化 ----

/**
 * 形をあまり変えずに制御点を減らす（Ramer-Douglas-Peucker）。
 * 始点と終点は必ず残す。tolerance は元の点から何 px までずれてよいか
 */
export function simplifyPoints(points: VectorPoint[], tolerance: number): VectorPoint[] {
  if (points.length <= 2) {
    return points.map((point) => ({ ...point }));
  }
  const keep = new Array<boolean>(points.length).fill(false);
  keep[0] = true;
  keep[points.length - 1] = true;
  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    let farthest = -1;
    let farthestDistance = tolerance;
    for (let index = start + 1; index < end; index += 1) {
      const { distance } = distanceToSegment(
        points[index].x,
        points[index].y,
        points[start].x,
        points[start].y,
        points[end].x,
        points[end].y,
      );
      if (distance > farthestDistance) {
        farthestDistance = distance;
        farthest = index;
      }
    }
    if (farthest >= 0) {
      keep[farthest] = true;
      stack.push([start, farthest], [farthest, end]);
    }
  }
  return points.filter((_, index) => keep[index]).map((point) => ({ ...point }));
}

/** 線の制御点を減らす。strokeId を省くとレイヤーのすべての線を減らす */
export function simplifyContent(
  content: VectorContent,
  tolerance: number,
  strokeId?: string,
): VectorContent {
  return {
    strokes: content.strokes.map((stroke) =>
      strokeId === undefined || stroke.id === strokeId
        ? { ...stroke, points: simplifyPoints(stroke.points, tolerance) }
        : stroke,
    ),
  };
}

// ---- つなぎ ----

/**
 * 2 本の線を 1 本につなぐ。互いにいちばん近い端どうしを結ぶ。
 * つないだ線は 1 本目の色・不透明度・ID を引き継ぐ
 */
export function joinStrokes(content: VectorContent, firstId: string, secondId: string): VectorContent {
  const first = findStroke(content, firstId);
  const second = findStroke(content, secondId);
  if (!first || !second || first.id === second.id) {
    return content;
  }
  const a = first.points;
  const b = second.points;
  const candidates: Array<{ distance: number; left: VectorPoint[]; right: VectorPoint[] }> = [
    { distance: dist(a[a.length - 1], b[0]), left: a, right: b },
    { distance: dist(a[a.length - 1], b[b.length - 1]), left: a, right: [...b].reverse() },
    { distance: dist(a[0], b[b.length - 1]), left: b, right: a },
    { distance: dist(a[0], b[0]), left: [...a].reverse(), right: b },
  ];
  candidates.sort((x, y) => x.distance - y.distance);
  const { left, right, distance } = candidates[0];
  // 端どうしがほぼ重なっていれば、同じ所に点が 2 つ並ばないよう片方を落とす
  const tail = distance < 0.5 ? right.slice(1) : right;
  const joined: VectorStroke = { ...first, points: [...left, ...tail].map((point) => ({ ...point })) };
  const strokes: VectorStroke[] = [];
  for (const stroke of content.strokes) {
    if (stroke.id === first.id) {
      strokes.push(joined);
    } else if (stroke.id !== second.id) {
      strokes.push(stroke);
    }
  }
  return { strokes };
}

function dist(a: VectorPoint, b: VectorPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// ---- 描き直し ----

/**
 * 線の一部を、新しくなぞった線で置き換える。
 *
 * なぞり始めと終わりのそれぞれについて、元の線の制御点のうちいちばん近いものを探す。
 * 両方が reach 以内なら、その間を置き換える。片方だけなら、そちら側から先を
 * 置き換える（端の近くから描けば線を延ばせる）。どちらも遠ければ何もしない。
 * 新しい点の線幅は、置き換える範囲の両端の幅からなだらかに移す
 */
export function redrawStroke(
  content: VectorContent,
  strokeId: string,
  drawn: Array<{ x: number; y: number }>,
  reach: number,
): VectorContent {
  const stroke = findStroke(content, strokeId);
  if (!stroke || drawn.length < 2 || stroke.points.length === 0) {
    return content;
  }
  const points = stroke.points;
  const nearest = (target: { x: number; y: number }) => {
    let bestIndex = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    points.forEach((point, index) => {
      const distance = Math.hypot(point.x - target.x, point.y - target.y);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = index;
      }
    });
    return { index: bestIndex, distance: bestDistance };
  };
  let path = drawn;
  let start = nearest(path[0]);
  let end = nearest(path[path.length - 1]);
  let startNear = start.distance <= reach;
  let endNear = end.distance <= reach;
  if (!startNear && !endNear) {
    return content;
  }
  if (startNear && endNear && start.index > end.index) {
    // 線と逆向きになぞったときは、向きをそろえてから置き換える
    path = [...path].reverse();
    [start, end] = [end, start];
  } else if (startNear && !endNear && start.index === 0 && points.length > 1) {
    // 始点の近くから外へ描いたときは、始点の手前に延ばす
    path = [...path].reverse();
    [start, end] = [end, start];
    [startNear, endNear] = [endNear, startNear];
  } else if (!startNear && endNear && end.index === points.length - 1 && points.length > 1) {
    // 終点の外から終点へ向かって描いたときは、終点の先に延ばす
    path = [...path].reverse();
    [start, end] = [end, start];
    [startNear, endNear] = [endNear, startNear];
  }
  const head = startNear ? points.slice(0, start.index) : [];
  const tail = endNear ? points.slice(end.index + 1) : [];
  const startWidth = startNear ? points[start.index].w : endNear ? points[end.index].w : points[0].w;
  const endWidth = endNear ? points[end.index].w : startWidth;
  const replaced = path.map((point, index) => {
    const ratio = path.length === 1 ? 0 : index / (path.length - 1);
    return { x: point.x, y: point.y, w: startWidth + (endWidth - startWidth) * ratio };
  });
  return replaceStroke(content, { ...stroke, points: [...head, ...replaced, ...tail] });
}

// ---- 消しゴム ----

/** なぞった位置から radius 以内を通る線を、線ごと消す */
export function eraseStrokesNear(
  content: VectorContent,
  path: Array<{ x: number; y: number }>,
  radius: number,
): VectorContent {
  const strokes = content.strokes.filter((stroke) => {
    return !path.some((point) => {
      const hit = nearestOnStroke(stroke, point.x, point.y);
      return hit !== null && hit.distance <= radius + hit.width / 2;
    });
  });
  return strokes.length === content.strokes.length ? content : { strokes };
}

// ---- 描画 ----

/** 1 本の線を描く。細かな直線をつなぎ、つなぎ目は丸めて段差を隠す */
export function drawStroke(ctx: CanvasRenderingContext2D, stroke: VectorStroke): void {
  const samples = sampleStroke(stroke.points);
  if (samples.length === 0) {
    return;
  }
  ctx.save();
  ctx.strokeStyle = stroke.color;
  ctx.fillStyle = stroke.color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (samples.length === 1) {
    ctx.beginPath();
    ctx.arc(samples[0].x, samples[0].y, samples[0].w / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }
  for (let index = 1; index < samples.length; index += 1) {
    const from = samples[index - 1];
    const to = samples[index];
    ctx.lineWidth = (from.w + to.w) / 2;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * レイヤーの絵を、線のデータから描き直す。
 * 半透明の線は、重なった部分が濃くならないよう別の紙に描いてから重ねる
 */
export function renderVectorContent(canvas: HTMLCanvasElement, content: VectorContent): void {
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  let scratch: HTMLCanvasElement | null = null;
  for (const stroke of content.strokes) {
    if (stroke.opacity >= 1) {
      drawStroke(ctx, stroke);
      continue;
    }
    if (!scratch) {
      scratch = document.createElement('canvas');
      scratch.width = canvas.width;
      scratch.height = canvas.height;
    }
    const scratchCtx = scratch.getContext('2d')!;
    scratchCtx.clearRect(0, 0, scratch.width, scratch.height);
    drawStroke(scratchCtx, stroke);
    ctx.save();
    ctx.globalAlpha = stroke.opacity;
    ctx.drawImage(scratch, 0, 0);
    ctx.restore();
  }
}
