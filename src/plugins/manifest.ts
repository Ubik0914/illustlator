/**
 * フィルタープラグインの決まり書き（マニフェスト）。
 *
 * プラグインは JSON ファイル 1 つで配る。中身の説明と、動かす処理を
 * 同じファイルに入れておくと、置き場所を用意せずに受け渡しできるため。
 *
 * ここでは形を確かめるだけで、動かす処理には触れない。判断の規則を
 * テストで確かめられるようにするため。
 *
 * CLIP STUDIO のプラグインとの互換は目指していない（SDK と公開されていない
 * 仕様に依存するため）。独自の決まりとして用意する
 */

export const PLUGIN_FORMAT = 'abrpaint-plugin';
export const PLUGIN_VERSION = 1;

/** 処理の大きさの上限。取り違えて巨大なファイルを読ませない用心 */
export const MAX_SOURCE_BYTES = 512 * 1024;

export type ParameterType = 'number' | 'boolean' | 'color' | 'select';

export interface NumberParameter {
  key: string;
  label: string;
  type: 'number';
  min: number;
  max: number;
  step: number;
  default: number;
  /** 単位。画面に添えるだけ */
  unit: string | null;
}

export interface BooleanParameter {
  key: string;
  label: string;
  type: 'boolean';
  default: boolean;
}

export interface ColorParameter {
  key: string;
  label: string;
  type: 'color';
  default: string;
}

export interface SelectParameter {
  key: string;
  label: string;
  type: 'select';
  options: { value: string; label: string }[];
  default: string;
}

export type PluginParameter =
  | NumberParameter
  | BooleanParameter
  | ColorParameter
  | SelectParameter;

export interface PluginManifest {
  id: string;
  name: string;
  description: string | null;
  author: string | null;
  /** プラグイン自身の版。作った側が付ける */
  pluginVersion: string | null;
  parameters: PluginParameter[];
  /** 動かす処理。worker の中で読み込まれる */
  source: string;
}

export type ParameterValues = Record<string, number | boolean | string>;

export interface ManifestIssue {
  path: string;
  message: string;
}

export type ManifestResult =
  | { ok: true; value: PluginManifest; issues: [] }
  | { ok: false; value: null; issues: ManifestIssue[] };

/** id に使える文字。ファイル名や保存の鍵に使うので、素直な字だけに絞る */
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

/**
 * マニフェストの形を確かめる。
 *
 * 最初の誤りで止めず、見つかったものをすべて集めて返す。書いた側が
 * 1 回で直せるようにするため
 */
export function parseManifest(raw: unknown): ManifestResult {
  const issues: ManifestIssue[] = [];
  const add = (path: string, message: string) => issues.push({ path, message });

  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, value: null, issues: [{ path: '(root)', message: 'JSON の項目の集まりで書いてください' }] };
  }
  const root = raw as Record<string, unknown>;

  if (root.format !== PLUGIN_FORMAT) {
    add('format', `このアプリのプラグインと認識できません（format: "${PLUGIN_FORMAT}" が要ります）`);
  }
  if (root.version !== PLUGIN_VERSION) {
    add('version', `対応していない版です（version: ${PLUGIN_VERSION} が要ります）`);
  }

  const id = typeof root.id === 'string' ? root.id : '';
  if (!ID_PATTERN.test(id)) {
    add('id', '英小文字・数字・ハイフンで、64 文字までの名前を付けてください');
  }
  const name = text(root.name);
  if (name === null) {
    add('name', '画面に出す名前を書いてください');
  }

  const source = typeof root.source === 'string' ? root.source : null;
  if (source === null || source.trim() === '') {
    add('source', '動かす処理を source に書いてください');
  } else if (byteLength(source) > MAX_SOURCE_BYTES) {
    add('source', `処理が大きすぎます（上限 ${Math.round(MAX_SOURCE_BYTES / 1024)}KB）`);
  }

  const parameters = parseParameters(root.parameters, add);

  if (issues.length > 0) {
    return { ok: false, value: null, issues };
  }
  return {
    ok: true,
    issues: [],
    value: {
      id,
      name: name!,
      description: text(root.description),
      author: text(root.author),
      pluginVersion: text(root.pluginVersion),
      parameters,
      source: source!,
    },
  };
}

