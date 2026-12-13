/**
 * 作品プロジェクト（project.yaml / pages.yaml）の形の定義と検証。
 *
 * ここには読み書きの処理を入れず、値の検証だけを置く。ファイルの読み込みや
 * 存在確認と切り離しておくことで、テストしやすくなるため。
 *
 * 検証は最初の誤りで止めず、見つかったものをすべて集めて返す。入稿チェックでは
 * 「どこが何件おかしいのか」をまとめて知りたいことがほとんどのため
 */

export type Binding = 'right' | 'left';
export type ColorMode = 'monochrome' | 'grayscale' | 'color';
export type PaginationPosition =
  | 'bottom-center'
  | 'bottom-outer'
  | 'bottom-inner'
  | 'top-center'
  | 'top-outer'
  | 'top-inner';

/** 判型。名前で選ぶか、実寸をミリメートルで直接指定する */
export interface PageSize {
  name: string | null;
  widthMm: number;
  heightMm: number;
}

/** ノンブル（通し番号）の設定。実際に番号を振る処理は書き出し側が受け持つ */
export interface PaginationConfig {
  enabled: boolean;
  startNumber: number;
  position: PaginationPosition;
  /** 文字の大きさ（ポイント） */
  fontSize: number;
  /** 書体。指定が無ければ書き出し側の既定に任せる */
  fontFamily: string | null;
}

/**
 * 作り手 1 人。
 *
 * pages.yaml の担当は人が読む名前で書くので、占有（ロック）の持ち主である
 * GitHub のユーザー名とは一致しないことがある。その橋渡しに使う
 */
export interface TeamMember {
  /** pages.yaml の assignee に書く名前 */
  name: string;
  /** GitHub のユーザー名。分からなければ null */
  github: string | null;
}

export interface ProjectConfig {
  title: string;
  episode: number | null;
  /** 著者。電子書籍の情報として使う */
  author: string | null;
  /** 言語（BCP 47）。電子書籍の情報として使う */
  language: string;
  /** 綴じ位置。日本語の漫画は右綴じ */
  binding: Binding;
  /** 1 ページ目が左右どちら側から始まるか */
  startPage: Binding;
  pageSize: PageSize;
  /** 解像度（dpi） */
  resolution: number;
  colorMode: ColorMode;
  /** 塗り足し（ミリメートル） */
  bleedMm: number;
  /** ページ状態として使える名前の一覧。進捗管理で使う */
  statuses: string[];
  /** 入稿チェックに使う印刷所プリセット。同梱の名前か、YAML ファイルの場所 */
  printer: string | null;
  /** 作り手の一覧。担当名と GitHub のユーザー名を結びつける */
  members: TeamMember[];
  pagination: PaginationConfig;
  exportSettings: ExportSettings;
}

/** 書き出しの設定。出力の種類（PDF / EPUB など）に共通する部分 */
export interface ExportSettings {
  /** 書き出し先のディレクトリ */
  dir: string;
  /** 出力ファイル名の作り方。{n} {id} {order} {title} が使える */
  naming: string;
  /** 出力の形式 */
  format: string;
  /** 出力解像度（dpi）。省くと project.resolution に従う */
  resolution: number | null;
  /** 出力の色。省くと project.color_mode に従う */
  colorMode: ColorMode | null;
}

export interface PageEntry {
  /** ページの識別子。並び替えても変わらないため、ファイル名と切り離せる */
  id: string;
  /** 原稿ファイルの位置。プロジェクトの根からの相対パス */
  file: string;
  /** 表示順。小さいほど前 */
  order: number;
  /** 見開きページか */
  spread: boolean;
  status: string | null;
  assignee: string | null;
}

/** 見つかった誤り 1 件。path は "pages[2].order" のような位置を表す */
export interface ValidationIssue {
  path: string;
  message: string;
}

