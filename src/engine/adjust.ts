function clampByte(value: number): number {
  return value < 0 ? 0 : value > 255 ? 255 : Math.round(value);
}

export interface LevelsConfig {
  inBlack: number;
  inWhite: number;
  gamma: number;
  outBlack: number;
  outWhite: number;
}

export const DEFAULT_LEVELS_CONFIG: LevelsConfig = {
  inBlack: 0,
  inWhite: 255,
  gamma: 1,
  outBlack: 0,
  outWhite: 255,
};

export function applyLevels(
  data: Uint8ClampedArray,
  inBlack: number,
  inWhite: number,
  gamma: number,
  outBlack: number,
  outWhite: number,
): void {
  const lut = buildLevelsLut(inBlack, inWhite, gamma, outBlack, outWhite);
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) {
      continue;
    }
    data[i] = lut[data[i]];
    data[i + 1] = lut[data[i + 1]];
    data[i + 2] = lut[data[i + 2]];
  }
}

export function buildLevelsLut(
  inBlack: number,
  inWhite: number,
  gamma: number,
  outBlack: number,
  outWhite: number,
): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256);
  const inRange = Math.max(1, inWhite - inBlack);
  const outRange = outWhite - outBlack;
  const invGamma = 1 / Math.max(0.01, gamma);
  for (let i = 0; i < 256; i++) {
    const normalized = Math.min(1, Math.max(0, (i - inBlack) / inRange));
    const gammaCorrected = Math.pow(normalized, invGamma);
    lut[i] = clampByte(outBlack + gammaCorrected * outRange);
  }
  return lut;
}

export interface CurvePoint {
  x: number;
  y: number;
}

// 曲線の制御点を左から順に直線でつなぎ、0〜255 の入力に対する出力の対応表を作る
export function buildCurveLut(points: CurvePoint[]): Uint8ClampedArray {
  const sorted = [...points].sort((a, b) => a.x - b.x);
  const lut = new Uint8ClampedArray(256);
  for (let x = 0; x < 256; x++) {
    let left = sorted[0];
    let right = sorted[sorted.length - 1];
    for (let i = 0; i < sorted.length - 1; i++) {
      if (x >= sorted[i].x && x <= sorted[i + 1].x) {
        left = sorted[i];
        right = sorted[i + 1];
        break;
      }
    }
    const span = right.x - left.x;
    const t = span <= 0 ? 0 : (x - left.x) / span;
    lut[x] = clampByte(left.y + (right.y - left.y) * t);
  }
  return lut;
}

export function applyCurve(data: Uint8ClampedArray, points: CurvePoint[]): void {
  const lut = buildCurveLut(points);
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) {
      continue;
    }
    data[i] = lut[data[i]];
    data[i + 1] = lut[data[i + 1]];
    data[i + 2] = lut[data[i + 2]];
  }
}

// 補正後の色を、補正前の色と混ぜて strength のぶんだけ効き目を弱める
// （不透明度と同じ考え方）。透明度は変えない
export function blendTowardOriginal(
  adjusted: Uint8ClampedArray,
  original: Uint8ClampedArray,
  strength: number,
): void {
  if (strength >= 1) {
    return;
  }
  for (let i = 0; i < adjusted.length; i += 4) {
    adjusted[i] = original[i] + (adjusted[i] - original[i]) * strength;
    adjusted[i + 1] = original[i + 1] + (adjusted[i + 1] - original[i + 1]) * strength;
    adjusted[i + 2] = original[i + 2] + (adjusted[i + 2] - original[i + 2]) * strength;
  }
}

export function applyBrightnessContrast(
  data: Uint8ClampedArray,
  brightness: number,
  contrast: number,
): void {
  const contrastByte = contrast * 2.55;
  const factor = (259 * (contrastByte + 255)) / (255 * (259 - contrastByte));
  const offset = brightness * 1.275;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) {
      continue;
    }
    data[i] = clampByte(factor * (data[i] - 128) + 128 + offset);
    data[i + 1] = clampByte(factor * (data[i + 1] - 128) + 128 + offset);
    data[i + 2] = clampByte(factor * (data[i + 2] - 128) + 128 + offset);
  }
}

export function applyHsvAdjust(
  data: Uint8ClampedArray,
  hueShift: number,
  saturation: number,
  value: number,
): void {
  const satScale = 1 + saturation / 100;
  const valScale = 1 + value / 100;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) {
      continue;
    }
    const r = data[i] / 255;
    const g = data[i + 1] / 255;
    const b = data[i + 2] / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const delta = max - min;
    let h = 0;
    if (delta > 0) {
      if (max === r) h = 60 * (((g - b) / delta) % 6);
      else if (max === g) h = 60 * ((b - r) / delta + 2);
      else h = 60 * ((r - g) / delta + 4);
    }
    h = (((h + hueShift) % 360) + 360) % 360;
    const s = Math.min(1, Math.max(0, (max === 0 ? 0 : delta / max) * satScale));
    const v = Math.min(1, Math.max(0, max * valScale));
    const c = v * s;
    const hp = h / 60;
    const x = c * (1 - Math.abs((hp % 2) - 1));
    let rgb: [number, number, number];
    if (hp < 1) rgb = [c, x, 0];
    else if (hp < 2) rgb = [x, c, 0];
    else if (hp < 3) rgb = [0, c, x];
    else if (hp < 4) rgb = [0, x, c];
    else if (hp < 5) rgb = [x, 0, c];
    else rgb = [c, 0, x];
    const m = v - c;
    data[i] = clampByte((rgb[0] + m) * 255);
    data[i + 1] = clampByte((rgb[1] + m) * 255);
    data[i + 2] = clampByte((rgb[2] + m) * 255);
  }
}