function parseParameters(
  raw: unknown,
  add: (path: string, message: string) => void,
): PluginParameter[] {
  if (raw === undefined || raw === null) {
    return [];
  }
  if (!Array.isArray(raw)) {
    add('parameters', '設定項目を並べた一覧で書いてください');
    return [];
  }
  const parameters: PluginParameter[] = [];
  const seen = new Set<string>();
  raw.forEach((entry, index) => {
    const path = `parameters[${index}]`;
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      add(path, '項目の集まりで書いてください');
      return;
    }
    const item = entry as Record<string, unknown>;
    const key = typeof item.key === 'string' ? item.key : '';
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,31}$/.test(key)) {
      add(`${path}.key`, '英字で始まる 32 文字までの名前を付けてください');
      return;
    }
    if (seen.has(key)) {
      add(`${path}.key`, `名前が重複しています: ${key}`);
      return;
    }
    seen.add(key);
    const label = text(item.label) ?? key;

    switch (item.type) {
      case 'number': {
        const min = num(item.min, 0);
        const max = num(item.max, 100);
        if (max <= min) {
          add(`${path}.max`, 'max は min より大きくしてください');
          return;
        }
        const step = Math.max(Number.MIN_VALUE, num(item.step, 1));
        parameters.push({
          key,
          label,
          type: 'number',
          min,
          max,
          step,
          default: Math.min(max, Math.max(min, num(item.default, min))),
          unit: text(item.unit),
        });
        return;
      }
      case 'boolean':
        parameters.push({ key, label, type: 'boolean', default: item.default === true });
        return;
      case 'color':
        parameters.push({
          key,
          label,
          type: 'color',
          default: typeof item.default === 'string' && /^#[0-9a-fA-F]{6}$/.test(item.default)
            ? item.default
            : '#ffffff',
        });
        return;
      case 'select': {
        const options = parseOptions(item.options);
        if (options.length === 0) {
          add(`${path}.options`, '選べる値を 1 つ以上書いてください');
          return;
        }
        const fallback = options[0].value;
        const chosen =
          typeof item.default === 'string' && options.some((option) => option.value === item.default)
            ? item.default
            : fallback;
        parameters.push({ key, label, type: 'select', options, default: chosen });
        return;
      }
      default:
        add(`${path}.type`, 'type は number / boolean / color / select のいずれかにしてください');
    }
  });
  return parameters;
}

function parseOptions(raw: unknown): { value: string; label: string }[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const options: { value: string; label: string }[] = [];
  for (const entry of raw) {
    if (typeof entry === 'string') {
      options.push({ value: entry, label: entry });
      continue;
    }
    if (typeof entry === 'object' && entry !== null) {
      const item = entry as Record<string, unknown>;
      if (typeof item.value === 'string') {
        options.push({ value: item.value, label: text(item.label) ?? item.value });
      }
    }
  }
  return options;
}

function text(raw: unknown): string | null {
  return typeof raw === 'string' && raw.trim() !== '' ? raw : null;
}

function num(raw: unknown, fallback: number): number {
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback;
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

/** 設定項目の初期値をまとめて作る */
export function defaultValues(parameters: PluginParameter[]): ParameterValues {
  const values: ParameterValues = {};
  for (const parameter of parameters) {
    values[parameter.key] = parameter.default;
  }
  return values;
}

/**
 * 画面から渡ってきた値を、決まり書きの範囲へ収める。
 *
 * プラグイン側で毎回確かめなくて済むよう、渡す前にここで整える
 */
export function normalizeValues(
  parameters: PluginParameter[],
  values: ParameterValues,
): ParameterValues {
  const out: ParameterValues = {};
  for (const parameter of parameters) {
    const raw = values[parameter.key];
    switch (parameter.type) {
      case 'number':
        out[parameter.key] =
          typeof raw === 'number' && Number.isFinite(raw)
            ? Math.min(parameter.max, Math.max(parameter.min, raw))
            : parameter.default;
        break;
      case 'boolean':
        out[parameter.key] = typeof raw === 'boolean' ? raw : parameter.default;
        break;
      case 'color':
        out[parameter.key] =
          typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw) ? raw : parameter.default;
        break;
      case 'select':
        out[parameter.key] =
          typeof raw === 'string' && parameter.options.some((option) => option.value === raw)
            ? raw
            : parameter.default;
        break;
    }
  }
  return out;
}
