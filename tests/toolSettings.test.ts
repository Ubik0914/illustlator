import { beforeEach, describe, expect, it } from 'vitest';
import { usePaintStore } from '@/state/store';
import type { BrushPreset } from '@/engine/brush';
import {
  DEFAULT_TOOL_SETTINGS,
  normalizeToolSettings,
  patchToolSettings,
  seedToolSettings,
  TOOL_SETTINGS_KEYS,
  toolSettingsKey,
} from '@/state/toolSettings';
import { parseToolConfig } from '@/storage/persistence';

function fakeBrush(id: string, defaults?: BrushPreset['defaults']): BrushPreset {
  return {
    id,
    name: id,
    spacingRatio: 0.1,
    tip: {} as HTMLCanvasElement,
    builtin: true,
    defaults,
  } as BrushPreset;
}

describe('toolSettingsKey', () => {
  it('ふだんは道具の id をそのまま使う', () => {
    expect(toolSettingsKey('eraser', false)).toBe('eraser');
    expect(toolSettingsKey('select', true)).toBe('select');
  });

  it('クイックマスク中のブラシ・消しゴムは別の単位にする', () => {
    expect(toolSettingsKey('brush', true)).toBe('quickMask');
    expect(toolSettingsKey('eraser', true)).toBe('quickMask');
  });
});

describe('seedToolSettings / patchToolSettings', () => {
  it('全道具に同じ値を入れ、1 つだけ書き換えてもほかは変わらない', () => {
    const map = seedToolSettings({ size: 7, opacity: 0.5, pressureSize: false, pressureOpacity: true });
    expect(Object.keys(map)).toHaveLength(TOOL_SETTINGS_KEYS.length);
    const patched = patchToolSettings(map, 'eraser', { size: 40 });
    expect(patched.eraser.size).toBe(40);
    expect(patched.brush.size).toBe(7);
    expect(map.eraser.size).toBe(7);
  });
});

describe('normalizeToolSettings', () => {
  const legacy = { size: 12, opacity: 0.6, pressureSize: false, pressureOpacity: true };

  it('道具ごとの設定が無い前の版の保存は、共通の値を全道具に入れる', () => {
    const map = normalizeToolSettings(undefined, legacy);
    for (const key of TOOL_SETTINGS_KEYS) {
      expect(map[key]).toEqual(legacy);
    }
  });

  it('保存された値を使い、範囲外は丸め、欠けた項目と壊れた値は共通の値で補う', () => {
    const map = normalizeToolSettings(
      {
        brush: { size: 10, opacity: 0.3, pressureSize: true, pressureOpacity: false },
        eraser: { size: 9999, opacity: -1 },
        blur: { size: 'x', opacity: Number.NaN, pressureSize: 'yes' },
      },
      legacy,
    );
    expect(map.brush).toEqual({ size: 10, opacity: 0.3, pressureSize: true, pressureOpacity: false });
    expect(map.eraser).toEqual({ size: 500, opacity: 0.01, pressureSize: false, pressureOpacity: true });
    expect(map.blur).toEqual(legacy);
    expect(map.clone).toEqual(legacy);
  });
});

describe('parseToolConfig', () => {
  it('前の版の保存（共通の太さ・不透明度だけ）を全道具の初期値として読む', () => {
    const config = parseToolConfig({
      brushSize: 33,
      brushOpacity: 0.4,
      pressureSize: true,
      pressureOpacity: true,
    });
    expect(config?.toolSettings?.eraser).toEqual({
      size: 33,
      opacity: 0.4,
      pressureSize: true,
      pressureOpacity: true,
    });
    expect(config?.toolSettings?.liquify.size).toBe(33);
  });

  it('道具ごとの設定があればそちらを使う', () => {
    const config = parseToolConfig({
      brushSize: 33,
      toolSettings: { eraser: { size: 40, opacity: 1, pressureSize: false, pressureOpacity: false } },
    });
    expect(config?.toolSettings?.eraser.size).toBe(40);
    expect(config?.toolSettings?.brush.size).toBe(33);
  });

  it('オブジェクトでなければ null', () => {
    expect(parseToolConfig(null)).toBeNull();
    expect(parseToolConfig('x')).toBeNull();
  });
});