export type ValidationResult<T> =
  | { ok: true; value: T; issues: [] }
  | { ok: false; value: null; issues: ValidationIssue[] };

export const PAGE_SIZE_PRESETS: Record<string, { widthMm: number; heightMm: number }> = {
  A3: { widthMm: 297, heightMm: 420 },
  A4: { widthMm: 210, heightMm: 297 },
  A5: { widthMm: 148, heightMm: 210 },
  B4: { widthMm: 257, heightMm: 364 },
  B5: { widthMm: 182, heightMm: 257 },
  B6: { widthMm: 128, heightMm: 182 },
};

export const DEFAULT_STATUSES = [
  'draft',
  'name',
  'line-art',
  'background',
  'finish',
  'review',
  'done',
];

const BINDINGS: Binding[] = ['right', 'left'];
const COLOR_MODES: ColorMode[] = ['monochrome', 'grayscale', 'color'];
const PAGINATION_POSITIONS: PaginationPosition[] = [
  'bottom-center',
  'bottom-outer',
  'bottom-inner',
  'top-center',
  'top-outer',
  'top-inner',
];

// id とファイル名に使える文字。並び替えや書き出しでパスとして扱うため、
// 空白や記号を許すと取り違えや、意図しない場所への書き出しにつながる
const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;

/**
 * 誤りを集めながら値を確かめていく道具。
 *
 * 最初の誤りで止めず、見つかったものをすべて集めるために使う。
 * 印刷所プリセットの検証（printer.ts）でも同じ規則で調べたいので外に出している
 */
export class IssueCollector {
  readonly issues: ValidationIssue[] = [];

  add(path: string, message: string): void {
    this.issues.push({ path, message });
  }

  /** 値が連想配列（YAML のマッピング）かを確かめる */
  object(path: string, raw: unknown): Record<string, unknown> | null {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      this.add(path, '値の形が正しくありません（項目の集まりである必要があります）');
      return null;
    }
    return raw as Record<string, unknown>;
  }

  requiredText(path: string, raw: unknown): string | null {
    if (typeof raw !== 'string' || raw.trim() === '') {
      this.add(path, '文字列で指定してください（空にはできません）');
      return null;
    }
    return raw;
  }

  optionalText(path: string, raw: unknown): string | null {
    if (raw === undefined || raw === null) {
      return null;
    }
    if (typeof raw !== 'string' || raw.trim() === '') {
      this.add(path, '文字列で指定してください（空にはできません）');
      return null;
    }
    return raw;
  }

  /** 数値。min / max は含む。integer を立てると整数のみ受け付ける */
  number(
    path: string,
    raw: unknown,
    options: { min?: number; max?: number; integer?: boolean; fallback?: number },
  ): number | null {
    if (raw === undefined || raw === null) {
      if (options.fallback !== undefined) {
        return options.fallback;
      }
      this.add(path, '数値で指定してください');
      return null;
    }
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
      this.add(path, '数値で指定してください');
      return null;
    }
    if (options.integer && !Number.isInteger(raw)) {
      this.add(path, '整数で指定してください');
      return null;
    }
    if (options.min !== undefined && raw < options.min) {
      this.add(path, `${options.min} 以上で指定してください`);
      return null;
    }
    if (options.max !== undefined && raw > options.max) {
      this.add(path, `${options.max} 以下で指定してください`);
      return null;
    }
    return raw;
  }

  boolean(path: string, raw: unknown, fallback: boolean): boolean {
    if (raw === undefined || raw === null) {
      return fallback;
    }
    if (typeof raw !== 'boolean') {
      this.add(path, 'true か false で指定してください');
      return fallback;
    }
    return raw;
  }

  choice<T extends string>(path: string, raw: unknown, allowed: T[], fallback?: T): T | null {
    if ((raw === undefined || raw === null) && fallback !== undefined) {
      return fallback;
    }
    if (typeof raw !== 'string' || !allowed.includes(raw as T)) {
      this.add(path, `次のいずれかで指定してください: ${allowed.join(' / ')}`);
      return null;
    }
    return raw as T;
  }
}

