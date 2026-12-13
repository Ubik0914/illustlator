/**
 * 入稿チェック。
 *
 * 入稿前に落ちがちなところを機械的に調べる。判定の基準はすべて印刷所プリセット
 * （printer.ts）から取るので、プリセットを差し替えれば基準ごと変わる。
 *
 * 調べるのは project.yaml / pages.yaml に書かれた条件とページの並び、それに
 * .kra の中の実寸・解像度まで。.kra は中を読めるので、設定と食い違っていれば
 * ここで気づける。中を読む手立てを持たない形式（.psd など）は、見ていないことが
 * 分かるように skipped として結果に必ず出す。「チェックを通ったのに入稿で落ちる」
 * のがいちばん困るため、見ていないものを黙って省かない
 */

import type { ImageSize } from './imageSize';
import { isKraPath, type KraMetadata } from './kra';
import { pageSourcePath } from './scaffold';
import type { ColorMode, PageEntry, PageSize, ProjectConfig } from './schema';
import type { PrinterPreset } from './printer';

export type CheckStatus = 'ok' | 'error' | 'warn' | 'skipped';

export interface CheckResult {
  /** 検査項目の名前。機械で拾うときに使う */
  id: string;
  /** 人が読む見出し */
  label: string;
  status: CheckStatus;
  /** 期待していた値。無ければ null */
  expected: string | null;
  /** 実際の値。無ければ null */
  actual: string | null;
  message: string;
  /** ページ単位の指摘なら、そのページの id */
  pageId?: string;
}

export interface InspectionReport {
  results: CheckResult[];
  errors: number;
  warnings: number;
  /** 冊子としてのページ数（見開きは 2 ページ） */
  totalPages: number;
}

function sizeText(size: PageSize): string {
  const name = size.name === null ? '' : `${size.name} `;
  return `${name}${size.widthMm}×${size.heightMm}mm`;
}

const COLOR_MODE_LABELS: Record<ColorMode, string> = {
  monochrome: 'モノクロ二値',
  grayscale: 'グレースケール',
  color: 'カラー',
};

/** 原稿ファイルの拡張子。無ければ空文字 */
function extensionOf(file: string): string {
  const matched = /\.([a-zA-Z0-9]+)$/.exec(file);
  return matched ? matched[1].toLowerCase() : '';
}

/** 仕上がりサイズが合っているか。1mm 未満の差は丸め方の違いとして見逃す */
function sameSize(a: PageSize, b: PageSize): boolean {
  return Math.abs(a.widthMm - b.widthMm) < 1 && Math.abs(a.heightMm - b.heightMm) < 1;
}

/**
 * 入稿チェックを行う
 *
 * @param config project.yaml の内容
 * @param pages ページ一覧
 * @param preset 判定の基準にする印刷所プリセット
 * @param exists 原稿ファイルがあるかを調べる手段
 */
export function inspect(
  config: ProjectConfig,
  pages: PageEntry[],
  preset: PrinterPreset,
  exists: (relativePath: string) => boolean,
  /** .kra の中身を読む手立て。渡さなければ原稿の中身は見ない */
  kraInfo?: (relativePath: string) => KraMetadata | null,
): InspectionReport {
  const results: CheckResult[] = [];
  const sorted = [...pages].sort((a, b) => a.order - b.order);
  const totalPages = sorted.reduce((total, page) => total + (page.spread ? 2 : 1), 0);

  // --- 作品全体の条件 ---

  results.push({
    id: 'trim_size',
    label: '仕上がりサイズ',
    status: sameSize(config.pageSize, preset.trimSize) ? 'ok' : 'error',
    expected: sizeText(preset.trimSize),
    actual: sizeText(config.pageSize),
    message: sameSize(config.pageSize, preset.trimSize)
      ? sizeText(config.pageSize)
      : `判型が合っていません（project.page_size）`,
  });

  // 塗り足しは多いぶんには断ち落とせるので、足りないときだけ誤りにする
  results.push({
    id: 'bleed',
    label: '塗り足し',
    status: config.bleedMm >= preset.bleedMm ? 'ok' : 'error',
    expected: `${preset.bleedMm}mm 以上`,
    actual: `${config.bleedMm}mm`,
    message:
      config.bleedMm >= preset.bleedMm
        ? `${config.bleedMm}mm`
        : `塗り足しが足りません（project.bleed_mm）`,
  });

  // 解像度も、高いぶんには落とせるので下回ったときだけ誤りにする
  results.push({
    id: 'resolution',
    label: '解像度',
    status: config.resolution >= preset.resolution ? 'ok' : 'error',
    expected: `${preset.resolution}dpi 以上`,
    actual: `${config.resolution}dpi`,
    message:
      config.resolution >= preset.resolution
        ? `${config.resolution}dpi`
        : `解像度が足りません（project.resolution）`,
  });

  results.push(colorModeCheck(config.colorMode, preset.colorMode));

  // --- ページ数 ---

  if (preset.pageCountMultiple > 0) {
    const remainder = totalPages % preset.pageCountMultiple;
    const ok = remainder === 0;
    results.push({
      id: 'page_count_multiple',
      label: 'ページ数',
      status: ok ? 'ok' : 'error',
      expected: `${preset.pageCountMultiple} の倍数`,
      actual: `${totalPages} ページ`,
      message: ok
        ? `${totalPages} ページ`
        : `あと ${preset.pageCountMultiple - remainder} ページ足すか、${remainder} ページ減らしてください`,
    });
  }
  if (preset.minPages !== null && totalPages < preset.minPages) {
    results.push({
      id: 'min_pages',
      label: '最少ページ数',
      status: 'error',
      expected: `${preset.minPages} ページ以上`,
      actual: `${totalPages} ページ`,
      message: 'ページが足りません',
    });
  }
  if (preset.maxPages !== null && totalPages > preset.maxPages) {
    results.push({
      id: 'max_pages',
      label: '最多ページ数',
      status: 'error',
      expected: `${preset.maxPages} ページ以下`,
      actual: `${totalPages} ページ`,
      message: 'ページが多すぎます',
    });
  }

  // --- ページの並び ---

  results.push(...orderChecks(sorted));

  // --- 原稿ファイル ---

  results.push(...fileChecks(sorted, preset, exists));

  // --- 原稿の中身 ---

  results.push(canvasCheck(config, sorted, kraInfo));

  return {
    results,
    errors: results.filter((entry) => entry.status === 'error').length,
    warnings: results.filter((entry) => entry.status === 'warn').length,
    totalPages,
  };
}


