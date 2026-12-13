import { describe, expect, it } from 'vitest';
import { symmetryCopies } from '@/engine/symmetry';
import type { SymmetryConfig } from '@/state/store';

describe('symmetryCopies', () => {
  it('左右対称: 垂直軸（90度）で左右反転した1点を返す', () => {
    const symmetry: SymmetryConfig = {
      kind: 'mirror',
      visible: true,
      center: { x: 100, y: 100 },
      angle: 90,
      count: 2,
    };
    const copies = symmetryCopies(150, 120, symmetry);
    expect(copies).toHaveLength(1);
    expect(copies[0].x).toBeCloseTo(50, 5);
    expect(copies[0].y).toBeCloseTo(120, 5);
  });

  it('左右対称: 水平軸（0度）で上下反転した1点を返す', () => {
    const symmetry: SymmetryConfig = {
      kind: 'mirror',
      visible: true,
      center: { x: 100, y: 100 },
      angle: 0,
      count: 2,
    };
    const copies = symmetryCopies(120, 150, symmetry);
    expect(copies).toHaveLength(1);
    expect(copies[0].x).toBeCloseTo(120, 5);
    expect(copies[0].y).toBeCloseTo(50, 5);
  });

  it('放射対称: 分割数-1個のコピーを返す', () => {
    const symmetry: SymmetryConfig = {
      kind: 'radial',
      visible: true,
      center: { x: 0, y: 0 },
      angle: 0,
      count: 4,
    };
    const copies = symmetryCopies(10, 0, symmetry);
    expect(copies).toHaveLength(3);
    // 90度刻みで回転する
    expect(copies[0].x).toBeCloseTo(0, 5);
    expect(copies[0].y).toBeCloseTo(10, 5);
    expect(copies[1].x).toBeCloseTo(-10, 5);
    expect(copies[1].y).toBeCloseTo(0, 5);
    expect(copies[2].x).toBeCloseTo(0, 5);
    expect(copies[2].y).toBeCloseTo(-10, 5);
  });

  it('放射対称: 分割数は2〜16に丸める', () => {
    const symmetry: SymmetryConfig = {
      kind: 'radial',
      visible: true,
      center: { x: 0, y: 0 },
      angle: 0,
      count: 30,
    };
    const copies = symmetryCopies(10, 0, symmetry);
    expect(copies).toHaveLength(15);
  });

  it('中心点上の点は自分自身に写る（重複描画は許容される）', () => {
    const symmetry: SymmetryConfig = {
      kind: 'mirror',
      visible: true,
      center: { x: 50, y: 50 },
      angle: 45,
      count: 2,
    };
    const copies = symmetryCopies(50, 50, symmetry);
    expect(copies[0].x).toBeCloseTo(50, 5);
    expect(copies[0].y).toBeCloseTo(50, 5);
  });
});
