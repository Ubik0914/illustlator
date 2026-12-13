/**
 * べた塗り・画像素材・ファイルオブジェクトレイヤーを作る・直す操作。
 *
 * どれも元になるもの（色・画像）から絵を作り直すので、作るときに 1 度描き、
 * 元になるものを変えたらその都度描き直す
 */

import { placement, wholePixels } from '@/engine/clipboard';
import {
  fileNameOfPath,
  renderLayerSource,
  type FileSource,
  type LayerSource,
} from '@/engine/layerSource';
import { quadFromRect } from '@/engine/transform';
import { history } from '@/history/history';
import { isTauri } from '@/platform/tauri';
import { createLayer, createLayerCanvas, usePaintStore, type LayerData } from '@/state/store';

function insertSourceLayer(name: string, source: LayerSource, label: string): LayerData | null {
  const state = usePaintStore.getState();
  if (state.docWidth === 0) {
    return null;
  }
  const layer = createLayer(name, state.docWidth, state.docHeight);
  layer.source = source;
  renderLayerSource(layer.canvas, source);
  const active = state.layers.find((entry) => entry.id === state.activeLayerId);
  if (active?.parentId) {
    layer.parentId = active.parentId;
  }
  const activeIndex = state.layers.findIndex((entry) => entry.id === state.activeLayerId);
  const index = activeIndex >= 0 ? activeIndex + 1 : state.layers.length;
  state.addLayer(layer, index);
  history.push({
    label,
    bytes: layer.canvas.width * layer.canvas.height * 4,
    undo: () => usePaintStore.getState().removeLayer(layer.id),
    redo: () => usePaintStore.getState().addLayer(layer, index),
  });
  return layer;
}

function countSourceLayers(type: LayerSource['type']): number {
  return usePaintStore.getState().layers.filter((entry) => entry.source?.type === type).length;
}

/** べた塗りレイヤーを足す */
export function addFillLayer(color: string): void {
  insertSourceLayer(
    `べた塗り ${countSourceLayers('fill') + 1}`,
    { type: 'fill', color },
    'べた塗りレイヤー追加',
  );
}

async function decodeImage(data: Blob): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(data);
  try {
    const canvas = createLayerCanvas(bitmap.width, bitmap.height);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
    return canvas;
  } finally {
    bitmap.close();
  }
}

// 絵に収まる大きさで真ん中に置き、そのまま変形を始めて位置と大きさを直せるようにする
function placeImageSource(
  name: string,
  image: HTMLCanvasElement,
  make: (quad: ReturnType<typeof quadFromRect>) => LayerSource,
  label: string,
): boolean {
  const { docWidth, docHeight } = usePaintStore.getState();
  const where = placement(image.width, image.height, docWidth, docHeight);
  const layer = insertSourceLayer(
    name,
    make(quadFromRect(where.x, where.y, where.width, where.height)),
    label,
  );
  if (!layer) {
    return false;
  }
  usePaintStore.getState().requestTransform(wholePixels(where, docWidth, docHeight));
  return true;
}

function baseName(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '') || '画像';
}

/**
 * 画像素材レイヤーを足す。画像は縮めずに持ち、置き方だけを変えられるようにする
 *
 * @param file 画像ファイル
 * @returns 置けたら true
 */
export async function addImageMaterialLayer(file: File): Promise<boolean> {
  const image = await decodeImage(file);
  return placeImageSource(
    baseName(file.name),
    image,
    (quad) => ({ type: 'image', image, quad, fileName: file.name }),
    '画像素材レイヤー追加',
  );
}

const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'];

function mimeOf(path: string): string {
  const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  if (extension === 'jpg' || extension === 'jpeg') {
    return 'image/jpeg';
  }
  return `image/${extension}`;
}

async function readImageFile(path: string): Promise<HTMLCanvasElement> {
  const { readFile } = await import('@tauri-apps/plugin-fs');
  const bytes = await readFile(path);
  return decodeImage(new Blob([bytes], { type: mimeOf(path) }));
}

