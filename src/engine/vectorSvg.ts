/**
 * ベクターレイヤーの線を SVG にする・SVG から線を読む。
 *
 * 書き出す線は、ほかのアプリでも開けるよう普通の path（3 次ベジェ）にする。
 * SVG の線は 1 本の中で太さを変えられないので、太さはいちばん太いところに
 * そろえる。そのかわり、このアプリで読み直したときに元の点と線幅へ戻せるよう、
 * 制御点を data-illust-points に残しておく
 */

import {
  newStrokeId,
  segmentToBezier,
  simplifyPoints,
  strokeMaxWidth,
  type VectorContent,
  type VectorPoint,
  type VectorStroke,
} from '@/engine/vector';

export interface SvgLayer {
  name: string;
  content: VectorContent;
}

const POINTS_ATTR = 'data-illust-points';

function num(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** 線 1 本を path の d 属性にする */
export function strokeToPathData(points: VectorPoint[]): string {
  if (points.length === 0) {
    return '';
  }
  const first = points[0];
  if (points.length === 1) {
    return `M${num(first.x)} ${num(first.y)}L${num(first.x)} ${num(first.y)}`;
  }
  let d = `M${num(first.x)} ${num(first.y)}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const { c1, c2, end } = segmentToBezier(points, index);
    d += `C${num(c1.x)} ${num(c1.y)} ${num(c2.x)} ${num(c2.y)} ${num(end.x)} ${num(end.y)}`;
  }
  return d;
}

function strokeToElement(stroke: VectorStroke): string {
  const width = strokeMaxWidth(stroke);
  const pointsText = stroke.points.map((point) => `${num(point.x)},${num(point.y)},${num(point.w)}`).join(' ');
  const opacity = stroke.opacity < 1 ? ` stroke-opacity="${num(stroke.opacity)}"` : '';
  return (
    `<path d="${strokeToPathData(stroke.points)}" fill="none" stroke="${escapeAttr(stroke.color)}"` +
    `${opacity} stroke-width="${num(width)}" stroke-linecap="round" stroke-linejoin="round"` +
    ` ${POINTS_ATTR}="${pointsText}"/>`
  );
}

/** ベクターレイヤーの一覧を 1 枚の SVG にする。レイヤーごとに g でまとめる */
export function exportVectorSvg(width: number, height: number, layers: SvgLayer[]): string {
  const groups = layers
    .map(
      (layer) =>
        `  <g data-illust-layer="${escapeAttr(layer.name)}">\n` +
        layer.content.strokes.map((stroke) => `    ${strokeToElement(stroke)}\n`).join('') +
        '  </g>\n',
    )
    .join('');
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">\n` +
    groups +
    '</svg>\n'
  );
}

// ---- 読み込み ----

export class InvalidSvgError extends Error {}

const NAMED_COLORS: Record<string, string> = {
  black: '#000000',
  white: '#ffffff',
  red: '#ff0000',
  green: '#008000',
  blue: '#0000ff',
  yellow: '#ffff00',
  gray: '#808080',
  grey: '#808080',
  orange: '#ffa500',
  purple: '#800080',
};

/** SVG の色の書き方を #rrggbb にする。読めないものは null */
export function parseSvgColor(value: string | undefined): string | null {
  if (!value) {
    return null;
  }
  const text = value.trim().toLowerCase();
  if (text === 'none' || text === 'transparent') {
    return null;
  }
  if (/^#[0-9a-f]{6}$/.test(text)) {
    return text;
  }
  if (/^#[0-9a-f]{3}$/.test(text)) {
    return `#${text[1]}${text[1]}${text[2]}${text[2]}${text[3]}${text[3]}`;
  }
  const rgb = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/.exec(text);
  if (rgb) {
    return `#${[rgb[1], rgb[2], rgb[3]]
      .map((part) => Math.min(255, Math.round(Number(part))).toString(16).padStart(2, '0'))
      .join('')}`;
  }
  return NAMED_COLORS[text] ?? null;
}

