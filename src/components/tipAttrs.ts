// カーソルを乗せたときに機能名を出す吹き出しの、共通の決まりごと。
// data-tip を付けた要素を HoverTipLayer が見つけて表示する
export const TIP_ATTR = 'data-tip';
export const TIP_SIDE_ATTR = 'data-tip-side';

export type TipSide = 'bottom' | 'right';

export interface TipRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface TipSize {
  width: number;
  height: number;
}

export interface HoverTipProps {
  'data-tip': string;
  'data-tip-side'?: TipSide;
  'aria-label'?: string;
}

// 対象の要素と吹き出しの間隔、および画面の端に残す余白
export const TIP_GAP = 8;
export const TIP_MARGIN = 6;

// 絵柄だけのボタン用。吹き出しの文言と読み上げ用の名前を同じにそろえる
export function tip(label: string, side: TipSide = 'bottom'): HoverTipProps {
  return side === 'bottom'
    ? { 'data-tip': label, 'aria-label': label }
    : { 'data-tip': label, 'data-tip-side': side, 'aria-label': label };
}

// 文字が見えている要素に補足を足す用。読み上げ用の名前は元の文字のままにする
export function hint(text: string, side: TipSide = 'bottom'): HoverTipProps {
  return side === 'bottom'
    ? { 'data-tip': text }
    : { 'data-tip': text, 'data-tip-side': side };
}

function clamp(value: number, min: number, max: number): number {
  // 画面がチップより狭いときは min を優先し、はみ出しても左上に寄せる
  return Math.max(min, Math.min(max, value));
}

// 吹き出しを出す位置を決める。ふだんは下に出し、入らなければ反対側にずらして画面内に収める
export function placeHoverTip(
  anchor: TipRect,
  size: TipSize,
  viewport: TipSize,
  side: TipSide = 'bottom',
): { left: number; top: number } {
  const maxLeft = viewport.width - TIP_MARGIN - size.width;
  const maxTop = viewport.height - TIP_MARGIN - size.height;

  if (side === 'right') {
    let left = anchor.left + anchor.width + TIP_GAP;
    if (left > maxLeft) {
      const flipped = anchor.left - TIP_GAP - size.width;
      left = flipped >= TIP_MARGIN ? flipped : maxLeft;
    }
    return {
      left: clamp(left, TIP_MARGIN, maxLeft),
      top: clamp(anchor.top + anchor.height / 2 - size.height / 2, TIP_MARGIN, maxTop),
    };
  }

  let top = anchor.top + anchor.height + TIP_GAP;
  if (top > maxTop) {
    const flipped = anchor.top - TIP_GAP - size.height;
    top = flipped >= TIP_MARGIN ? flipped : maxTop;
  }
  return {
    left: clamp(anchor.left + anchor.width / 2 - size.width / 2, TIP_MARGIN, maxLeft),
    top: clamp(top, TIP_MARGIN, maxTop),
  };
}
