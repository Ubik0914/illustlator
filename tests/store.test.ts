import { beforeEach, describe, expect, it } from 'vitest';
import { usePaintStore, type LayerData } from '@/state/store';

function fakeLayer(id: string): LayerData {
  return {
    id,
    name: id,
    opacity: 1,
    visible: true,
    canvas: {} as HTMLCanvasElement,
  };
}

function layerIds(): string[] {
  return usePaintStore.getState().layers.map((layer) => layer.id);
}

describe('reorderLayer', () => {
  beforeEach(() => {
    usePaintStore
      .getState()
      .setDocument(100, 100, [fakeLayer('a'), fakeLayer('b'), fakeLayer('c')], 'a');
  });

  it('下端のレイヤーを最上位へ移動できる', () => {
    usePaintStore.getState().reorderLayer('a', 2);
    expect(layerIds()).toEqual(['b', 'c', 'a']);
  });

  it('上端のレイヤーを中間へ移動できる', () => {
    usePaintStore.getState().reorderLayer('c', 1);
    expect(layerIds()).toEqual(['a', 'c', 'b']);
  });

  it('同じ位置への移動は順序を変えない', () => {
    const revisionBefore = usePaintStore.getState().revision;
    usePaintStore.getState().reorderLayer('b', 1);
    expect(layerIds()).toEqual(['a', 'b', 'c']);
    expect(usePaintStore.getState().revision).toBe(revisionBefore);
  });

  it('範囲を超える移動先は端に丸める', () => {
    usePaintStore.getState().reorderLayer('a', 99);
    expect(layerIds()).toEqual(['b', 'c', 'a']);
  });

  it('存在しないレイヤーIDは何もしない', () => {
    usePaintStore.getState().reorderLayer('x', 0);
    expect(layerIds()).toEqual(['a', 'b', 'c']);
  });

  it('元の位置へ戻すと順序が復元される', () => {
    usePaintStore.getState().reorderLayer('a', 2);
    usePaintStore.getState().reorderLayer('a', 0);
    expect(layerIds()).toEqual(['a', 'b', 'c']);
  });
});

describe('requestTransform', () => {
  it('範囲を渡すと覚えておく', () => {
    usePaintStore.getState().requestTransform({ x: 10, y: 20, width: 30, height: 40 });
    expect(usePaintStore.getState().transformRequestBounds).toEqual({
      x: 10,
      y: 20,
      width: 30,
      height: 40,
    });
  });

  it('範囲を渡さなければ忘れる（前の指定を持ち越さない）', () => {
    usePaintStore.getState().requestTransform({ x: 10, y: 20, width: 30, height: 40 });
    usePaintStore.getState().requestTransform();
    expect(usePaintStore.getState().transformRequestBounds).toBe(null);
  });

  it('呼ぶたびに数が増える（同じ範囲でも始め直せる）', () => {
    const before = usePaintStore.getState().transformRequestId;
    usePaintStore.getState().requestTransform();
    usePaintStore.getState().requestTransform();
    expect(usePaintStore.getState().transformRequestId).toBe(before + 2);
  });

  it('使い終わったら範囲を消せる', () => {
    usePaintStore.getState().requestTransform({ x: 1, y: 2, width: 3, height: 4 });
    usePaintStore.getState().clearTransformRequestBounds();
    expect(usePaintStore.getState().transformRequestBounds).toBe(null);
  });
});
