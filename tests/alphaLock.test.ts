import { describe, expect, it } from 'vitest';
import { restoreLockedAlpha } from '@/engine/alphaLock';

// ImageData はブラウザ API なので、テストでは同じ形の入れ物を用意する
function image(pixels: number[][]): ImageData {
  const data = new Uint8ClampedArray(pixels.flat());
  return { width: pixels.length, height: 1, data, colorSpace: 'srgb' } as ImageData;
}

describe('restoreLockedAlpha', () => {
  it('不透明だった画素は色だけ塗り替わり、透明度は元のまま', () => {
    const before = image([[10, 20, 30, 255]]);
    const after = image([[200, 100, 50, 255]]);
    const result = restoreLockedAlpha(before, after);
    expect([...result.data]).toEqual([200, 100, 50, 255]);
  });

  it('半透明の画素は色が変わっても透明度が元の値へ戻る', () => {
    const before = image([[10, 20, 30, 128]]);
    const after = image([[200, 100, 50, 255]]);
    const result = restoreLockedAlpha(before, after);
    expect([...result.data]).toEqual([200, 100, 50, 128]);
  });

  it('透明だった画素は色ごと元へ戻り、描いても現れない', () => {
    const before = image([[0, 0, 0, 0]]);
    const after = image([[255, 0, 0, 255]]);
    const result = restoreLockedAlpha(before, after);
    expect([...result.data]).toEqual([0, 0, 0, 0]);
  });

  it('消しゴムで透明にされても透明度が戻り、穴が開かない', () => {
    const before = image([[10, 20, 30, 255]]);
    // 消しゴムは色も透明度も 0 にする
    const after = image([[0, 0, 0, 0]]);
    const result = restoreLockedAlpha(before, after);
    expect(result.data[3]).toBe(255);
  });

  it('複数画素をまとめて処理できる', () => {
    const before = image([
      [10, 10, 10, 255],
      [20, 20, 20, 0],
      [30, 30, 30, 64],
    ]);
    const after = image([
      [90, 90, 90, 10],
      [90, 90, 90, 255],
      [90, 90, 90, 255],
    ]);
    const result = restoreLockedAlpha(before, after);
    expect([...result.data]).toEqual([
      90, 90, 90, 255,
      20, 20, 20, 0,
      90, 90, 90, 64,
    ]);
  });

  it('大きさが違う場合はエラーにする', () => {
    const before = image([[0, 0, 0, 0]]);
    const after = image([
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ]);
    expect(() => restoreLockedAlpha(before, after)).toThrow();
  });
});
