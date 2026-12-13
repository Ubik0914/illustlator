import { describe, expect, it } from 'vitest';
import { validateProjectJson, InvalidProjectFileError } from '@/project/file';

function baseLayer() {
  return { name: 'レイヤー 1', opacity: 1, visible: true, png: 'aGVsbG8=' };
}

function baseProject() {
  return {
    format: 'abrpaint',
    version: 2,
    activePageIndex: 0,
    pages: [
      { id: 'page-1', name: 'ページ 1', width: 100, height: 80, activeIndex: 0, layers: [baseLayer()] },
    ],
  };
}

/** 版 1（1 ページだけ）のファイル */
function legacyProject() {
  return {
    format: 'abrpaint',
    version: 1,
    width: 100,
    height: 80,
    activeIndex: 0,
    layers: [baseLayer()],
  };
}

describe('validateProjectJson', () => {
  it('正しい構造を受理する', () => {
    const data = validateProjectJson(baseProject());
    expect(data.pages).toHaveLength(1);
    expect(data.pages[0].width).toBe(100);
    expect(data.pages[0].layers).toHaveLength(1);
  });

  it('範囲を超えるアクティブ番号は最終レイヤーに丸める', () => {
    const project = baseProject();
    project.pages[0].activeIndex = 5;
    expect(validateProjectJson(project).pages[0].activeIndex).toBe(0);
  });

  it('版 1 の 1 ページだけのファイルも読める', () => {
    const data = validateProjectJson(legacyProject());
    expect(data.version).toBe(2);
    expect(data.pages).toHaveLength(1);
    expect(data.pages[0].width).toBe(100);
    // 版 1 には id も名前も無いので、読み込む側で振る
    expect(data.pages[0].id).toBe('page-1');
    expect(data.pages[0].name).toBe('ページ 1');
  });

  it('複数ページを順番どおりに読む', () => {
    const project = baseProject();
    project.pages.push({
      id: 'page-2',
      name: '見開き',
      width: 200,
      height: 150,
      activeIndex: 0,
      layers: [baseLayer()],
    });
    project.activePageIndex = 1;
    const data = validateProjectJson(project);
    expect(data.pages.map((page) => page.name)).toEqual(['ページ 1', '見開き']);
    expect(data.activePageIndex).toBe(1);
    expect(data.pages[1].width).toBe(200);
  });

  it('範囲を超えるアクティブページ番号は最後のページに丸める', () => {
    expect(validateProjectJson({ ...baseProject(), activePageIndex: 9 }).activePageIndex).toBe(0);
  });

  it('ページが空のファイルは拒否する', () => {
    expect(() => validateProjectJson({ ...baseProject(), pages: [] })).toThrow(
      InvalidProjectFileError,
    );
  });

  // レイヤー 1 件だけを差し替えたプロジェクトを組み立てる
  function withLayer(layer: Record<string, unknown>) {
    const project = baseProject();
    project.pages[0].layers = [{ ...baseLayer(), ...layer }];
    return project;
  }

  it('不透明度ロックを読み書きできる', () => {
    expect(validateProjectJson(withLayer({ alphaLock: true })).pages[0].layers[0].alphaLock).toBe(true);
  });

  it('不透明度ロックの指定がなければ無効として扱う', () => {
    expect(validateProjectJson(baseProject()).pages[0].layers[0].alphaLock).toBe(false);
  });

  const textContent = {
    text: 'こんにちは',
    x: 10,
    y: 20,
    fontFamily: 'sans-serif',
    fontSize: 48,
    color: '#112233',
    vertical: false,
  };

  it('テキストレイヤーは文字と体裁ごと読み書きできる', () => {
    const data = validateProjectJson(withLayer({ kind: 'text', text: textContent }));
    expect(data.pages[0].layers[0].kind).toBe('text');
    expect(data.pages[0].layers[0].text).toEqual(textContent);
  });

  it('文字が欠けたテキストレイヤーは普通の絵のレイヤーとして扱う', () => {
    const broken = validateProjectJson(
      withLayer({ kind: 'text', text: { ...textContent, fontSize: 'おおきい' } }),
    );
    expect(broken.pages[0].layers[0].kind).toBe('layer');
    expect(broken.pages[0].layers[0].text).toBeUndefined();

    const missing = validateProjectJson(withLayer({ kind: 'text' }));
    expect(missing.pages[0].layers[0].kind).toBe('layer');
  });

  it('知らない種別のレイヤーは拒否する', () => {
    expect(() => validateProjectJson(withLayer({ kind: 'sticker' }))).toThrow(
      InvalidProjectFileError,
    );
  });

  it('不透明度ロックが真偽値でなければ拒否する', () => {
    expect(() => validateProjectJson(withLayer({ alphaLock: 'yes' }))).toThrow(
      InvalidProjectFileError,
    );
  });

  it('形式名が一致しない場合は拒否する', () => {
    expect(() => validateProjectJson({ ...baseProject(), format: 'psd' })).toThrow(
      InvalidProjectFileError,
    );
  });

  it('未対応のバージョンは拒否する', () => {
    expect(() => validateProjectJson({ ...baseProject(), version: 3 })).toThrow(
      InvalidProjectFileError,
    );
  });

  it('レイヤーが空の場合は拒否する', () => {
    const project = baseProject();
    project.pages[0].layers = [];
    expect(() => validateProjectJson(project)).toThrow(InvalidProjectFileError);
  });

  it('レイヤーのフィールド欠損は拒否する', () => {
    const project = baseProject();
    project.pages[0].layers = [{ name: 'x', opacity: 1, visible: true } as never];
    expect(() => validateProjectJson(project)).toThrow(InvalidProjectFileError);
  });

  it('オブジェクトでない入力は拒否する', () => {
    expect(() => validateProjectJson(null)).toThrow(InvalidProjectFileError);
    expect(() => validateProjectJson('text')).toThrow(InvalidProjectFileError);
  });

  it('キャンバスサイズが範囲を外れる場合は拒否する', () => {
    const tooSmall = baseProject();
    tooSmall.pages[0].width = 0;
    expect(() => validateProjectJson(tooSmall)).toThrow(InvalidProjectFileError);
    const tooBig = baseProject();
    tooBig.pages[0].height = 9000;
    expect(() => validateProjectJson(tooBig)).toThrow(InvalidProjectFileError);
  });

  it('フォルダーの kind・expanded・parentIndex を受理する', () => {
    const project = baseProject();
    project.pages[0].layers = [
      { name: 'フォルダー', opacity: 1, visible: true, kind: 'folder', expanded: false, png: 'aGVsbG8=' },
      { name: '中身', opacity: 1, visible: true, kind: 'layer', parentIndex: 0, png: 'aGVsbG8=' },
    ] as never;
    const data = validateProjectJson(project);
    expect(data.pages[0].layers[0].kind).toBe('folder');
    expect(data.pages[0].layers[0].expanded).toBe(false);
    expect(data.pages[0].layers[1].parentIndex).toBe(0);
  });

  it('不正な kind・parentIndex は拒否する', () => {
    const project = baseProject();
    project.pages[0].layers = [
      { name: 'x', opacity: 1, visible: true, kind: 'bogus', png: 'aGVsbG8=' },
    ] as never;
    expect(() => validateProjectJson(project)).toThrow(InvalidProjectFileError);

    const project2 = baseProject();
    project2.pages[0].layers = [
      { name: 'x', opacity: 1, visible: true, parentIndex: 'a', png: 'aGVsbG8=' },
    ] as never;
    expect(() => validateProjectJson(project2)).toThrow(InvalidProjectFileError);
  });
});

