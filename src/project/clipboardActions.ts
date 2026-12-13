/**
 * コピー・切り取り・貼り付けのふるまい。
 *
 * キーボードからも、編集メニューからも同じことが起きてほしいので、
 * 画面の部品ではなくここにまとめてある。知らせ方だけは呼び出し側で
 * 変わるため、文言を渡す先を引数で受け取る
 */

import {
  extractRegion,
  findImageFile,
  findText,
  regionOf,
  wholePixels,
} from '@/engine/clipboard';
import {
  measureText,
  renderTextLayer,
  textBounds,
  textLayerName,
  type TextContent,
  type TextStyle,
} from '@/engine/text';
import { history, createStrokeEntry } from '@/history/history';
import { addImageLayer } from '@/project/placeImage';
import { usePaintStore, createLayer, isSourceLayer } from '@/state/store';
import { saveColorHistory } from '@/storage/persistence';
import { hsvToHex } from '@/util/color';

/** 短い知らせを画面に出す手段 */
export type Notify = (message: string) => void;

/** いま選んでいる文字の見た目 */
export function currentTextStyle(): TextStyle {
  const state = usePaintStore.getState();
  return {
    color: hsvToHex(state.color),
    fontSize: state.textFontSize,
    fontFamily: state.textFontFamily,
    vertical: state.textVertical,
  };
}

function recordColorUse(): void {
  const state = usePaintStore.getState();
  state.pushColorHistory(hsvToHex(state.color));
  void saveColorHistory(usePaintStore.getState().colorHistory);
}

/** 貼り付けた文字を、絵の中央あたりへ 1 枚のレイヤーとして置く */
export function pasteTextAsLayer(text: string, notify: Notify): void {
  const state = usePaintStore.getState();
  if (state.docWidth === 0) {
    return;
  }
  const layer = createLayer(textLayerName(text), state.docWidth, state.docHeight);
  const ctx = layer.canvas.getContext('2d')!;
  const style = currentTextStyle();
  const size = measureText(ctx, text, style);
  // 中央に置く。縦書きは 1 列目が右端なので、右へ寄せた位置から書き始める
  const x = style.vertical
    ? (state.docWidth + size.width) / 2 - style.fontSize * 1.3
    : (state.docWidth - size.width) / 2;
  // 貼り付けた文字も、テキストツールで書いたものと同じく後から直せるようにする
  const content: TextContent = { ...style, text, x, y: (state.docHeight - size.height) / 2 };
  layer.kind = 'text';
  layer.text = content;
  renderTextLayer(layer.canvas, content);
  const activeIndex = state.layers.findIndex((entry) => entry.id === state.activeLayerId);
  const index = activeIndex >= 0 ? activeIndex + 1 : state.layers.length;
  state.addLayer(layer, index);
  recordColorUse();
  history.push({
    label: '文字を貼り付け',
    bytes: layer.canvas.width * layer.canvas.height * 4,
    undo: () => usePaintStore.getState().removeLayer(layer.id),
    redo: () => usePaintStore.getState().addLayer(layer, index),
  });
  // 書いたところだけを囲んで変形を始める
  const bounds = textBounds(content, (line) => ctx.measureText(line).width);
  usePaintStore.getState().requestTransform(wholePixels(bounds, state.docWidth, state.docHeight));
  notify('文字を貼り付けました');
}

/**
 * コピーする中身を切り出す。
 *
 * 選択範囲があればその形に沿って、無ければレイヤー全体。
 * フォルダーや補正レイヤーは絵を持たないので取れない
 */
export function copyableRegion(): { canvas: HTMLCanvasElement } | null {
  const state = usePaintStore.getState();
  const layer = state.layers.find((entry) => entry.id === state.activeLayerId);
  if (!layer || layer.kind === 'folder' || layer.kind === 'adjustment') {
    return null;
  }
  return extractRegion(layer.canvas, state.selection, state.docWidth, state.docHeight);
}

/** 切り出した部分をクリップボードへ渡す */
function writeImageToClipboard(canvas: HTMLCanvasElement, notify: Notify): void {
  // Safari は「画面に触れた流れ」の中でしか書き込めない。待ってから渡すと
  // その流れが切れるので、中身の用意を約束のまま渡して流れを保つ
  const blob = new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) {
        resolve(result);
      } else {
        reject(new Error('画像にできませんでした'));
      }
    }, 'image/png');
  });
  void navigator.clipboard
    .write([new ClipboardItem({ 'image/png': blob })])
    .then(() => notify('コピーしました'))
    .catch(() => notify('コピーできませんでした（ブラウザに許可されていません）'));
}

