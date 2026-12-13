/**
 * manga コマンドの中身。
 *
 * ファイルの読み書きは呼び出し側から渡してもらう。こうしておくと、実際に
 * ディスクを用意しなくてもコマンド全体をテストできる。
 *
 * 終了コードは次のとおりに決める。CI から使うため、成功以外は必ず 0 以外を返す。
 *   0  成功
 *   1  原稿・設定に不備がある（検証で見つかった）
 *   2  使い方の誤り（知らないコマンド、引数不足）
 *   3  実行できなかった（ファイルが読めない、書けない）
 */

import { loadProject } from '../load';
import {
  addPage,
  duplicatePage,
  movePage,
  removePage,
  setAssignee,
  setSpread,
  setStatus,
  summarize,
  type PageOpResult,
} from '../pages';
import { needsRebuild, planExport, safeFileName, type FileStat } from '../export';
import {
  colorModeOf,
  extractMergedImage,
  isKraPath,
  KraError,
  kritaCommand,
  kritaExportArgs,
  KRA_MERGED_IMAGE,
  KRITA_VERSION_ARGS,
  readKra,
} from '../kra';
import { planPdf, type PdfPlan } from '../pdf';
import { buildPdf } from '../pdfWriter';
import { buildEpubEntries, planEpub } from '../epub';
import { readImageSize } from '../imageSize';
import { makeZip } from '../zip';
import {
  checkAgainstPreset,
  concatVertical,
  isQuietRow,
  planSections,
  planSlices,
  WEBTOON_PRESETS,
  webtoonPresetNames,
  sliceImage,
  type RawImage,
} from '../webtoon';
import { PNG } from 'pngjs';
import { inspect, type CheckResult } from '../inspect';
import { assignPageNumbers, totalPageCount } from '../pagination';
import { bundledPresetNames, BUNDLED_PRESETS, resolvePrinterPreset } from '../printer';
import { validatePageFiles, type PageEntry, type TeamMember } from '../schema';
import { createScaffold } from '../scaffold';
import { serializePages } from '../serialize';
import {
  countByPage,
  groupByPage,
  listCharacters,
  parseStory,
  replaceInStory,
  searchStory,
  validateStory,
} from '../story';
import {
  fileOfPage,
  formatLockLines,
  parseChangedFiles,
  parseLfsLocks,
  planLocks,
  type LockReport,
} from '../lock';
import { parseArgs, type CliOptions } from './args';

export const CLI_VERSION = '0.1.0';

/**
 * EPUB に書く更新日時。
 *
 * 今の時刻を入れると、同じ原稿から作り直すたびに別のファイルになる。
 * 変わったかどうかを見分けやすくするため、決め打ちにしてある
 */
const EPUB_MODIFIED = '2026-01-01T00:00:00Z';

export const EXIT = {
  ok: 0,
  invalid: 1,
  usage: 2,
  failed: 3,
} as const;

/** ファイルの読み書き。パスはすべて作品プロジェクトの根からの相対で渡す */
export interface CliIO {
  /** 読めなければ null。「無い」と「読めない」を区別しないのは、扱いが同じため */
  readFile(path: string): string | null;
  writeFile(path: string, content: string): void;
  exists(path: string): boolean;
  /** ディレクトリの中身。ディレクトリが無ければ null */
  listDir(path: string): string[] | null;
  /**
   * ファイルの大きさと更新時刻。読めなければ null。
   * 変えていないページを書き直さずに済ませるために使う
   */
  stat(path: string): FileStat | null;
  /** ファイルをそのまま写す。中身を読み書きせずに済むので、画像でも扱える */
  copyFile(from: string, to: string): void;
  /** 画像など、文字として読めないファイルを読む。読めなければ null */
  readBinary(path: string): Uint8Array | null;
  writeBinary(path: string, data: Uint8Array): void;
  /**
   * 外部のコマンドを動かす。占有（ロック）で git を呼ぶために使う。
   *
   * 用意されていない環境もあるので任意にしてある。無い場合は
   * 占有まわりのコマンドだけが使えない
   */
  run?(command: string, args: string[], cwd: string): CommandResult;
  /** 環境変数。Krita の場所を差し替えるのに使う */
  env?(): Record<string, string | undefined>;
}

/** 動かしたコマンドの結果 */
export interface CommandResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface CliResult {
  code: number;
  stdout: string[];
  stderr: string[];
}

const USAGE = `manga - 作品プロジェクトを扱うコマンド

使い方:
  manga <コマンド> [指定...]

コマンド:
  init [題名]     作品リポジトリのひな形を作る
  validate        project.yaml / pages.yaml と原稿の有無を確かめる
  check           入稿できる形かを、印刷所プリセットに照らして確かめる
  printers        同梱の印刷所プリセットを一覧する
  export images   ページを順に並べ、決めた名前で書き出す
  export pdf      ページをまとめて PDF にする（--purpose / --spreads）
  export epub     固定レイアウトの EPUB にする
  export webtoon  縦につないで、決めた高さで分けて書き出す
  pages <操作>    ページ一覧を編集する（下記）
  kra info <file> Krita の原稿（.kra）の中身を見る（Krita は要りません）
  locks           ページの占有（ロック）の様子を一覧する
  lock <ページid> ページを占有して、自分だけが直せるようにする
  unlock <ページid> 占有を手放す（--force で他人のものも外す）
  story <操作>    セリフ（story.md）を見る・書き換える（下記）

pages の操作:
  list                    ページを順に並べて表示する
  summary                 ページ数と進み具合をまとめて表示する
  numbers                 ノンブル（通し番号）の割り当てを表示する
  add [id]                ページを足す（--at で位置、--spread で見開き）
  remove <id>             ページを一覧から外す（原稿ファイルは残す）
  duplicate <id> [新id]   ページの設定を写して次の位置に足す
  move <id> <位置>        ページを指定の位置へ移す
  spread <id> <on|off>    見開きの入り切りを変える
  status <id> <状態|none> ページの状態を変える
  assign <id> <担当|none> ページの担当を変える

story の操作:
  list [ページid]         セリフをページごとに表示する
  characters              発言者ごとのセリフ数と文字数を表示する
  count                   ページごとの文字数を表示する
  search <語>             セリフを探す
  replace <前> <後>       セリフの中の語を置き換える
  check                   pages.yaml に無いページを指していないか確かめる

指定:
  --project <場所>  作品プロジェクトの場所（既定: 現在のディレクトリ）
  --printer <名前>  入稿チェックに使うプリセット（project.printer より優先）
  --purpose <用途>  PDF の用途。view（閲覧用・既定）か print（印刷用）
  --spreads <扱い>  見開きの扱い。split か keep（省くと用途に合わせる）
  --at <位置>       ページを差し込む位置（1 から数える）
  --spread          足すページを見開きにする
  --json            結果を機械が読める形で出す
  --dry-run         書き込まず、何をするつもりかだけ表示する
  --strict          気になるところがあれば失敗として扱う（locks で使う）
  --against <参照>  locks で、手元の変更ではなく指定の参照との差分を見る
  --force           すでにファイルがあっても上書きする
  -h, --help        この使い方を表示する
  -v, --version     版を表示する

終了コード:
  0 成功 / 1 不備あり / 2 使い方の誤り / 3 実行できなかった`;

function join(base: string, path: string): string {
  if (base === '' || base === '.') {
    return path;
  }
  return `${base.replace(/\/+$/, '')}/${path}`;
}

interface JsonReport {
  ok: boolean;
  command: string;
  issues: { path: string; message: string }[];
  [key: string]: unknown;
}

function report(result: CliResult, json: boolean, payload: JsonReport, lines: string[]): CliResult {
  if (json) {
    result.stdout.push(JSON.stringify(payload, null, 2));
  } else {
    result.stdout.push(...lines);
  }
  return result;
}