describe('store の道具ごとの設定', () => {
  beforeEach(() => {
    usePaintStore.setState({ quickMask: false, tool: 'brush' });
    usePaintStore.getState().setToolSettings(seedToolSettings(DEFAULT_TOOL_SETTINGS));
  });

  it('切り替えると、その道具の太さ・不透明度に戻る', () => {
    const store = usePaintStore.getState();
    store.setBrushSize(10);
    store.setTool('eraser');
    expect(usePaintStore.getState().brushSize).toBe(DEFAULT_TOOL_SETTINGS.size);
    usePaintStore.getState().setBrushSize(40);
    usePaintStore.getState().setBrushOpacity(0.5);
    usePaintStore.getState().setTool('brush');
    expect(usePaintStore.getState().brushSize).toBe(10);
    expect(usePaintStore.getState().brushOpacity).toBe(1);
    usePaintStore.getState().setTool('eraser');
    expect(usePaintStore.getState().brushSize).toBe(40);
    expect(usePaintStore.getState().brushOpacity).toBe(0.5);
  });

  it('筆圧の設定も道具ごとに持つ', () => {
    usePaintStore.getState().setTool('blur');
    usePaintStore.getState().setPressureSize(false);
    usePaintStore.getState().setPressureOpacity(true);
    usePaintStore.getState().setTool('brush');
    expect(usePaintStore.getState().pressureSize).toBe(true);
    expect(usePaintStore.getState().pressureOpacity).toBe(false);
    usePaintStore.getState().setTool('blur');
    expect(usePaintStore.getState().pressureSize).toBe(false);
    expect(usePaintStore.getState().pressureOpacity).toBe(true);
  });

  it('太さの範囲外は丸める', () => {
    usePaintStore.getState().setBrushSize(0);
    expect(usePaintStore.getState().toolSettings.brush.size).toBe(1);
    usePaintStore.getState().setBrushSize(9999);
    expect(usePaintStore.getState().brushSize).toBe(500);
  });

  it('ブラシの初期値はブラシの設定だけに当てる', () => {
    usePaintStore.getState().setBrushes([
      fakeBrush('pen', { size: 5, opacity: 0.8, pressureSize: false, pressureOpacity: true }),
    ]);
    usePaintStore.getState().setTool('eraser');
    usePaintStore.getState().setBrushSize(40);
    usePaintStore.getState().setActiveBrush('pen');
    const state = usePaintStore.getState();
    expect(state.brushSize).toBe(40);
    expect(state.toolSettings.eraser.size).toBe(40);
    expect(state.toolSettings.brush).toEqual({
      size: 5,
      opacity: 0.8,
      pressureSize: false,
      pressureOpacity: true,
    });
    state.setTool('brush');
    expect(usePaintStore.getState().brushSize).toBe(5);
  });

  it('クイックマスク中の塗りは、ふだんのブラシと別の太さを持つ', () => {
    usePaintStore.getState().setBrushSize(10);
    usePaintStore.getState().toggleQuickMask();
    expect(usePaintStore.getState().brushSize).toBe(DEFAULT_TOOL_SETTINGS.size);
    usePaintStore.getState().setBrushSize(80);
    usePaintStore.getState().toggleQuickMask();
    expect(usePaintStore.getState().brushSize).toBe(10);
    expect(usePaintStore.getState().toolSettings.quickMask.size).toBe(80);
  });

  it('一覧ごと差し替えると、いまの道具のぶんを写し直す', () => {
    usePaintStore.getState().setTool('clone');
    usePaintStore
      .getState()
      .setToolSettings(patchToolSettings(seedToolSettings(), 'clone', { size: 77, opacity: 0.2 }));
    expect(usePaintStore.getState().brushSize).toBe(77);
    expect(usePaintStore.getState().brushOpacity).toBe(0.2);
  });
});
