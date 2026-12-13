/**
 * PDF の面付け。
 *
 * PDF そのものを組み立てる処理は既存のライブラリに任せ、ここでは
 * 「何ページになるか」「1 ページの大きさはいくつか」「画像をどこへ置くか」を
 * 数値で決めるところまでを受け持つ。ライブラリを使わないので、
 * 出来上がりの寸法をそのままテストで確かめられる。
 *
 * 長さの単位はすべてポイント（1/72 インチ）。PDF が使う単位に合わせてある
 */

import type { ExportTask } from './export';
import type { NumberPlacement } from './pagination';
import type { ProjectConfig, ValidationIssue } from './schema';

/** ミリメートルをポイントへ */
export function mmToPt(mm: number): number {
  return (mm * 72) / 25.4;
}

/** 何のための PDF か */
export type PdfPurpose = 'view' | 'print';

/** 見開きの扱い */
export type SpreadMode = 'split' | 'keep';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** トンボの線 1 本 */
export interface TrimMark {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface PdfPageSpec {
  pageId: string;
  /** 冊子としてのページ番号 */
  numbers: number[];
  /** 紙面の大きさ */
  widthPt: number;
  heightPt: number;
  /**
   * 仕上がりの枠。断ち切る位置を表す。
   * 閲覧用は紙面と同じ、印刷用は塗り足しのぶん内側になる
   */
  trimBox: Rect;
  /**
   * 画像を置く位置と大きさ。
   * 紙面からはみ出す値になることがある（塗り足しを切り落とす、見開きの片側だけ使う）。
   * はみ出した分は PDF を見る側が切り落とすので、切り抜いた画像を作らずに済む
   */
  image: Rect;
  source: string;
  /** 印刷用のときだけ入る */
  trimMarks: TrimMark[];
  /** ノンブルの置き場所。この面に載るぶんだけ */
  pagination: NumberPlacement[];
}

export interface PdfPlan {
  purpose: PdfPurpose;
  spreads: SpreadMode;
  /**
   * 右から左へ読むか。右綴じの作品では true。
   * ページの並びは物理的な順のままにして、読む向きは PDF 側の設定で伝える
   */
  rightToLeft: boolean;
  pages: PdfPageSpec[];
  issues: ValidationIssue[];
}

export interface PdfOptions {
  purpose: PdfPurpose;
  spreads: SpreadMode;
}

/** トンボの長さと、仕上がり線からの隙間 */
const MARK_LENGTH_MM = 8;
const MARK_GAP_MM = 0;

/**
 * 角のトンボを作る。
 *
 * 仕上がりの角から外側へ、縦と横に 1 本ずつ伸ばす。
 * 断ち切る位置を示すのが役目なので、仕上がりの内側には入れない
 */
function cornerMarks(trim: Rect): TrimMark[] {
  const length = mmToPt(MARK_LENGTH_MM);
  const gap = mmToPt(MARK_GAP_MM);
  const left = trim.x;
  const right = trim.x + trim.width;
  const bottom = trim.y;
  const top = trim.y + trim.height;
  const marks: TrimMark[] = [];
  for (const [x, dx] of [
    [left, -1],
    [right, 1],
  ] as const) {
    for (const [y, dy] of [
      [bottom, -1],
      [top, 1],
    ] as const) {
      // 横へ伸ばす線と、縦へ伸ばす線
      marks.push({ x1: x + dx * gap, y1: y, x2: x + dx * (gap + length), y2: y });
      marks.push({ x1: x, y1: y + dy * gap, x2: x, y2: y + dy * (gap + length) });
    }
  }
  return marks;
}

/**
 * PDF の面付けを決める
 *
 * @param config project.yaml の内容
 * @param tasks 書き出しの計画（#85 で作ったもの）
 * @param options 用途と見開きの扱い
 */
export function planPdf(
  config: ProjectConfig,
  tasks: ExportTask[],
  options: PdfOptions,
): PdfPlan {
  const trimWidth = mmToPt(config.pageSize.widthMm);
  const trimHeight = mmToPt(config.pageSize.heightMm);
  const bleed = mmToPt(config.bleedMm);
  const issues: ValidationIssue[] = [];
  const pages: PdfPageSpec[] = [];

  // 印刷用は塗り足しを紙面に含める。閲覧用は仕上がりのままにして、
  // 塗り足しは紙面の外へ追い出す（見る側が切り落とす）
  const forPrint = options.purpose === 'print';
  const margin = forPrint ? bleed : 0;

  for (const task of tasks) {
    // 原稿は仕上がりの外側にも塗り足しぶんの絵がある前提で置く
    const artWidth = (task.spread ? trimWidth * 2 : trimWidth) + bleed * 2;
    const artHeight = trimHeight + bleed * 2;

    if (task.spread && options.spreads === 'split') {
      // 見開きを 2 面に分ける。どちらの半分が先に来るかは綴じ方向で決まる。
      // 番号ごとに「冊子のどちら側か」が出ているので、それをそのまま使う
      const placements =
        task.pagination.length === task.numbers.length
          ? task.pagination
          : task.numbers.map(() => null);
      task.numbers.forEach((number, index) => {
        const side = placements[index]?.side ?? (index === 0 ? 'right' : 'left');
        const pageWidth = trimWidth + margin * 2;
        const pageHeight = trimHeight + margin * 2;
        // 使いたい半分が紙面へ来るよう、原稿を横へずらす。
        // 余った半分は紙面の外にはみ出して切り落とされる
        const shift = side === 'left' ? 0 : -trimWidth;
        pages.push({
          pageId: task.pageId,
          numbers: [number],
          widthPt: pageWidth,
          heightPt: pageHeight,
          trimBox: { x: margin, y: margin, width: trimWidth, height: trimHeight },
          image: {
            x: margin - bleed + shift,
            y: margin - bleed,
            width: artWidth,
            height: artHeight,
          },
          source: task.source,
          trimMarks: forPrint
            ? cornerMarks({ x: margin, y: margin, width: trimWidth, height: trimHeight })
            : [],
          pagination: placements[index] ? [placements[index]!] : [],
        });
      });
      continue;
    }

    const contentWidth = task.spread ? trimWidth * 2 : trimWidth;
    pages.push({
      pageId: task.pageId,
      numbers: task.numbers,
      widthPt: contentWidth + margin * 2,
      heightPt: trimHeight + margin * 2,
      trimBox: { x: margin, y: margin, width: contentWidth, height: trimHeight },
      image: { x: margin - bleed, y: margin - bleed, width: artWidth, height: artHeight },
      source: task.source,
      trimMarks: forPrint
        ? cornerMarks({ x: margin, y: margin, width: contentWidth, height: trimHeight })
        : [],
      pagination: task.pagination,
    });
  }

  if (pages.length === 0) {
    issues.push({ path: 'pages', message: 'PDF にするページがありません' });
  }

  return {
    purpose: options.purpose,
    spreads: options.spreads,
    rightToLeft: config.binding === 'right',
    pages,
    issues,
  };
}

/**
 * 画像の種類を先頭の数バイトから見分ける。
 *
 * 拡張子ではなく中身で見るのは、名前と中身が食い違っていても正しく扱うため
 */
export function detectImageKind(bytes: Uint8Array): 'png' | 'jpg' | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e) {
    return 'png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpg';
  }
  return null;
}
