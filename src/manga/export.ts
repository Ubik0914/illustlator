/**
 * 書き出しの段取り。
 *
 * PDF・EPUB・Webtoon など、出力の種類ごとに別々の処理を書くのではなく、
 * 「どのページを、どの順で、どの名前で出すか」をここで一度だけ決める。
 * 実際にファイルを触るのは呼び出し側（CLI）で、ここは計画を作るだけ。
 *
 * 原稿ファイルそのものを画像へ変換する処理はまだ入れていない。
 * 変換には外部のソフト（Krita など）が要り、環境によって使えたり使えなかったり
 * するため。いまは「すでに画像として書き出したもの」を並べ替えて名前を付け直す
 * ところまでを受け持ち、変換が要るページは計画の中で「要変換」として報告する
 */

import { isKraPath } from './kra';
import { assignPageNumbers, type NumberPlacement } from './pagination';
import type { PageEntry, ProjectConfig, ValidationIssue } from './schema';

/** そのまま並べれば書き出せる画像の形式 */
const RASTER_EXTENSIONS = ['png', 'jpg', 'jpeg', 'tif', 'tiff', 'psd', 'psb', 'webp'];

export interface ExportTask {
  pageId: string;
  order: number;
  /** 冊子としてのページ番号。見開きは 2 つ持つ */
  numbers: number[];
  spread: boolean;
  /** 元になる画像の場所 */
  source: string;
  /**
   * source をどう扱うか。
   * image  そのまま写せる画像
   * exported  原稿の隣に置かれた書き出し済み画像
   * kra  .kra の中の mergedimage.png を取り出す（Krita は要らない）
   */
  from: 'image' | 'exported' | 'kra';
  /** 書き出し先 */
  output: string;
  /** ノンブルの置き場所。実際に文字を描くのは出力の種類ごとの処理 */
  pagination: NumberPlacement[];
}

export interface ExportPlan {
  tasks: ExportTask[];
  /** 進める前に直してほしいこと */
  issues: ValidationIssue[];
  /** 出力先 */
  dir: string;
}

/** 原稿ファイルの拡張子（小文字）。無ければ空文字 */
export function extensionOf(file: string): string {
  const matched = /\.([a-zA-Z0-9]+)$/.exec(file);
  return matched ? matched[1].toLowerCase() : '';
}

/** そのまま書き出しに使える画像か */
export function isRaster(file: string): boolean {
  return RASTER_EXTENSIONS.includes(extensionOf(file));
}

/**
 * 原稿ファイルに対応する「書き出し済み画像」の置き場所。
 *
 * 原稿が .kra のように直接使えない形式のとき、同じ場所に置かれた
 * この名前の画像を探す。作業ファイルと書き出したものを並べて置けるようにするため
 */
export function exportedImagePath(file: string, format: string): string {
  const slash = file.lastIndexOf('/');
  const dir = slash >= 0 ? file.slice(0, slash) : '';
  return dir === '' ? `export.${format}` : `${dir}/export.${format}`;
}

export interface NameContext {
  /** 冊子としてのページ番号。見開きは 2 つ */
  numbers: number[];
  pageId: string;
  order: number;
  title: string;
  format: string;
}

/**
 * 出力ファイル名を組み立てる。
 *
 * 使える差し込み:
 *   {n}     ページ番号（見開きは 003-004 のようにつなぐ）
 *   {n:3}   桁数をそろえたページ番号
 *   {id}    ページの id
 *   {order} 一覧での順番
 *   {title} 作品の題名
 *   {ext}   出力の形式
 *
 * 知らない差し込みはそのまま残す。名前が黙って変わるより、
 * 書き間違いに気づけるほうがよいため
 */