function validatePageSize(collector: IssueCollector, raw: unknown): PageSize | null {
  // 判型名だけの指定を許す（page_size: B5）
  if (typeof raw === 'string') {
    const preset = PAGE_SIZE_PRESETS[raw.toUpperCase()];
    if (!preset) {
      collector.add(
        'project.page_size',
        `未知の判型です。${Object.keys(PAGE_SIZE_PRESETS).join(' / ')} か、実寸で指定してください`,
      );
      return null;
    }
    return { name: raw.toUpperCase(), widthMm: preset.widthMm, heightMm: preset.heightMm };
  }
  const size = collector.object('project.page_size', raw);
  if (!size) {
    return null;
  }
  const widthMm = collector.number('project.page_size.width_mm', size.width_mm, { min: 1 });
  const heightMm = collector.number('project.page_size.height_mm', size.height_mm, { min: 1 });
  if (widthMm === null || heightMm === null) {
    return null;
  }
  const name = typeof size.name === 'string' ? size.name : null;
  return { name, widthMm, heightMm };
}

function validatePagination(collector: IssueCollector, raw: unknown): PaginationConfig {
  const source = raw === undefined || raw === null ? {} : (collector.object('pagination', raw) ?? {});
  return {
    enabled: collector.boolean('pagination.enabled', source.enabled, false),
    startNumber:
      collector.number('pagination.start_number', source.start_number, {
        min: 1,
        integer: true,
        fallback: 1,
      }) ?? 1,
    position:
      collector.choice(
        'pagination.position',
        source.position,
        PAGINATION_POSITIONS,
        'bottom-center',
      ) ?? 'bottom-center',
    fontSize:
      collector.number('pagination.font_size', source.font_size, { min: 1, fallback: 10 }) ?? 10,
    fontFamily: collector.optionalText('pagination.font_family', source.font_family),
  };
}

const EXPORT_FORMATS = ['png', 'jpg', 'tif', 'psd', 'webp'];

function validateExportSettings(collector: IssueCollector, raw: unknown): ExportSettings {
  const source = raw === undefined || raw === null ? {} : (collector.object('export', raw) ?? {});
  const dir = collector.optionalText('export.dir', source.dir) ?? 'out';
  if (dir.startsWith('/') || dir.split(/[/\\]/).includes('..')) {
    // 作品プロジェクトの外へ書き出すと、関係ないファイルを上書きしかねない
    collector.add('export.dir', 'プロジェクトの中を指す相対パスで指定してください');
  }
  const format =
    collector.choice('export.format', source.format, EXPORT_FORMATS, 'png') ?? 'png';
  const naming = collector.optionalText('export.naming', source.naming) ?? '{n:3}_{id}';
  if (!/\{(n|id|order)[:}]/.test(naming)) {
    // ページごとに違う名前にならないと、あとのページが前のページを上書きする
    collector.add('export.naming', '{n} {id} {order} のどれかを入れてください（同じ名前になります）');
  }
  return {
    dir,
    naming,
    format,
    // 省くと project.resolution に従う
    resolution:
      source.resolution === undefined || source.resolution === null
        ? null
        : collector.number('export.resolution', source.resolution, {
            min: 72,
            max: 2400,
            integer: true,
          }),
    colorMode:
      source.color_mode === undefined || source.color_mode === null
        ? null
        : collector.choice('export.color_mode', source.color_mode, COLOR_MODES),
  };
}

/**
 * project.yaml の中身を検証する
 *
 * @param raw YAML を読み取った直後の値
 */
/**
 * 作り手の一覧を読み取る。
 *
 * 「名前だけ」の書き方（- 花子）も許す。GitHub のユーザー名と同じ人が
 * ほとんどのため、そこまで書かせない
 */
