import { describe, expect, it } from 'vitest';
import {
  alignOffsets,
  contentBounds,
  distributeOffsets,
  unionRect,
  type AlignRect,
} from '@/engine/align';
import { pickAlignTargets } from '@/project/alignActions';
import type { LayerData } from '@/state/store';

function pixels(width: number, height: number, opaque: Array<[number, number]>): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (const [x, y] of opaque) {
    data[(y * width + x) * 4 + 3] = 255;
  }
  return data;
}

describe('contentBounds', () => {
  it('透明でない画素を囲む四角形を返す', () => {
    expect(contentBounds(pixels(10, 10, [[2, 3], [5, 7]]), 10, 10)).toEqual({
      x: 2,
      y: 3,
      width: 4,
      height: 5,
    });
  });

  it('何も描かれていなければ null', () => {
    expect(contentBounds(pixels(4, 4, []), 4, 4)).toBeNull();
  });
});

describe('unionRect', () => {
  it('すべてを囲む', () => {
    expect(
      unionRect([
        { x: 0, y: 5, width: 2, height: 2 },
        { x: 8, y: 1, width: 4, height: 3 },
      ]),
    ).toEqual({ x: 0, y: 1, width: 12, height: 6 });
  });

  it('空なら null', () => {
    expect(unionRect([])).toBeNull();
  });
});

describe('alignOffsets', () => {
  const reference: AlignRect = { x: 0, y: 0, width: 100, height: 50 };
  const rect: AlignRect = { x: 20, y: 10, width: 10, height: 6 };

  it.each([
    ['left', { dx: -20, dy: 0 }],
    ['right', { dx: 70, dy: 0 }],
    ['centerX', { dx: 25, dy: 0 }],
    ['top', { dx: 0, dy: -10 }],
    ['bottom', { dx: 0, dy: 34 }],
    ['centerY', { dx: 0, dy: 12 }],
  ] as const)('%s', (kind, expected) => {
    expect(alignOffsets([rect], reference, kind)).toEqual([expected]);
  });
});

describe('distributeOffsets', () => {
  it('両端を残して中心の間隔をそろえる', () => {
    const bounds: AlignRect[] = [
      { x: 90, y: 0, width: 10, height: 10 },
      { x: 0, y: 0, width: 10, height: 10 },
      { x: 10, y: 0, width: 10, height: 10 },
    ];
    expect(distributeOffsets(bounds, 'horizontal')).toEqual([
      { dx: 0, dy: 0 },
      { dx: 0, dy: 0 },
      { dx: 35, dy: 0 },
    ]);
  });

  it('縦にもそろえる', () => {
    const bounds: AlignRect[] = [
      { x: 0, y: 0, width: 4, height: 4 },
      { x: 0, y: 4, width: 4, height: 4 },
      { x: 0, y: 6, width: 4, height: 4 },
      { x: 0, y: 30, width: 4, height: 4 },
    ];
    expect(distributeOffsets(bounds, 'vertical').map((offset) => offset.dy)).toEqual([0, 6, 14, 0]);
  });

  it('3 つ未満では動かさない', () => {
    expect(
      distributeOffsets(
        [
          { x: 0, y: 0, width: 1, height: 1 },
          { x: 9, y: 0, width: 1, height: 1 },
        ],
        'horizontal',
      ),
    ).toEqual([
      { dx: 0, dy: 0 },
      { dx: 0, dy: 0 },
    ]);
  });
});

function layer(id: string, patch: Partial<LayerData> = {}): LayerData {
  return { id, name: id, opacity: 1, visible: true, canvas: {} as HTMLCanvasElement, ...patch };
}

describe('pickAlignTargets', () => {
  const layers = [
    layer('paper', { name: '用紙' }),
    layer('a'),
    layer('folder', { kind: 'folder' }),
    layer('b', { parentId: 'folder' }),
    layer('adj', { parentId: 'folder', kind: 'adjustment' }),
    layer('c', { parentId: 'folder', kind: 'text' }),
  ];

  it('レイヤー 1 枚ならそのレイヤー', () => {
    expect(pickAlignTargets(layers, 'a').map((entry) => entry.id)).toEqual(['a']);
  });

  it('フォルダーなら中の絵を持つレイヤー', () => {
    expect(pickAlignTargets(layers, 'folder').map((entry) => entry.id)).toEqual(['b', 'c']);
  });

  it('用紙は動かさない', () => {
    expect(pickAlignTargets(layers, 'paper')).toEqual([]);
  });
});
