import { describe, expect, it } from 'vitest';
import { builtinPlugin, BUILTIN_PLUGIN_JSON } from '@/plugins/builtin';
import {
  defaultValues,
  normalizeValues,
  parseManifest,
  PLUGIN_FORMAT,
  PLUGIN_VERSION,
  MAX_SOURCE_BYTES,
  type PluginParameter,
} from '@/plugins/manifest';

function manifest(overrides: Record<string, unknown> = {}) {
  return {
    format: PLUGIN_FORMAT,
    version: PLUGIN_VERSION,
    id: 'sample',
    name: '見本',
    source: 'registerFilter(() => {});',
    ...overrides,
  };
}

function issuePaths(raw: unknown): string[] {
  const result = parseManifest(raw);
  return result.ok ? [] : result.issues.map((issue) => issue.path);
}

describe('parseManifest / 全体の形', () => {
  it('最小の書き方を通す', () => {
    const result = parseManifest(manifest());
    expect(result.ok).toBe(true);
    expect(result.value?.id).toBe('sample');
    expect(result.value?.parameters).toEqual([]);
  });

  it('別の形式のファイルは断る', () => {
    expect(issuePaths(manifest({ format: 'something-else' }))).toContain('format');
  });

  it('対応していない版は断る', () => {
    expect(issuePaths(manifest({ version: 99 }))).toContain('version');
  });

  it('JSON の項目の集まりでなければ断る', () => {
    expect(parseManifest([]).ok).toBe(false);
    expect(parseManifest('文字列').ok).toBe(false);
    expect(parseManifest(null).ok).toBe(false);
  });

  it('誤りは 1 つで止めずにまとめて返す', () => {
    const paths = issuePaths({ format: 'x', version: 0, id: '大文字', name: '' });
    expect(paths).toEqual(expect.arrayContaining(['format', 'version', 'id', 'name', 'source']));
  });
});

describe('parseManifest / id と処理', () => {
  it('英小文字・数字・ハイフンだけを通す', () => {
    expect(parseManifest(manifest({ id: 'my-filter-2' })).ok).toBe(true);
    expect(issuePaths(manifest({ id: 'My_Filter' }))).toContain('id');
    expect(issuePaths(manifest({ id: '' }))).toContain('id');
    expect(issuePaths(manifest({ id: 'a'.repeat(65) }))).toContain('id');
  });

  it('処理が空なら断る', () => {
    expect(issuePaths(manifest({ source: '   ' }))).toContain('source');
  });

  it('大きすぎる処理は断る', () => {
    expect(issuePaths(manifest({ source: 'a'.repeat(MAX_SOURCE_BYTES + 1) }))).toContain('source');
  });
});