export function formatOutputName(pattern: string, context: NameContext): string {
  const pad = (value: number, width: number) => String(value).padStart(width, '0');
  return pattern.replace(/\{(\w+)(?::(\d+))?\}/g, (whole, key: string, digits?: string) => {
    const width = digits === undefined ? 0 : Number(digits);
    switch (key) {
      case 'n':
        return context.numbers.map((value) => pad(value, width)).join('-');
      case 'id':
        return context.pageId;
      case 'order':
        return pad(context.order, width);
      case 'title':
        return context.title;
      case 'ext':
        return context.format;
      default:
        return whole;
    }
  });
}

/** ファイル名に使えない文字を落とす。題名を差し込んだときのため */
export function safeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, '_');
}

/**
 * 書き出しの計画を組み立てる
 *
 * @param config project.yaml の内容
 * @param pages ページ一覧
 * @param exists ファイルがあるかを調べる手段
 */
export function planExport(
  config: ProjectConfig,
  pages: PageEntry[],
  exists: (relativePath: string) => boolean,
): ExportPlan {
  const settings = config.exportSettings;
  const numbering = assignPageNumbers(pages, config.pagination, config.startPage);
  const byId = new Map(numbering.map((entry) => [entry.pageId, entry]));
  const sorted = [...pages].sort((a, b) => a.order - b.order);

  const tasks: ExportTask[] = [];
  const issues: ValidationIssue[] = [];
  const usedNames = new Map<string, string>();

  for (const page of sorted) {
    const entry = byId.get(page.id);
    const numbers = entry ? entry.placements.map((place) => place.number) : [page.order];

    // 使える順に見る。
    //   1. 原稿がそのまま画像なら、それを写す
    //   2. 隣に書き出し済みの画像があれば、それを使う（手で調整したものを優先）
    //   3. .kra なら中の mergedimage.png を取り出す（Krita は要らない）
    const exported = exportedImagePath(page.file, settings.format);
    let source: string;
    let from: ExportTask['from'];
    if (isRaster(page.file)) {
      source = page.file;
      from = 'image';
    } else if (exists(exported)) {
      source = exported;
      from = 'exported';
    } else if (isKraPath(page.file) && exists(page.file)) {
      source = page.file;
      from = 'kra';
    } else {
      source = exported;
      from = 'exported';
    }
    if (!exists(source)) {
      issues.push({
        path: `pages[${page.order - 1}].file`,
        message: isRaster(page.file)
          ? `画像が見つかりません: ${source}`
          : `書き出した画像がありません: ${source}（${page.file} から書き出してここに置いてください）`,
      });
      continue;
    }

    const name = safeFileName(
      formatOutputName(settings.naming, {
        numbers,
        pageId: page.id,
        order: page.order,
        title: config.title,
        format: settings.format,
      }),
    );
    const output = `${settings.dir}/${name}.${settings.format}`;
    // 同じ名前に 2 ページ書き出すと、片方が消える。必ず気づけるように止める
    const owner = usedNames.get(output);
    if (owner !== undefined) {
      issues.push({
        path: `export.naming`,
        message: `出力名が ${owner} と重なります: ${output}（naming に {id} か {n} を入れてください）`,
      });
      continue;
    }
    usedNames.set(output, page.id);

    tasks.push({
      pageId: page.id,
      from,
      order: page.order,
      numbers,
      spread: page.spread,
      source,
      output,
      pagination: config.pagination.enabled && entry ? entry.placements : [],
    });
  }

  return { tasks, issues, dir: settings.dir };
}

/** ファイルの状態。書き直しが要るかの判断だけに使う */
export interface FileStat {
  size: number;
  mtimeMs: number;
}

/**
 * 書き直しが要るかを判断する。
 *
 * 出力が無い、または元のほうが新しければ書き直す。
 * 変えていないページを毎回作り直すと、ページ数が増えたときに待ち時間が伸びるため
 */
export function needsRebuild(source: FileStat | null, output: FileStat | null): boolean {
  if (output === null) {
    return true;
  }
  if (source === null) {
    // 元が読めないなら判断できない。作り直して、失敗はそのとき報告する
    return true;
  }
  return source.mtimeMs > output.mtimeMs;
}