describe('validateProjectJson（ベクターレイヤー）', () => {
  it('ベクターレイヤーの線を読む', () => {
    const project = baseProject();
    const vector = {
      strokes: [{ id: 's1', color: '#ff0000', opacity: 1, points: [{ x: 1, y: 2, w: 3 }] }],
    };
    project.pages[0].layers = [{ ...baseLayer(), kind: 'vector', vector } as ReturnType<typeof baseLayer>];
    const layer = validateProjectJson(project).pages[0].layers[0];
    expect(layer.kind).toBe('vector');
    expect(layer.vector).toEqual(vector);
  });

  it('線が読めないベクターレイヤーは普通のレイヤーとして読む', () => {
    const project = baseProject();
    project.pages[0].layers = [{ ...baseLayer(), kind: 'vector', vector: 'x' } as ReturnType<typeof baseLayer>];
    const layer = validateProjectJson(project).pages[0].layers[0];
    expect(layer.kind).toBe('layer');
    expect(layer.vector).toBeUndefined();
  });

  it('ベクターレイヤーが無い以前のファイルは線を持たない', () => {
    const layer = validateProjectJson(baseProject()).pages[0].layers[0];
    expect(layer.kind).toBe('layer');
    expect(layer.vector).toBeUndefined();
  });
});
