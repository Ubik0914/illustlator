import { beforeEach, describe, expect, it } from 'vitest';
import { usePaintStore } from '@/state/store';
import type { BrushDefaults, BrushPreset } from '@/engine/brush';

function fakeBrush(id: string, spacingRatio: number, defaults?: BrushDefaults): BrushPreset {
  return {
    id,
    name: id,
    tip: {} as HTMLCanvasElement,
    spacingRatio,
    builtin: true,
    defaults,
  };
}

describe('setActiveBrush', () => {
  beforeEach(() => {
    usePaintStore.getState().setBrushes([
      fakeBrush('plain', 0.02),
      fakeBrush('pen', 0.01, { size: 14, opacity: 1, pressureSize: true, pressureOpacity: false }),
      fakeBrush('liner', 0.01, { size: 5, pressureSize: false }),
    ]);
    usePaintStore.getState().setBrushSize(24);
    usePaintStore.getState().setBrushOpacity(0.5);
    usePaintStore.getState().setPressureSize(false);
    usePaintStore.getState().setPressureOpacity(true);
  });

  it('標準設定を持たないブラシは今の太さ・濃さを引き継ぐ', () => {
    usePaintStore.getState().setActiveBrush('plain');
    const state = usePaintStore.getState();
    expect(state.activeBrushId).toBe('plain');
    expect(state.spacingRatio).toBe(0.02);
    expect(state.brushSize).toBe(24);
    expect(state.brushOpacity).toBe(0.5);
    expect(state.pressureSize).toBe(false);
    expect(state.pressureOpacity).toBe(true);
  });

  it('標準設定を持つブラシは選んだ時点でその設定になる', () => {
    usePaintStore.getState().setActiveBrush('pen');
    const state = usePaintStore.getState();
    expect(state.brushSize).toBe(14);
    expect(state.brushOpacity).toBe(1);
    expect(state.pressureSize).toBe(true);
    expect(state.pressureOpacity).toBe(false);
  });

  it('標準設定にない項目は今の設定のままにする', () => {
    usePaintStore.getState().setActiveBrush('liner');
    const state = usePaintStore.getState();
    expect(state.brushSize).toBe(5);
    expect(state.pressureSize).toBe(false);
    // opacity と pressureOpacity は liner が持っていないので変わらない
    expect(state.brushOpacity).toBe(0.5);
    expect(state.pressureOpacity).toBe(true);
  });

  it('知らない ID を渡しても今の選択を壊さない', () => {
    usePaintStore.getState().setActiveBrush('pen');
    usePaintStore.getState().setActiveBrush('missing');
    expect(usePaintStore.getState().activeBrushId).toBe('pen');
  });
});