/**
 * 塗り足しまで入れた原稿の画素数。
 *
 * 入稿するのは断ち落とす前の大きさなので、仕上がりに塗り足しを
 * 上下左右ぶん足したところを見る
 */
export function expectedCanvasPixels(config: ProjectConfig): ImageSize {
  const perMm = config.resolution / 25.4;
  return {
    width: Math.round((config.pageSize.widthMm + config.bleedMm * 2) * perMm),
    height: Math.round((config.pageSize.heightMm + config.bleedMm * 2) * perMm),
  };
}

/**
 * 原稿の実寸と解像度を、設定と突き合わせる。
 *
 * 読めるのは .kra だけ。他の形式は中を開く手立てを持っていないので、
 * 見ていないことが分かるように skipped で返す。
 *
 * 画素数はぴったりでなくてよい。丸め方の違いで 1〜2 画素ずれることがあり、
 * そこで止めても直しようがないため
 */
function canvasCheck(
  config: ProjectConfig,
  pages: PageEntry[],
  kraInfo?: (relativePath: string) => KraMetadata | null,
): CheckResult {
  const expected = expectedCanvasPixels(config);
  const label = '原稿の実寸・解像度';
  const expectedText = `${expected.width}×${expected.height}px / ${config.resolution}dpi`;

  const kraPages = pages.filter((page) => isKraPath(page.file));
  if (!kraInfo || kraPages.length === 0) {
    return {
      id: 'canvas_size',
      label,
      status: 'skipped',
      expected: expectedText,
      actual: null,
      message:
        kraPages.length === 0
          ? '中を開ける原稿（.kra）がありません（project.yaml の設定だけを見ています）'
          : '原稿ファイルの中身は開いていません',
    };
  }

  // 画素数の許し幅。四捨五入の違いで 1〜2 画素ずれても直しようがない
  const tolerance = 2;
  const mismatches: string[] = [];
  let read = 0;
  for (const page of kraPages) {
    const meta = kraInfo(page.file);
    if (meta === null) {
      mismatches.push(`${page.id}: 読めません`);
      continue;
    }
    read += 1;
    const wrongSize =
      Math.abs(meta.size.width - expected.width) > tolerance ||
      Math.abs(meta.size.height - expected.height) > tolerance;
    if (wrongSize) {
      mismatches.push(`${page.id}: ${meta.size.width}×${meta.size.height}px`);
      continue;
    }
    // 解像度は高いぶんには落とせるので、下回ったときだけ数える
    if (meta.xRes > 0 && meta.xRes < config.resolution) {
      mismatches.push(`${page.id}: ${Math.round(meta.xRes)}dpi`);
    }
  }

  return {
    id: 'canvas_size',
    label,
    status: mismatches.length === 0 ? 'ok' : 'error',
    expected: expectedText,
    actual: `${read} / ${kraPages.length} ページを確認`,
    message:
      mismatches.length === 0
        ? `${kraPages.length} ページとも合っています`
        : `合っていません: ${mismatches.join(' / ')}`,
  };
}

