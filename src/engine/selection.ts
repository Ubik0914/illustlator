import type { ShapePoint } from './shapes';

export interface SelectionState {
  canvas: HTMLCanvasElement;
  alpha: Uint8Array;
  outline: HTMLCanvasElement;
  bounds: { x: number; y: number; width: number; height: number };
}

const ANT_PATTERN_SIZE = 8;

let antsPattern: CanvasPattern | null = null;

function getAntsPattern(ctx: CanvasRenderingContext2D): CanvasPattern {
  if (antsPattern) {
    return antsPattern;
  }
  const tile = document.createElement('canvas');
  tile.width = ANT_PATTERN_SIZE;
  tile.height = ANT_PATTERN_SIZE;
  const tileCtx = tile.getContext('2d')!;
  tileCtx.fillStyle = '#ffffff';
  tileCtx.fillRect(0, 0, ANT_PATTERN_SIZE, ANT_PATTERN_SIZE);
  tileCtx.fillStyle = '#000000';
  const half = ANT_PATTERN_SIZE / 2;
  tileCtx.fillRect(0, 0, half, half);
  tileCtx.fillRect(half, half, half, half);
  antsPattern = ctx.createPattern(tile, 'repeat')!;
  return antsPattern;
}

export function buildSelection(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
): SelectionState | null {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#000';
  draw(ctx);
  const data = ctx.getImageData(0, 0, width, height).data;
  const alpha = new Uint8Array(width * height);
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let i = 0; i < alpha.length; i++) {
    const value = data[i * 4 + 3];
    alpha[i] = value;
    if (value > 0) {
      const x = i % width;
      const y = (i - x) / width;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) {
    return null;
  }
  return {
    canvas,
    alpha,
    outline: makeOutline(canvas),
    bounds: { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 },
  };
}

export function rectSelection(
  width: number,
  height: number,
  start: ShapePoint,
  end: ShapePoint,
): SelectionState | null {
  return buildSelection(width, height, (ctx) => {
    ctx.fillRect(
      Math.min(start.x, end.x),
      Math.min(start.y, end.y),
      Math.abs(end.x - start.x),
      Math.abs(end.y - start.y),
    );
  });
}

