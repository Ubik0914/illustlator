import { describe, expect, it } from 'vitest';
import { zipSync } from 'fflate';
import {
  colorModeOf,
  extractMergedImage,
  isKraPath,
  KraError,
  kritaCommand,
  kritaExportArgs,
  parseMainDoc,
  readKra,
  KRA_MERGED_IMAGE,
} from '@/manga/kra';

const encoder = new TextEncoder();

function mainDoc(options: {
  width?: number;
  height?: number;
  res?: number;
  colorspace?: string;
  layers?: string;
} = {}): string {
  const {
    width = 4441,
    height = 6213,
    res = 600,
    colorspace = 'GRAYA',
    layers = '<layer name="ペン入れ" nodetype="paintlayer" visible="1" opacity="255" compositeop="normal"/>',
  } = options;
  return `<?xml version="1.0" encoding="UTF-8"?>
<DOC xmlns="http://www.calligra.org/DTD/krita" kritaVersion="5.2.2">
 <IMAGE name="1ページ目" width="${width}" height="${height}" x-res="${res}" y-res="${res}" colorspacename="${colorspace}" profile="sRGB-elle-V2-srgbtrc.icc" mime="application/x-kra">
  <layers>
   ${layers}
  </layers>
 </IMAGE>
</DOC>`;
}

function makeKra(options: { doc?: string; merged?: boolean; mimetype?: string | null } = {}): Uint8Array {
  const { doc = mainDoc(), merged = true, mimetype = 'application/x-krita' } = options;
  const files: Record<string, Uint8Array> = { 'maindoc.xml': encoder.encode(doc) };
  if (mimetype !== null) {
    files.mimetype = encoder.encode(mimetype);
  }
  if (merged) {
    files[KRA_MERGED_IMAGE] = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
  }
  return zipSync(files);
}

describe('parseMainDoc', () => {
  it('画布の大きさ・解像度・色を読み取る', () => {
    const meta = parseMainDoc(mainDoc());
    expect(meta.size).toEqual({ width: 4441, height: 6213 });
    expect(meta.xRes).toBe(600);
    expect(meta.yRes).toBe(600);
    expect(meta.colorSpace).toBe('GRAYA');
    expect(meta.profile).toBe('sRGB-elle-V2-srgbtrc.icc');
    expect(meta.name).toBe('1ページ目');
  });

  it('レイヤーを並んだ順に読み取る', () => {
    const meta = parseMainDoc(
      mainDoc({
        layers: [
          '<layer name="ペン入れ" nodetype="paintlayer" visible="1" opacity="255" compositeop="normal"/>',
          '<layer name="下書き" nodetype="paintlayer" visible="0" opacity="128" compositeop="multiply"/>',
        ].join('\n'),
      }),
    );
    expect(meta.layers).toEqual([
      { name: 'ペン入れ', nodeType: 'paintlayer', visible: true, opacity: 255, compositeOp: 'normal' },
      { name: '下書き', nodeType: 'paintlayer', visible: false, opacity: 128, compositeOp: 'multiply' },
    ]);
  });

  it('入れ子のレイヤーも平らに並べて返す', () => {
    const meta = parseMainDoc(
      mainDoc({
        layers: `<layer name="組" nodetype="grouplayer" visible="1" opacity="255"><layers><layer name="中身" nodetype="paintlayer" visible="1" opacity="255"/></layers></layer>`,
      }),
    );
    expect(meta.layers.map((layer) => layer.name)).toEqual(['組', '中身']);
  });

  it('書いていない属性は既定にする', () => {
    const meta = parseMainDoc(mainDoc({ layers: '<layer name="x" nodetype="paintlayer"/>' }));
    expect(meta.layers[0].visible).toBe(true);
    expect(meta.layers[0].opacity).toBe(255);
    expect(meta.layers[0].compositeOp).toBe('normal');
  });

  it('IMAGE が無ければ断る', () => {
    expect(() => parseMainDoc('<DOC></DOC>')).toThrow(KraError);
  });

  it('大きさが読めなければ断る', () => {
    expect(() => parseMainDoc(mainDoc({ width: 0 }))).toThrow(KraError);
  });
});

describe('readKra', () => {
  it('中の絵があるかを返す', () => {
    expect(readKra(makeKra()).hasMergedImage).toBe(true);
    expect(readKra(makeKra({ merged: false })).hasMergedImage).toBe(false);
  });

  it('mimetype が無くても読む（自動保存などで欠けることがある）', () => {
    expect(readKra(makeKra({ mimetype: null })).size.width).toBe(4441);
  });

  it('mimetype が違えば断る', () => {
    expect(() => readKra(makeKra({ mimetype: 'application/zip' }))).toThrow(KraError);
  });

  it('ZIP でなければ断る', () => {
    expect(() => readKra(new Uint8Array([1, 2, 3, 4]))).toThrow(KraError);
  });

  it('maindoc.xml が無ければ断る', () => {
    const bytes = zipSync({ mimetype: encoder.encode('application/x-krita') });
    expect(() => readKra(bytes)).toThrow(KraError);
  });
});

describe('extractMergedImage', () => {
  it('中の絵を取り出す', () => {
    expect(extractMergedImage(makeKra())).toEqual(new Uint8Array([137, 80, 78, 71, 1, 2, 3]));
  });

  it('入っていなければ null', () => {
    expect(extractMergedImage(makeKra({ merged: false }))).toBe(null);
  });
});

describe('isKraPath', () => {
  it('拡張子で見分ける（大文字も通す）', () => {
    expect(isKraPath('pages/page-001/source.kra')).toBe(true);
    expect(isKraPath('SOURCE.KRA')).toBe(true);
    expect(isKraPath('pages/page-001/export.png')).toBe(false);
    expect(isKraPath('kra')).toBe(false);
  });
});

describe('colorModeOf', () => {
  it('Krita の色の持ち方をこちらの言い方に直す', () => {
    expect(colorModeOf('GRAYA')).toBe('grayscale');
    expect(colorModeOf('GRAYAU8')).toBe('grayscale');
    expect(colorModeOf('RGBA')).toBe('color');
    expect(colorModeOf('CMYKA')).toBe('color');
  });
});

describe('Krita の呼び方', () => {
  it('--export の引数を組み立てる', () => {
    expect(kritaExportArgs('pages/a/source.kra', 'out/001.png')).toEqual([
      '--export',
      '--export-filename',
      'out/001.png',
      'pages/a/source.kra',
    ]);
  });

  it('既定は krita、環境変数があればそちらを使う', () => {
    expect(kritaCommand({})).toBe('krita');
    expect(kritaCommand({ KRITA_PATH: '' })).toBe('krita');
    expect(kritaCommand({ KRITA_PATH: '/opt/krita/bin/krita' })).toBe('/opt/krita/bin/krita');
  });
});