function runValidate(io: CliIO, root: string, json: boolean): CliResult {
  const result: CliResult = { code: EXIT.ok, stdout: [], stderr: [] };

  const projectYaml = io.readFile(join(root, 'project.yaml'));
  if (projectYaml === null) {
    result.code = EXIT.failed;
    result.stderr.push(
      `project.yaml が見つかりません（探した場所: ${join(root, 'project.yaml')}）`,
      'manga init でひな形を作れます',
    );
    return result;
  }
  // pages.yaml はまだ無くてもよい。作り始めた直後の状態を認めるため
  const pagesYaml = io.readFile(join(root, 'pages.yaml')) ?? undefined;

  const loaded = loadProject(projectYaml, pagesYaml);
  const issues = [...loaded.issues];

  // 設定が通ったときだけ、原稿ファイルとセリフまで見る
  if (loaded.ok) {
    issues.push(...validatePageFiles(loaded.value.pages, (path) => io.exists(join(root, path))));
    // story.md はまだ無くてもよい
    const markdown = io.readFile(join(root, 'story.md'));
    if (markdown !== null) {
      const story = parseStory(markdown);
      issues.push(...story.issues, ...validateStory(story.lines, loaded.value.pages));
    }
  }

  if (issues.length > 0) {
    result.code = EXIT.invalid;
    return report(
      result,
      json,
      { ok: false, command: 'validate', issues },
      [
        `${issues.length} 件の不備が見つかりました`,
        '',
        ...issues.map((issue) => `  ✗ ${issue.path}: ${issue.message}`),
      ],
    );
  }

  const pageCount = loaded.ok ? loaded.value.pages.length : 0;
  const title = loaded.ok ? loaded.value.config.title : '';
  return report(
    result,
    json,
    { ok: true, command: 'validate', issues: [], title, pages: pageCount },
    [`✓ 問題なし  ${title}（${pageCount} ページ）`],
  );
}

function runInit(
  io: CliIO,
  root: string,
  title: string | undefined,
  json: boolean,
  dryRun: boolean,
  force: boolean,
): CliResult {
  const result: CliResult = { code: EXIT.ok, stdout: [], stderr: [] };

  if (title === undefined || title.trim() === '') {
    result.code = EXIT.usage;
    result.stderr.push('作品の題名を指定してください（例: manga init "夏の話"）');
    return result;
  }

  const files = createScaffold({ title });

  // 空でない場所へ作ると、既存の .gitattributes などを壊しかねない
  if (!force) {
    const existing = files.map((file) => file.path).filter((path) => io.exists(join(root, path)));
    if (existing.length > 0) {
      result.code = EXIT.failed;
      result.stderr.push(
        'すでに次のファイルがあります。上書きするなら --force を付けてください',
        ...existing.map((path) => `  ${path}`),
      );
      return result;
    }
  }

  if (!dryRun) {
    try {
      for (const file of files) {
        io.writeFile(join(root, file.path), file.content);
      }
    } catch (error) {
      result.code = EXIT.failed;
      result.stderr.push(`書き込みに失敗しました: ${error instanceof Error ? error.message : String(error)}`);
      return result;
    }
  }

  const paths = files.map((file) => file.path);
  return report(
    result,
    json,
    { ok: true, command: 'init', issues: [], title, dryRun, files: paths },
    [
      dryRun ? `次のファイルを作ります（--dry-run のため書き込みません）` : `ひな形を作りました: ${title}`,
      ...paths.map((path) => `  ${path}`),
      '',
      '次にすること: 原稿を pages/ へ置き、pages.yaml に追記して manga validate',
    ],
  );
}

// 端末では日本語が 2 文字ぶんの幅で表示される。文字数で揃えると桁がずれるため、
// 見た目の幅で数える
const WIDE_CHARS =
  /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹯＀-｠￠-￦]/;

function pad(text: string, width: number): string {
  let visual = 0;
  for (const char of text) {
    visual += WIDE_CHARS.test(char) ? 2 : 1;
  }
  return text + ' '.repeat(Math.max(0, width - visual));
}

/** 一覧表示用の 1 行。幅を揃えて読みやすくする */
function pageLine(page: PageEntry): string {
  const order = String(page.order).padStart(3, ' ');
  const id = pad(page.id, 10);
  const status = pad(page.status ?? '-', 12);
  const assignee = pad(page.assignee ?? '-', 10);
  return `  ${order}  ${id}  ${status}  ${assignee}  ${page.spread ? '見開き  ' : '        '}${page.file}`;
}

/** on / off の指定を読み取る。true / false も同じ意味で受け付ける */
function readOnOff(raw: string | undefined): boolean | null {
  if (raw === 'on' || raw === 'true' || raw === 'yes') {
    return true;
  }
  if (raw === 'off' || raw === 'false' || raw === 'no') {
    return false;
  }
  return null;
}

/** 「無し」を表す指定。状態や担当を外すときに使う */
function readClearable(raw: string | undefined): string | null | undefined {
  if (raw === undefined) {
    return undefined;
  }
  return raw === 'none' || raw === '-' ? null : raw;
}

function runPages(io: CliIO, positionals: string[], options: CliOptions): CliResult {
  const result: CliResult = { code: EXIT.ok, stdout: [], stderr: [] };
  const root = options.project;
  const json = options.json;
  const [sub, ...rest] = positionals;

  if (sub === undefined) {
    result.code = EXIT.usage;
    result.stderr.push('pages の操作を指定してください', '', USAGE);
    return result;
  }

  const projectYaml = io.readFile(join(root, 'project.yaml'));
  if (projectYaml === null) {
    result.code = EXIT.failed;
    result.stderr.push(
      `project.yaml が見つかりません（探した場所: ${join(root, 'project.yaml')}）`,
      'manga init でひな形を作れます',
    );
    return result;
  }
  const pagesYaml = io.readFile(join(root, 'pages.yaml')) ?? undefined;

  // 一覧を編集する前に、今の中身が正しいことを確かめる。壊れたまま書き戻すと
  // 元の記述を失いかねないため
  const loaded = loadProject(projectYaml, pagesYaml);
  if (!loaded.ok) {
    result.code = EXIT.invalid;
    return report(result, json, { ok: false, command: `pages ${sub}`, issues: loaded.issues }, [
      'pages.yaml / project.yaml に不備があるため編集できません',
      '',
      ...loaded.issues.map((issue) => `  ✗ ${issue.path}: ${issue.message}`),
    ]);
  }
  const { config, pages } = loaded.value;

  // 読むだけの操作
  if (sub === 'list') {
    return report(
      result,
      json,
      { ok: true, command: 'pages list', issues: [], pages },
      pages.length === 0
        ? ['ページがまだありません（manga pages add で足せます）']
        : ['  順  id          状態          担当                 原稿', ...pages.map(pageLine)],
    );
  }
  if (sub === 'summary') {
    const summary = summarize(pages, config.statuses);
    return report(result, json, { ok: true, command: 'pages summary', issues: [], summary }, [
      `${config.title}  全 ${summary.total} ページ（うち見開き ${summary.spreads}）`,
      '',
      ...summary.byStatus.map((entry) => `  ${pad(entry.status, 12)} ${entry.count}`),
      '',
      `  担当未設定: ${summary.unassigned}`,
    ]);
  }

  if (sub === 'numbers') {
    const numbering = assignPageNumbers(pages, config.pagination, config.startPage);
    const total = totalPageCount(pages);
    return report(
      result,
      json,
      {
        ok: true,
        command: 'pages numbers',
        issues: [],
        enabled: config.pagination.enabled,
        total,
        numbering,
      },
      [
        config.pagination.enabled
          ? `ノンブル: 有効（${config.startPage === 'right' ? '右' : '左'}綴じ・冊子として ${total} ページ）`
          : `ノンブル: 無効（pagination.enabled を true にすると付きます）`,
        '',
        ...numbering.map(
          (entry) =>
            `  ${pad(entry.pageId, 12)} ${entry.placements
              .map((place) => `${place.number} (${place.position})`)
              .join('  ')}`,
        ),
      ],
    );
  }

  const id = rest[0];
  const needsId = ['remove', 'duplicate', 'move', 'spread', 'status', 'assign'];
  if (needsId.includes(sub) && id === undefined) {
    result.code = EXIT.usage;
    result.stderr.push(`pages ${sub} には対象のページ id が必要です`, '', USAGE);
    return result;
  }

  let op: PageOpResult;
  switch (sub) {
    case 'add':
      op = addPage(pages, {
        id: rest[0],
        at: options.at ?? undefined,
        spread: options.spread,
      });
      break;
    case 'remove':
      op = removePage(pages, id!);
      break;
    case 'duplicate':
      op = duplicatePage(pages, id!, rest[1]);
      break;
    case 'move': {
      const position = Number(rest[1]);
      if (rest[1] === undefined || !Number.isInteger(position)) {
        result.code = EXIT.usage;
        result.stderr.push('移動先の位置を整数で指定してください（例: manga pages move page-003 1）', '', USAGE);
        return result;
      }
      op = movePage(pages, id!, position);
      break;
    }
    case 'spread': {
      const value = readOnOff(rest[1]);
      if (value === null) {
        result.code = EXIT.usage;
        result.stderr.push('見開きの入り切りは on か off で指定してください', '', USAGE);
        return result;
      }
      op = setSpread(pages, id!, value);
      break;
    }
    case 'status': {
      const value = readClearable(rest[1]);
      if (value === undefined) {
        result.code = EXIT.usage;
        result.stderr.push(
          `状態を指定してください（${config.statuses.join(' / ')}、外すときは none）`,
          '',
          USAGE,
        );
        return result;
      }
      op = setStatus(pages, id!, value, config.statuses);
      break;
    }
    case 'assign': {
      const value = readClearable(rest[1]);
      if (value === undefined) {
        result.code = EXIT.usage;
        result.stderr.push('担当を指定してください（外すときは none）', '', USAGE);
        return result;
      }
      op = setAssignee(pages, id!, value);
      break;
    }
    default:
      result.code = EXIT.usage;
      result.stderr.push(`pages に ${sub} という操作はありません`, '', USAGE);
      return result;
  }

  if (!op.ok) {
    // 使い方は合っているが、指定した内容が今の一覧と噛み合わない場合
    result.code = EXIT.invalid;
    return report(
      result,
      json,
      { ok: false, command: `pages ${sub}`, issues: [{ path: 'pages', message: op.message }] },
      [`✗ ${op.message}`],
    );
  }

  if (!options.dryRun) {
    try {
      io.writeFile(join(root, 'pages.yaml'), serializePages(op.pages, pagesYaml));
    } catch (error) {
      result.code = EXIT.failed;
      result.stderr.push(
        `pages.yaml へ書き込めませんでした: ${error instanceof Error ? error.message : String(error)}`,
      );
      return result;
    }
  }

  return report(
    result,
    json,
    {
      ok: true,
      command: `pages ${sub}`,
      issues: [],
      dryRun: options.dryRun,
      pages: op.pages,
    },
    [
      options.dryRun ? `${op.message}（--dry-run のため書き込みません）` : op.message,
      '',
      ...op.pages.map(pageLine),
    ],
  );
}

