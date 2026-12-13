import { describe, expect, it } from 'vitest';
import type { VectorContent } from '@/engine/vector';
import {
  InvalidSvgError,
  exportVectorSvg,
  importVectorSvg,
  parsePathData,
  parseSvgColor,
} from '@/engine/vectorSvg';

const sample: VectorContent = {
  strokes: [
    {
      id: 'a',
      color: '#123456',
      opacity: 0.5,
      points: [
        { x: 10, y: 20, w: 2 },
        { x: 30.25, y: 40, w: 6 },
        { x: 50, y: 10, w: 3.5 },
      ],
    },
    { id: 'b', color: '#000000', opacity: 1, points: [{ x: 5, y: 5, w: 8 }] },
  ],
};

describe('SVG 書き出し', () => {
  it('ほかのアプリでも開ける path として書き出す', () => {
    const svg = exportVectorSvg(200, 100, [{ name: 'ベクター 1', content: sample }]);
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100">');
    expect(svg).toContain('d="M10 20C');
    expect(svg).toContain('stroke="#123456"');
    expect(svg).toContain('stroke-opacity="0.5"');
    expect(svg).toContain('stroke-width="6"');
    expect(svg).toContain('data-illust-layer="ベクター 1"');
  });

  it('レイヤー名の記号を書き換える', () => {
    const svg = exportVectorSvg(10, 10, [{ name: 'a"<b>', content: { strokes: [] } }]);
    expect(svg).toContain('data-illust-layer="a&quot;&lt;b&gt;"');
  });
});

describe('SVG の読み書き', () => {
  it('書き出した SVG を読むと、元の点・線幅・色に戻る', () => {
    const svg = exportVectorSvg(200, 100, [{ name: 'L', content: sample }]);
    const restored = importVectorSvg(svg);
    expect(restored.strokes).toHaveLength(2);
    restored.strokes.forEach((stroke, index) => {
      const original = sample.strokes[index];
      expect(stroke.color).toBe(original.color);
      expect(stroke.opacity).toBe(original.opacity);
      expect(stroke.points).toEqual(original.points);
    });
  });
});

describe('SVG 読み込み', () => {
  it('SVG でなければエラー', () => {
    expect(() => importVectorSvg('<html></html>')).toThrow(InvalidSvgError);
  });

  it('いろいろな図形を線として読む', () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg">
      <!-- <line x1="0" y1="0" x2="1" y2="1" stroke="red"/> -->
      <line x1="0" y1="0" x2="10" y2="0" stroke="red" stroke-width="3"/>
      <polyline points="0,0 10,10 20,0" style="stroke:#00f; stroke-width:2px; fill:none"/>
      <rect x="1" y="1" width="5" height="5" fill="#0f0"/>
      <circle cx="50" cy="50" r="10" stroke="black" fill="none"/>
      <path d="M0 0 L10 10" stroke="none" fill="none"/>
    </svg>`;
    const result = importVectorSvg(svg);
    expect(result.strokes).toHaveLength(4);
    expect(result.strokes[0]).toMatchObject({ color: '#ff0000' });
    expect(result.strokes[0].points.map((point) => [point.x, point.y, point.w])).toEqual([
      [0, 0, 3],
      [10, 0, 3],
    ]);
    expect(result.strokes[1].color).toBe('#0000ff');
    expect(result.strokes[1].points[0].w).toBe(2);
    expect(result.strokes[2].color).toBe('#00ff00');
    expect(result.strokes[2].points).toHaveLength(5);
    expect(result.strokes[3].points.length).toBeGreaterThan(8);
  });

  it('viewBox と大きさの比で拡大する', () => {
    const svg = '<svg viewBox="0 0 10 10" width="100" height="100"><line x1="1" y1="1" x2="5" y2="1" stroke="#000"/></svg>';
    const stroke = importVectorSvg(svg).strokes[0];
    expect(stroke.points.map((point) => [point.x, point.y])).toEqual([
      [10, 10],
      [50, 10],
    ]);
    expect(stroke.points[0].w).toBe(10);
  });
});

describe('path の d 属性', () => {
  it('相対座標・H・V・Z を読む', () => {
    expect(parsePathData('m10 10 h10 v10 z')).toEqual([
      [
        { x: 10, y: 10 },
        { x: 20, y: 10 },
        { x: 20, y: 20 },
        { x: 10, y: 10 },
      ],
    ]);
  });

  it('M ごとに別の線にし、続く座標は L として読む', () => {
    const paths = parsePathData('M0 0 10 0 M5 5 L6 6');
    expect(paths).toHaveLength(2);
    expect(paths[0]).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ]);
  });

  it('曲線は終点を通る', () => {
    const [path] = parsePathData('M0 0C0 10 10 10 10 0Q15-5 20 0');
    expect(path[path.length - 1]).toEqual({ x: 20, y: 0 });
    expect(path.some((point) => point.y > 5)).toBe(true);
  });

  it('壊れた数字は捨て、止まらない', () => {
    expect(() => parsePathData('Z 1 2 L')).not.toThrow();
    expect(parsePathData('M1 1 L')).toEqual([[{ x: 1, y: 1 }]]);
  });
});

describe('色', () => {
  it('いろいろな書き方を #rrggbb にする', () => {
    expect(parseSvgColor('#ABC')).toBe('#aabbcc');
    expect(parseSvgColor('rgb(255, 0, 16)')).toBe('#ff0010');
    expect(parseSvgColor('black')).toBe('#000000');
    expect(parseSvgColor('none')).toBeNull();
    expect(parseSvgColor('url(#g)')).toBeNull();
  });
});