/** 読み込み元のパスを覚えておけるか。アプリ版だけがパスを扱える */
export function canLinkFiles(): boolean {
  return isTauri();
}

/**
 * アプリ版で、ファイルを選んでファイルオブジェクトレイヤーを足す
 *
 * @returns 置けたら true。選ぶのをやめたときは false
 */
export async function pickFileObjectLayer(): Promise<boolean> {
  const { open } = await import('@tauri-apps/plugin-dialog');
  const picked = await open({
    multiple: false,
    directory: false,
    filters: [{ name: '画像', extensions: IMAGE_EXTENSIONS }],
  });
  if (typeof picked !== 'string') {
    return false;
  }
  const image = await readImageFile(picked);
  const fileName = fileNameOfPath(picked);
  return placeImageSource(
    baseName(fileName),
    image,
    (quad) => ({ type: 'file', image, quad, filePath: picked, fileName }),
    'ファイルオブジェクトレイヤー追加',
  );
}

/**
 * ブラウザ版で、選んだファイルからファイルオブジェクトレイヤーを足す。
 * ブラウザでは元のパスが分からないので、画像を埋め込んだまま扱う
 */
export async function addFileObjectLayerFromFile(file: File): Promise<boolean> {
  const image = await decodeImage(file);
  return placeImageSource(
    baseName(file.name),
    image,
    (quad) => ({ type: 'file', image, quad, filePath: null, fileName: file.name }),
    'ファイルオブジェクトレイヤー追加',
  );
}

// 元になるものを差し替えて描き直し、元に戻せるように履歴へ積む
function replaceSource(layer: LayerData, after: LayerSource | undefined, label: string): void {
  const before = layer.source;
  const ctx = layer.canvas.getContext('2d', { willReadFrequently: true })!;
  const beforePixels = ctx.getImageData(0, 0, layer.canvas.width, layer.canvas.height);
  if (after) {
    renderLayerSource(layer.canvas, after);
  }
  const afterPixels = ctx.getImageData(0, 0, layer.canvas.width, layer.canvas.height);
  const apply = (source: LayerSource | undefined, pixels: ImageData) => {
    layer.canvas.getContext('2d')!.putImageData(pixels, 0, 0);
    usePaintStore.getState().updateLayer(layer.id, { source });
  };
  apply(after, afterPixels);
  history.push({
    label,
    bytes: beforePixels.data.byteLength + afterPixels.data.byteLength,
    undo: () => apply(before, beforePixels),
    redo: () => apply(after, afterPixels),
  });
}

/**
 * ファイルオブジェクトレイヤーを、読み込み元のファイルから読み込み直す。
 * 置き方（四隅）はそのまま残す
 *
 * @returns 読み込めたら true
 */
export async function reloadFileObject(layer: LayerData): Promise<boolean> {
  const source = layer.source;
  if (source?.type !== 'file' || !source.filePath || !isTauri()) {
    return false;
  }
  const image = await readImageFile(source.filePath);
  const next: FileSource = { ...source, image };
  replaceSource(layer, next, 'ファイルオブジェクトを再読み込み');
  return true;
}

/** べた塗りの色を変える。色を選んでいる間に何度も呼ばれるので、履歴には積まない */
export function setFillColor(layer: LayerData, color: string): void {
  if (layer.source?.type !== 'fill') {
    return;
  }
  const source: LayerSource = { type: 'fill', color };
  renderLayerSource(layer.canvas, source);
  usePaintStore.getState().updateLayer(layer.id, { source });
}

/** 元になるものを手放し、ふつうの絵のレイヤーにする。絵はそのまま残る */
export function rasterizeSourceLayer(layer: LayerData): void {
  if (!layer.source) {
    return;
  }
  replaceSource(layer, undefined, 'レイヤーをラスタライズ');
}
