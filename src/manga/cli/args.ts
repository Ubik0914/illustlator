/**
 * コマンドラインの引数を読み取る。
 *
 * ここでは解釈だけを行い、ファイルを触ったり画面へ出したりはしない。
 * 引数の組み合わせをテストで確かめられるようにするため
 */

export interface CliOptions {
  /** 作品プロジェクトの場所。既定は現在のディレクトリ */
  project: string;
  /** 結果を機械が読める形で出す。CI のログ整形で使う */
  json: boolean;
  /** 書き込みをせず、何をするつもりかだけ表示する */
  dryRun: boolean;
  /** すでにファイルがあっても上書きする */
  force: boolean;
  /** ページを差し込む位置（1 から数える）。指定が無ければ null */
  at: number | null;
  /** 入稿チェックに使う印刷所プリセット。project.yaml の指定より優先する */
  printer: string | null;
  /** PDF を何のために出すか。view（閲覧用）か print（印刷用） */
  purpose: 'view' | 'print';
  /** 見開きの扱い。split（単ページに分ける）か keep（見開きのまま）。
      省くと用途に合わせる（印刷用は分け、閲覧用はそのまま） */
  spreads: 'split' | 'keep' | null;
  /** 追加するページを見開きにする */
  spread: boolean;
  /** 気になるところが 1 つでもあれば失敗として扱う。CI で使う */
  strict: boolean;
  /**
   * 何と比べて「直した」とみなすか。git の参照名。
   * 省くと手元の未コミットの変更を見る
   */
  against: string | null;
  help: boolean;
  version: boolean;
}

export interface ParsedArgs {
  command: string | null;
  /** 位置引数（コマンド名を除いた残り） */
  positionals: string[];
  options: CliOptions;
  /** 引数そのものの誤り。空でなければ実行せずに使い方を出す */
  errors: string[];
}

const DEFAULT_OPTIONS: CliOptions = {
  project: '.',
  json: false,
  dryRun: false,
  force: false,
  at: null,
  printer: null,
  purpose: 'view',
  spreads: null,
  spread: false,
  strict: false,
  against: null,
  help: false,
  version: false,
};

// 値を伴う指定。ここに無いものは真偽値として扱う
const VALUE_FLAGS = new Set([
  '--project',
  '--at',
  '--printer',
  '--purpose',
  '--spreads',
  '--against',
]);

export function parseArgs(argv: string[]): ParsedArgs {
  const options: CliOptions = { ...DEFAULT_OPTIONS };
  const positionals: string[] = [];
  const errors: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];

    if (!token.startsWith('-')) {
      positionals.push(token);
      continue;
    }

    // --project=path の形も受け付ける
    const equals = token.indexOf('=');
    const name = equals >= 0 ? token.slice(0, equals) : token;
    const inlineValue = equals >= 0 ? token.slice(equals + 1) : null;

    if (VALUE_FLAGS.has(name)) {
      const value = inlineValue ?? argv[++i];
      if (value === undefined || value.startsWith('-')) {
        errors.push(`${name} には値が必要です`);
        continue;
      }
      if (name === '--project') {
        options.project = value;
      } else if (name === '--against') {
        options.against = value;
      } else if (name === '--printer') {
        options.printer = value;
      } else if (name === '--purpose') {
        if (value !== 'view' && value !== 'print') {
          errors.push('--purpose には view か print を指定してください');
          continue;
        }
        options.purpose = value;
      } else if (name === '--spreads') {
        if (value !== 'split' && value !== 'keep') {
          errors.push('--spreads には split か keep を指定してください');
          continue;
        }
        options.spreads = value;
      } else if (name === '--at') {
        const at = Number(value);
        if (!Number.isInteger(at) || at < 1) {
          errors.push('--at には 1 以上の整数を指定してください');
          continue;
        }
        options.at = at;
      }
      continue;
    }

    if (inlineValue !== null) {
      errors.push(`${name} は値を取りません`);
      continue;
    }

    switch (name) {
      case '--json':
        options.json = true;
        break;
      case '--dry-run':
        options.dryRun = true;
        break;
      case '--strict':
        options.strict = true;
        break;
      case '--force':
        options.force = true;
        break;
      case '--spread':
        options.spread = true;
        break;
      case '--help':
      case '-h':
        options.help = true;
        break;
      case '--version':
      case '-v':
        options.version = true;
        break;
      default:
        errors.push(`知らない指定です: ${name}`);
    }
  }

  const [command = null, ...rest] = positionals;
  return { command, positionals: rest, options, errors };
}
