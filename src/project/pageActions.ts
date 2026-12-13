/**
 * ページの追加・複製・削除・移動。
 *
 * ページパネルと「ページ」メニューの両方から呼ぶので、絵を用意する部分は
 * ここにまとめてある。並べ替えの決まりごと自体は engine/pages.ts の側にある
 */

import { history } from '@/history/history';
import {
  duplicatePageName,
  neighborPageId,
  nextPageId,
  nextPageName,
  pageIndexOf,
} from '@/engine/pages';
import {
  usePaintStore,
  createLayer,
  createLayerCanvas,
  type LayerData,
  type PageDoc,
} from '@/state/store';

/** そのページと同じ大きさの、白紙 1 枚と描画用 1 枚だけのページを作る */
export function createBlankPage(
  id: string,
  name: string,
  width: number,
  height: number,
): PageDoc {
  const paper = createLayer('用紙', width, height, '#ffffff');
  const drawing = createLayer('レイヤー 1', width, height);
  return { id, name, width, height, layers: [paper, drawing], activeLayerId: drawing.id };
}

/** レイヤーを絵ごと写す。写し元と同じ絵を持った、別のレイヤーにする */
function copyLayer(layer: LayerData, idMap: Map<string, string>): LayerData {
  const canvas = createLayerCanvas(layer.canvas.width, layer.canvas.height);
  canvas.getContext('2d')!.drawImage(layer.canvas, 0, 0);
  let mask: HTMLCanvasElement | null = null;
  if (layer.mask) {
    mask = createLayerCanvas(layer.mask.width, layer.mask.height);
    mask.getContext('2d')!.drawImage(layer.mask, 0, 0);
  }
  return { ...layer, id: idMap.get(layer.id)!, canvas, mask };
}

/** ページ全体を写す。フォルダーの親子関係も、写したあとの id へ付け替える */
export function copyPage(page: PageDoc, id: string, name: string): PageDoc {
  const idMap = new Map(page.layers.map((layer) => [layer.id, crypto.randomUUID()]));
  const layers = page.layers.map((layer) => ({
    ...copyLayer(layer, idMap),
    parentId: layer.parentId ? (idMap.get(layer.parentId) ?? null) : null,
  }));
  return {
    id,
    name,
    width: page.width,
    height: page.height,
    layers,
    activeLayerId: idMap.get(page.activeLayerId) ?? layers[layers.length - 1]?.id ?? '',
  };
}

/**
 * いま見ているページの中身を、ページ 1 枚の形で取り出す。
 *
 * 見ているページの絵は store の docWidth・layers 側にあり、pages に入っている
 * 同じ id の中身は切り替えた時点のものなので、写すときはこちらを使う
 */
export function activePageSnapshot(): PageDoc | null {
  const state = usePaintStore.getState();
  const current = state.pages.find((page) => page.id === state.activePageId);
  if (!current) {
    return null;
  }
  return {
    ...current,
    width: state.docWidth,
    height: state.docHeight,
    layers: state.layers,
    activeLayerId: state.activeLayerId,
  };
}

/** いま見ているページの次に、白紙のページを足す */
export function addBlankPage(): void {
  const state = usePaintStore.getState();
  const page = createBlankPage(
    nextPageId(state.pages),
    nextPageName(state.pages),
    state.docWidth,
    state.docHeight,
  );
  state.addPage(page, pageIndexOf(state.pages, state.activePageId) + 1);
}

/** いま見ているページを写して、その次に足す */
export function duplicateCurrentPage(): void {
  const source = activePageSnapshot();
  if (!source) {
    return;
  }
  const state = usePaintStore.getState();
  state.duplicateActivePage(
    copyPage(source, nextPageId(state.pages), duplicatePageName(state.pages, source.name)),
  );
}

/**
 * ページを削除する。
 *
 * 消したページの履歴も一緒に捨てる。残しておくと、そのページの絵を
 * 元に戻そうとして、もう無いレイヤーを触ってしまう
 */
export async function deletePage(
  id: string,
  // アプリ内の confirm は Promise を返すので、必ず待つ
  confirmDelete: (message: string) => boolean | Promise<boolean>,
): Promise<void> {
  const state = usePaintStore.getState();
  if (state.pages.length <= 1) {
    state.showNotice('ページは 1 枚以上必要です');
    return;
  }
  const page = state.pages.find((entry) => entry.id === id);
  if (!page) {
    return;
  }
  if (!(await confirmDelete(`「${page.name}」を削除します。元に戻せません。`))) {
    return;
  }
  state.removePage(id);
  history.dropStack(id);
}

/** 隣のページへ移る。端にいるときは何もしない */
export function goToNeighborPage(direction: 1 | -1): void {
  const state = usePaintStore.getState();
  const id = neighborPageId(state.pages, state.activePageId, direction);
  if (!id) {
    state.showNotice(direction > 0 ? '最後のページです' : '最初のページです');
    return;
  }
  state.setActivePage(id);
}
