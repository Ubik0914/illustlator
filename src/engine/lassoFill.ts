import type { FillResult } from './fill';
import type { ShapePoint } from './shapes';

// アンチエイリアスありのとき、1 ピクセルの縦方向をいくつに分けて調べるか
const SUBSAMPLES = 4;

// 囲んだ線（最後の点と最初の点を結んで閉じる）の内側を、絵の範囲で切り取って返す。
// 線が自分と交差したときの内外は、キャンバスの fill と同じ「回り数が 0 でなければ内側」で決める
export function polygonCoverage(
  points: ShapePoint[],
  width: number,
  height: number,
  antialias = true,
): FillResult | null {
  if (points.length < 3 || width <= 0 || height <= 0) {
    return null;
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  const rectX = Math.max(0, Math.floor(minX));
  const rectY = Math.max(0, Math.floor(minY));
  const rectRight = Math.min(width, Math.ceil(maxX));
  const rectBottom = Math.min(height, Math.ceil(maxY));
  const rectWidth = rectRight - rectX;
  const rectHeight = rectBottom - rectY;
  if (rectWidth <= 0 || rectHeight <= 0) {
    return null;
  }

  const coverage = new Float32Array(rectWidth * rectHeight);
  const samples = antialias ? SUBSAMPLES : 1;
  const crossings: Array<{ x: number; dir: number }> = [];
  for (let row = 0; row < rectHeight; row++) {
    for (let sub = 0; sub < samples; sub++) {
      const sampleY = rectY + row + (sub + 0.5) / samples;
      crossings.length = 0;
      for (let i = 0; i < points.length; i++) {
        const a = points[i];
        const b = points[(i + 1) % points.length];
        if (a.y === b.y) {
          continue;
        }
        const goingDown = b.y > a.y;
        const top = goingDown ? a : b;
        const bottom = goingDown ? b : a;
        // 上端を含み下端を含まない。頂点を 2 回数えないようにするため
        if (sampleY < top.y || sampleY >= bottom.y) {
          continue;
        }
        const t = (sampleY - a.y) / (b.y - a.y);
        crossings.push({ x: a.x + (b.x - a.x) * t, dir: goingDown ? 1 : -1 });
      }
      if (crossings.length < 2) {
        continue;
      }
      crossings.sort((left, right) => left.x - right.x);
      let winding = 0;
      for (let i = 0; i < crossings.length - 1; i++) {
        winding += crossings[i].dir;
        if (winding === 0) {
          continue;
        }
        const spanStart = Math.max(rectX, crossings[i].x);
        const spanEnd = Math.min(rectRight, crossings[i + 1].x);
        if (spanEnd <= spanStart) {
          continue;
        }
        if (antialias) {
          addSpanCoverage(coverage, row * rectWidth, rectX, spanStart, spanEnd, 1 / samples);
        } else {
          // ピクセルの中心が内側に入っているものだけを塗る
          const first = Math.max(rectX, Math.ceil(spanStart - 0.5));
          const last = Math.min(rectRight - 1, Math.ceil(spanEnd - 0.5) - 1);
          for (let px = first; px <= last; px++) {
            coverage[row * rectWidth + (px - rectX)] = 1;
          }
        }
      }
    }
  }

  const alpha = new Uint8Array(coverage.length);
  let any = false;
  for (let i = 0; i < coverage.length; i++) {
    const value = Math.round(Math.min(1, coverage[i]) * 255);
    alpha[i] = value;
    if (value > 0) {
      any = true;
    }
  }
  if (!any) {
    return null;
  }
  return { alpha, rect: { x: rectX, y: rectY, width: rectWidth, height: rectHeight } };
}

function addSpanCoverage(
  coverage: Float32Array,
  rowOffset: number,
  rectX: number,
  spanStart: number,
  spanEnd: number,
  weight: number,
): void {
  const firstPixel = Math.floor(spanStart);
  const lastPixel = Math.ceil(spanEnd) - 1;
  for (let px = firstPixel; px <= lastPixel; px++) {
    const overlap = Math.min(spanEnd, px + 1) - Math.max(spanStart, px);
    if (overlap > 0) {
      coverage[rowOffset + (px - rectX)] += overlap * weight;
    }
  }
}

export type Rgba = [number, number, number, number];

// 等高線塗り。囲んだ形の縁からの距離で色を変え、縁を from、いちばん奥を to にする。
// 縁から同じ距離のところが同じ色になるので、形に沿った等高線のようなグラデーションになる。
// 戻り値は rect と同じ大きさの RGBA
export function contourFillPixels(
  coverage: FillResult,
  from: Rgba,
  to: Rgba,
): Uint8ClampedArray {
  const { alpha, rect } = coverage;
  const distance = distanceToOutside(alpha, rect.width, rect.height);
  let maxDistance = 0;
  for (let i = 0; i < distance.length; i++) {
    if (distance[i] > maxDistance) {
      maxDistance = distance[i];
    }
  }
  const out = new Uint8ClampedArray(alpha.length * 4);
  for (let i = 0; i < alpha.length; i++) {
    if (alpha[i] === 0) {
      continue;
    }
    const t = maxDistance > 0 ? distance[i] / maxDistance : 0;
    const offset = i * 4;
    out[offset] = Math.round(from[0] + (to[0] - from[0]) * t);
    out[offset + 1] = Math.round(from[1] + (to[1] - from[1]) * t);
    out[offset + 2] = Math.round(from[2] + (to[2] - from[2]) * t);
    const colorAlpha = from[3] + (to[3] - from[3]) * t;
    out[offset + 3] = Math.round((colorAlpha * alpha[i]) / 255);
  }
  return out;
}

// 内側（濃さが半分以上）の各ピクセルから、いちばん近い外側のピクセルまでの距離。
// 範囲の外はすべて外側として扱う
export function distanceToOutside(alpha: Uint8Array, width: number, height: number): Float32Array {
  const paddedWidth = width + 2;
  const paddedHeight = height + 2;
  const INF = 1e20;
  const grid = new Float64Array(paddedWidth * paddedHeight);
  for (let y = 0; y < paddedHeight; y++) {
    for (let x = 0; x < paddedWidth; x++) {
      const inside =
        x > 0 && y > 0 && x <= width && y <= height && alpha[(y - 1) * width + (x - 1)] >= 128;
      grid[y * paddedWidth + x] = inside ? INF : 0;
    }
  }
  const size = Math.max(paddedWidth, paddedHeight);
  const line = new Float64Array(size);
  const result = new Float64Array(size);
  const hull = new Int32Array(size);
  const bounds = new Float64Array(size + 1);
  for (let x = 0; x < paddedWidth; x++) {
    for (let y = 0; y < paddedHeight; y++) {
      line[y] = grid[y * paddedWidth + x];
    }
    squaredDistance1d(line, paddedHeight, result, hull, bounds);
    for (let y = 0; y < paddedHeight; y++) {
      grid[y * paddedWidth + x] = result[y];
    }
  }
  for (let y = 0; y < paddedHeight; y++) {
    for (let x = 0; x < paddedWidth; x++) {
      line[x] = grid[y * paddedWidth + x];
    }
    squaredDistance1d(line, paddedWidth, result, hull, bounds);
    for (let x = 0; x < paddedWidth; x++) {
      grid[y * paddedWidth + x] = result[x];
    }
  }
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      out[y * width + x] = Math.sqrt(grid[(y + 1) * paddedWidth + (x + 1)]);
    }
  }
  return out;
}

// 1 列ぶんの距離の 2 乗（Felzenszwalb と Huttenlocher の方法）
function squaredDistance1d(
  values: Float64Array,
  length: number,
  out: Float64Array,
  hull: Int32Array,
  bounds: Float64Array,
): void {
  let k = 0;
  hull[0] = 0;
  bounds[0] = -Infinity;
  bounds[1] = Infinity;
  for (let q = 1; q < length; q++) {
    let s =
      (values[q] + q * q - (values[hull[k]] + hull[k] * hull[k])) / (2 * q - 2 * hull[k]);
    while (s <= bounds[k]) {
      k--;
      s = (values[q] + q * q - (values[hull[k]] + hull[k] * hull[k])) / (2 * q - 2 * hull[k]);
    }
    k++;
    hull[k] = q;
    bounds[k] = s;
    bounds[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < length; q++) {
    while (bounds[k + 1] < q) {
      k++;
    }
    const diff = q - hull[k];
    out[q] = diff * diff + values[hull[k]];
  }
}