/** 選択範囲（無ければレイヤー全体）を消す。切り取りで使う */
function clearCopiedRegion(): void {
  const state = usePaintStore.getState();
  const layer = state.layers.find((entry) => entry.id === state.activeLayerId);
  if (!layer) {
    return;
  }
  const rect = regionOf(state.selection, state.docWidth, state.docHeight);
  if (rect.width <= 0 || rect.height <= 0) {
    return;
  }
  const ctx = layer.canvas.getContext('2d', { willReadFrequently: true })!;
  const before = ctx.getImageData(rect.x, rect.y, rect.width, rect.height);
  if (state.selection) {
    // 選んだ形のぶんだけ消す。四角く消すと選んでいないところまで消えてしまう
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(state.selection.canvas, 0, 0);
    ctx.restore();
  } else {
    ctx.clearRect(rect.x, rect.y, rect.width, rect.height);
  }
  const after = ctx.getImageData(rect.x, rect.y, rect.width, rect.height);
  history.push(
    createStrokeEntry('切り取り', layer.canvas, rect, before, after, () =>
      usePaintStore.getState().bumpRevision(),
    ),
  );
  usePaintStore.getState().bumpRevision();
}

/** いま選んでいるところを画像としてコピーする */
export function copySelection(notify: Notify): void {
  const region = copyableRegion();
  if (!region) {
    notify('コピーするものがありません');
    return;
  }
  writeImageToClipboard(region.canvas, notify);
}

/** コピーしてから、元のところを消す */
export function cutSelection(notify: Notify): void {
  const region = copyableRegion();
  if (!region) {
    notify('切り取るものがありません');
    return;
  }
  writeImageToClipboard(region.canvas, notify);
  const state = usePaintStore.getState();
  const layer = state.layers.find((entry) => entry.id === state.activeLayerId);
  if (layer && isSourceLayer(layer)) {
    // 元の画像から描き直すレイヤーなので、消すところは残してコピーだけにする
    notify('べた塗り・画像素材レイヤーは消せないため、コピーだけしました');
    return;
  }
  clearCopiedRegion();
}

/**
 * 受け取った中身を絵に取り込む
 *
 * @returns 取り込めたら true。中身が無ければ false
 */
export function pasteFromData(data: DataTransfer | null, notify: Notify): boolean {
  const file = findImageFile(data);
  if (file) {
    void addImageLayer(file, file.name.replace(/\.[^.]+$/, '') || '貼り付けた画像')
      .then((placed) => notify(placed ? '画像を貼り付けました' : '貼り付けられませんでした'))
      .catch(() => notify('画像を読み込めませんでした'));
    return true;
  }
  const text = findText(data);
  if (text) {
    pasteTextAsLayer(text, notify);
    return true;
  }
  return false;
}

/**
 * クリップボードから読んで貼り付ける。メニューから選ばれたときに使う。
 *
 * Ctrl+V と違って中身が渡ってこないので、こちらから読みに行く。
 * ブラウザによっては許可を求められるし、断られることもある
 */
export async function pasteFromClipboard(notify: Notify): Promise<void> {
  if (!navigator.clipboard?.read) {
    notify('このブラウザではメニューから貼り付けられません（Ctrl+V を使ってください）');
    return;
  }
  let items: ClipboardItem[];
  try {
    items = await navigator.clipboard.read();
  } catch {
    notify('クリップボードを読めませんでした（Ctrl+V を使ってください）');
    return;
  }
  for (const item of items) {
    const imageType = item.types.find((type) => type.startsWith('image/'));
    if (imageType) {
      const blob = await item.getType(imageType);
      const placed = await addImageLayer(blob, '貼り付けた画像');
      notify(placed ? '画像を貼り付けました' : '貼り付けられませんでした');
      return;
    }
  }
  for (const item of items) {
    if (item.types.includes('text/plain')) {
      const text = (await (await item.getType('text/plain')).text()).trim();
      if (text !== '') {
        pasteTextAsLayer(text, notify);
        return;
      }
    }
  }
  notify('貼り付けるものがありません');
}
