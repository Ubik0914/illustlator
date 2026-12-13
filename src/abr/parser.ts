export interface AbrBrushData {
  name: string;
  width: number;
  height: number;
  alpha: Uint8Array;
  spacing: number;
}

export class UnsupportedAbrError extends Error {}

const DEFAULT_SPACING = 1;

export function parseAbr(buffer: ArrayBuffer, fallbackName = 'brush'): AbrBrushData[] {
  const view = new DataView(buffer);
  if (buffer.byteLength < 4) {
    throw new UnsupportedAbrError('ファイルが小さすぎます');
  }
  const version = view.getInt16(0);
  if (version === 1 || version === 2) {
    return parseLegacy(view, version, fallbackName);
  }
  if (version >= 6) {
    const subVersion = view.getInt16(2);
    return parseV6(view, subVersion, fallbackName);
  }
  throw new UnsupportedAbrError(`未対応の ABR バージョンです (${version})`);
}

function parseLegacy(view: DataView, version: number, fallbackName: string): AbrBrushData[] {
  const count = view.getInt16(2);
  const brushes: AbrBrushData[] = [];
  let pos = 4;
  for (let index = 0; index < count; index++) {
    const type = view.getInt16(pos);
    const blockSize = view.getInt32(pos + 2);
    const next = pos + 6 + blockSize;
    pos += 6;
    if (type !== 2) {
      // 計算型ブラシは先端画像を持たないため読み飛ばす
      pos = next;
      continue;
    }
    pos += 4;
    const spacing = view.getInt16(pos);
    pos += 2;
    let name = '';
    if (version === 2) {
      const charCount = view.getInt32(pos);
      pos += 4;
      for (let i = 0; i < charCount; i++) {
        const code = view.getUint16(pos);
        pos += 2;
        if (code !== 0) {
          name += String.fromCharCode(code);
        }
      }
    }
    pos += 1;
    pos += 8;
    const top = view.getInt32(pos);
    const left = view.getInt32(pos + 4);
    const bottom = view.getInt32(pos + 8);
    const right = view.getInt32(pos + 12);
    pos += 16;
    const depth = view.getInt16(pos);
    pos += 2;
    const width = right - left;
    const height = bottom - top;
    if (depth !== 8 || width <= 0 || height <= 0) {
      pos = next;
      continue;
    }
    const alpha = new Uint8Array(view.buffer, view.byteOffset + pos, width * height).slice();
    brushes.push({
      name: name || `${fallbackName} ${brushes.length + 1}`,
      width,
      height,
      alpha,
      spacing: spacing > 0 ? spacing : DEFAULT_SPACING,
    });
    pos = next;
  }
  if (brushes.length === 0) {
    throw new UnsupportedAbrError('先端画像を持つブラシが見つかりません');
  }
  return brushes;
}

function parseV6(view: DataView, subVersion: number, fallbackName: string): AbrBrushData[] {
  const sampPos = findSection(view, 'samp');
  if (sampPos < 0) {
    throw new UnsupportedAbrError('samp セクションが見つかりません');
  }
  const sectionLength = view.getUint32(sampPos + 8);
  const sectionEnd = sampPos + 12 + sectionLength;
  const brushes: AbrBrushData[] = [];
  let pos = sampPos + 12;
  while (pos + 4 <= sectionEnd && pos + 4 <= view.byteLength) {
    const brushSize = view.getUint32(pos);
    const padded = brushSize + ((4 - (brushSize % 4)) % 4);
    const next = pos + 4 + padded;
    pos += 4;
    const parsed = parseV6Brush(view, pos, subVersion);
    if (parsed) {
      brushes.push({
        ...parsed,
        name: `${fallbackName} ${brushes.length + 1}`,
        spacing: DEFAULT_SPACING,
      });
    }
    pos = next;
  }
  if (brushes.length === 0) {
    throw new UnsupportedAbrError('読み込めるブラシがありません');
  }
  return brushes;
}

function parseV6Brush(
  view: DataView,
  start: number,
  subVersion: number,
): Omit<AbrBrushData, 'name' | 'spacing'> | null {
  let pos = start + (subVersion === 1 ? 47 : 301);
  if (pos + 19 > view.byteLength) {
    return null;
  }
  const top = view.getInt32(pos);
  const left = view.getInt32(pos + 4);
  const bottom = view.getInt32(pos + 8);
  const right = view.getInt32(pos + 12);
  const depth = view.getInt16(pos + 16);
  const compressed = view.getUint8(pos + 18);
  pos += 19;
  const width = right - left;
  const height = bottom - top;
  if (depth !== 8 || width <= 0 || height <= 0 || width > 20000 || height > 20000) {
    return null;
  }
  const alpha = new Uint8Array(width * height);
  if (compressed === 0) {
    if (pos + width * height > view.byteLength) {
      return null;
    }
    alpha.set(new Uint8Array(view.buffer, view.byteOffset + pos, width * height));
  } else {
    pos += height * 2;
    let out = 0;
    while (out < alpha.length && pos < view.byteLength) {
      const control = view.getInt8(pos);
      pos += 1;
      if (control >= 0) {
        const runLength = control + 1;
        for (let i = 0; i < runLength && out < alpha.length; i++) {
          alpha[out++] = view.getUint8(pos + i);
        }
        pos += runLength;
      } else if (control !== -128) {
        const runLength = 1 - control;
        const value = view.getUint8(pos);
        pos += 1;
        for (let i = 0; i < runLength && out < alpha.length; i++) {
          alpha[out++] = value;
        }
      }
    }
  }
  return { width, height, alpha };
}

function findSection(view: DataView, key: string): number {
  const signature = '8BIM' + key;
  const codes = Array.from(signature).map((char) => char.charCodeAt(0));
  const limit = view.byteLength - codes.length - 4;
  for (let pos = 4; pos <= limit; pos++) {
    let matched = true;
    for (let i = 0; i < codes.length; i++) {
      if (view.getUint8(pos + i) !== codes[i]) {
        matched = false;
        break;
      }
    }
    if (matched) {
      return pos;
    }
  }
  return -1;
}
