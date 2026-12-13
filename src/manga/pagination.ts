/**
 * ノンブル（通し番号）の割り当て。
 *
 * 番号は原稿に描き込まず、ここで計算して書き出しのときに合成する。こうしておくと
 * 開始番号や位置を変えても原稿ファイルには触らずに済む。
 *
 * ここでは番号と置き場所を決めるだけで、実際に文字を描く処理は書き出し側が受け持つ
 */

import type { Binding, PageEntry, PaginationConfig } from './schema';

/** 紙面のどこに置くか。outer / inner を左右へ解決したあとの形 */
export type ResolvedPosition =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export interface NumberPlacement {
  number: number;
  /** そのページが冊子のどちら側に来るか */
  side: Binding;
  position: ResolvedPosition;
}

export interface PageNumbering {
  pageId: string;
  order: number;
  /** 見開きは 2 ページぶんなので、置き場所も 2 つになる */
  placements: NumberPlacement[];
}

/**
 * 冊子の何枚目がどちら側に来るかを求める。
 *
 * 右綴じなら 1 ページ目が右、次が左…と交互になる。左綴じはその逆
 *
 * @param slot 0 から数えたページの位置
 * @param startPage 1 ページ目が来る側
 */
function sideOf(slot: number, startPage: Binding): Binding {
  const startsRight = startPage === 'right';
  const isEven = slot % 2 === 0;
  if (isEven) {
    return startsRight ? 'right' : 'left';
  }
  return startsRight ? 'left' : 'right';
}

/**
 * outer（綴じの反対側）/ inner（綴じ側）を、実際の左右へ置き換える。
 * center はページの側によらないのでそのまま
 */
export function resolvePosition(
  position: PaginationConfig['position'],
  side: Binding,
): ResolvedPosition {
  const [edge, where] = position.split('-') as ['top' | 'bottom', 'center' | 'outer' | 'inner'];
  if (where === 'center') {
    return `${edge}-center`;
  }
  // 外側はページのある側そのもの。内側はその反対
  const horizontal = where === 'outer' ? side : side === 'left' ? 'right' : 'left';
  return `${edge}-${horizontal}`;
}

/**
 * ページ一覧にノンブルを割り当てる。
 *
 * 見開きは 2 番号を消費する。冊子としては 2 ページぶんの紙面を占めているので、
 * ここで 1 番号にすると以降のページ番号が実物とずれてしまうため。
 * 番号は左右それぞれの外側に 1 つずつ置く
 *
 * pagination.enabled が false でも計算はする。設定を変えたときに何が起きるかを
 * 先に確かめられるようにするため。実際に合成するかどうかは呼び出し側で決める
 *
 * @param pages ページ一覧。order の昇順に並べ替えて扱う
 * @param pagination ノンブルの設定
 * @param startPage 1 ページ目が来る側
 */
export function assignPageNumbers(
  pages: PageEntry[],
  pagination: PaginationConfig,
  startPage: Binding,
): PageNumbering[] {
  const sorted = [...pages].sort((a, b) => a.order - b.order);
  const result: PageNumbering[] = [];
  let slot = 0;

  for (const page of sorted) {
    const slots = page.spread ? [slot, slot + 1] : [slot];
    result.push({
      pageId: page.id,
      order: page.order,
      placements: slots.map((index) => {
        const side = sideOf(index, startPage);
        return {
          number: pagination.startNumber + index,
          side,
          position: resolvePosition(pagination.position, side),
        };
      }),
    });
    slot += slots.length;
  }

  return result;
}

/** 冊子としてのページ数。見開きは 2 ページとして数える */
export function totalPageCount(pages: PageEntry[]): number {
  return pages.reduce((total, page) => total + (page.spread ? 2 : 1), 0);
}