const CHECK_MARKS: Record<CheckResult['status'], string> = {
  ok: '✓',
  error: '✗',
  warn: '!',
  skipped: '-',
};

/** 検査結果 1 件の表示 */
function checkLine(entry: CheckResult): string {
  const where = entry.pageId === undefined ? '' : `${entry.pageId}: `;
  const detail =
    entry.status === 'error' && entry.expected !== null && entry.actual !== null
      ? `（${entry.actual} → ${entry.expected}）`
      : '';
  return `  ${CHECK_MARKS[entry.status]} ${pad(entry.label, 20)} ${where}${entry.message}${detail}`;
}

function runPrinters(options: CliOptions): CliResult {
  const presets = bundledPresetNames().map((name) => BUNDLED_PRESETS[name]);
  const result: CliResult = { code: EXIT.ok, stdout: [], stderr: [] };
  return report(
    result,
    options.json,
    { ok: true, command: 'printers', issues: [], presets },
    [
      '同梱プリセット（サンプルです。入稿先の条件に合わせて書き換えてください）',
      '',
      ...presets.flatMap((preset) => [
        `  ${preset.name}`,
        `    ${preset.trimSize.name ?? ''} ${preset.trimSize.widthMm}×${preset.trimSize.heightMm}mm / 塗り足し ${preset.bleedMm}mm / ${preset.resolution}dpi / ${preset.colorMode}`,
      ]),
      '',
      'project.yaml の project.printer に名前か YAML の場所を書くと使えます',
    ],
  );
}

function runCheck(io: CliIO, options: CliOptions): CliResult {
  const result: CliResult = { code: EXIT.ok, stdout: [], stderr: [] };
  const root = options.project;
  const json = options.json;

  const projectYaml = io.readFile(join(root, 'project.yaml'));
  if (projectYaml === null) {
    result.code = EXIT.failed;
    result.stderr.push(
      `project.yaml が見つかりません（探した場所: ${join(root, 'project.yaml')}）`,
      'manga init でひな形を作れます',
    );
    return result;
  }
  const pagesYaml = io.readFile(join(root, 'pages.yaml')) ?? undefined;

  // 設定そのものが読めない状態で入稿チェックをしても意味が無いので、先に断る
  const loaded = loadProject(projectYaml, pagesYaml);
  if (!loaded.ok) {
    result.code = EXIT.invalid;
    return report(result, json, { ok: false, command: 'check', issues: loaded.issues }, [
      '設定に不備があるため入稿チェックまで進めません（manga validate で詳しく出ます）',
      '',
      ...loaded.issues.map((issue) => `  ✗ ${issue.path}: ${issue.message}`),
    ]);
  }
  const { config, pages } = loaded.value;

  const reference = options.printer ?? config.printer;
  if (reference === null) {
    result.code = EXIT.usage;
    result.stderr.push(
      '印刷所プリセットが指定されていません',
      `project.yaml の project.printer か --printer で指定してください（同梱: ${bundledPresetNames().join(' / ')}）`,
    );
    return result;
  }

  const resolved = resolvePrinterPreset(reference, (path) => io.readFile(join(root, path)));
  if (!resolved.ok) {
    result.code = EXIT.invalid;
    return report(result, json, { ok: false, command: 'check', issues: resolved.issues }, [
      ...resolved.issues.map((issue) => `  ✗ ${issue.path}: ${issue.message}`),
    ]);
  }
  const { preset, source, path } = resolved.value;

  const inspection = inspect(
    config,
    pages,
    preset,
    (file) => io.exists(join(root, file)),
    // .kra は中を読める。設定と原稿の実寸が食い違っていれば、ここで気づける
    (file) => {
      const bytes = io.readBinary(join(root, file));
      if (bytes === null) {
        return null;
      }
      try {
        return readKra(bytes);
      } catch {
        return null;
      }
    },
  );
  if (inspection.errors > 0) {
    result.code = EXIT.invalid;
  }

  const heading =
    source === 'bundled'
      ? `${preset.name}（同梱のサンプル）`
      : `${preset.name}（${path}）`;

  return report(
    result,
    json,
    {
      ok: inspection.errors === 0,
      command: 'check',
      // 誤りは検査結果として出すので、issues には要点だけ入れる
      issues: inspection.results
        .filter((entry) => entry.status === 'error')
        .map((entry) => ({
          path: entry.pageId === undefined ? entry.id : `${entry.id}[${entry.pageId}]`,
          message: entry.message,
        })),
      printer: preset.name,
      printerSource: source,
      totalPages: inspection.totalPages,
      errors: inspection.errors,
      warnings: inspection.warnings,
      results: inspection.results,
    },
    [
      `入稿チェック  ${config.title}  基準: ${heading}`,
      '',
      ...inspection.results.map(checkLine),
      '',
      inspection.errors === 0
        ? `✓ 入稿できる形です（注意 ${inspection.warnings} 件）`
        : `✗ ${inspection.errors} 件の問題があります（注意 ${inspection.warnings} 件）`,
    ],
  );
}