describe('parseManifest / 設定項目', () => {
  const withParams = (parameters: unknown) => parseManifest(manifest({ parameters }));

  it('数の項目を読み取る', () => {
    const result = withParams([
      { key: 'size', label: '大きさ', type: 'number', min: 2, max: 64, step: 2, default: 8, unit: 'px' },
    ]);
    expect(result.value?.parameters[0]).toEqual({
      key: 'size',
      label: '大きさ',
      type: 'number',
      min: 2,
      max: 64,
      step: 2,
      default: 8,
      unit: 'px',
    });
  });

  it('初期値が範囲の外なら範囲へ収める', () => {
    const result = withParams([{ key: 'a', type: 'number', min: 0, max: 10, default: 99 }]);
    expect((result.value?.parameters[0] as { default: number }).default).toBe(10);
  });

  it('max が min 以下なら断る', () => {
    expect(issuePaths(manifest({ parameters: [{ key: 'a', type: 'number', min: 5, max: 5 }] }))).toContain(
      'parameters[0].max',
    );
  });

  it('label を書かなければ key を使う', () => {
    const result = withParams([{ key: 'amount', type: 'number', min: 0, max: 1 }]);
    expect(result.value?.parameters[0].label).toBe('amount');
  });

  it('真偽・色・選択を読み取る', () => {
    const result = withParams([
      { key: 'flag', type: 'boolean', default: true },
      { key: 'tint', type: 'color', default: '#ff0000' },
      { key: 'mode', type: 'select', options: ['a', { value: 'b', label: 'ビー' }], default: 'b' },
    ]);
    const parameters = result.value?.parameters as PluginParameter[];
    expect(parameters[0]).toEqual({ key: 'flag', label: 'flag', type: 'boolean', default: true });
    expect(parameters[1]).toEqual({ key: 'tint', label: 'tint', type: 'color', default: '#ff0000' });
    expect(parameters[2]).toEqual({
      key: 'mode',
      label: 'mode',
      type: 'select',
      options: [
        { value: 'a', label: 'a' },
        { value: 'b', label: 'ビー' },
      ],
      default: 'b',
    });
  });

  it('色の書き方が違えば白にする', () => {
    const result = withParams([{ key: 'tint', type: 'color', default: 'あか' }]);
    expect((result.value?.parameters[0] as { default: string }).default).toBe('#ffffff');
  });

  it('選択に候補が無ければ断る', () => {
    expect(issuePaths(manifest({ parameters: [{ key: 'm', type: 'select', options: [] }] }))).toContain(
      'parameters[0].options',
    );
  });

  it('選択の初期値が候補に無ければ先頭にする', () => {
    const result = withParams([{ key: 'm', type: 'select', options: ['a', 'b'], default: 'z' }]);
    expect((result.value?.parameters[0] as { default: string }).default).toBe('a');
  });

  it('知らない型は断る', () => {
    expect(issuePaths(manifest({ parameters: [{ key: 'a', type: 'image' }] }))).toContain(
      'parameters[0].type',
    );
  });

  it('名前が重なっていれば断る', () => {
    const paths = issuePaths(
      manifest({
        parameters: [
          { key: 'a', type: 'number', min: 0, max: 1 },
          { key: 'a', type: 'number', min: 0, max: 1 },
        ],
      }),
    );
    expect(paths).toContain('parameters[1].key');
  });

  it('一覧でなければ断る', () => {
    expect(issuePaths(manifest({ parameters: 'たくさん' }))).toContain('parameters');
  });
});

describe('defaultValues / normalizeValues', () => {
  const parameters = parseManifest(
    manifest({
      parameters: [
        { key: 'size', type: 'number', min: 2, max: 10, default: 4 },
        { key: 'flag', type: 'boolean', default: true },
        { key: 'tint', type: 'color', default: '#123456' },
        { key: 'mode', type: 'select', options: ['a', 'b'], default: 'b' },
      ],
    }),
  ).value!.parameters;

  it('初期値をまとめて作る', () => {
    expect(defaultValues(parameters)).toEqual({
      size: 4,
      flag: true,
      tint: '#123456',
      mode: 'b',
    });
  });

  it('範囲の外の数は範囲へ収める', () => {
    expect(normalizeValues(parameters, { size: 99 }).size).toBe(10);
    expect(normalizeValues(parameters, { size: -5 }).size).toBe(2);
  });

  it('型が合わない値は初期値へ戻す', () => {
    const values = normalizeValues(parameters, {
      size: 'おおきい' as never,
      flag: 'はい' as never,
      tint: 'あか',
      mode: 'z',
    });
    expect(values).toEqual({ size: 4, flag: true, tint: '#123456', mode: 'b' });
  });

  it('決まり書きに無い値は落とす（プラグインへ渡さない）', () => {
    expect(normalizeValues(parameters, { size: 5, secret: 'x' })).not.toHaveProperty('secret');
  });
});

describe('同梱プラグイン', () => {
  it('外から足すときと同じ検査を通る', () => {
    const plugin = builtinPlugin();
    expect(plugin.id).toBe('outline');
    expect(plugin.parameters.map((parameter) => parameter.key)).toEqual(['thickness', 'color']);
  });

  it('そのまま配れる JSON になっている', () => {
    const roundTrip = parseManifest(JSON.parse(JSON.stringify(BUILTIN_PLUGIN_JSON)));
    expect(roundTrip.ok).toBe(true);
  });
});