function validateMembers(collector: IssueCollector, raw: unknown): TeamMember[] {
  if (raw === undefined || raw === null) {
    return [];
  }
  if (!Array.isArray(raw)) {
    collector.add('project.members', '作り手を並べた一覧で指定してください');
    return [];
  }
  const members: TeamMember[] = [];
  raw.forEach((entry, index) => {
    const path = `project.members[${index}]`;
    if (typeof entry === 'string') {
      const name = collector.requiredText(path, entry);
      if (name !== null) {
        members.push({ name, github: null });
      }
      return;
    }
    const record = collector.object(path, entry);
    if (!record) {
      return;
    }
    const name = collector.requiredText(`${path}.name`, record.name);
    const github = collector.optionalText(`${path}.github`, record.github);
    if (name !== null) {
      members.push({ name, github });
    }
  });
  const names = members.map((member) => member.name);
  const duplicated = names.filter((name, index) => names.indexOf(name) !== index);
  if (duplicated.length > 0) {
    collector.add('project.members', `名前が重複しています: ${[...new Set(duplicated)].join(', ')}`);
  }
  return members;
}

export function validateProjectConfig(raw: unknown): ValidationResult<ProjectConfig> {
  const collector = new IssueCollector();
  const root = collector.object('(root)', raw);
  if (!root) {
    return { ok: false, value: null, issues: collector.issues };
  }
  const project = collector.object('project', root.project);
  if (!project) {
    return { ok: false, value: null, issues: collector.issues };
  }

  const title = collector.requiredText('project.title', project.title);
  const author = collector.optionalText('project.author', project.author);
  const language = collector.optionalText('project.language', project.language) ?? 'ja';
  const episode =
    project.episode === undefined || project.episode === null
      ? null
      : collector.number('project.episode', project.episode, { min: 0, integer: true });
  const binding = collector.choice('project.binding', project.binding, BINDINGS, 'right');
  const startPage = collector.choice('project.start_page', project.start_page, BINDINGS, 'right');
  const pageSize = validatePageSize(collector, project.page_size ?? 'B5');
  const resolution = collector.number('project.resolution', project.resolution, {
    min: 72,
    max: 2400,
    integer: true,
    fallback: 600,
  });
  const colorMode = collector.choice(
    'project.color_mode',
    project.color_mode,
    COLOR_MODES,
    'grayscale',
  );
  const bleedMm = collector.number('project.bleed_mm', project.bleed_mm, {
    min: 0,
    max: 20,
    fallback: 3,
  });

  let statuses = DEFAULT_STATUSES;
  if (project.statuses !== undefined && project.statuses !== null) {
    if (!Array.isArray(project.statuses) || project.statuses.length === 0) {
      collector.add('project.statuses', '1 つ以上の状態名を並べて指定してください');
    } else {
      const names: string[] = [];
      project.statuses.forEach((entry, index) => {
        const name = collector.requiredText(`project.statuses[${index}]`, entry);
        if (name !== null) {
          names.push(name);
        }
      });
      const duplicated = names.filter((name, index) => names.indexOf(name) !== index);
      if (duplicated.length > 0) {
        collector.add('project.statuses', `状態名が重複しています: ${[...new Set(duplicated)].join(', ')}`);
      }
      statuses = names;
    }
  }

  const printer = collector.optionalText('project.printer', project.printer);
  const members = validateMembers(collector, project.members);
  const pagination = validatePagination(collector, root.pagination);
  const exportSettings = validateExportSettings(collector, root.export);

  if (collector.issues.length > 0) {
    return { ok: false, value: null, issues: collector.issues };
  }
  return {
    ok: true,
    issues: [],
    value: {
      title: title!,
      episode,
      author,
      language,
      binding: binding!,
      startPage: startPage!,
      pageSize: pageSize!,
      resolution: resolution!,
      colorMode: colorMode!,
      bleedMm: bleedMm!,
      statuses,
      printer,
      members,
      pagination,
      exportSettings,
    },
  };
}

