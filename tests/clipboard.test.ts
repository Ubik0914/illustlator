import { describe, expect, it } from 'vitest';
import { findImageFile, findText, placement, regionOf, wholePixels } from '@/engine/clipboard';
import type { SelectionState } from '@/engine/selection';

function item(kind: string, type: string, file: File | null): DataTransferItem {
  return { kind, type, getAsFile: () => file } as unknown as DataTransferItem;
}

function transfer(options: {
  items?: DataTransferItem[];
  files?: File[];
  text?: string;
}): DataTransfer {
  return {
    items: options.items ?? [],
    files: options.files ?? [],
    getData: () => options.text ?? '',
  } as unknown as DataTransfer;
}

function selectionAt(x: number, y: number, width: number, height: number): SelectionState {
  return {
    canvas: {} as HTMLCanvasElement,
    bounds: { x, y, width, height },
  } as unknown as SelectionState;
}

describe('findImageFile', () => {
  it('画像のファイルを見つける', () => {
    const png = new File([], 'a.png', { type: 'image/png' });
    expect(findImageFile(transfer({ items: [item('file', 'image/png', png)] }))).toBe(png);
  });

  it('画像と文字が両方あるときは画像を選ぶ', () => {
    const png = new File([], 'a.png', { type: 'image/png' });
    const data = transfer({
      items: [item('string', 'text/plain', null), item('file', 'image/png', png)],
      text: 'こんにちは',
    });
    expect(findImageFile(data)).toBe(png);
  });

  it('items から取れなくても files から拾う', () => {
    const jpg = new File([], 'a.jpg', { type: 'image/jpeg' });
    expect(findImageFile(transfer({ files: [jpg] }))).toBe(jpg);
  });

  it('画像でないファイルは拾わない', () => {
    const txt = new File([], 'a.txt', { type: 'text/plain' });
    expect(findImageFile(transfer({ items: [item('file', 'text/plain', txt)], files: [txt] }))).toBe(
      null,
    );
  });

  it('中身が無ければ null', () => {
    expect(findImageFile(null)).toBe(null);
  });
});

describe('findText', () => {
  it('文字を取り出す', () => {
    expect(findText(transfer({ text: 'あいう' }))).toBe('あいう');
  });

  it('空白だけなら null', () => {
    expect(findText(transfer({ text: '  \n ' }))).toBe(null);
  });

  it('前後の空白は残す（書いたとおりに貼りたいため）', () => {
    expect(findText(transfer({ text: '  あ  ' }))).toBe('  あ  ');
  });
});

describe('regionOf', () => {
  it('選択範囲が無ければ絵の全体', () => {
    expect(regionOf(null, 800, 600)).toEqual({ x: 0, y: 0, width: 800, height: 600 });
  });

  it('選択範囲は整数の枠に広げて切り出す', () => {
    expect(regionOf(selectionAt(10.4, 20.6, 30.2, 40.1), 800, 600)).toEqual({
      x: 10,
      y: 20,
      width: 31,
      height: 41,
    });
  });

  it('絵の外へはみ出した分は切り詰める', () => {
    expect(regionOf(selectionAt(-50, -50, 200, 200), 100, 100)).toEqual({
      x: 0,
      y: 0,
      width: 100,
      height: 100,
    });
  });

  it('絵の外だけの選択範囲は大きさが 0 になる', () => {
    const rect = regionOf(selectionAt(500, 500, 100, 100), 100, 100);
    expect(rect.width).toBe(0);
    expect(rect.height).toBe(0);
  });
});

describe('placement', () => {
  it('絵より小さい画像はそのままの大きさで中央に置く', () => {
    expect(placement(100, 50, 800, 600)).toEqual({ x: 350, y: 275, width: 100, height: 50 });
  });

  it('絵より大きい画像は収まるまで縮める', () => {
    const rect = placement(1600, 600, 800, 600);
    expect(rect.width).toBe(800);
    expect(rect.height).toBe(300);
    expect(rect.x).toBe(0);
    expect(rect.y).toBe(150);
  });

  it('縮めても縦横の比は変わらない', () => {
    const rect = placement(2000, 1000, 300, 300);
    expect(rect.width / rect.height).toBeCloseTo(2);
  });
});

describe('wholePixels', () => {
  it('端数のある四角を外側の整数へ広げる', () => {
    expect(wholePixels({ x: 10.4, y: 20.6, width: 30.2, height: 40.1 }, 800, 600)).toEqual({
      x: 10,
      y: 20,
      width: 31,
      height: 41,
    });
  });

  it('整数のままなら変わらない', () => {
    expect(wholePixels({ x: 5, y: 6, width: 7, height: 8 }, 800, 600)).toEqual({
      x: 5,
      y: 6,
      width: 7,
      height: 8,
    });
  });

  it('絵からはみ出した分は切り詰める', () => {
    expect(wholePixels({ x: -10, y: -10, width: 200, height: 200 }, 100, 100)).toEqual({
      x: 0,
      y: 0,
      width: 100,
      height: 100,
    });
  });

  it('つぶれた四角でも 1 画素は残す（変形の画布を作れなくなるため）', () => {
    const rect = wholePixels({ x: 50, y: 50, width: 0, height: 0 }, 100, 100);
    expect(rect.width).toBe(1);
    expect(rect.height).toBe(1);
  });
});
