/**
 * コピー・貼り付けで扱う中身の取り出し。
 *
 * ここではブラウザから受け取ったものを見るだけで、レイヤーを足したり
 * 履歴へ積んだりはしない。判断の規則をテストで確かめられるようにするため
 */

import type { SelectionState } from './selection';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * 受け取ったものから画像を探す。
 *
 * 画像とテキストが両方入っていることがある（表計算ソフトからの貼り付けなど）。
 * 絵を描くための道具なので、画像があればそちらを優先する
 */
export function findImageFile(data: DataTransfer | null): File | null {
  if (!data) {
    return null;
  }
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) {
        return file;
      }
    }
  }
  // items から取れない環境のために、files も見る
  for (const file of Array.from(data.files ?? [])) {
    if (file.type.startsWith('image/')) {
      return file;
    }
  }
  return null;
}

/** 受け取ったものから文字を取り出す。中身が無ければ null */
export function findText(data: DataTransfer | null): string | null {
  if (!data) {
    return null;
  }
  const text = data.getData('text/plain');
  return text.trim() === '' ? null : text;
}

/** 切り出す範囲を決める。選択範囲があればそこ、無ければ絵の全体 */
export function regionOf(
  selection: SelectionState | null,
  docWidth: number,
  docHeight: number,
): Rect {
  if (!selection) {
    return { x: 0, y: 0, width: docWidth, height: docHeight };
  }
  const x = Math.max(0, Math.floor(selection.bounds.x));
  const y = Math.max(0, Math.floor(selection.bounds.y));
  const right = Math.min(docWidth, Math.ceil(selection.bounds.x + selection.bounds.width));
  const bottom = Math.min(docHeight, Math.ceil(selection.bounds.y + selection.bounds.height));
  return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) };
}

/**
 * レイヤーから、コピーする部分だけを切り出す。
 *
 * 選択範囲があるときは、その形に沿って切り抜く。四角く切ると、選んでいない
 * ところまで一緒に運んでしまうため
 *
 * @returns 切り出せなければ null（範囲が無い、または全部透明）
 */
export function extractRegion(
  source: HTMLCanvasElement,
  selection: SelectionState | null,
  docWidth: number,
  docHeight: number,
): { canvas: HTMLCanvasElement; rect: Rect } | null {
  const rect = regionOf(selection, docWidth, docHeight);
  if (rect.width <= 0 || rect.height <= 0) {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = rect.width;
  canvas.height = rect.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, -rect.x, -rect.y);
  if (selection) {
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(selection.canvas, -rect.x, -rect.y);
    ctx.globalCompositeOperation = 'source-over';
  }
  if (isBlank(ctx, rect.width, rect.height)) {
    return null;
  }
  return { canvas, rect };
}

/**
 * 透明な画素しかないかを調べる。
 *
 * 何も無いところをコピーしても空の画像が渡るだけなので、その場合は
 * 「コピーするものがありません」と伝えたい
 */
export function isBlank(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  const { data } = ctx.getImageData(0, 0, width, height);
  // 端から順に見て、透明でない画素が 1 つでもあれば中身がある
  for (let index = 3; index < data.length; index += 4) {
    if (data[index] !== 0) {
      return false;
    }
  }
  return true;
}

/**
 * 貼り付けた画像を絵のどこへ置くかを決める。
 *
 * 絵より大きければ収まるまで縮める。中央に置くのは、どこへ来たか
 * すぐ分かるようにするため
 */
export function placement(
  imageWidth: number,
  imageHeight: number,
  docWidth: number,
  docHeight: number,
): Rect {
  const scale = Math.min(1, docWidth / imageWidth, docHeight / imageHeight);
  const width = imageWidth * scale;
  const height = imageHeight * scale;
  return { x: (docWidth - width) / 2, y: (docHeight - height) / 2, width, height };
}

/**
 * 端数のある四角を、外側の整数の枠へ広げる。
 *
 * 変形はここで作った大きさの画布へ絵を写すので、端数のままだと
 * 右端と下端が半画素ぶん欠ける
 */
export function wholePixels(rect: Rect, docWidth: number, docHeight: number): Rect {
  const x = Math.max(0, Math.floor(rect.x));
  const y = Math.max(0, Math.floor(rect.y));
  const right = Math.min(docWidth, Math.ceil(rect.x + rect.width));
  const bottom = Math.min(docHeight, Math.ceil(rect.y + rect.height));
  return { x, y, width: Math.max(1, right - x), height: Math.max(1, bottom - y) };
}
