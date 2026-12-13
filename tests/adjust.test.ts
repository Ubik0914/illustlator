import { describe, expect, it } from 'vitest';
import {
  applyBrightnessContrast,
  applyHsvAdjust,
  applyLevels,
  buildLevelsLut,
  applyCurve,
  buildCurveLut,
  blendTowardOriginal,
} from '@/engine/adjust';

function pixel(r: number, g: number, b: number, a = 255): Uint8ClampedArray {
  return new Uint8ClampedArray([r, g, b, a]);
}

describe('applyBrightnessContrast', () => {
  it('明るさを上げると各チャンネルが増える', () => {
    const data = pixel(100, 100, 100);
    applyBrightnessContrast(data, 40, 0);
    expect(data[0]).toBeGreaterThan(100);
    expect(data[0]).toBe(data[1]);
  });

  it('コントラスト最大で中間値が両極端へ寄る', () => {
    const data = new Uint8ClampedArray([80, 80, 80, 255, 180, 180, 180, 255]);
    applyBrightnessContrast(data, 0, 100);
    expect(data[0]).toBeLessThan(80);
    expect(data[4]).toBeGreaterThan(180);
  });

  it('透明ピクセルは変更しない', () => {
    const data = pixel(100, 100, 100, 0);
    applyBrightnessContrast(data, 100, 100);
    expect(Array.from(data)).toEqual([100, 100, 100, 0]);
  });
});

describe('applyHsvAdjust', () => {
  it('色相 120 度シフトで赤が緑になる', () => {
    const data = pixel(255, 0, 0);
    applyHsvAdjust(data, 120, 0, 0);
    expect(data[0]).toBe(0);
    expect(data[1]).toBe(255);
    expect(data[2]).toBe(0);
  });

  it('彩度 -100 で無彩色になる', () => {
    const data = pixel(200, 50, 50);
    applyHsvAdjust(data, 0, -100, 0);
    expect(data[0]).toBe(data[1]);
    expect(data[1]).toBe(data[2]);
  });

  it('明度 -100 で黒になる', () => {
    const data = pixel(200, 120, 40);
    applyHsvAdjust(data, 0, 0, -100);
    expect(Array.from(data.slice(0, 3))).toEqual([0, 0, 0]);
  });
});

describe('applyLevels', () => {
  it('入力の黒白レベルで階調を引き伸ばす', () => {
    const data = pixel(128, 128, 128);
    applyLevels(data, 64, 192, 1, 0, 255);
    expect(data[0]).toBe(128);
  });

  it('入力白レベルを下げると明るくなる', () => {
    const data = pixel(128, 128, 128);
    applyLevels(data, 0, 128, 1, 0, 255);
    expect(data[0]).toBe(255);
  });

  it('ガンマを上げると中間調が明るくなる', () => {
    const lutNormal = buildLevelsLut(0, 255, 1, 0, 255);
    const lutGamma = buildLevelsLut(0, 255, 2.2, 0, 255);
    expect(lutGamma[128]).toBeGreaterThan(lutNormal[128]);
  });

  it('透明ピクセルは変更しない', () => {
    const data = pixel(100, 100, 100, 0);
    applyLevels(data, 0, 128, 1, 0, 255);
    expect(Array.from(data)).toEqual([100, 100, 100, 0]);
  });
});

describe('applyCurve / buildCurveLut', () => {
  it('恒等カーブは値を変えない', () => {
    const lut = buildCurveLut([
      { x: 0, y: 0 },
      { x: 255, y: 255 },
    ]);
    expect(lut[0]).toBe(0);
    expect(lut[128]).toBe(128);
    expect(lut[255]).toBe(255);
  });

  it('反転カーブで白黒が入れ替わる', () => {
    const lut = buildCurveLut([
      { x: 0, y: 255 },
      { x: 255, y: 0 },
    ]);
    expect(lut[0]).toBe(255);
    expect(lut[255]).toBe(0);
  });

  it('中間の制御点を区分線形で補間する', () => {
    const lut = buildCurveLut([
      { x: 0, y: 0 },
      { x: 128, y: 200 },
      { x: 255, y: 255 },
    ]);
    expect(lut[128]).toBe(200);
    expect(lut[64]).toBeGreaterThan(0);
    expect(lut[64]).toBeLessThan(200);
  });

  it('透明ピクセルは変更しない', () => {
    const data = pixel(100, 100, 100, 0);
    applyCurve(data, [
      { x: 0, y: 255 },
      { x: 255, y: 0 },
    ]);
    expect(Array.from(data)).toEqual([100, 100, 100, 0]);
  });
});

describe('blendTowardOriginal', () => {
  it('strength 1 では adjusted をそのまま保つ', () => {
    const adjusted = pixel(200, 200, 200);
    const original = pixel(100, 100, 100);
    blendTowardOriginal(adjusted, original, 1);
    expect(Array.from(adjusted.slice(0, 3))).toEqual([200, 200, 200]);
  });

  it('strength 0 では original に戻る', () => {
    const adjusted = pixel(200, 200, 200);
    const original = pixel(100, 100, 100);
    blendTowardOriginal(adjusted, original, 0);
    expect(Array.from(adjusted.slice(0, 3))).toEqual([100, 100, 100]);
  });

  it('strength 0.5 では中間の値になる', () => {
    const adjusted = pixel(200, 200, 200);
    const original = pixel(100, 100, 100);
    blendTowardOriginal(adjusted, original, 0.5);
    expect(adjusted[0]).toBe(150);
  });

  it('アルファチャンネルには影響しない', () => {
    const adjusted = new Uint8ClampedArray([200, 200, 200, 128]);
    const original = new Uint8ClampedArray([100, 100, 100, 255]);
    blendTowardOriginal(adjusted, original, 0.5);
    expect(adjusted[3]).toBe(128);
  });
});
