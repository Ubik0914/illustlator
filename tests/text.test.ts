import { describe, expect, it } from 'vitest';
import {
  drawText,
  measureText,
  renderTextLayer,
  textBounds,
  textLayerName,
  type TextContent,
  type TextStyle,
} from '@/engine/text';

interface DrawnChar {
  text: string;
  x: number;
  y: number;
}

/** 描いた形は見ずに、どこへ何を書いたかだけを記録する差し替え */
function fakeContext(charWidth = 10): {
  ctx: CanvasRenderingContext2D;
  drawn: DrawnChar[];
  font: () => string;
} {
  const drawn: DrawnChar[] = [];
  const state = { font: '', fillStyle: '', textBaseline: '' };
  const ctx = {
    set font(value: string) {
      state.font = value;
    },
    get font() {
      return state.font;
    },
    set fillStyle(value: string) {
      state.fillStyle = value;
    },
    get fillStyle() {
      return state.fillStyle;
    },
    set textBaseline(value: string) {
      state.textBaseline = value;
    },
    get textBaseline() {
      return state.textBaseline;
    },
    fillText: (text: string, x: number, y: number) => drawn.push({ text, x, y }),
    measureText: (text: string) => ({ width: Array.from(text).length * charWidth }),
  } as unknown as CanvasRenderingContext2D;
  return { ctx, drawn, font: () => state.font };
}

const horizontal: TextStyle = {
  color: '#112233',
  fontSize: 20,
  fontFamily: 'serif',
  vertical: false,
};
const vertical: TextStyle = { ...horizontal, vertical: true };

describe('drawText', () => {
  it('選んだ色と字の大きさを使う', () => {
    const { ctx, font } = fakeContext();
    drawText(ctx, 'あ', 0, 0, horizontal);
    expect(ctx.fillStyle).toBe('#112233');
    expect(font()).toBe('20px serif');
  });

  it('横書きは行ごとに下へ送る', () => {
    const { ctx, drawn } = fakeContext();
    drawText(ctx, '一行目\n二行目', 5, 7, horizontal);
    expect(drawn).toEqual([
      { text: '一行目', x: 5, y: 7 },
      { text: '二行目', x: 5, y: 33 },
    ]);
  });

  it('縦書きは 1 字ずつ下へ、行は右から左へ並べる', () => {
    const { ctx, drawn } = fakeContext();
    drawText(ctx, 'あい\nうえ', 100, 0, vertical);
    expect(drawn).toEqual([
      { text: 'あ', x: 100, y: 0 },
      { text: 'い', x: 100, y: 26 },
      { text: 'う', x: 74, y: 0 },
      { text: 'え', x: 74, y: 26 },
    ]);
  });

  it('絵文字のような 2 つ分の文字も 1 字として扱う', () => {
    const { ctx, drawn } = fakeContext();
    drawText(ctx, '🎨', 0, 0, vertical);
    expect(drawn).toEqual([{ text: '🎨', x: 0, y: 0 }]);
  });
});

describe('measureText', () => {
  it('横書きは一番長い行の幅と、行数ぶんの高さ', () => {
    const { ctx } = fakeContext();
    expect(measureText(ctx, 'あい\nあいうえ', horizontal)).toEqual({ width: 40, height: 52 });
  });

  it('縦書きは行数ぶんの幅と、一番長い行の高さ', () => {
    const { ctx } = fakeContext();
    expect(measureText(ctx, 'あい\nあいうえ', vertical)).toEqual({ width: 52, height: 104 });
  });

  it('1 行だけでも測れる', () => {
    const { ctx } = fakeContext();
    expect(measureText(ctx, 'あ', horizontal)).toEqual({ width: 10, height: 26 });
  });
});

const content: TextContent = { ...horizontal, text: 'あいう', x: 100, y: 50 };
// 幅は字の形を測らないと分からないので、試験では 1 字 20px として測る
const measureLine = (line: string) => Array.from(line).length * 20;

describe('textBounds', () => {
  it('横書きは行数から高さを、いちばん長い行から幅を求める', () => {
    expect(textBounds({ ...content, text: 'あい\nあいうえ' }, measureLine)).toEqual({
      x: 100,
      y: 50,
      width: 80,
      height: 52,
    });
  });

  it('縦書きは列が右から左へ伸びるので、左端が書き始めより左になる', () => {
    expect(
      textBounds({ ...content, text: 'あい\nあいうえ', vertical: true }, measureLine),
    ).toEqual({ x: 74, y: 50, width: 52, height: 104 });
  });

  it('縦書きでも 1 行なら書き始めがそのまま左端になる', () => {
    expect(textBounds({ ...content, text: 'あい', vertical: true }, measureLine).x).toBe(100);
  });
});

describe('textLayerName', () => {
  it('1 行目を短く切って名前にする', () => {
    expect(textLayerName('こんにちは\n2 行目')).toBe('テキスト: こんにちは');
    expect(textLayerName('あ'.repeat(30))).toBe(`テキスト: ${'あ'.repeat(12)}`);
  });

  it('1 行目が空白だけなら、後ろの行から拾う', () => {
    expect(textLayerName('  \nあいう')).toBe('テキスト: あいう');
  });
});

describe('renderTextLayer', () => {
  it('描き直す前にキャンバスを消す', () => {
    const cleared: number[][] = [];
    const { ctx, drawn } = fakeContext();
    (ctx as unknown as { clearRect: (x: number, y: number, w: number, h: number) => void }).clearRect =
      (x, y, w, h) => cleared.push([x, y, w, h]);
    const canvas = {
      width: 40,
      height: 30,
      getContext: () => ctx,
    } as unknown as HTMLCanvasElement;
    renderTextLayer(canvas, { ...content, text: 'あ' });
    expect(cleared).toEqual([[0, 0, 40, 30]]);
    expect(drawn).toEqual([{ text: 'あ', x: 100, y: 50 }]);
  });
});
