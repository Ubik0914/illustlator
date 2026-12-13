/**
 * 縦スクロール作品（Webtoon）の連結と分割。
 *
 * 巨大な 1 枚で持たず、場面ごとに分けて持つ。そのほうが Git と相性がよく、
 * 直したい場面だけを差し替えられる。書き出すときに縦へつなぎ、配信先の
 * 決まりに合わせて切り分ける。
 *
 * 切る位置は必ず一覧に残す。あとから「どこで切れているか」を確かめられないと、
 * 絵が途中で切れていても気づけないため
 */

import type { ValidationIssue } from './schema';

/** 画素の並び。RGBA が 1 画素につき 4 つ */
export interface RawImage {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface WebtoonSection {
  pageId: string;
  source: string;
  width: number;
  height: number;
  /** つないだあとの、この場面の先頭の位置（画素） */
  top: number;
}

export interface WebtoonSlice {
  index: number;
  /** つないだ絵の中での、この切れ端の範囲 */
  top: number;
  height: number;
  output: string;
  /** 切れ目が場面の変わり目と重なっているか */
  atSectionBreak: boolean;
}

export interface WebtoonPlan {
  sections: WebtoonSection[];
  slices: WebtoonSlice[];
  /** つないだ絵の大きさ */
  width: number;
  height: number;
  issues: ValidationIssue[];
}

/** 配信先の決まり。実在の名前を使わないのは、公式の仕様と誤解されないため */
export interface WebtoonPreset {
  name: string;
  maxWidth: number;
  /** 1 枚あたりの高さの上限 */
  maxSliceHeight: number;
  /** 1 枚あたりのファイルの大きさの上限（バイト）。0 なら見ない */
  maxBytes: number;
  note: string;
}

const SAMPLE_NOTE = '同梱のサンプルです。配信先の案内に合わせて書き換えてください';

export const WEBTOON_PRESETS: Record<string, WebtoonPreset> = {
  'sample-800': {
    name: 'sample-800',
    maxWidth: 800,
    maxSliceHeight: 1280,
    maxBytes: 2 * 1024 * 1024,
    note: `幅 800px でよくある条件。${SAMPLE_NOTE}`,
  },
  'sample-1080': {
    name: 'sample-1080',
    maxWidth: 1080,
    maxSliceHeight: 2000,
    maxBytes: 5 * 1024 * 1024,
    note: `幅 1080px でよくある条件。${SAMPLE_NOTE}`,
  },
};

export function webtoonPresetNames(): string[] {
  return Object.keys(WEBTOON_PRESETS);
}

/**
 * 場面をつないだときの位置を決める。
 *
 * 幅がそろっていないとつなげないので、違うものがあれば止める。
 * 勝手に伸ばしたり縮めたりすると、絵の細かいところが変わってしまうため
 */
export function planSections(
  entries: { pageId: string; source: string; width: number; height: number }[],
): { sections: WebtoonSection[]; width: number; height: number; issues: ValidationIssue[] } {
  const issues: ValidationIssue[] = [];
  if (entries.length === 0) {
    return { sections: [], width: 0, height: 0, issues };
  }
  const width = entries[0].width;
  const sections: WebtoonSection[] = [];
  let top = 0;
  entries.forEach((entry, index) => {
    if (entry.width !== width) {
      issues.push({
        path: `pages[${index}].file`,
        message: `幅がそろっていません: ${entry.source} は ${entry.width}px、先頭は ${width}px`,
      });
      return;
    }
    sections.push({ ...entry, top });
    top += entry.height;
  });
  return { sections, width, height: top, issues };
}

/**
 * 横 1 行がすべて同じ色かを調べる。
 *
 * 切れ目が絵の上に来ないよう、余白の行を選ぶために使う
 */
export function isQuietRow(image: RawImage, y: number): boolean {
  if (y < 0 || y >= image.height) {
    return false;
  }
  const start = y * image.width * 4;
  const r = image.data[start];
  const g = image.data[start + 1];
  const b = image.data[start + 2];
  const a = image.data[start + 3];
  for (let x = 1; x < image.width; x++) {
    const at = start + x * 4;
    if (
      image.data[at] !== r ||
      image.data[at + 1] !== g ||
      image.data[at + 2] !== b ||
      image.data[at + 3] !== a
    ) {
      return false;
    }
  }
  return true;
}

export interface SliceOptions {
  /** 1 枚あたりの高さ */
  sliceHeight: number;
  /**
   * 切れ目を動かしてよい幅（画素）。
   * この範囲に余白の行があれば、そこで切って絵の途中で切れないようにする
   */
  searchPx: number;
  /** 名前の作り方 */
  naming: string;
  format: string;
}

/**
 * 切る位置を決める。
 *
 * 端数が出ても最後の 1 枚に寄せる。無理に均等へ寄せると、全部の切れ目が
 * 少しずつずれて絵の途中に来やすくなるため
 *
 * @param quiet その行が余白かを調べる手段。渡さなければ位置を動かさない
 */
export function planSlices(
  totalHeight: number,
  sections: WebtoonSection[],
  options: SliceOptions,
  quiet?: (y: number) => boolean,
): WebtoonSlice[] {
  const slices: WebtoonSlice[] = [];
  const breaks = new Set(sections.map((section) => section.top));
  let top = 0;
  while (top < totalHeight) {
    let end = Math.min(totalHeight, top + options.sliceHeight);
    if (end < totalHeight && quiet && options.searchPx > 0) {
      // まず場面の変わり目を探す。いちばん切れ目として自然なため
      let moved: number | null = null;
      for (let delta = 0; delta <= options.searchPx; delta++) {
        for (const candidate of [end - delta, end + delta]) {
          if (candidate > top && candidate < totalHeight && breaks.has(candidate)) {
            moved = candidate;
            break;
          }
        }
        if (moved !== null) {
          break;
        }
      }
      // 変わり目が無ければ、余白の行を探す
      if (moved === null) {
        for (let delta = 0; delta <= options.searchPx; delta++) {
          for (const candidate of [end - delta, end + delta]) {
            if (candidate > top && candidate < totalHeight && quiet(candidate)) {
              moved = candidate;
              break;
            }
          }
          if (moved !== null) {
            break;
          }
        }
      }
      if (moved !== null) {
        end = moved;
      }
    }
    slices.push({
      index: slices.length + 1,
      top,
      height: end - top,
      output: '',
      atSectionBreak: breaks.has(end) || end === totalHeight,
    });
    top = end;
  }
  return slices;
}

/** 場面を縦につないで 1 枚にする */
export function concatVertical(images: RawImage[], width: number, height: number): RawImage {
  const data = new Uint8Array(width * height * 4);
  let offset = 0;
  for (const image of images) {
    data.set(image.data, offset);
    offset += image.width * image.height * 4;
  }
  return { width, height, data };
}

/** つないだ絵から 1 枚ぶんを切り出す */
export function sliceImage(image: RawImage, top: number, height: number): RawImage {
  const start = top * image.width * 4;
  const end = start + height * image.width * 4;
  return { width: image.width, height, data: image.data.slice(start, end) };
}

/** 配信先の決まりに合っているかを調べる */
export function checkAgainstPreset(
  plan: WebtoonPlan,
  preset: WebtoonPreset,
  sizes: number[],
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (plan.width > preset.maxWidth) {
    issues.push({
      path: 'webtoon.width',
      message: `幅が上限を超えています: ${plan.width}px（${preset.name} は ${preset.maxWidth}px まで）`,
    });
  }
  plan.slices.forEach((slice, index) => {
    if (slice.height > preset.maxSliceHeight) {
      issues.push({
        path: `slices[${index}]`,
        message: `高さが上限を超えています: ${slice.height}px（${preset.maxSliceHeight}px まで）`,
      });
    }
    const bytes = sizes[index];
    if (preset.maxBytes > 0 && bytes !== undefined && bytes > preset.maxBytes) {
      issues.push({
        path: `slices[${index}]`,
        message: `ファイルが大きすぎます: ${Math.round(bytes / 1024)}KB（${Math.round(preset.maxBytes / 1024)}KB まで）`,
      });
    }
  });
  return issues;
}
