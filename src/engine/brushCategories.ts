/**
 * ブラシの分け方。
 *
 * 21 本を 1 列に並べると探すのに時間がかかるので、道具の種類でまとめる。
 * 分け方の基準は「どういう道具か」で、書き味の似ているかどうかではない。
 * ペンを探している人はペンの並びを見るし、筆を探している人は筆の並びを見るため
 */

import type { BrushCategory } from '@/engine/brush';

export interface BrushCategoryInfo {
  id: BrushCategory;
  label: string;
  /** 一覧の見出しに添える短い説明 */
  note: string;
}

/** 一覧に出す順。ブラシの並びもこの順にそろえてある */
export const BRUSH_CATEGORIES: BrushCategoryInfo[] = [
  { id: 'basic', label: '基本', note: '素の丸ブラシ' },
  { id: 'pen', label: 'ペン', note: 'インクで線を引く' },
  { id: 'pencil', label: '鉛筆', note: '紙の目に芯を乗せる' },
  { id: 'brush', label: '筆', note: '穂先で塗る・重ねる' },
  { id: 'dry', label: '乾いた画材', note: '粉が崩れて乗る' },
  { id: 'spray', label: 'スプレー', note: '粒を吹き付ける' },
  { id: 'imported', label: '読み込んだブラシ', note: 'ABR から取り込んだもの' },
];

const BY_ID = new Map(BRUSH_CATEGORIES.map((entry) => [entry.id, entry]));

/** 知らないカテゴリは「読み込んだブラシ」として扱う */
export function categoryInfoOf(id: BrushCategory | undefined): BrushCategoryInfo {
  return BY_ID.get(id ?? 'imported') ?? BY_ID.get('imported')!;
}

/**
 * カテゴリの並び順に沿った番号。並べ替えに使う。
 * 知らないカテゴリは末尾に回す
 */
export function categoryOrderOf(id: BrushCategory | undefined): number {
  const index = BRUSH_CATEGORIES.findIndex((entry) => entry.id === (id ?? 'imported'));
  return index < 0 ? BRUSH_CATEGORIES.length : index;
}

/**
 * ブラシをカテゴリごとにまとめる。
 * 中身が空のカテゴリは返さない（見出しだけが並ぶのを避けるため）
 */
export function groupByCategory<T extends { category?: BrushCategory }>(
  items: readonly T[],
): Array<{ info: BrushCategoryInfo; items: T[] }> {
  const groups: Array<{ info: BrushCategoryInfo; items: T[] }> = [];
  for (const info of BRUSH_CATEGORIES) {
    const matched = items.filter((item) => categoryInfoOf(item.category).id === info.id);
    if (matched.length > 0) {
      groups.push({ info, items: matched });
    }
  }
  return groups;
}
