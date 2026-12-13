/**
 * ページ一覧の並べ替えの決まりごと。
 *
 * ここではキャンバスに触らず、id と名前だけを持つ配列を受け取って新しい配列を
 * 返す。追加・複製・削除・移動の規則を、絵を用意せずに試験で確かめられるように
 * するため。
 *
 * ページの中身（レイヤーや大きさ）を作るのは store の側の仕事にしてある
 */

export interface PageLike {
  id: string;
  name: string;
}

/** page-1 の形で、まだ使われていない id を作る */
export function nextPageId(pages: readonly PageLike[]): string {
  const used = new Set(pages.map((page) => page.id));
  let candidate = pages.length + 1;
  while (used.has(`page-${candidate}`)) {
    candidate += 1;
  }
  return `page-${candidate}`;
}

/**
 * 「ページ 3」の形で、まだ使われていない名前を作る。
 *
 * 並びの位置ではなく空いている番号から付ける。位置で付けると、間に足したときに
 * 既にある名前とぶつかってしまう
 */
export function nextPageName(pages: readonly PageLike[]): string {
  const used = new Set(pages.map((page) => page.name));
  let candidate = pages.length + 1;
  while (used.has(`ページ ${candidate}`)) {
    candidate += 1;
  }
  return `ページ ${candidate}`;
}

/**
 * 複製したページの名前。「ページ 2」なら「ページ 2 の複製」にする。
 * それも使われていたら、末尾に番号を足していく
 */
export function duplicatePageName(pages: readonly PageLike[], sourceName: string): string {
  const used = new Set(pages.map((page) => page.name));
  const base = `${sourceName} の複製`;
  if (!used.has(base)) {
    return base;
  }
  let suffix = 2;
  while (used.has(`${base} ${suffix}`)) {
    suffix += 1;
  }
  return `${base} ${suffix}`;
}

export function pageIndexOf(pages: readonly PageLike[], id: string): number {
  return pages.findIndex((page) => page.id === id);
}

/** at の位置へ差し込む。範囲の外は端に寄せる */
export function insertPageAt<T>(pages: readonly T[], page: T, at: number): T[] {
  const next = [...pages];
  next.splice(Math.min(pages.length, Math.max(0, at)), 0, page);
  return next;
}

/**
 * ページを外す。
 *
 * 1 枚も残らなくなる場合は外さない（何も表示できなくなるため）。
 * 外したあとにどのページを選ぶかも一緒に返す。消したページの次を選び、
 * 末尾を消したときは 1 つ前にする
 */
export function removePageFrom<T extends PageLike>(
  pages: readonly T[],
  id: string,
): { pages: T[]; nextActiveId: string } | null {
  if (pages.length <= 1) {
    return null;
  }
  const index = pageIndexOf(pages, id);
  if (index < 0) {
    return null;
  }
  const next = pages.filter((page) => page.id !== id);
  return { pages: next, nextActiveId: next[Math.min(index, next.length - 1)].id };
}

/** ページを toIndex の位置へ移す。範囲の外は端に寄せる */
export function movePageTo<T extends PageLike>(
  pages: readonly T[],
  id: string,
  toIndex: number,
): T[] {
  const from = pageIndexOf(pages, id);
  if (from < 0) {
    return [...pages];
  }
  const bounded = Math.min(pages.length - 1, Math.max(0, toIndex));
  if (bounded === from) {
    return [...pages];
  }
  const next = [...pages];
  const [moved] = next.splice(from, 1);
  next.splice(bounded, 0, moved);
  return next;
}

/**
 * 隣のページの id。端にいるときは折り返さず null を返す。
 * 折り返すと、最後のページで次へ進んだつもりが 1 ページ目に戻って混乱するため
 */
export function neighborPageId(
  pages: readonly PageLike[],
  id: string,
  direction: 1 | -1,
): string | null {
  const index = pageIndexOf(pages, id);
  if (index < 0) {
    return null;
  }
  const target = index + direction;
  return target >= 0 && target < pages.length ? pages[target].id : null;
}