/**
 * 色の指定。作品側がプリセットより情報量の少ない色なら、そのまま入稿できる。
 * グレースケール指定の本にモノクロ二値の原稿を入れるのは通るが、逆は通らない
 */
function colorModeCheck(actual: ColorMode, expected: ColorMode): CheckResult {
  const rank: Record<ColorMode, number> = { monochrome: 0, grayscale: 1, color: 2 };
  const ok = rank[actual] <= rank[expected];
  return {
    id: 'color_mode',
    label: '色',
    status: ok ? 'ok' : 'error',
    expected: COLOR_MODE_LABELS[expected],
    actual: COLOR_MODE_LABELS[actual],
    message: ok
      ? COLOR_MODE_LABELS[actual]
      : `${COLOR_MODE_LABELS[expected]}の入稿に${COLOR_MODE_LABELS[actual]}は入れられません（project.color_mode）`,
  };
}

/** order の抜けを調べる。1 から順に並んでいることを期待する */
function orderChecks(sorted: PageEntry[]): CheckResult[] {
  const results: CheckResult[] = [];
  const missing: number[] = [];
  sorted.forEach((page, index) => {
    const expected = index + 1;
    if (page.order !== expected) {
      missing.push(expected);
    }
  });

  if (missing.length === 0) {
    results.push({
      id: 'page_order',
      label: 'ページの並び',
      status: 'ok',
      expected: sorted.length === 0 ? '1 ページ以上' : `1〜${sorted.length}`,
      actual: `${sorted.length} ページ`,
      message: sorted.length === 0 ? 'ページがまだありません' : '抜けなく並んでいます',
    });
    return results;
  }

  results.push({
    id: 'page_order',
    label: 'ページの並び',
    status: 'error',
    expected: `1〜${sorted.length}`,
    actual: sorted.map((page) => page.order).join(', '),
    // 番号が飛んでいるとノンブルや台割がずれるので、詰めてもらう
    message: `order が 1 から順になっていません（manga pages move で並べ直すと振り直されます）`,
  });
  return results;
}

function fileChecks(
  sorted: PageEntry[],
  preset: PrinterPreset,
  exists: (relativePath: string) => boolean,
): CheckResult[] {
  const results: CheckResult[] = [];
  const missing = sorted.filter((page) => !exists(page.file));

  results.push({
    id: 'files_present',
    label: '原稿ファイル',
    status: missing.length === 0 ? 'ok' : 'error',
    expected: `${sorted.length} ファイル`,
    actual: `${sorted.length - missing.length} ファイル`,
    message:
      missing.length === 0
        ? `${sorted.length} ページぶんそろっています`
        : `${missing.length} ページぶん見つかりません`,
  });
  for (const page of missing) {
    results.push({
      id: 'files_present',
      label: '原稿ファイル',
      status: 'error',
      expected: page.file,
      actual: null,
      message: '原稿ファイルが見つかりません',
      pageId: page.id,
    });
  }

  // pages.yaml が指すのは描いている最中の作業ファイルで、入稿するのはそれを
  // 書き出したもの。作業ファイルが入稿形式でないのは当たり前なので、
  // ここで誤りにすると必ず赤くなる検査になってしまう。注意に留める
  if (preset.fileExtensions.length > 0 && sorted.length > 0) {
    const notReady = sorted.filter((page) => !preset.fileExtensions.includes(extensionOf(page.file)));
    results.push({
      id: 'file_extension',
      label: '入稿の形式',
      status: notReady.length === 0 ? 'ok' : 'warn',
      expected: preset.fileExtensions.join(' / '),
      actual: [...new Set(sorted.map((page) => extensionOf(page.file) || '(なし)'))].join(' / '),
      message:
        notReady.length === 0
          ? 'そのまま入稿できる形式です'
          : `${notReady.length} ページは作業ファイルのままです（書き出したものを入稿してください）`,
    });
  }

  // 置き場所の決まりから外れていても入稿はできるので、注意に留める
  const offConvention = sorted.filter(
    (page) => page.file !== pageSourcePath(page.id, extensionOf(page.file)),
  );
  results.push({
    id: 'file_naming',
    label: 'ファイルの置き場所',
    status: offConvention.length === 0 ? 'ok' : 'warn',
    expected: 'pages/<id>/source.<拡張子>',
    actual: offConvention.length === 0 ? '決まりどおり' : `${offConvention.length} ページが別の場所`,
    message:
      offConvention.length === 0
        ? '決まりどおりに置かれています'
        : '決まりと違う場所にありますが、入稿はできます',
  });
  for (const page of offConvention) {
    results.push({
      id: 'file_naming',
      label: 'ファイルの置き場所',
      status: 'warn',
      expected: pageSourcePath(page.id, extensionOf(page.file) || 'kra'),
      actual: page.file,
      message: '決まりと違う場所にあります',
      pageId: page.id,
    });
  }

  return results;
}