function runExport(io: CliIO, positionals: string[], options: CliOptions): CliResult {
  const result: CliResult = { code: EXIT.ok, stdout: [], stderr: [] };
  const root = options.project;
  const json = options.json;
  const [sub] = positionals;

  if (sub !== 'images') {
    result.code = EXIT.usage;
    result.stderr.push(
      sub === undefined
        ? 'export の種類を指定してください（images / pdf / epub / webtoon）'
        : `export に ${sub} という種類はありません（images / pdf / epub / webtoon）`,
      '',
      USAGE,
    );
    return result;
  }

  const projectYaml = io.readFile(join(root, 'project.yaml'));
  if (projectYaml === null) {
    result.code = EXIT.failed;
    result.stderr.push(
      `project.yaml が見つかりません（探した場所: ${join(root, 'project.yaml')}）`,
      'manga init でひな形を作れます',
    );
    return result;
  }
  const pagesYaml = io.readFile(join(root, 'pages.yaml')) ?? undefined;

  // 設定が読めない状態で書き出すと、中途半端な出力が残る
  const loaded = loadProject(projectYaml, pagesYaml);
  if (!loaded.ok) {
    result.code = EXIT.invalid;
    return report(result, json, { ok: false, command: 'export images', issues: loaded.issues }, [
      '設定に不備があるため書き出せません（manga validate で詳しく出ます）',
      '',
      ...loaded.issues.map((issue) => `  ✗ ${issue.path}: ${issue.message}`),
    ]);
  }
  const { config, pages } = loaded.value;

  const plan = planExport(config, pages, (path) => io.exists(join(root, path)));
  if (plan.issues.length > 0) {
    result.code = EXIT.invalid;
    return report(
      result,
      json,
      { ok: false, command: 'export images', issues: plan.issues, dir: plan.dir },
      [
        `${plan.issues.length} 件、書き出せないページがあります`,
        '',
        ...plan.issues.map((issue) => `  ✗ ${issue.path}: ${issue.message}`),
      ],
    );
  }
  if (plan.tasks.length === 0) {
    return report(
      result,
      json,
      { ok: true, command: 'export images', issues: [], dir: plan.dir, written: 0, skipped: 0 },
      ['書き出すページがありません'],
    );
  }

  const lines: string[] = [];
  let written = 0;
  let skipped = 0;
  for (const task of plan.tasks) {
    const source = join(root, task.source);
    const output = join(root, task.output);
    // 変えていないページは作り直さない。ページ数が増えても待ち時間が伸びないように
    if (!needsRebuild(io.stat(source), io.stat(output))) {
      skipped += 1;
      lines.push(`  - ${task.output}  そのまま`);
      continue;
    }
    let note = task.from === 'kra' ? '（中の絵）' : '';
    if (!options.dryRun) {
      try {
        if (task.from === 'kra') {
          // .kra の中には、画面で見ているとおりの絵が入っている。取り出せば
          // Krita を動かさずに済む
          const bytes = io.readBinary(source);
          if (bytes === null) {
            throw new Error(`${task.source} を読めません`);
          }
          const merged = extractMergedImage(bytes);
          if (merged !== null) {
            io.writeBinary(output, merged);
          } else if (renderWithKrita(io, root, task.source, task.output)) {
            // 中の絵が無いときだけ Krita に描いてもらう。あるなら呼ぶ必要はない
            note = '（Krita で描き直し）';
          } else {
            throw new Error(
              `${task.source} に ${KRA_MERGED_IMAGE} がありません` +
                '（Krita で開いて保存し直すか、隣に書き出した画像を置いてください。' +
                'Krita が入っていれば自動で描き直します）',
            );
          }
        } else {
          io.copyFile(source, output);
        }
      } catch (error) {
        result.code = EXIT.failed;
        result.stderr.push(
          `${task.output} を書き出せませんでした: ${error instanceof Error ? error.message : String(error)}`,
        );
        return result;
      }
    }
    written += 1;
    lines.push(`  ✓ ${task.output}  ← ${task.source}${note}`);
  }

  // ノンブルの位置は、実際に文字を描く処理（PDF など）が使えるように別に残す。
  // ここで画像へ焼き込むには文字を描く手立てが要り、それは出力の種類ごとに違う
  const placements = plan.tasks
    .filter((task) => task.pagination.length > 0)
    .map((task) => ({ output: task.output, pageId: task.pageId, pagination: task.pagination }));
  if (placements.length > 0 && !options.dryRun) {
    try {
      io.writeFile(
        join(root, `${plan.dir}/pagination.json`),
        `${JSON.stringify({ pages: placements }, null, 2)}\n`,
      );
    } catch {
      // ノンブルの位置が残せなくても、画像の書き出しそのものは済んでいる
    }
  }

  return report(
    result,
    json,
    {
      ok: true,
      command: 'export images',
      issues: [],
      dir: plan.dir,
      written,
      skipped,
      dryRun: options.dryRun,
      tasks: plan.tasks,
    },
    [
      `${plan.dir} へ書き出しました  作成 ${written} / そのまま ${skipped}${options.dryRun ? '（--dry-run のため書き込みません）' : ''}`,
      '',
      ...lines,
      ...(placements.length > 0
        ? ['', `  ノンブルの位置は ${plan.dir}/pagination.json に出しました`]
        : []),
    ],
  );
}

/** セリフ 1 行の表示。発言者のない行はト書きとして字下げする */
function storyLineText(character: string | null, text: string): string {
  return character === null ? `      ${text}` : `  ${pad(character, 8)} ${text}`;
}

function runStory(io: CliIO, positionals: string[], options: CliOptions): CliResult {
  const result: CliResult = { code: EXIT.ok, stdout: [], stderr: [] };
  const root = options.project;
  const json = options.json;
  const [sub, ...rest] = positionals;

  if (sub === undefined) {
    result.code = EXIT.usage;
    result.stderr.push('story の操作を指定してください', '', USAGE);
    return result;
  }

  const markdown = io.readFile(join(root, 'story.md'));
  if (markdown === null) {
    result.code = EXIT.failed;
    result.stderr.push(
      `story.md が見つかりません（探した場所: ${join(root, 'story.md')}）`,
      'manga init でひな形を作れます',
    );
    return result;
  }
  const story = parseStory(markdown);

  // ページとの照合には pages.yaml が要る。無くても読むだけの操作は続けられる
  const projectYaml = io.readFile(join(root, 'project.yaml'));
  const pagesYaml = io.readFile(join(root, 'pages.yaml')) ?? undefined;
  const loaded = projectYaml === null ? null : loadProject(projectYaml, pagesYaml);
  const pages = loaded && loaded.ok ? loaded.value.pages : undefined;

  switch (sub) {
    case 'list': {
      const target = rest[0];
      const grouped = groupByPage(story.lines, pages).filter(
        (page) => target === undefined || page.pageId === target,
      );
      if (target !== undefined && grouped.length === 0) {
        result.code = EXIT.invalid;
        return report(
          result,
          json,
          { ok: false, command: 'story list', issues: [{ path: 'story.md', message: `ページが見つかりません: ${target}` }] },
          [`✗ ページが見つかりません: ${target}`],
        );
      }
      const lines: string[] = [];
      for (const page of grouped) {
        lines.push(`## ${page.pageId}`);
        if (page.lines.length === 0) {
          lines.push('  （セリフなし）');
        }
        lines.push(...page.lines.map((entry) => storyLineText(entry.character, entry.text)));
        lines.push('');
      }
      return report(
        result,
        json,
        { ok: true, command: 'story list', issues: [], pages: grouped },
        lines.length > 0 ? lines : ['セリフがまだありません'],
      );
    }
    case 'characters': {
      const characters = listCharacters(story.lines);
      return report(
        result,
        json,
        { ok: true, command: 'story characters', issues: [], characters },
        characters.length === 0
          ? ['セリフがまだありません']
          : [
              '  発言者        セリフ数  文字数',
              ...characters.map(
                (entry) =>
                  `  ${pad(entry.character ?? '(ト書き)', 12)}  ${String(entry.count).padStart(6, ' ')}  ${String(entry.characters).padStart(6, ' ')}`,
              ),
            ],
      );
    }
    case 'count': {
      const counts = countByPage(story.lines, pages);
      const characters = counts.reduce((total, entry) => total + entry.characters, 0);
      return report(
        result,
        json,
        { ok: true, command: 'story count', issues: [], counts, characters },
        [
          `全 ${characters} 文字（${story.lines.length} 行）`,
          '',
          '  ページ          行数  文字数  最長',
          ...counts.map(
            (entry) =>
              `  ${pad(entry.pageId, 14)}${String(entry.lines).padStart(4, ' ')}  ${String(entry.characters).padStart(6, ' ')}  ${String(entry.longest).padStart(4, ' ')}`,
          ),
        ],
      );
    }
    case 'search': {
      const query = rest[0];
      if (query === undefined || query === '') {
        result.code = EXIT.usage;
        result.stderr.push('探す語を指定してください（例: manga story search 帰らない）', '', USAGE);
        return result;
      }
      const found = searchStory(story.lines, query);
      return report(
        result,
        json,
        { ok: true, command: 'story search', issues: [], query, found },
        found.length === 0
          ? [`見つかりませんでした: ${query}`]
          : [
              `${found.length} 件見つかりました`,
              '',
              ...found.map(
                (entry) =>
                  `  ${pad(entry.pageId, 12)} ${String(entry.line).padStart(4, ' ')}行  ${entry.character === null ? '' : `${entry.character}: `}${entry.text}`,
              ),
            ],
      );
    }
    case 'replace': {
      const [from, to] = rest;
      if (from === undefined || from === '' || to === undefined) {
        result.code = EXIT.usage;
        result.stderr.push(
          '置き換える前と後を指定してください（例: manga story replace "帰らない" "帰らないよ"）',
          '',
          USAGE,
        );
        return result;
      }
      const replaced = replaceInStory(markdown, from, to);
      if (replaced.replaced > 0 && !options.dryRun) {
        try {
          io.writeFile(join(root, 'story.md'), replaced.text);
        } catch (error) {
          result.code = EXIT.failed;
          result.stderr.push(
            `story.md へ書き込めませんでした: ${error instanceof Error ? error.message : String(error)}`,
          );
          return result;
        }
      }
      return report(
        result,
        json,
        { ok: true, command: 'story replace', issues: [], from, to, replaced: replaced.replaced, dryRun: options.dryRun },
        [
          replaced.replaced === 0
            ? `見つかりませんでした: ${from}`
            : `${replaced.replaced} 件を「${from}」→「${to}」に置き換えました${options.dryRun ? '（--dry-run のため書き込みません）' : ''}`,
        ],
      );
    }
    case 'check': {
      const issues = [...story.issues];
      if (pages !== undefined) {
        issues.push(...validateStory(story.lines, pages));
      }
      if (issues.length > 0) {
        result.code = EXIT.invalid;
        return report(result, json, { ok: false, command: 'story check', issues }, [
          `${issues.length} 件の不備が見つかりました`,
          '',
          ...issues.map((issue) => `  ✗ ${issue.path}: ${issue.message}`),
        ]);
      }
      return report(
        result,
        json,
        { ok: true, command: 'story check', issues: [], lines: story.lines.length },
        [
          pages === undefined
            ? `✓ 書き方に問題なし（${story.lines.length} 行）※ pages.yaml が読めないためページとの照合は省きました`
            : `✓ 問題なし（${story.lines.length} 行）`,
        ],
      );
    }
    default:
      result.code = EXIT.usage;
      result.stderr.push(`story に ${sub} という操作はありません`, '', USAGE);
      return result;
  }
}

