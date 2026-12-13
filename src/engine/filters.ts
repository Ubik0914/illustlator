import { boxBlurRegion, gaussianBlurRegion } from './blur';

function clampByte(value: number): number {
  return value < 0 ? 0 : value > 255 ? 255 : Math.round(value);
}

// ぼかしの中身は blur.ts にある。ここからは名前だけ通す
export { gaussianBlurRegion };

// くっきりさせる処理。ぼかした絵との差を強めて元の絵に足す
export function sharpenRegion(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  amount: number,
): Uint8ClampedArray {
  const blurred = boxBlurRegion(data, width, height, 1);
  const strength = amount / 100;
  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) {
      out[i] = data[i];
      out[i + 1] = data[i + 1];
      out[i + 2] = data[i + 2];
      out[i + 3] = data[i + 3];
      continue;
    }
    out[i] = clampByte(data[i] + (data[i] - blurred[i]) * strength);
    out[i + 1] = clampByte(data[i + 1] + (data[i + 1] - blurred[i + 1]) * strength);
    out[i + 2] = clampByte(data[i + 2] + (data[i + 2] - blurred[i + 2]) * strength);
    out[i + 3] = data[i + 3];
  }
  return out;
}

export function addNoiseRegion(data: Uint8ClampedArray, amount: number): Uint8ClampedArray {
  const strength = (amount / 100) * 255;
  const out = new Uint8ClampedArray(data);
  for (let i = 0; i < out.length; i += 4) {
    if (out[i + 3] === 0) {
      continue;
    }
    out[i] = clampByte(out[i] + (Math.random() * 2 - 1) * strength);
    out[i + 1] = clampByte(out[i + 1] + (Math.random() * 2 - 1) * strength);
    out[i + 2] = clampByte(out[i + 2] + (Math.random() * 2 - 1) * strength);
  }
  return out;
}

export function mosaicRegion(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  blockSize: number,
): Uint8ClampedArray {
  const size = Math.max(2, Math.floor(blockSize));
  const out = new Uint8ClampedArray(data.length);
  for (let blockY = 0; blockY < height; blockY += size) {
    const blockHeight = Math.min(size, height - blockY);
    for (let blockX = 0; blockX < width; blockX += size) {
      const blockWidth = Math.min(size, width - blockX);
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumA = 0;
      const count = blockWidth * blockHeight;
      for (let y = 0; y < blockHeight; y++) {
        for (let x = 0; x < blockWidth; x++) {
          const idx = ((blockY + y) * width + (blockX + x)) * 4;
          sumR += data[idx];
          sumG += data[idx + 1];
          sumB += data[idx + 2];
          sumA += data[idx + 3];
        }
      }
      const avgR = sumR / count;
      const avgG = sumG / count;
      const avgB = sumB / count;
      const avgA = sumA / count;
      for (let y = 0; y < blockHeight; y++) {
        for (let x = 0; x < blockWidth; x++) {
          const idx = ((blockY + y) * width + (blockX + x)) * 4;
          out[idx] = avgR;
          out[idx + 1] = avgG;
          out[idx + 2] = avgB;
          out[idx + 3] = avgA;
        }
      }
    }
  }
  return out;
}

export type FilterKind = 'blur' | 'sharpen' | 'noise' | 'mosaic';

export interface FilterSelection {
  bounds: { x: number; y: number; width: number; height: number };
  alpha: Uint8Array;
}

function runFilter(
  kind: FilterKind,
  data: Uint8ClampedArray,
  width: number,
  height: number,
  value: number,
): Uint8ClampedArray {
  switch (kind) {
    case 'blur':
      return gaussianBlurRegion(data, width, height, value);
    case 'sharpen':
      return sharpenRegion(data, width, height, value);
    case 'noise':
      return addNoiseRegion(data, value);
    case 'mosaic':
      return mosaicRegion(data, width, height, value);
  }
}

/**
 * レイヤー全体（または指定した四角形の範囲）にフィルターをかける。
 * 選択範囲があれば、その濃さに応じて元の絵と混ぜ合わせ、範囲の外は変えないようにする
 */
export function applyFilterWithinSelection(
  original: ImageData,
  selection: FilterSelection | null,
  kind: FilterKind,
  value: number,
): Uint8ClampedArray {
  const docWidth = original.width;
  const bounds = selection?.bounds ?? { x: 0, y: 0, width: original.width, height: original.height };
  const sub = new Uint8ClampedArray(bounds.width * bounds.height * 4);
  for (let row = 0; row < bounds.height; row++) {
    const srcStart = ((bounds.y + row) * docWidth + bounds.x) * 4;
    const dstStart = row * bounds.width * 4;
    sub.set(original.data.subarray(srcStart, srcStart + bounds.width * 4), dstStart);
  }
  const filtered = runFilter(kind, sub, bounds.width, bounds.height, value);
  const out = new Uint8ClampedArray(original.data);
  for (let row = 0; row < bounds.height; row++) {
    for (let col = 0; col < bounds.width; col++) {
      const docX = bounds.x + col;
      const docY = bounds.y + row;
      const outIdx = (docY * docWidth + docX) * 4;
      const subIdx = (row * bounds.width + col) * 4;
      const alpha = selection ? selection.alpha[docY * docWidth + docX] / 255 : 1;
      if (alpha <= 0) {
        continue;
      }
      out[outIdx] = out[outIdx] * (1 - alpha) + filtered[subIdx] * alpha;
      out[outIdx + 1] = out[outIdx + 1] * (1 - alpha) + filtered[subIdx + 1] * alpha;
      out[outIdx + 2] = out[outIdx + 2] * (1 - alpha) + filtered[subIdx + 2] * alpha;
      out[outIdx + 3] = out[outIdx + 3] * (1 - alpha) + filtered[subIdx + 3] * alpha;
    }
  }
  return out;
}
