// 新規キャンバスで選べる用紙の規格。
// 印刷向けは mm で持ち、解像度と組み合わせて画素数に直す。画面向けは画素数そのもの

export interface PaperPreset {
  id: string;
  name: string;
  group: 'print' | 'screen';
  // 印刷向け（mm）。縦向きの寸法で持つ
  mm?: { width: number; height: number };
  // 画面向け（px）
  px?: { width: number; height: number };
  note?: string;
}

export const PAPER_GROUP_LABELS: Record<PaperPreset['group'], string> = {
  print: '印刷・同人誌',
  screen: '画面・SNS',
};

export const PAPER_PRESETS: PaperPreset[] = [
  { id: 'a3', name: 'A3', group: 'print', mm: { width: 297, height: 420 } },
  { id: 'a4', name: 'A4', group: 'print', mm: { width: 210, height: 297 } },
  { id: 'a5', name: 'A5', group: 'print', mm: { width: 148, height: 210 } },
  { id: 'a6', name: 'A6', group: 'print', mm: { width: 105, height: 148 } },
  { id: 'b4', name: 'B4', group: 'print', mm: { width: 257, height: 364 } },
  { id: 'b5', name: 'B5', group: 'print', mm: { width: 182, height: 257 }, note: '同人誌の定番' },
  { id: 'b6', name: 'B6', group: 'print', mm: { width: 128, height: 182 } },
  { id: 'postcard', name: 'はがき', group: 'print', mm: { width: 100, height: 148 } },
  { id: 'square', name: '正方形', group: 'screen', px: { width: 1080, height: 1080 } },
  { id: 'fhd', name: 'フル HD', group: 'screen', px: { width: 1920, height: 1080 } },
  { id: 'thumb', name: 'サムネイル', group: 'screen', px: { width: 1280, height: 720 } },
  { id: 'phone', name: 'スマホ壁紙', group: 'screen', px: { width: 1170, height: 2532 } },
  { id: 'icon', name: 'アイコン', group: 'screen', px: { width: 512, height: 512 } },
];

// 印刷向けでよく使う解像度。350dpi は商業・同人の原稿でよく指定される値
export const DPI_CHOICES = [72, 150, 300, 350] as const;
export const DEFAULT_DPI = 350;

const MM_PER_INCH = 25.4;

export function mmToPx(mm: number, dpi: number): number {
  return Math.round((mm / MM_PER_INCH) * dpi);
}

/** 用紙の規格から画素数を求める。印刷向けだけが解像度の影響を受ける */
export function presetToPixels(
  preset: PaperPreset,
  dpi: number,
  orientation: 'portrait' | 'landscape',
): { width: number; height: number } {
  const base = preset.mm
    ? { width: mmToPx(preset.mm.width, dpi), height: mmToPx(preset.mm.height, dpi) }
    : { width: preset.px!.width, height: preset.px!.height };
  // 規格は縦向きで持っているが、画面向けは元から横長のものもあるので、
  // 「長辺をどちらにするか」で考えて入れ替える
  const long = Math.max(base.width, base.height);
  const short = Math.min(base.width, base.height);
  return orientation === 'portrait'
    ? { width: short, height: long }
    : { width: long, height: short };
}

/** その規格が本来どちら向きで使われるか。A 判は縦、フル HD などは横 */
export function naturalOrientation(preset: PaperPreset): 'portrait' | 'landscape' {
  const base = preset.px ?? preset.mm!;
  return base.width > base.height ? 'landscape' : 'portrait';
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/**
 * 縦横の比を読める形にする。
 * 16:9 のように短い整数比になるものはその形で、そうでなければ 1:1.41 のように表す
 */
export function describeRatio(width: number, height: number): string {
  if (width < 1 || height < 1) {
    return '-';
  }
  const divisor = gcd(width, height);
  const w = width / divisor;
  const h = height / divisor;
  if (w <= 32 && h <= 32) {
    return `${w} : ${h}`;
  }
  return width >= height
    ? `${(width / height).toFixed(2)} : 1`
    : `1 : ${(height / width).toFixed(2)}`;
}