/**
 * PDF を出す。
 *
 * PDF の組み立てだけが待ちを伴う処理なので、ここだけ別の入口にしてある。
 * 他のコマンドまで待ちを伴う形にすると、呼び出し側もテストも書きにくくなる
 */
async function runPdfExport(io: CliIO, options: CliOptions): Promise<CliResult> {
  const result: CliResult = { code: EXIT.ok, stdout: [], stderr: [] };
  const root = options.project;
  const json = options.json;

  const projectYaml = io.readFile(join(root, 'project.yaml'));
  if (projectYaml === null) {
    result.code = EXIT.failed;
    result.stderr.push(
      `project.yaml が見つかりません（探した場所: ${join(root, 'project.yaml')}）`,
      'manga init でひな形を作れます',
    );
    return result;
  }
  const pagesYaml = io.readFile(join(root, 'pages.yaml')) ?? undefined;
  const loaded = loadProject(projectYaml, pagesYaml);
  if (!loaded.ok) {
    result.code = EXIT.invalid;
    return report(result, json, { ok: false, command: 'export pdf', issues: loaded.issues }, [
      '設定に不備があるため書き出せません（manga validate で詳しく出ます）',
      '',
      ...loaded.issues.map((issue) => `  ✗ ${issue.path}: ${issue.message}`),
    ]);
  }
  const { config, pages } = loaded.value;

  const exportPlan = planExport(config, pages, (path) => io.exists(join(root, path)));
  if (exportPlan.issues.length > 0) {
    result.code = EXIT.invalid;
    return report(
      result,
      json,
      { ok: false, command: 'export pdf', issues: exportPlan.issues },
      [
        `${exportPlan.issues.length} 件、PDF に入れられないページがあります`,
        '',
        ...exportPlan.issues.map((issue) => `  ✗ ${issue.path}: ${issue.message}`),
      ],
    );
  }

  // 見開きの扱いを省いたら用途に合わせる。印刷所へは単ページで渡すのが普通で、
  // 画面で読むときは見開きのまま見えたほうがよい
  const spreads = options.spreads ?? (options.purpose === 'print' ? 'split' : 'keep');
  const plan = planPdf(config, exportPlan.tasks, { purpose: options.purpose, spreads });
  if (plan.issues.length > 0) {
    result.code = EXIT.invalid;
    return report(result, json, { ok: false, command: 'export pdf', issues: plan.issues }, [
      ...plan.issues.map((issue) => `  ✗ ${issue.path}: ${issue.message}`),
    ]);
  }

  const output = `${exportPlan.dir}/${safeFileName(config.title)}-${options.purpose}.pdf`;
  if (options.dryRun) {
    return report(
      result,
      json,
      { ok: true, command: 'export pdf', issues: [], output, pages: plan.pages, dryRun: true },
      [
        `${output} を作ります（--dry-run のため書き込みません）`,
        ...describePdf(plan, config.pageSize.widthMm, config.pageSize.heightMm),
      ],
    );
  }

  let built;
  try {
    built = await buildPdf(plan, (path) => io.readBinary(join(root, path)));
    io.writeBinary(join(root, output), built.bytes);
  } catch (error) {
    result.code = EXIT.failed;
    result.stderr.push(
      `PDF を作れませんでした: ${error instanceof Error ? error.message : String(error)}`,
    );
    return result;
  }

  return report(
    result,
    json,
    {
      ok: true,
      command: 'export pdf',
      issues: [],
      output,
      purpose: plan.purpose,
      spreads: plan.spreads,
      rightToLeft: plan.rightToLeft,
      pageCount: built.pageCount,
      bytes: built.bytes.length,
    },
    [
      `${output} を作りました（${built.pageCount} ページ）`,
      ...describePdf(plan, config.pageSize.widthMm, config.pageSize.heightMm),
    ],
  );
}

/** 出来上がりの中身を人が読める形で並べる */
function describePdf(plan: PdfPlan, trimWidthMm: number, trimHeightMm: number): string[] {
  const first = plan.pages[0];
  const toMm = (pt: number) => Math.round((pt * 25.4) / 72);
  return [
    '',
    `  用途        ${plan.purpose === 'print' ? '印刷用（塗り足し・トンボ付き）' : '閲覧用'}`,
    `  見開き      ${plan.spreads === 'split' ? '単ページに分ける' : '見開きのまま'}`,
    `  読む向き    ${plan.rightToLeft ? '右から左（右綴じ）' : '左から右（左綴じ）'}`,
    `  仕上がり    ${trimWidthMm}×${trimHeightMm}mm`,
    ...(first
      ? [`  紙面        ${toMm(first.widthPt)}×${toMm(first.heightPt)}mm`]
      : []),
  ];
}


/**
 * 書き出しの元になるページを用意する。
 *
 * PDF・EPUB・Webtoon で同じ手順を踏むので 1 か所にまとめてある
 */