function parseAttributes(text: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const pattern = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    attrs[match[1]] = match[2] ?? match[3] ?? '';
  }
  // style="stroke:#000; stroke-width:2" も属性と同じに扱う。style の方を優先する
  if (attrs.style) {
    for (const declaration of attrs.style.split(';')) {
      const colon = declaration.indexOf(':');
      if (colon > 0) {
        attrs[declaration.slice(0, colon).trim()] = declaration.slice(colon + 1).trim();
      }
    }
  }
  return attrs;
}

function parseLength(value: string | undefined): number | null {
  if (value === undefined) {
    return null;
  }
  const parsed = parseFloat(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseNumberList(text: string): number[] {
  const matches = text.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi);
  return matches ? matches.map(Number) : [];
}

type Point = { x: number; y: number };

const CURVE_STEPS = 16;

/** path の d 属性を、つながった線（サブパス）ごとの点の並びにする */
export function parsePathData(d: string): Point[][] {
  const tokens = d.match(/[a-df-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [];
  const paths: Point[][] = [];
  let current: Point[] = [];
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let lastControl: Point | null = null;
  let lastQuad: Point | null = null;
  let command = '';
  let index = 0;
  const isCommand = (token: string) => /^[a-z]$/i.test(token);
  const next = () => Number(tokens[index++]);
  const hasNumber = () => index < tokens.length && !isCommand(tokens[index]);
  const flush = () => {
    if (current.length > 0) {
      paths.push(current);
    }
    current = [];
  };
  const lineTo = (nx: number, ny: number) => {
    if (current.length === 0) {
      current.push({ x, y });
    }
    current.push({ x: nx, y: ny });
    x = nx;
    y = ny;
  };
  const cubicTo = (c1: Point, c2: Point, end: Point) => {
    if (current.length === 0) {
      current.push({ x, y });
    }
    const sx = x;
    const sy = y;
    for (let step = 1; step <= CURVE_STEPS; step += 1) {
      const t = step / CURVE_STEPS;
      const mt = 1 - t;
      current.push({
        x: mt * mt * mt * sx + 3 * mt * mt * t * c1.x + 3 * mt * t * t * c2.x + t * t * t * end.x,
        y: mt * mt * mt * sy + 3 * mt * mt * t * c1.y + 3 * mt * t * t * c2.y + t * t * t * end.y,
      });
    }
    x = end.x;
    y = end.y;
  };
  const quadTo = (control: Point, end: Point) => {
    cubicTo(
      { x: x + (2 / 3) * (control.x - x), y: y + (2 / 3) * (control.y - y) },
      { x: end.x + (2 / 3) * (control.x - end.x), y: end.y + (2 / 3) * (control.y - end.y) },
      end,
    );
  };

  while (index < tokens.length) {
    if (isCommand(tokens[index])) {
      command = tokens[index++];
    } else if (command === '') {
      // 命令の無い数字から始まるものは読めない
      break;
    }
    const relative = command === command.toLowerCase();
    const upper = command.toUpperCase();
    const ox = relative ? x : 0;
    const oy = relative ? y : 0;
    if (upper === 'Z') {
      if (current.length > 0) {
        lineTo(startX, startY);
      }
      flush();
      x = startX;
      y = startY;
      lastControl = null;
      lastQuad = null;
      // Z のあとに命令の無い数字が続いても読まない
      command = '';
      continue;
    }
    if (!hasNumber()) {
      // 数字が足りない命令は読み飛ばす
      continue;
    }
    if (upper === 'M') {
      flush();
      x = ox + next();
      y = oy + next();
      startX = x;
      startY = y;
      current.push({ x, y });
      // M のあとに続く座標の組は L として扱う
      command = relative ? 'l' : 'L';
      lastControl = null;
      lastQuad = null;
    } else if (upper === 'L') {
      lineTo(ox + next(), oy + next());
      lastControl = null;
      lastQuad = null;
    } else if (upper === 'H') {
      lineTo(ox + next(), y);
      lastControl = null;
      lastQuad = null;
    } else if (upper === 'V') {
      lineTo(x, oy + next());
      lastControl = null;
      lastQuad = null;
    } else if (upper === 'C') {
      const c1 = { x: ox + next(), y: oy + next() };
      const c2 = { x: ox + next(), y: oy + next() };
      const end = { x: ox + next(), y: oy + next() };
      cubicTo(c1, c2, end);
      lastControl = c2;
      lastQuad = null;
    } else if (upper === 'S') {
      const c1 = lastControl ? { x: 2 * x - lastControl.x, y: 2 * y - lastControl.y } : { x, y };
      const c2 = { x: ox + next(), y: oy + next() };
      const end = { x: ox + next(), y: oy + next() };
      cubicTo(c1, c2, end);
      lastControl = c2;
      lastQuad = null;
    } else if (upper === 'Q') {
      const control = { x: ox + next(), y: oy + next() };
      const end = { x: ox + next(), y: oy + next() };
      quadTo(control, end);
      lastQuad = control;
      lastControl = null;
    } else if (upper === 'T') {
      const control: Point = lastQuad ? { x: 2 * x - lastQuad.x, y: 2 * y - lastQuad.y } : { x, y };
      const end = { x: ox + next(), y: oy + next() };
      quadTo(control, end);
      lastQuad = control;
      lastControl = null;
    } else if (upper === 'A') {
      // 円弧は終点までの直線で近づける
      next();
      next();
      next();
      next();
      next();
      lineTo(ox + next(), oy + next());
      lastControl = null;
      lastQuad = null;
    } else {
      // 知らない命令は、その数字ごと読み飛ばす
      while (hasNumber()) {
        index += 1;
      }
    }
  }
  flush();
  return paths.map((path) => path.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y)));
}

function ellipsePoints(cx: number, cy: number, rx: number, ry: number): Point[] {
  const steps = 48;
  const points: Point[] = [];
  for (let step = 0; step <= steps; step += 1) {
    const angle = (step / steps) * Math.PI * 2;
    points.push({ x: cx + Math.cos(angle) * rx, y: cy + Math.sin(angle) * ry });
  }
  return points;
}

function parsePointsAttr(text: string): Point[] {
  const numbers = parseNumberList(text);
  const points: Point[] = [];
  for (let index = 0; index + 1 < numbers.length; index += 2) {
    points.push({ x: numbers[index], y: numbers[index + 1] });
  }
  return points;
}

function elementPaths(tag: string, attrs: Record<string, string>): Point[][] {
  const n = (key: string) => parseLength(attrs[key]) ?? 0;
  if (tag === 'path') {
    return parsePathData(attrs.d ?? '');
  }
  if (tag === 'line') {
    return [
      [
        { x: n('x1'), y: n('y1') },
        { x: n('x2'), y: n('y2') },
      ],
    ];
  }
  if (tag === 'polyline' || tag === 'polygon') {
    const points = parsePointsAttr(attrs.points ?? '');
    if (tag === 'polygon' && points.length > 1) {
      points.push({ ...points[0] });
    }
    return [points];
  }
  if (tag === 'rect') {
    const x = n('x');
    const y = n('y');
    const w = n('width');
    const h = n('height');
    if (w <= 0 || h <= 0) {
      return [];
    }
    return [
      [
        { x, y },
        { x: x + w, y },
        { x: x + w, y: y + h },
        { x, y: y + h },
        { x, y },
      ],
    ];
  }
  if (tag === 'circle') {
    const r = n('r');
    return r > 0 ? [ellipsePoints(n('cx'), n('cy'), r, r)] : [];
  }
  if (tag === 'ellipse') {
    const rx = n('rx');
    const ry = n('ry');
    return rx > 0 && ry > 0 ? [ellipsePoints(n('cx'), n('cy'), rx, ry)] : [];
  }
  return [];
}

// 曲線を細かく分けた点は多すぎるので、形を保ったまま減らす
const IMPORT_SIMPLIFY_TOLERANCE = 0.5;

/**
 * SVG の文字列から線を読み出す。
 *
 * 読むのは path・line・polyline・polygon・rect・circle・ellipse。
 * 塗りだけの図形は、その輪郭を線として読む。transform と、g に付けた色や太さは
 * 読まない。viewBox と width・height があれば、その比で大きさを合わせる。
 * このアプリで書き出した線は、data-illust-points から元の点と線幅へ戻す
 */
export function importVectorSvg(text: string): VectorContent {
  const rootMatch = /<svg\b([^>]*)>/i.exec(text);
  if (!rootMatch) {
    throw new InvalidSvgError('SVG として読み取れません');
  }
  const root = parseAttributes(rootMatch[1]);
  let scaleX = 1;
  let scaleY = 1;
  let offsetX = 0;
  let offsetY = 0;
  const viewBox = root.viewBox ? parseNumberList(root.viewBox) : [];
  if (viewBox.length === 4 && viewBox[2] > 0 && viewBox[3] > 0) {
    const width = parseLength(root.width) ?? viewBox[2];
    const height = parseLength(root.height) ?? viewBox[3];
    scaleX = width / viewBox[2];
    scaleY = height / viewBox[3];
    offsetX = -viewBox[0];
    offsetY = -viewBox[1];
  }
  const widthScale = (scaleX + scaleY) / 2;
  const place = (point: { x: number; y: number }) => ({
    x: (point.x + offsetX) * scaleX,
    y: (point.y + offsetY) * scaleY,
  });

  const strokes: VectorStroke[] = [];
  // コメントの中の図形は読まない
  const body = text.replace(/<!--[\s\S]*?-->/g, '');
  const pattern = /<(path|line|polyline|polygon|rect|circle|ellipse)\b([^>]*?)\/?>/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(body)) !== null) {
    const tag = match[1].toLowerCase();
    const attrs = parseAttributes(match[2]);
    const strokeColor = parseSvgColor(attrs.stroke);
    const fillColor = attrs.fill === undefined ? '#000000' : parseSvgColor(attrs.fill);
    const color = strokeColor ?? fillColor;
    if (!color) {
      continue;
    }
    const opacityRaw = parseLength(strokeColor ? attrs['stroke-opacity'] : attrs['fill-opacity']);
    const totalOpacity = (opacityRaw ?? 1) * (parseLength(attrs.opacity) ?? 1);
    const opacity = Math.min(1, Math.max(0, totalOpacity));
    const strokeWidth = strokeColor ? (parseLength(attrs['stroke-width']) ?? 1) : 1;

    const saved = attrs[POINTS_ATTR];
    if (saved) {
      const numbers = parseNumberList(saved);
      const points: VectorPoint[] = [];
      for (let index = 0; index + 2 < numbers.length; index += 3) {
        const placed = place({ x: numbers[index], y: numbers[index + 1] });
        points.push({ ...placed, w: Math.max(0.1, numbers[index + 2] * widthScale) });
      }
      if (points.length > 0) {
        strokes.push({ id: newStrokeId(), color, opacity, points });
        continue;
      }
    }
    for (const path of elementPaths(tag, attrs)) {
      if (path.length === 0) {
        continue;
      }
      const points = path.map((point) => ({ ...place(point), w: Math.max(0.1, strokeWidth * widthScale) }));
      strokes.push({
        id: newStrokeId(),
        color,
        opacity,
        points: simplifyPoints(points, IMPORT_SIMPLIFY_TOLERANCE),
      });
    }
  }
  return { strokes };
}
