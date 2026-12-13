import { describe, expect, it } from 'vitest';
import {
  checkAgainstPreset,
  concatVertical,
  isQuietRow,
  planSections,
  planSlices,
  sliceImage,
  WEBTOON_PRESETS,
  type RawImage,
} from '@/manga/webtoon';

/** 縦じま模様の絵を作る。切り貼りで欠けたら分かるように、位置ごとに違う値を入れる */
function makeImage(width: number, height: number, seed: number): RawImage {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4;
      data[at] = (x + seed) % 256;
      data[at + 1] = (y + seed) % 256;
      data[at + 2] = (x * y + seed) % 256;
      data[at + 3] = 255;
    }
  }
  return { width, height, data };
}

/** 指定した行だけを真っ白にする */
function withQuietRow(image: RawImage, y: number): RawImage {
  const data = new Uint8Array(image.data);
  for (let x = 0; x < image.width; x++) {
    const at = (y * image.width + x) * 4;
    data[at] = 255;
    data[at + 1] = 255;
    data[at + 2] = 255;
    data[at + 3] = 255;
  }
  return { ...image, data };
}

describe('場面の連結', () => {
  it('順に積み上げて、それぞれの先頭の位置を出す', () => {
    const laid = planSections([
      { pageId: 'a', source: 'a.png', width: 800, height: 900 },
      { pageId: 'b', source: 'b.png', width: 800, height: 700 },
      { pageId: 'c', source: 'c.png', width: 800, height: 1100 },
    ]);
    expect(laid.issues).toEqual([]);
    expect(laid.width).toBe(800);
    expect(laid.height).toBe(2700);
    expect(laid.sections.map((section) => section.top)).toEqual([0, 900, 1600]);
  });

  it('幅がそろっていなければ止める（勝手に伸ばすと絵が変わるため）', () => {
    const laid = planSections([
      { pageId: 'a', source: 'a.png', width: 800, height: 100 },
      { pageId: 'b', source: 'b.png', width: 720, height: 100 },
    ]);
    expect(laid.issues).toHaveLength(1);
    expect(laid.issues[0].message).toContain('720px');
  });

  it('場面が無ければ何も出ない', () => {
    expect(planSections([]).height).toBe(0);
  });
});

describe('連結と分割の往復', () => {
  it('つないで切って戻すと、画素が 1 つも欠けない', () => {
    const parts = [makeImage(80, 90, 1), makeImage(80, 70, 2), makeImage(80, 110, 3)];
    const joined = concatVertical(parts, 80, 270);
    const laid = planSections(
      parts.map((part, index) => ({
        pageId: `p${index}`,
        source: `p${index}.png`,
        width: part.width,
        height: part.height,
      })),
    );
    const slices = planSlices(270, laid.sections, {
      sliceHeight: 100,
      searchPx: 0,
      naming: '',
      format: 'png',
    });

    const back = new Uint8Array(80 * 270 * 4);
    let offset = 0;
    for (const slice of slices) {
      const part = sliceImage(joined, slice.top, slice.height);
      back.set(part.data, offset);
      offset += part.data.length;
    }
    expect(offset).toBe(joined.data.length);
    expect(back).toEqual(joined.data);
  });

  it('切れ端の高さを足すと、もとの高さになる', () => {
    const slices = planSlices(2700, [], {
      sliceHeight: 1000,
      searchPx: 0,
      naming: '',
      format: 'png',
    });
    expect(slices.reduce((total, slice) => total + slice.height, 0)).toBe(2700);
    // 端数は最後の 1 枚に寄せる
    expect(slices.map((slice) => slice.height)).toEqual([1000, 1000, 700]);
  });
});

describe('切る位置の調整', () => {
  const sections = planSections([
    { pageId: 'a', source: 'a.png', width: 10, height: 900 },
    { pageId: 'b', source: 'b.png', width: 10, height: 700 },
    { pageId: 'c', source: 'c.png', width: 10, height: 1100 },
  ]).sections;

  it('近くに場面の変わり目があれば、そこで切る', () => {
    const slices = planSlices(
      2700,
      sections,
      { sliceHeight: 1500, searchPx: 150, naming: '', format: 'png' },
      () => false,
    );
    // 1500 のつもりが、変わり目の 1600 へ寄る
    expect(slices[0].height).toBe(1600);
    expect(slices[0].atSectionBreak).toBe(true);
  });

  it('変わり目が無ければ、余白の行を探して切る', () => {
    const image = withQuietRow(makeImage(10, 300, 5), 190);
    const slices = planSlices(
      300,
      [],
      { sliceHeight: 200, searchPx: 20, naming: '', format: 'png' },
      (y) => isQuietRow(image, y),
    );
    expect(slices[0].height).toBe(190);
  });

  it('調べる幅を 0 にすると、指定どおりの高さで切る', () => {
    const slices = planSlices(
      2700,
      sections,
      { sliceHeight: 1500, searchPx: 0, naming: '', format: 'png' },
      () => true,
    );
    expect(slices[0].height).toBe(1500);
  });

  it('横 1 行が同じ色かを見分ける', () => {
    const image = withQuietRow(makeImage(10, 5, 0), 2);
    expect(isQuietRow(image, 2)).toBe(true);
    expect(isQuietRow(image, 1)).toBe(false);
    expect(isQuietRow(image, 99)).toBe(false);
  });
});

describe('配信先の決まり', () => {
  const preset = WEBTOON_PRESETS['sample-800'];

  function plan(width: number, sliceHeights: number[]) {
    return {
      sections: [],
      width,
      height: sliceHeights.reduce((a, b) => a + b, 0),
      issues: [],
      slices: sliceHeights.map((height, index) => ({
        index: index + 1,
        top: 0,
        height,
        output: '',
        atSectionBreak: false,
      })),
    };
  }

  it('決まりに収まっていれば何も言わない', () => {
    expect(checkAgainstPreset(plan(800, [1000, 1000]), preset, [1000, 1000])).toEqual([]);
  });

  it('幅が上限を超えたら報告する', () => {
    const issues = checkAgainstPreset(plan(1200, [1000]), preset, [1000]);
    expect(issues[0].message).toContain('1200px');
  });

  it('高さが上限を超えたら報告する', () => {
    const issues = checkAgainstPreset(plan(800, [3000]), preset, [1000]);
    expect(issues[0].message).toContain('3000px');
  });

  it('ファイルが大きすぎたら報告する', () => {
    const issues = checkAgainstPreset(plan(800, [1000]), preset, [10 * 1024 * 1024]);
    expect(issues[0].message).toContain('KB');
  });
});