function loadForExport(
  io: CliIO,
  options: CliOptions,
  command: string,
):
  | { ok: true; config: import('../schema').ProjectConfig; plan: ReturnType<typeof planExport> }
  | { ok: false; result: CliResult } {
  const result: CliResult = { code: EXIT.ok, stdout: [], stderr: [] };
  const root = options.project;

  const projectYaml = io.readFile(join(root, 'project.yaml'));
  if (projectYaml === null) {
    result.code = EXIT.failed;
    result.stderr.push(
      `project.yaml が見つかりません（探した場所: ${join(root, 'project.yaml')}）`,
      'manga init でひな形を作れます',
    );
    return { ok: false, result };
  }
  const pagesYaml = io.readFile(join(root, 'pages.yaml')) ?? undefined;
  const loaded = loadProject(projectYaml, pagesYaml);
  if (!loaded.ok) {
    result.code = EXIT.invalid;
    return {
      ok: false,
      result: report(result, options.json, { ok: false, command, issues: loaded.issues }, [
        '設定に不備があるため書き出せません（manga validate で詳しく出ます）',
        '',
        ...loaded.issues.map((issue) => `  ✗ ${issue.path}: ${issue.message}`),
      ]),
    };
  }
  const plan = planExport(loaded.value.config, loaded.value.pages, (path) =>
    io.exists(join(root, path)),
  );
  if (plan.issues.length > 0) {
    result.code = EXIT.invalid;
    return {
      ok: false,
      result: report(result, options.json, { ok: false, command, issues: plan.issues }, [
        `${plan.issues.length} 件、書き出せないページがあります`,
        '',
        ...plan.issues.map((issue) => `  ✗ ${issue.path}: ${issue.message}`),
      ]),
    };
  }
  return { ok: true, config: loaded.value.config, plan };
}

/** EPUB を作る */
async function runEpubExport(io: CliIO, options: CliOptions): Promise<CliResult> {
  const result: CliResult = { code: EXIT.ok, stdout: [], stderr: [] };
  const root = options.project;
  const prepared = loadForExport(io, options, 'export epub');
  if (!prepared.ok) {
    return prepared.result;
  }
  const { config, plan: exportPlan } = prepared;

  const plan = planEpub(config, exportPlan.tasks, (path) => {
    const bytes = io.readBinary(join(root, path));
    return bytes === null ? null : readImageSize(bytes);
  });
  if (plan.issues.length > 0) {
    result.code = EXIT.invalid;
    return report(result, options.json, { ok: false, command: 'export epub', issues: plan.issues }, [
      ...plan.issues.map((issue) => `  ✗ ${issue.path}: ${issue.message}`),
    ]);
  }

  const output = `${exportPlan.dir}/${safeFileName(config.title)}.epub`;
  if (options.dryRun) {
    return report(
      result,
      options.json,
      { ok: true, command: 'export epub', issues: [], output, pages: plan.pages.length, dryRun: true },
      [`${output} を作ります（--dry-run のため書き込みません）`, ...describeEpub(plan)],
    );
  }

  let bytes: Uint8Array;
  try {
    // 更新日時は作品ごとに決まる値にする。作り直すたびに変わると、
    // 中身が同じでも別のファイルになってしまうため
    const entries = buildEpubEntries(plan, (path) => io.readBinary(join(root, path)), EPUB_MODIFIED);
    bytes = makeZip(entries.map((entry) => ({ path: entry.path, data: entry.data, store: entry.store })));
    io.writeBinary(join(root, output), bytes);
  } catch (error) {
    result.code = EXIT.failed;
    result.stderr.push(
      `EPUB を作れませんでした: ${error instanceof Error ? error.message : String(error)}`,
    );
    return result;
  }

  return report(
    result,
    options.json,
    {
      ok: true,
      command: 'export epub',
      issues: [],
      output,
      pages: plan.pages.length,
      rightToLeft: plan.rightToLeft,
      identifier: plan.identifier,
      bytes: bytes.length,
    },
    [`${output} を作りました（${plan.pages.length} ページ）`, ...describeEpub(plan)],
  );
}

/** 中身を人が読める形で並べる */
function describeEpub(plan: ReturnType<typeof planEpub>): string[] {
  return [
    '',
    `  書名        ${plan.title}`,
    `  著者        ${plan.author ?? '（未設定）'}`,
    `  言語        ${plan.language}`,
    `  読む向き    ${plan.rightToLeft ? '右から左（右綴じ）' : '左から右（左綴じ）'}`,
    `  組み方      固定レイアウト`,
    `  識別子      ${plan.identifier}`,
  ];
}


/** 縦につないで、決めた高さで分けて書き出す */
function runWebtoonExport(io: CliIO, options: CliOptions): CliResult {
  const result: CliResult = { code: EXIT.ok, stdout: [], stderr: [] };
  const root = options.project;
  const prepared = loadForExport(io, options, 'export webtoon');
  if (!prepared.ok) {
    return prepared.result;
  }
  const { config, plan: exportPlan } = prepared;

  // 場面を読み込む。つなぐには画素まで要るので、ここは全部展開する
  const images: RawImage[] = [];
  const entries: { pageId: string; source: string; width: number; height: number }[] = [];
  for (const task of exportPlan.tasks) {
    const bytes = io.readBinary(join(root, task.source));
    if (bytes === null) {
      result.code = EXIT.failed;
      result.stderr.push(`画像が読めません: ${task.source}`);
      return result;
    }
    let png;
    try {
      png = PNG.sync.read(Buffer.from(bytes));
    } catch {
      result.code = EXIT.invalid;
      return report(
        result,
        options.json,
        {
          ok: false,
          command: 'export webtoon',
          issues: [
            {
              path: task.source,
              // 切り貼りしても絵が変わらないことを確かめたいので、
              // 目減りしない形式（PNG）だけを扱う
              message: `PNG として読めません: ${task.source}（縦スクロールの書き出しは PNG のみ）`,
            },
          ],
        },
        [`✗ PNG として読めません: ${task.source}（縦スクロールの書き出しは PNG のみ）`],
      );
    }
    images.push({ width: png.width, height: png.height, data: new Uint8Array(png.data) });
    entries.push({ pageId: task.pageId, source: task.source, width: png.width, height: png.height });
  }

  const laid = planSections(entries);
  if (laid.issues.length > 0) {
    result.code = EXIT.invalid;
    return report(result, options.json, { ok: false, command: 'export webtoon', issues: laid.issues }, [
      `${laid.issues.length} 件、つなげないページがあります`,
      '',
      ...laid.issues.map((issue) => `  ✗ ${issue.path}: ${issue.message}`),
    ]);
  }

  const preset = options.printer === null ? null : WEBTOON_PRESETS[options.printer] ?? null;
  if (options.printer !== null && preset === null) {
    result.code = EXIT.invalid;
    return report(
      result,
      options.json,
      {
        ok: false,
        command: 'export webtoon',
        issues: [
          {
            path: '--printer',
            message: `配信先のプリセットが見つかりません: ${options.printer}（同梱: ${webtoonPresetNames().join(' / ')}）`,
          },
        ],
      },
      [`✗ 配信先のプリセットが見つかりません: ${options.printer}`],
    );
  }

  const joined = concatVertical(images, laid.width, laid.height);
  const sliceHeight = options.at ?? preset?.maxSliceHeight ?? 1500;
  const slices = planSlices(
    laid.height,
    laid.sections,
    { sliceHeight, searchPx: Math.round(sliceHeight * 0.1), naming: '', format: 'png' },
    (y) => isQuietRow(joined, y),
  );

  const dir = `${exportPlan.dir}/webtoon`;
  const sizes: number[] = [];
  const lines: string[] = [];
  for (const slice of slices) {
    slice.output = `${dir}/${String(slice.index).padStart(3, '0')}.png`;
    const part = sliceImage(joined, slice.top, slice.height);
    const png = new PNG({ width: part.width, height: part.height });
    png.data = Buffer.from(part.data);
    const bytes = new Uint8Array(PNG.sync.write(png));
    sizes.push(bytes.length);
    if (!options.dryRun) {
      try {
        io.writeBinary(join(root, slice.output), bytes);
      } catch (error) {
        result.code = EXIT.failed;
        result.stderr.push(
          `${slice.output} を書き出せませんでした: ${error instanceof Error ? error.message : String(error)}`,
        );
        return result;
      }
    }
    lines.push(
      `  ${slice.output}  ${slice.top}〜${slice.top + slice.height}px（${slice.height}px）` +
        `${slice.atSectionBreak ? '  場面の変わり目' : ''}`,
    );
  }

  const plan = { sections: laid.sections, slices, width: laid.width, height: laid.height, issues: [] };
  const violations = preset ? checkAgainstPreset(plan, preset, sizes) : [];

  // 切る位置は必ず残す。あとから確かめられないと、絵が途中で切れていても気づけない
  if (!options.dryRun) {
    try {
      io.writeFile(
        join(root, `${dir}/slices.json`),
        `${JSON.stringify({ width: plan.width, height: plan.height, sections: plan.sections, slices }, null, 2)}\n`,
      );
    } catch {
      // 一覧が残せなくても、切り分けそのものは済んでいる
    }
  }

  if (violations.length > 0) {
    result.code = EXIT.invalid;
  }

  return report(
    result,
    options.json,
    {
      ok: violations.length === 0,
      command: 'export webtoon',
      issues: violations,
      dir,
      width: plan.width,
      height: plan.height,
      sections: plan.sections.length,
      slices: slices.length,
      preset: preset?.name ?? null,
      dryRun: options.dryRun,
    },
    [
      `${dir} へ書き出しました  ${plan.width}×${plan.height}px を ${slices.length} 枚に分けました` +
        `${options.dryRun ? '（--dry-run のため書き込みません）' : ''}`,
      `  場面 ${plan.sections.length} / 1 枚あたり ${sliceHeight}px${preset ? ` / 基準 ${preset.name}` : ''}`,
      '',
      ...lines,
      ...(violations.length > 0
        ? ['', `✗ 配信先の決まりに合っていません`, ...violations.map((issue) => `  ✗ ${issue.message}`)]
        : []),
      '',
      `  切った位置は ${dir}/slices.json に出しました`,
    ],
  );
}


