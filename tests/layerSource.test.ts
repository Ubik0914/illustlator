import { describe, expect, it } from 'vitest';
import {
  fileNameOfPath,
  fromStoredLayerSource,
  isHexColor,
  isQuad,
  parseStoredLayerSource,
  toStoredLayerSource,
  type LayerSource,
} from '@/engine/layerSource';
import { quadFromRect } from '@/engine/transform';
import { validateProjectJson } from '@/project/file';

const isString = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
const quad = quadFromRect(10, 20, 30, 40);

describe('parseStoredLayerSource', () => {
  it('べた塗りの色を読む', () => {
    expect(parseStoredLayerSource({ type: 'fill', color: '#12abEF' }, isString)).toEqual({
      type: 'fill',
      color: '#12abEF',
    });
  });

  it('色の形が違うべた塗りは捨てる', () => {
    expect(parseStoredLayerSource({ type: 'fill', color: 'red' }, isString)).toBeUndefined();
  });

  it('画像素材の画像と四隅を読む', () => {
    expect(
      parseStoredLayerSource({ type: 'image', image: 'cG5n', quad, fileName: 'a.png' }, isString),
    ).toEqual({ type: 'image', image: 'cG5n', quad, fileName: 'a.png' });
  });

  it('四隅が欠けた画像素材は捨てる', () => {
    expect(
      parseStoredLayerSource(
        { type: 'image', image: 'cG5n', quad: { tl: { x: 0, y: 0 } } },
        isString,
      ),
    ).toBeUndefined();
  });

  it('ファイルオブジェクトのパスが無いときは埋め込みとして読む', () => {
    expect(parseStoredLayerSource({ type: 'file', image: 'cG5n', quad }, isString)).toEqual({
      type: 'file',
      image: 'cG5n',
      quad,
      filePath: null,
      fileName: '',
    });
  });

  it('知らない種類は捨てる', () => {
    expect(parseStoredLayerSource({ type: 'vector' }, isString)).toBeUndefined();
    expect(parseStoredLayerSource(null, isString)).toBeUndefined();
  });
});

describe('toStoredLayerSource / fromStoredLayerSource', () => {
  it('ファイルオブジェクトを保存の形へ移して戻すと同じ中身になる', async () => {
    const image = { width: 4, height: 3 } as HTMLCanvasElement;
    const source: LayerSource = {
      type: 'file',
      image,
      quad,
      filePath: '/tmp/a.png',
      fileName: 'a.png',
    };
    const stored = await toStoredLayerSource(source, () => 'encoded');
    expect(stored).toEqual({
      type: 'file',
      image: 'encoded',
      quad,
      filePath: '/tmp/a.png',
      fileName: 'a.png',
    });
    const restored = await fromStoredLayerSource(stored, async () => image);
    expect(restored).toEqual(source);
  });

  it('べた塗りは画像の変換を呼ばない', async () => {
    let called = 0;
    const stored = await toStoredLayerSource({ type: 'fill', color: '#000000' }, () => {
      called += 1;
      return '';
    });
    expect(stored).toEqual({ type: 'fill', color: '#000000' });
    expect(called).toBe(0);
  });
});

describe('補助の判定', () => {
  it('#rrggbb の形だけを色とみなす', () => {
    expect(isHexColor('#ffffff')).toBe(true);
    expect(isHexColor('#fff')).toBe(false);
    expect(isHexColor(1)).toBe(false);
  });

  it('四隅の数値がそろっているかを確かめる', () => {
    expect(isQuad(quad)).toBe(true);
    expect(isQuad({ ...quad, br: { x: Number.NaN, y: 0 } })).toBe(false);
  });

  it('パスからファイル名を取り出す', () => {
    expect(fileNameOfPath('/Users/x/絵/a.png')).toBe('a.png');
    expect(fileNameOfPath('C:\\images\\b.jpg')).toBe('b.jpg');
  });
});

describe('プロジェクトファイルの読み込み', () => {
  function project(layer: Record<string, unknown>) {
    return {
      format: 'abrpaint',
      version: 2,
      activePageIndex: 0,
      pages: [
        {
          id: 'page-1',
          name: 'ページ 1',
          width: 100,
          height: 80,
          activeIndex: 0,
          layers: [{ name: 'べた塗り 1', opacity: 1, visible: true, png: 'aGVsbG8=', ...layer }],
        },
      ],
    };
  }

  it('べた塗りレイヤーの中身を読む', () => {
    const data = validateProjectJson(project({ source: { type: 'fill', color: '#ff0000' } }));
    expect(data.pages[0].layers[0].source).toEqual({ type: 'fill', color: '#ff0000' });
  });

  it('中身を持たない古いファイルはふつうのレイヤーとして読む', () => {
    const data = validateProjectJson(project({}));
    expect(data.pages[0].layers[0].source).toBeUndefined();
    expect(data.pages[0].layers[0].kind).toBe('layer');
  });

  it('壊れた中身は捨てて絵だけのレイヤーとして読む', () => {
    const data = validateProjectJson(project({ source: { type: 'image', image: 1 } }));
    expect(data.pages[0].layers[0].source).toBeUndefined();
  });
});