export function ellipseSelection(
  width: number,
  height: number,
  start: ShapePoint,
  end: ShapePoint,
): SelectionState | null {
  return buildSelection(width, height, (ctx) => {
    ctx.beginPath();
    ctx.ellipse(
      (start.x + end.x) / 2,
      (start.y + end.y) / 2,
      Math.abs(end.x - start.x) / 2,
      Math.abs(end.y - start.y) / 2,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  });
}

export function lassoSelection(
  width: number,
  height: number,
  points: ShapePoint[],
): SelectionState | null {
  if (points.length < 3) {
    return null;
  }
  return buildSelection(width, height, (ctx) => {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (const point of points.slice(1)) {
      ctx.lineTo(point.x, point.y);
    }
    ctx.closePath();
    ctx.fill();
  });
}

// 折れ線選択で、押した点が最初の点に十分近ければ形を閉じる。
// 3 点に満たないうちは面にならないので閉じない
export function isPolylineClosing(
  points: ShapePoint[],
  point: ShapePoint,
  threshold: number,
): boolean {
  if (points.length < 3) {
    return false;
  }
  return Math.hypot(point.x - points[0].x, point.y - points[0].y) <= threshold;
}

// 選択ペンでなぞった線を、太さ size の範囲として返す
export function strokeSelection(
  width: number,
  height: number,
  points: ShapePoint[],
  size: number,
): SelectionState | null {
  if (points.length === 0 || size <= 0) {
    return null;
  }
  return buildSelection(width, height, (ctx) => {
    ctx.strokeStyle = '#000';
    ctx.lineWidth = size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (points.length === 1) {
      ctx.beginPath();
      ctx.arc(points[0].x, points[0].y, size / 2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (const point of points.slice(1)) {
      ctx.lineTo(point.x, point.y);
    }
    ctx.stroke();
  });
}

// クイックマスクで描いた線を選択範囲に重ねる。消しゴムで描いた線は選択範囲から削る
export function paintSelection(
  base: SelectionState | null,
  stroke: HTMLCanvasElement,
  opacity: number,
  erasing: boolean,
  width: number,
  height: number,
): SelectionState | null {
  return buildSelection(width, height, (ctx) => {
    if (base) {
      ctx.drawImage(base.canvas, 0, 0);
    }
    ctx.globalAlpha = opacity;
    ctx.globalCompositeOperation = erasing ? 'destination-out' : 'source-over';
    ctx.drawImage(stroke, 0, 0);
  });
}

export function fullSelection(width: number, height: number): SelectionState | null {
  return buildSelection(width, height, (ctx) => {
    ctx.fillRect(0, 0, width, height);
  });
}

export function invertSelection(
  selection: SelectionState,
  width: number,
  height: number,
): SelectionState | null {
  return buildSelection(width, height, (ctx) => {
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(selection.canvas, 0, 0);
  });
}


export function selectionFromMask(
  width: number,
  height: number,
  mask: Uint8Array,
): SelectionState | null {
  return buildSelection(width, height, (ctx) => {
    const image = ctx.createImageData(width, height);
    for (let i = 0; i < mask.length; i++) {
      image.data[i * 4 + 3] = mask[i];
    }
    ctx.putImageData(image, 0, 0);
  });
}

export function unionSelections(
  base: SelectionState,
  addition: SelectionState,
  width: number,
  height: number,
): SelectionState | null {
  return buildSelection(width, height, (ctx) => {
    ctx.drawImage(base.canvas, 0, 0);
    ctx.drawImage(addition.canvas, 0, 0);
  });
}

export function subtractSelections(
  base: SelectionState,
  removal: SelectionState,
  width: number,
  height: number,
): SelectionState | null {
  return buildSelection(width, height, (ctx) => {
    ctx.drawImage(base.canvas, 0, 0);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(removal.canvas, 0, 0);
  });
}

function radiusOffsets(px: number): Array<[number, number]> {
  const offsets: Array<[number, number]> = [];
  for (let dy = -px; dy <= px; dy++) {
    for (let dx = -px; dx <= px; dx++) {
      if (dx * dx + dy * dy <= px * px && (dx !== 0 || dy !== 0)) {
        offsets.push([dx, dy]);
      }
    }
  }
  return offsets;
}

export function expandSelection(
  selection: SelectionState,
  width: number,
  height: number,
  px: number,
): SelectionState | null {
  return buildSelection(width, height, (ctx) => {
    ctx.drawImage(selection.canvas, 0, 0);
    for (const [dx, dy] of radiusOffsets(px)) {
      ctx.drawImage(selection.canvas, dx, dy);
    }
  });
}

export function contractSelection(
  selection: SelectionState,
  width: number,
  height: number,
  px: number,
): SelectionState | null {
  return buildSelection(width, height, (ctx) => {
    ctx.drawImage(selection.canvas, 0, 0);
    ctx.globalCompositeOperation = 'destination-in';
    for (const [dx, dy] of radiusOffsets(px)) {
      ctx.drawImage(selection.canvas, dx, dy);
    }
  });
}

function makeOutline(mask: HTMLCanvasElement): HTMLCanvasElement {
  const outline = document.createElement('canvas');
  outline.width = mask.width;
  outline.height = mask.height;
  // 上下左右に 1 つずらしたものが全部重なる部分＝ひとまわり内側の形を作り、
  // 元の形から差し引いて外周の線だけを残す
  const eroded = document.createElement('canvas');
  eroded.width = mask.width;
  eroded.height = mask.height;
  const erodedCtx = eroded.getContext('2d')!;
  erodedCtx.drawImage(mask, 0, 0);
  erodedCtx.globalCompositeOperation = 'destination-in';
  for (const [dx, dy] of [
    [2.5, 0],
    [-2.5, 0],
    [0, 2.5],
    [0, -2.5],
  ]) {
    erodedCtx.drawImage(mask, dx, dy);
  }
  const ctx = outline.getContext('2d')!;
  ctx.drawImage(mask, 0, 0);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.drawImage(eroded, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = getAntsPattern(ctx);
  ctx.fillRect(0, 0, outline.width, outline.height);
  ctx.globalCompositeOperation = 'source-over';
  return outline;
}