/**
 * 占有（ロック）のために git を呼ぶ下ごしらえ。
 *
 * git が使えない・ここが作品リポジトリでない、といった事情は
 * ここでまとめて見て、同じ言い方で伝える
 */
function withGit(
  io: CliIO,
  root: string,
  command: string,
  json: boolean,
): { runGit: (args: string[]) => CommandResult; pages: PageEntry[] } | CliResult {
  const result: CliResult = { code: EXIT.failed, stdout: [], stderr: [] };
  const runner = io.run;
  if (!runner) {
    result.stderr.push('この環境では外部のコマンドを動かせないため、占有を扱えません');
    return result;
  }
  const projectYaml = io.readFile(join(root, 'project.yaml'));
  if (projectYaml === null) {
    result.stderr.push(
      `project.yaml が見つかりません（探した場所: ${join(root, 'project.yaml')}）`,
      'manga init でひな形を作れます',
    );
    return result;
  }
  const pagesYaml = io.readFile(join(root, 'pages.yaml')) ?? undefined;
  const loaded = loadProject(projectYaml, pagesYaml);
  if (!loaded.ok) {
    result.code = EXIT.invalid;
    return report(result, json, { ok: false, command, issues: loaded.issues }, [
      'project.yaml / pages.yaml に不備があるため占有を扱えません',
      ...loaded.issues.map((issue) => `  ✗ ${issue.path}: ${issue.message}`),
    ]);
  }
  return { runGit: (args) => runner('git', args, root), pages: loaded.value.pages };
}

/** 自分の GitHub ユーザー名。git の設定から拾う。分からなければ null */
function currentUser(runGit: (args: string[]) => CommandResult): string | null {
  // lfs.url に埋まっている資格情報より、素直に設定してある名前を先に見る
  for (const key of ['github.user', 'user.name']) {
    const found = runGit(['config', '--get', key]);
    if (found.code === 0 && found.stdout.trim() !== '') {
      return found.stdout.trim();
    }
  }
  return null;
}

/** ロックの一覧と手元の変更を集めて突き合わせる */
function collectLocks(
  runGit: (args: string[]) => CommandResult,
  pages: PageEntry[],
  members: TeamMember[],
  against: string | null,
): { report: LockReport; me: string | null } | string[] {
  const locksOut = runGit(['lfs', 'locks', '--json']);
  if (locksOut.code !== 0) {
    return [
      '占有の一覧を取れませんでした',
      ...locksOut.stderr.split('\n').filter((line) => line.trim() !== '').map((line) => `  ${line}`),
      'Git LFS のファイルロックを使える状態か確かめてください（git lfs install / .gitattributes の lockable）',
    ];
  }
  // CI では手元に未コミットの変更が無い。何を直したかは、取り込み先との
  // 差分でしか分からないので --against で比べる相手を指定してもらう
  const changed = against === null ? changedInWorkTree(runGit) : changedAgainst(runGit, against);
  const me = currentUser(runGit);
  return {
    report: planLocks(pages, parseLfsLocks(locksOut.stdout), changed, me, members),
    me,
  };
}

function changedInWorkTree(runGit: (args: string[]) => CommandResult): string[] {
  const status = runGit(['status', '--porcelain']);
  return status.code === 0 ? parseChangedFiles(status.stdout) : [];
}

