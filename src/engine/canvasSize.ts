export interface Size {
  width: number;
  height: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type AnchorX = 'left' | 'center' | 'right';
export type AnchorY = 'top' | 'middle' | 'bottom';

// 大きさを変えたとき、今ある絵を新しい用紙のどこに残すか
export interface CanvasAnchor {
  x: AnchorX;
  y: AnchorY;
}

export const CENTER_ANCHOR: CanvasAnchor = { x: 'center', y: 'middle' };

export const CANVAS_SIZE_LIMIT = 8000;

/**
 * 今ある絵を新しい用紙のどこへ置くかを、基準の位置から求める。
 *
 * 縮めるときは差が負になり、置く位置も負の方向へずれる。つまり
 * はみ出した側が切り落とされる。基準が「中央」なら両側から均等に切れる
 */
export function anchorOffset(from: Size, to: Size, anchor: CanvasAnchor): { x: number; y: number } {
  const dx = to.width - from.width;
  const dy = to.height - from.height;
  return {
    x: anchor.x === 'left' ? 0 : anchor.x === 'right' ? dx : Math.round(dx / 2),
    y: anchor.y === 'top' ? 0 : anchor.y === 'bottom' ? dy : Math.round(dy / 2),
  };
}

/**
 * 切り抜く範囲を用紙の中へ収める。
 *
 * 範囲は選択範囲から来るので、小数や用紙の外へはみ出した値が入りうる。
 * 外側へ広げる向きに丸めて（左上は切り捨て、右下は切り上げ）、
 * 選んだ部分が欠けないようにする。1 画素も残らない場合は null を返す
 */
export function clampCropRect(rect: Rect, doc: Size): Rect | null {
  const left = Math.max(0, Math.min(doc.width, Math.floor(rect.x)));
  const top = Math.max(0, Math.min(doc.height, Math.floor(rect.y)));
  const right = Math.max(0, Math.min(doc.width, Math.ceil(rect.x + rect.width)));
  const bottom = Math.max(0, Math.min(doc.height, Math.ceil(rect.y + rect.height)));
  const width = right - left;
  const height = bottom - top;
  if (width < 1 || height < 1) {
    return null;
  }
  return { x: left, y: top, width, height };
}

/** 入力された大きさを、扱える範囲へ収める */
export function clampCanvasSize(size: Size): Size {
  return {
    width: Math.min(CANVAS_SIZE_LIMIT, Math.max(1, Math.round(size.width))),
    height: Math.min(CANVAS_SIZE_LIMIT, Math.max(1, Math.round(size.height))),
  };
}
