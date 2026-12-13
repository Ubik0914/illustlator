export interface Hsv {
  h: number;
  s: number;
  v: number;
}

export function hsvToRgb({ h, s, v }: Hsv): [number, number, number] {
  const c = v * s;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let rgb: [number, number, number];
  if (hp < 1) rgb = [c, x, 0];
  else if (hp < 2) rgb = [x, c, 0];
  else if (hp < 3) rgb = [0, c, x];
  else if (hp < 4) rgb = [0, x, c];
  else if (hp < 5) rgb = [x, 0, c];
  else rgb = [c, 0, x];
  const m = v - c;
  return [
    Math.round((rgb[0] + m) * 255),
    Math.round((rgb[1] + m) * 255),
    Math.round((rgb[2] + m) * 255),
  ];
}

export function hsvToHex(hsv: Hsv): string {
  const [r, g, b] = hsvToRgb(hsv);
  return '#' + [r, g, b].map((value) => value.toString(16).padStart(2, '0')).join('');
}

export function rgbToHsv(red: number, green: number, blue: number): Hsv {
  const r = red / 255;
  const g = green / 255;
  const b = blue / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  let h = 0;
  if (delta > 0) {
    if (max === r) h = 60 * (((g - b) / delta) % 6);
    else if (max === g) h = 60 * ((b - r) / delta + 2);
    else h = 60 * ((r - g) / delta + 4);
  }
  return {
    h: (h + 360) % 360,
    s: max === 0 ? 0 : delta / max,
    v: max,
  };
}

export function hexToHsv(hex: string): Hsv | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) {
    return null;
  }
  const value = parseInt(match[1], 16);
  return rgbToHsv((value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff);
}

function hexToRgb(hex: string): [number, number, number] {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const value = match ? parseInt(match[1], 16) : 0;
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((value) => Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, '0'))
      .join('')
  );
}

/**
 * 2〜4 個の色を順につなぎ、その間を均等に分けた count 個の色を返す
 * （両端の色そのものも含む）
 */
export function interpolateColors(stopsHex: string[], count: number): string[] {
  if (stopsHex.length < 2 || count < 2) {
    return stopsHex.slice(0, count);
  }
  const stops = stopsHex.map(hexToRgb);
  const segments = stops.length - 1;
  const result: string[] = [];
  for (let i = 0; i < count; i++) {
    const t = (i / (count - 1)) * segments;
    const segIndex = Math.min(segments - 1, Math.floor(t));
    const localT = t - segIndex;
    const [r0, g0, b0] = stops[segIndex];
    const [r1, g1, b1] = stops[segIndex + 1];
    result.push(
      rgbToHex(r0 + (r1 - r0) * localT, g0 + (g1 - g0) * localT, b0 + (b1 - b0) * localT),
    );
  }
  return result;
}

/**
 * 今の色から、色あい・鮮やかさ・明るさのうち 1 つだけを range のぶんずらした
 * count 個の色を返す（真ん中が今の色にいちばん近くなる）
 */
export function approximateColors(
  color: Hsv,
  dimension: 'h' | 's' | 'v',
  count: number,
  range: number,
): Hsv[] {
  const result: Hsv[] = [];
  const half = (count - 1) / 2;
  for (let i = 0; i < count; i++) {
    const offset = ((i - half) / half) * range;
    if (dimension === 'h') {
      result.push({ ...color, h: (((color.h + offset) % 360) + 360) % 360 });
    } else if (dimension === 's') {
      result.push({ ...color, s: Math.min(1, Math.max(0, color.s + offset / 100)) });
    } else {
      result.push({ ...color, v: Math.min(1, Math.max(0, color.v + offset / 100)) });
    }
  }
  return result;
}
