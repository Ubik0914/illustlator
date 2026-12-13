import { describe, expect, it } from 'vitest';
import {
  canvasOperationOf,
  toPsdBlendMode,
  fromPsdBlendMode,
  isBlendMode,
  BLEND_MODES,
} from '@/engine/blend';

describe('blend モードの対応表', () => {
  it('加算は canvas の lighter / PSD の linear dodge に対応する', () => {
    expect(canvasOperationOf('add')).toBe('lighter');
    expect(toPsdBlendMode('add')).toBe('linear dodge');
    expect(fromPsdBlendMode('linear dodge')).toBe('add');
  });

  it('未指定・未対応は通常に落ちる', () => {
    expect(canvasOperationOf(undefined)).toBe('source-over');
    expect(fromPsdBlendMode('vivid light')).toBe('normal');
    expect(fromPsdBlendMode(undefined)).toBe('normal');
  });

  it('全モードが canvas / PSD へ往復できる', () => {
    for (const entry of BLEND_MODES) {
      expect(isBlendMode(entry.mode)).toBe(true);
      expect(fromPsdBlendMode(toPsdBlendMode(entry.mode))).toBe(entry.mode);
    }
  });

  it('isBlendMode は未知の値を弾く', () => {
    expect(isBlendMode('dissolve')).toBe(false);
    expect(isBlendMode(1)).toBe(false);
  });
});
