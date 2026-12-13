/**
 * 画像をレイヤーとして置く。
 *
 * ファイルから取り込むときと、貼り付けたときで同じ振る舞いにしたいので
 * 1 か所にまとめてある。置いたあとは変形の状態にして、位置と大きさを
 * その場で直せるようにする
 */

import { placement, wholePixels } from '@/engine/clipboard';
import { history } from '@/history/history';
import { usePaintStore, createLayer, type LayerData } from '@/state/store';

function pushImportLayerEntry(layer: LayerData, index: number): void {
  history.push({
    label: '画像を配置',
    bytes: layer.canvas.width * layer.canvas.height * 4,
    undo: () => usePaintStore.getState().removeLayer(layer.id),
    redo: () => usePaintStore.getState().addLayer(layer, index),
  });
}

/**
 * 画像を新しいレイヤーとして足す
 *
 * @param source 画像。createImageBitmap が受け取れるもの
 * @param name レイヤーの名前
 * @returns 置けたら true
 */
export async function addImageLayer(source: ImageBitmapSource, name: string): Promise<boolean> {
  const state = usePaintStore.getState();
  if (state.docWidth === 0) {
    return false;
  }
  const bitmap = await createImageBitmap(source);
  try {
    const where = placement(bitmap.width, bitmap.height, state.docWidth, state.docHeight);
    const layer = createLayer(name, state.docWidth, state.docHeight);
    layer.canvas
      .getContext('2d')!
      .drawImage(bitmap, where.x, where.y, where.width, where.height);
    const activeIndex = state.layers.findIndex((entry) => entry.id === state.activeLayerId);
    const index = activeIndex >= 0 ? activeIndex + 1 : state.layers.length;
    state.addLayer(layer, index);
    pushImportLayerEntry(layer, index);
    // 置いたところだけを囲んで変形を始める。絵の全体を囲むと、小さく置いた
    // 画像の四隅に取っ手が来ず、その場で大きさを直せない
    usePaintStore.getState().requestTransform(wholePixels(where, state.docWidth, state.docHeight));
    return true;
  } finally {
    bitmap.close();
  }
}
