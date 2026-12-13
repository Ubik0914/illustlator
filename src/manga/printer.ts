/**
 * 印刷所プリセット（入稿仕様）。
 *
 * 判型・塗り足し・解像度といった入稿の条件を、コードではなく YAML の設定として
 * 外に出す。入稿チェック（inspect.ts）はこのプリセットだけを見て判定するので、
 * プリセットを差し替えれば判定基準がまるごと変わる。
 *
 * ここに同梱するプリセットは、あくまで**よくある条件のサンプル**である。
 * 実在する印刷所の公式仕様として扱ってはいけない。仕様は商品ごとに違ううえ
 * 予告なく変わるので、追いかけ続けるのは実装の問題ではなく保守と関係の問題になる。
 * 利用者が自分の入稿先に合わせて書けることを本筋とし、同梱ぶんは出発点に留める
 */

import { parse as parseYaml } from 'yaml';
import {
  IssueCollector,
  PAGE_SIZE_PRESETS,
  type ColorMode,
  type PageSize,
  type ValidationIssue,
  type ValidationResult,
} from './schema';

export interface PrinterPreset {
  name: string;
  /** 仕上がりサイズ（塗り足しを含まない） */
  trimSize: PageSize;
  /** 必要な塗り足し（ミリメートル）。作品側はこれ以上あればよい */
  bleedMm: number;
  /** 必要な解像度（dpi）。作品側はこれ以上あればよい */
  resolution: number;
  colorMode: ColorMode;
  /** ページ数がこの倍数であること。0 なら見ない */
  pageCountMultiple: number;
  minPages: number | null;
  maxPages: number | null;
  /** 受け付ける原稿の拡張子。空なら見ない */
  fileExtensions: string[];
  /** 覚え書き。どこの何向けの条件かを書いておく場所 */
  note: string | null;
}

const COLOR_MODES: ColorMode[] = ['monochrome', 'grayscale', 'color'];

const SAMPLE_NOTE = '同梱のサンプルです。実際の入稿先の条件に合わせて書き換えてください';

/**
 * 同梱プリセット。よくある条件をサンプルとして置いてある。
 * 名前に印刷所名を使わないのは、公式の仕様だと誤解されないようにするため
 */
export const BUNDLED_PRESETS: Record<string, PrinterPreset> = {
  'sample-b5-mono': {
    name: 'sample-b5-mono',
    trimSize: { name: 'B5', ...PAGE_SIZE_PRESETS.B5 },
    bleedMm: 3,
    resolution: 600,
    colorMode: 'monochrome',
    pageCountMultiple: 4,
    minPages: 4,
    maxPages: null,
    fileExtensions: ['psd', 'tif', 'tiff', 'png'],
    note: `B5 の同人誌・モノクロ本文でよくある条件。${SAMPLE_NOTE}`,
  },
  'sample-a5-mono': {
    name: 'sample-a5-mono',
    trimSize: { name: 'A5', ...PAGE_SIZE_PRESETS.A5 },
    bleedMm: 3,
    resolution: 600,
    colorMode: 'monochrome',
    pageCountMultiple: 4,
    minPages: 4,
    maxPages: null,
    fileExtensions: ['psd', 'tif', 'tiff', 'png'],
    note: `A5 の同人誌・モノクロ本文でよくある条件。${SAMPLE_NOTE}`,
  },
  'sample-b5-color': {
    name: 'sample-b5-color',
    trimSize: { name: 'B5', ...PAGE_SIZE_PRESETS.B5 },
    bleedMm: 3,
    // カラーは 350dpi が目安。モノクロほど高い解像度を求められない
    resolution: 350,
    colorMode: 'color',
    pageCountMultiple: 4,
    minPages: 4,
    maxPages: null,
    fileExtensions: ['psd', 'tif', 'tiff', 'png'],
    note: `B5 のフルカラー本でよくある条件。${SAMPLE_NOTE}`,
  },
};

/** 同梱プリセットの名前 */
export function bundledPresetNames(): string[] {
  return Object.keys(BUNDLED_PRESETS);
}

function validateTrimSize(collector: IssueCollector, raw: unknown): PageSize | null {
  if (typeof raw === 'string') {
    const preset = PAGE_SIZE_PRESETS[raw.toUpperCase()];
    if (!preset) {
      collector.add(
        'printer.trim_size',
        `未知の判型です。${Object.keys(PAGE_SIZE_PRESETS).join(' / ')} か、実寸で指定してください`,
      );
      return null;
    }
    return { name: raw.toUpperCase(), widthMm: preset.widthMm, heightMm: preset.heightMm };
  }
  const size = collector.object('printer.trim_size', raw);
  if (!size) {
    return null;
  }
  const widthMm = collector.number('printer.trim_size.width_mm', size.width_mm, { min: 1 });
  const heightMm = collector.number('printer.trim_size.height_mm', size.height_mm, { min: 1 });
  if (widthMm === null || heightMm === null) {
    return null;
  }
  return { name: typeof size.name === 'string' ? size.name : null, widthMm, heightMm };
}