function changedAgainst(runGit: (args: string[]) => CommandResult, ref: string): string[] {
  // 三点は「枝分かれしたところから今まで」。取り込み先が進んだぶんを
  // 自分の直しに数えないため
  const diff = runGit(['diff', '--name-only', `${ref}...HEAD`]);
  if (diff.code !== 0) {
    return [];
  }
  return diff.stdout
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

function runLocks(io: CliIO, options: CliOptions): CliResult {
  const prepared = withGit(io, options.project, 'locks', options.json);
  if ('code' in prepared) {
    return prepared;
  }
  const members = projectMembers(io, options.project);
  const collected = collectLocks(prepared.runGit, prepared.pages, members, options.against);
  if (Array.isArray(collected)) {
    return { code: EXIT.failed, stdout: [], stderr: collected };
  }

  const { report: lockReport, me } = collected;
  const warned = lockReport.pages.filter((page) => page.warning !== null);
  const noted = lockReport.pages.filter((page) => page.note !== null);
  const result: CliResult = { code: EXIT.ok, stdout: [], stderr: [] };
  // 手元で直しているだけならまだ直せる段階なので、既定では止めない。
  // CI で落としたいときのために --strict を用意してある。
  // 促すだけの note では止めない。占有したままが「直す前」か「直し終えた後」かは
  // 手元の変更だけでは見分けられず、正しい手順でも出てしまうため
  if (options.strict && warned.length > 0) {
    result.code = EXIT.invalid;
  }

  return report(
    result,
    options.json,
    {
      ok: warned.length === 0,
      command: 'locks',
      issues: warned.map((page) => ({ path: page.pageId, message: page.warning! })),
      notes: noted.map((page) => ({ path: page.pageId, message: page.note! })),
      me,
      pages: lockReport.pages,
      strayLocks: lockReport.strayLocks,
    },
    [
      `占有の様子（自分: ${me ?? '不明'}）`,
      '',
      ...formatLockLines(lockReport),
      ...(warned.length > 0
        ? ['', '気をつけてください', ...warned.map((page) => `  ! ${page.pageId}: ${page.warning}`)]
        : []),
      ...(noted.length > 0
        ? ['', 'お知らせ', ...noted.map((page) => `  - ${page.pageId}: ${page.note}`)]
        : []),
      ...(lockReport.strayLocks.length > 0
        ? [
            '',
            'ページ一覧に無いファイルが占有されています',
            ...lockReport.strayLocks.map((lock) => `  ? ${lock.path}（${lock.owner}）`),
          ]
        : []),
    ],
  );
}

/** project.yaml から作り手の一覧だけを取り出す。読めなければ空 */
function projectMembers(io: CliIO, root: string): TeamMember[] {
  const projectYaml = io.readFile(join(root, 'project.yaml'));
  if (projectYaml === null) {
    return [];
  }
  const loaded = loadProject(projectYaml);
  return loaded.ok ? loaded.value.config.members : [];
}

function runLock(io: CliIO, positionals: string[], options: CliOptions, unlock: boolean): CliResult {
  const command = unlock ? 'unlock' : 'lock';
  if (positionals.length === 0) {
    return {
      code: EXIT.usage,
      stdout: [],
      stderr: [`manga ${command} <ページid> の形でページを指定してください`],
    };
  }
  const prepared = withGit(io, options.project, command, options.json);
  if ('code' in prepared) {
    return prepared;
  }

  const result: CliResult = { code: EXIT.ok, stdout: [], stderr: [] };
  const issues: { path: string; message: string }[] = [];
  const lines: string[] = [];
  const done: string[] = [];

  for (const pageId of positionals) {
    const file = fileOfPage(prepared.pages, pageId);
    if (file === null) {
      issues.push({ path: pageId, message: 'ページ一覧にありません' });
      continue;
    }
    if (options.dryRun) {
      lines.push(`  （試し）git lfs ${command} ${file}`);
      done.push(pageId);
      continue;
    }
    // --force は他人の占有も外す。締め切り間際に持ち主と連絡が取れないときの逃げ道
    const args = ['lfs', command, ...(unlock && options.force ? ['--force'] : []), file];
    const ran = prepared.runGit(args);
    if (ran.code !== 0) {
      issues.push({ path: pageId, message: firstLine(ran.stderr) || `git lfs ${command} に失敗しました` });
      continue;
    }
    done.push(pageId);
    lines.push(`  ${unlock ? '手放しました' : '占有しました'}: ${pageId}（${file}）`);
  }

  if (issues.length > 0) {
    result.code = EXIT.invalid;
  }
  return report(
    result,
    options.json,
    { ok: issues.length === 0, command, issues, pages: done },
    [
      unlock ? '占有を手放します' : 'ページを占有します',
      '',
      ...lines,
      ...(issues.length > 0
        ? ['', 'できなかったもの', ...issues.map((issue) => `  ✗ ${issue.path}: ${issue.message}`)]
        : []),
    ],
  );
}

function firstLine(text: string): string {
  return text.split('\n').find((line) => line.trim() !== '')?.trim() ?? '';
}


/**
 * .kra の中身を見る。
 *
 * Krita は要らない。判型・解像度・レイヤーの並びは maindoc.xml に
 * 書いてあり、画面で見ているとおりの絵も中に入っているため
 */
function runKra(io: CliIO, positionals: string[], options: CliOptions): CliResult {
  const [sub, target] = positionals;
  if (sub !== 'info') {
    return {
      code: EXIT.usage,
      stdout: [],
      stderr: [
        sub === undefined
          ? 'kra の操作を指定してください（info）'
          : `kra に ${sub} という操作はありません（info）`,
      ],
    };
  }
  if (target === undefined) {
    return { code: EXIT.usage, stdout: [], stderr: ['見る .kra を指定してください'] };
  }
  if (!isKraPath(target)) {
    return { code: EXIT.usage, stdout: [], stderr: [`.kra を指定してください: ${target}`] };
  }

  const path = join(options.project, target);
  const bytes = io.readBinary(path);
  if (bytes === null) {
    return { code: EXIT.failed, stdout: [], stderr: [`読めません: ${path}`] };
  }
  let meta;
  try {
    meta = readKra(bytes);
  } catch (error) {
    return {
      code: EXIT.invalid,
      stdout: [],
      stderr: [error instanceof KraError ? error.message : String(error)],
    };
  }

  const result: CliResult = { code: EXIT.ok, stdout: [], stderr: [] };
  return report(
    result,
    options.json,
    { ok: true, command: 'kra info', issues: [], file: target, ...meta, colorMode: colorModeOf(meta.colorSpace) },
    [
      `${target}`,
      '',
      `  画布      ${meta.size.width}×${meta.size.height}px`,
      `  解像度    ${meta.xRes}×${meta.yRes}dpi`,
      `  色        ${meta.colorSpace}${meta.profile ? ` / ${meta.profile}` : ''}（${colorModeOf(meta.colorSpace)}）`,
      `  中の絵    ${meta.hasMergedImage ? `あり（${KRA_MERGED_IMAGE}）` : 'なし'}`,
      '',
      `  レイヤー ${meta.layers.length} 枚`,
      ...meta.layers.map(
        (layer) =>
          `    ${layer.visible ? '●' : '○'} ${layer.name}  ${layer.nodeType} / 不透明度 ${Math.round((layer.opacity / 255) * 100)}% / ${layer.compositeOp}`,
      ),
      ...(meta.hasMergedImage
        ? []
        : ['', '  中の絵が無いので、manga export images では使えません', '  Krita で開いて保存し直すか、隣に書き出した画像を置いてください']),
    ],
  );
}


/**
 * Krita に描き直してもらう。
 *
 * .kra に中の絵が入っていないとき（自動保存や控えなど）だけ使う。
 * 入っているなら呼ばない。Krita の起動は遅く、入っていない環境も多いため。
 *
 * @returns 描き直せたら true
 */
function renderWithKrita(io: CliIO, root: string, source: string, output: string): boolean {
  const runner = io.run;
  if (!runner) {
    return false;
  }
  const command = kritaCommand(io.env?.() ?? {});
  // まず動くかを確かめる。入っていない環境で本番の書き出しを試すと、
  // 何が起きたのか分かりにくい失敗になる
  if (runner(command, KRITA_VERSION_ARGS, root).code !== 0) {
    return false;
  }
  // Krita は root を作業場所として動かすので、渡すのは相対のまま。
  // できたかどうかを確かめる io.exists は根からの相対なので、そちらは繋ぎ直す
  const ran = runner(command, kritaExportArgs(source, output), root);
  return ran.code === 0 && io.exists(join(root, output));
}

export function runCli(argv: string[], io: CliIO): CliResult {
  const { command, positionals, options, errors } = parseArgs(argv);

  if (errors.length > 0) {
    return { code: EXIT.usage, stdout: [], stderr: [...errors, '', USAGE] };
  }
  if (options.version) {
    return { code: EXIT.ok, stdout: [CLI_VERSION], stderr: [] };
  }
  if (options.help || command === null) {
    return { code: options.help ? EXIT.ok : EXIT.usage, stdout: options.help ? [USAGE] : [], stderr: options.help ? [] : [USAGE] };
  }

  switch (command) {
    case 'validate':
      return runValidate(io, options.project, options.json);
    case 'init':
      return runInit(io, options.project, positionals[0], options.json, options.dryRun, options.force);
    case 'pages':
      return runPages(io, positionals, options);
    case 'story':
      return runStory(io, positionals, options);
    case 'check':
      return runCheck(io, options);
    case 'printers':
      return runPrinters(options);
    case 'kra':
      return runKra(io, positionals, options);
    case 'locks':
      return runLocks(io, options);
    case 'lock':
      return runLock(io, positionals, options, false);
    case 'unlock':
      return runLock(io, positionals, options, true);
    case 'export':
      if (positionals[0] === 'webtoon') {
        return runWebtoonExport(io, options);
      }
      return runExport(io, positionals, options);
    // 予定はあるが、まだ中身が無いもの。知らないコマンドとは区別して案内する
    case 'build':
      return {
        code: EXIT.usage,
        stdout: [],
        stderr: [`${command} はまだ実装されていません`],
      };
    default:
      return { code: EXIT.usage, stdout: [], stderr: [`知らないコマンドです: ${command}`, '', USAGE] };
  }
}

/**
 * 待ちを伴うコマンドも含めた入口。
 *
 * いまは PDF だけが待ちを伴う。他はそのまま runCli に渡すので、
 * 呼び出し側もテストも今までどおり同期のまま書ける
 */
export async function runCliAsync(argv: string[], io: CliIO): Promise<CliResult> {
  const parsed = parseArgs(argv);
  if (
    parsed.errors.length === 0 &&
    !parsed.options.help &&
    !parsed.options.version &&
    parsed.command === 'export' &&
    parsed.positionals[0] === 'pdf'
  ) {
    return runPdfExport(io, parsed.options);
  }
  if (
    parsed.errors.length === 0 &&
    !parsed.options.help &&
    !parsed.options.version &&
    parsed.command === 'export' &&
    parsed.positionals[0] === 'epub'
  ) {
    return runEpubExport(io, parsed.options);
  }
  return runCli(argv, io);
}