/**
 * pages.yaml の中身を検証する。
 *
 * 返すページは order の昇順に並べ替える。以降の処理が毎回並べ替えなくて済むように
 *
 * @param raw YAML を読み取った直後の値
 * @param statuses 使ってよい状態名。省略すると状態名の検査をしない
 */
export function validatePages(raw: unknown, statuses?: string[]): ValidationResult<PageEntry[]> {
  const collector = new IssueCollector();
  const root = collector.object('(root)', raw);
  if (!root) {
    return { ok: false, value: null, issues: collector.issues };
  }
  const list = root.pages;
  if (list === undefined || list === null) {
    // ページがまだ 1 枚もない状態も、作品を作り始めた直後として認める
    return { ok: true, value: [], issues: [] };
  }
  if (!Array.isArray(list)) {
    collector.add('pages', 'ページを並べた一覧で指定してください');
    return { ok: false, value: null, issues: collector.issues };
  }

  const pages: PageEntry[] = [];
  const seenIds = new Set<string>();
  const seenOrders = new Map<number, string>();

  list.forEach((entry, index) => {
    const at = `pages[${index}]`;
    const page = collector.object(at, entry);
    if (!page) {
      return;
    }
    const id = collector.requiredText(`${at}.id`, page.id);
    if (id !== null && !ID_PATTERN.test(id)) {
      collector.add(`${at}.id`, '英数字で始まり、英数字・ハイフン・下線・ピリオドだけが使えます');
    } else if (id !== null) {
      if (seenIds.has(id)) {
        collector.add(`${at}.id`, `id が重複しています: ${id}`);
      }
      seenIds.add(id);
    }

    const file = collector.requiredText(`${at}.file`, page.file);
    if (file !== null) {
      if (file.startsWith('/') || /^[a-zA-Z]:/.test(file)) {
        collector.add(`${at}.file`, 'プロジェクトの根からの相対パスで指定してください');
      } else if (file.split(/[/\\]/).includes('..')) {
        // プロジェクトの外を指すパスは、書き出しや検証で外部のファイルを触る恐れがある
        collector.add(`${at}.file`, 'プロジェクトの外を指すパス（..）は使えません');
      }
    }

    const order = collector.number(`${at}.order`, page.order, { min: 0 });
    if (order !== null) {
      const owner = seenOrders.get(order);
      if (owner !== undefined) {
        collector.add(`${at}.order`, `order が ${owner} と重複しています（順序が決まりません）`);
      } else {
        seenOrders.set(order, id ?? at);
      }
    }

    const spread = collector.boolean(`${at}.spread`, page.spread, false);
    const status = collector.optionalText(`${at}.status`, page.status);
    if (status !== null && statuses && !statuses.includes(status)) {
      collector.add(`${at}.status`, `project.statuses にない状態です: ${status}`);
    }
    const assignee = collector.optionalText(`${at}.assignee`, page.assignee);

    if (id !== null && file !== null && order !== null) {
      pages.push({ id, file, order, spread, status, assignee });
    }
  });

  if (collector.issues.length > 0) {
    return { ok: false, value: null, issues: collector.issues };
  }
  pages.sort((a, b) => a.order - b.order);
  return { ok: true, value: pages, issues: [] };
}

/**
 * ページが指している原稿ファイルが実際にあるかを確かめる。
 * ファイルの有無を調べる手段は呼び出し側から渡してもらう（テストしやすくするため）
 */
export function validatePageFiles(
  pages: PageEntry[],
  exists: (relativePath: string) => boolean,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  pages.forEach((page, index) => {
    if (!exists(page.file)) {
      issues.push({ path: `pages[${index}].file`, message: `原稿ファイルが見つかりません: ${page.file}` });
    }
  });
  return issues;
}
