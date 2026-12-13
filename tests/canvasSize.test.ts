import { describe, expect, it } from 'vitest';
import { anchorOffset, clampCanvasSize, clampCropRect } from '@/engine/canvasSize';
import { describeRatio, mmToPx, presetToPixels, PAPER_PRESETS } from '@/config/paperSizes';

describe('anchorOffset', () => {
  const from = { width: 100, height: 100 };

  it('左上を基準にすると絵は動かない', () => {
    expect(anchorOffset(from, { width: 200, height: 200 }, { x: 'left', y: 'top' })).toEqual({
      x: 0,
      y: 0,
    });
  });

  it('中央を基準にすると差の半分だけずれる', () => {
    expect(anchorOffset(from, { width: 200, height: 160 }, { x: 'center', y: 'middle' })).toEqual({
      x: 50,
      y: 30,
    });
  });

  it('右下を基準にすると差のぶんだけずれる', () => {
    expect(anchorOffset(from, { width: 140, height: 180 }, { x: 'right', y: 'bottom' })).toEqual({
      x: 40,
      y: 80,
    });
  });

  it('小さくするときは負のずれになり、はみ出した側が切り落とされる', () => {
    expect(anchorOffset(from, { width: 60, height: 60 }, { x: 'center', y: 'middle' })).toEqual({
      x: -20,
      y: -20,
    });
    expect(anchorOffset(from, { width: 60, height: 60 }, { x: 'right', y: 'bottom' })).toEqual({
      x: -40,
      y: -40,
    });
  });
});

describe('clampCropRect', () => {
  const doc = { width: 100, height: 80 };

  it('小数は外側へ丸めて、選んだ部分が欠けないようにする', () => {
    expect(clampCropRect({ x: 10.6, y: 5.2, width: 20.1, height: 10.9 }, doc)).toEqual({
      x: 10,
      y: 5,
      width: 21,
      height: 12,
    });
  });

  it('用紙の外へはみ出した範囲は用紙の中へ収める', () => {
    expect(clampCropRect({ x: -20, y: -10, width: 200, height: 200 }, doc)).toEqual({
      x: 0,
      y: 0,
      width: 100,
      height: 80,
    });
  });

  it('用紙と重ならない範囲は null', () => {
    expect(clampCropRect({ x: 200, y: 200, width: 10, height: 10 }, doc)).toBeNull();
  });
});

describe('clampCanvasSize', () => {
  it('1 未満と上限超えを収める', () => {
    expect(clampCanvasSize({ width: 0, height: 99999 })).toEqual({ width: 1, height: 8000 });
  });

  it('小数は整数に丸める', () => {
    expect(clampCanvasSize({ width: 100.4, height: 100.6 })).toEqual({ width: 100, height: 101 });
  });
});

describe('用紙の規格', () => {
  it('A4 は 350dpi で 2894 × 4093 px になる', () => {
    expect(mmToPx(210, 350)).toBe(2894);
    expect(mmToPx(297, 350)).toBe(4093);
  });

  it('向きを変えると長辺と短辺が入れ替わる', () => {
    const a4 = PAPER_PRESETS.find((entry) => entry.id === 'a4')!;
    const portrait = presetToPixels(a4, 350, 'portrait');
    const landscape = presetToPixels(a4, 350, 'landscape');
    expect(portrait).toEqual({ width: 2894, height: 4093 });
    expect(landscape).toEqual({ width: 4093, height: 2894 });
  });

  it('もとから横長の規格も向きの指定にそろう', () => {
    const fhd = PAPER_PRESETS.find((entry) => entry.id === 'fhd')!;
    expect(presetToPixels(fhd, 350, 'landscape')).toEqual({ width: 1920, height: 1080 });
    expect(presetToPixels(fhd, 350, 'portrait')).toEqual({ width: 1080, height: 1920 });
  });

  it('どの規格も上限の 8000px を超えない', () => {
    for (const preset of PAPER_PRESETS) {
      for (const dpi of [72, 150, 300, 350]) {
        const size = presetToPixels(preset, dpi, 'portrait');
        expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(8000);
      }
    }
  });
});

describe('describeRatio', () => {
  it('短い整数比になるものはその形で表す', () => {
    expect(describeRatio(1920, 1080)).toBe('16 : 9');
    expect(describeRatio(1080, 1080)).toBe('1 : 1');
  });

  it('割り切れないものは小数で表す', () => {
    expect(describeRatio(2894, 4093)).toBe('1 : 1.41');
  });

  it('大きさが 0 でも壊れない', () => {
    expect(describeRatio(0, 100)).toBe('-');
  });
});