/** プリセットの中身を確かめる */
export function validatePrinterPreset(raw: unknown): ValidationResult<PrinterPreset> {
  const collector = new IssueCollector();
  const root = collector.object('(root)', raw);
  if (!root) {
    return { ok: false, value: null, issues: collector.issues };
  }
  const printer = collector.object('printer', root.printer);
  if (!printer) {
    return { ok: false, value: null, issues: collector.issues };
  }

  const name = collector.requiredText('printer.name', printer.name);
  const trimSize = validateTrimSize(collector, printer.trim_size ?? 'B5');
  const bleedMm = collector.number('printer.bleed_mm', printer.bleed_mm, {
    min: 0,
    max: 20,
    fallback: 3,
  });
  const resolution = collector.number('printer.resolution', printer.resolution, {
    min: 72,
    max: 2400,
    integer: true,
    fallback: 600,
  });
  const colorMode = collector.choice(
    'printer.color_mode',
    printer.color_mode,
    COLOR_MODES,
    'monochrome',
  );
  const pageCountMultiple =
    collector.number('printer.page_count_multiple', printer.page_count_multiple, {
      min: 0,
      integer: true,
      fallback: 0,
    }) ?? 0;
  const minPages =
    printer.min_pages === undefined || printer.min_pages === null
      ? null
      : collector.number('printer.min_pages', printer.min_pages, { min: 1, integer: true });
  const maxPages =
    printer.max_pages === undefined || printer.max_pages === null
      ? null
      : collector.number('printer.max_pages', printer.max_pages, { min: 1, integer: true });
  if (minPages !== null && maxPages !== null && minPages > maxPages) {
    collector.add('printer.max_pages', 'min_pages より小さい max_pages は指定できません');
  }

  const fileExtensions: string[] = [];
  if (printer.file_extensions !== undefined && printer.file_extensions !== null) {
    if (!Array.isArray(printer.file_extensions)) {
      collector.add('printer.file_extensions', '拡張子を並べた一覧で指定してください');
    } else {
      printer.file_extensions.forEach((entry, index) => {
        const value = collector.requiredText(`printer.file_extensions[${index}]`, entry);
        if (value !== null) {
          // ".psd" と "psd" のどちらで書かれても同じに扱う
          fileExtensions.push(value.replace(/^\./, '').toLowerCase());
        }
      });
    }
  }

  const note = collector.optionalText('printer.note', printer.note);

  if (collector.issues.length > 0) {
    return { ok: false, value: null, issues: collector.issues };
  }
  return {
    ok: true,
    issues: [],
    value: {
      name: name!,
      trimSize: trimSize!,
      bleedMm: bleedMm!,
      resolution: resolution!,
      colorMode: colorMode!,
      pageCountMultiple,
      minPages,
      maxPages,
      fileExtensions,
      note,
    },
  };
}

/** YAML の文字列からプリセットを読む */
export function loadPrinterPreset(yaml: string): ValidationResult<PrinterPreset> {
  let parsed: unknown;
  try {
    parsed = parseYaml(yaml);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      value: null,
      issues: [{ path: 'printer', message: `YAML として読めません: ${message}` }],
    };
  }
  return validatePrinterPreset(parsed);
}

export type PresetSource = 'bundled' | 'file';

export interface ResolvedPreset {
  preset: PrinterPreset;
  source: PresetSource;
  /** file のときの読み込み元 */
  path: string | null;
}

/**
 * 名前かファイルの場所からプリセットを決める。
 *
 * まず同梱プリセットの名前として探し、無ければファイルとして読む。
 * 同梱の名前を優先するのは、名前を書くだけで使い始められるようにするため
 *
 * @param reference project.printer に書かれた値
 * @param readFile ファイルを読む手段。読めなければ null を返すこと
 */
export function resolvePrinterPreset(
  reference: string,
  readFile: (path: string) => string | null,
): { ok: true; value: ResolvedPreset; issues: [] } | { ok: false; value: null; issues: ValidationIssue[] } {
  const bundled = BUNDLED_PRESETS[reference];
  if (bundled) {
    return { ok: true, value: { preset: bundled, source: 'bundled', path: null }, issues: [] };
  }

  const yaml = readFile(reference);
  if (yaml === null) {
    return {
      ok: false,
      value: null,
      issues: [
        {
          path: 'project.printer',
          message: `プリセットが見つかりません: ${reference}（同梱: ${bundledPresetNames().join(' / ')}、またはファイルの場所）`,
        },
      ],
    };
  }
  const loaded = loadPrinterPreset(yaml);
  if (!loaded.ok) {
    return { ok: false, value: null, issues: loaded.issues };
  }
  return { ok: true, value: { preset: loaded.value, source: 'file', path: reference }, issues: [] };
}

/** プリセットを YAML の文字列にする。ひな形を書き出すときに使う */
export function serializePrinterPreset(preset: PrinterPreset): string {
  const size =
    preset.trimSize.name === null
      ? `\n    width_mm: ${preset.trimSize.widthMm}\n    height_mm: ${preset.trimSize.heightMm}`
      : ` ${preset.trimSize.name}`;
  const lines = [
    'printer:',
    `  name: ${preset.name}`,
    `  trim_size:${size}`,
    `  bleed_mm: ${preset.bleedMm}`,
    `  resolution: ${preset.resolution}`,
    `  color_mode: ${preset.colorMode}`,
  ];
  if (preset.pageCountMultiple > 0) {
    lines.push(`  # ページ数がこの倍数であること（中綴じなら 4）`);
    lines.push(`  page_count_multiple: ${preset.pageCountMultiple}`);
  }
  if (preset.minPages !== null) {
    lines.push(`  min_pages: ${preset.minPages}`);
  }
  if (preset.maxPages !== null) {
    lines.push(`  max_pages: ${preset.maxPages}`);
  }
  if (preset.fileExtensions.length > 0) {
    lines.push(`  file_extensions: [${preset.fileExtensions.join(', ')}]`);
  }
  if (preset.note !== null) {
    lines.push(`  note: "${preset.note}"`);
  }
  return `${lines.join('\n')}\n`;
}
