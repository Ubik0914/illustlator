import { beforeEach, describe, expect, it } from 'vitest';
import {
  duplicatePageName,
  insertPageAt,
  movePageTo,
  neighborPageId,
  nextPageId,
  nextPageName,
  pageIndexOf,
  removePageFrom,
} from '@/engine/pages';
import { usePaintStore, type LayerData, type PageDoc } from '@/state/store';

function page(id: string, name = id): { id: string; name: string } {
  return { id, name };
}

describe('nextPageId', () => {
  it('使われていない id を返す', () => {
    expect(nextPageId([])).toBe('page-1');
    expect(nextPageId([page('page-1')])).toBe('page-2');
  });

  it('番号が飛んでいても、ぶつからない id を返す', () => {
    const ids = [page('page-1'), page('page-5')];
    expect(nextPageId(ids)).toBe('page-3');
    expect(nextPageId([page('page-1'), page('page-2'), page('page-3')])).toBe('page-4');
  });

  it('id の付け方が違っていても必ず空きを探す', () => {
    expect(nextPageId([page('foo'), page('page-2')])).toBe('page-3');
  });
});

describe('nextPageName', () => {
  it('空いている番号から名前を付ける', () => {
    expect(nextPageName([])).toBe('ページ 1');
    expect(nextPageName([page('a', 'ページ 1')])).toBe('ページ 2');
  });

  it('間に足しても、すでにある名前とぶつからない', () => {
    const pages = [page('a', 'ページ 1'), page('b', 'ページ 2'), page('c', 'ページ 3')];
    expect(nextPageName(pages)).toBe('ページ 4');
  });
});

describe('duplicatePageName', () => {
  it('元の名前に「の複製」を付ける', () => {
    expect(duplicatePageName([page('a', '表紙')], '表紙')).toBe('表紙 の複製');
  });

  it('すでに複製があれば番号を足す', () => {
    const pages = [page('a', '表紙'), page('b', '表紙 の複製')];
    expect(duplicatePageName(pages, '表紙')).toBe('表紙 の複製 2');
  });
});

describe('insertPageAt', () => {
  it('指定の位置へ差し込む', () => {
    const pages = [page('a'), page('b')];
    expect(insertPageAt(pages, page('x'), 1).map((p) => p.id)).toEqual(['a', 'x', 'b']);
  });

  it('範囲の外は端に寄せる', () => {
    const pages = [page('a'), page('b')];
    expect(insertPageAt(pages, page('x'), -5).map((p) => p.id)).toEqual(['x', 'a', 'b']);
    expect(insertPageAt(pages, page('x'), 99).map((p) => p.id)).toEqual(['a', 'b', 'x']);
  });
});

describe('removePageFrom', () => {
  it('消したページの次を選ぶ', () => {
    const result = removePageFrom([page('a'), page('b'), page('c')], 'b');
    expect(result?.pages.map((p) => p.id)).toEqual(['a', 'c']);
    expect(result?.nextActiveId).toBe('c');
  });

  it('末尾を消したときは 1 つ前を選ぶ', () => {
    const result = removePageFrom([page('a'), page('b')], 'b');
    expect(result?.nextActiveId).toBe('a');
  });

  it('1 枚しかないときは消せない', () => {
    expect(removePageFrom([page('a')], 'a')).toBeNull();
  });

  it('知らない id では何もしない', () => {
    expect(removePageFrom([page('a'), page('b')], 'z')).toBeNull();
  });
});

describe('movePageTo', () => {
  const pages = [page('a'), page('b'), page('c')];

  it('指定の位置へ移す', () => {
    expect(movePageTo(pages, 'c', 0).map((p) => p.id)).toEqual(['c', 'a', 'b']);
    expect(movePageTo(pages, 'a', 2).map((p) => p.id)).toEqual(['b', 'c', 'a']);
  });

  it('同じ位置なら並びは変わらない', () => {
    expect(movePageTo(pages, 'b', 1).map((p) => p.id)).toEqual(['a', 'b', 'c']);
  });

  it('範囲の外は端に寄せる', () => {
    expect(movePageTo(pages, 'b', -3).map((p) => p.id)).toEqual(['b', 'a', 'c']);
    expect(movePageTo(pages, 'b', 99).map((p) => p.id)).toEqual(['a', 'c', 'b']);
  });
});

describe('neighborPageId', () => {
  const pages = [page('a'), page('b'), page('c')];

  it('前後のページを返す', () => {
    expect(neighborPageId(pages, 'b', 1)).toBe('c');
    expect(neighborPageId(pages, 'b', -1)).toBe('a');
  });

  it('端では折り返さない', () => {
    expect(neighborPageId(pages, 'c', 1)).toBeNull();
    expect(neighborPageId(pages, 'a', -1)).toBeNull();
  });
});

// ---- store 側 ----

function fakeLayer(id: string): LayerData {
  return { id, name: id, opacity: 1, visible: true, canvas: {} as HTMLCanvasElement };
}

function fakePage(id: string, name: string, width = 100, height = 80): PageDoc {
  return {
    id,
    name,
    width,
    height,
    layers: [fakeLayer(`${id}-layer`)],
    activeLayerId: `${id}-layer`,
  };
}

describe('ページの切り替え', () => {
  beforeEach(() => {
    usePaintStore
      .getState()
      .setPages([fakePage('p1', '1 ページ'), fakePage('p2', '2 ページ', 200, 150)], 'p1');
  });

  it('最初のページの中身が読み込まれる', () => {
    const state = usePaintStore.getState();
    expect(state.activePageId).toBe('p1');
    expect(state.docWidth).toBe(100);
    expect(state.layers.map((layer) => layer.id)).toEqual(['p1-layer']);
  });

  it('切り替えると行き先の大きさとレイヤーになる', () => {
    usePaintStore.getState().setActivePage('p2');
    const state = usePaintStore.getState();
    expect(state.docWidth).toBe(200);
    expect(state.docHeight).toBe(150);
    expect(state.layers.map((layer) => layer.id)).toEqual(['p2-layer']);
  });

  // ここが崩れると、ページを行き来しただけで描いた絵が消える
  it('描き足したレイヤーは、往復しても残る', () => {
    usePaintStore.getState().addLayer(fakeLayer('extra'), 1);
    usePaintStore.getState().setActivePage('p2');
    expect(usePaintStore.getState().layers.map((l) => l.id)).toEqual(['p2-layer']);
    usePaintStore.getState().setActivePage('p1');
    expect(usePaintStore.getState().layers.map((l) => l.id)).toEqual(['p1-layer', 'extra']);
  });

  it('知らない id へは切り替えない', () => {
    usePaintStore.getState().setActivePage('missing');
    expect(usePaintStore.getState().activePageId).toBe('p1');
  });
});

describe('ページの追加・複製・削除・移動', () => {
  beforeEach(() => {
    usePaintStore.getState().setPages([fakePage('p1', '1 ページ')], 'p1');
  });

  it('追加したページへそのまま移る', () => {
    usePaintStore.getState().addPage(fakePage('p2', '2 ページ', 300, 200), 1);
    const state = usePaintStore.getState();
    expect(state.pages.map((page) => page.id)).toEqual(['p1', 'p2']);
    expect(state.activePageId).toBe('p2');
    expect(state.docWidth).toBe(300);
  });

  it('追加しても、前のページの中身は残る', () => {
    usePaintStore.getState().addLayer(fakeLayer('extra'), 1);
    usePaintStore.getState().addPage(fakePage('p2', '2 ページ'), 1);
    const saved = usePaintStore.getState().pages.find((page) => page.id === 'p1')!;
    expect(saved.layers.map((l) => l.id)).toEqual(['p1-layer', 'extra']);
  });

  it('複製したページは今のページの次に入る', () => {
    usePaintStore.getState().addPage(fakePage('p2', '2 ページ'), 1);
    usePaintStore.getState().setActivePage('p1');
    usePaintStore.getState().duplicateActivePage(fakePage('p3', '1 ページ の複製'));
    expect(usePaintStore.getState().pages.map((page) => page.id)).toEqual(['p1', 'p3', 'p2']);
  });

  it('見ているページを消すと隣へ移る', () => {
    usePaintStore.getState().addPage(fakePage('p2', '2 ページ'), 1);
    usePaintStore.getState().removePage('p2');
    const state = usePaintStore.getState();
    expect(state.pages.map((page) => page.id)).toEqual(['p1']);
    expect(state.activePageId).toBe('p1');
  });

  it('見ていないページを消しても、見ているページは変わらない', () => {
    usePaintStore.getState().addPage(fakePage('p2', '2 ページ'), 1);
    usePaintStore.getState().removePage('p1');
    const state = usePaintStore.getState();
    expect(state.activePageId).toBe('p2');
    expect(state.pages.map((page) => page.id)).toEqual(['p2']);
  });

  it('最後の 1 枚は消せない', () => {
    usePaintStore.getState().removePage('p1');
    expect(usePaintStore.getState().pages).toHaveLength(1);
  });

  it('並べ替えても、見ているページはそのまま', () => {
    usePaintStore.getState().addPage(fakePage('p2', '2 ページ'), 1);
    usePaintStore.getState().movePage('p2', 0);
    const state = usePaintStore.getState();
    expect(state.pages.map((page) => page.id)).toEqual(['p2', 'p1']);
    expect(state.activePageId).toBe('p2');
  });

  it('名前を変えられる', () => {
    usePaintStore.getState().renamePage('p1', '表紙');
    expect(usePaintStore.getState().pages[0].name).toBe('表紙');
  });

  it('setDocument は 1 ページの絵として開き直す', () => {
    usePaintStore.getState().addPage(fakePage('p2', '2 ページ'), 1);
    usePaintStore.getState().setDocument(50, 40, [fakeLayer('only')], 'only');
    const state = usePaintStore.getState();
    expect(state.pages).toHaveLength(1);
    expect(state.pages[0].name).toBe('ページ 1');
    expect(state.docWidth).toBe(50);
  });

  // キャンバスサイズ変更・トリミングはこちらを通る。
  // setDocument を使うと、ほかのページまで消えてしまう
  it('setPageContent は見ているページだけを差し替え、ほかのページは残す', () => {
    usePaintStore.getState().addPage(fakePage('p2', '2 ページ'), 1);
    usePaintStore.getState().setPageContent(50, 40, [fakeLayer('resized')], 'resized');
    const state = usePaintStore.getState();
    expect(state.pages.map((page) => page.id)).toEqual(['p1', 'p2']);
    expect(state.docWidth).toBe(50);
    expect(state.docHeight).toBe(40);
    const saved = state.pages.find((page) => page.id === 'p2')!;
    expect(saved.width).toBe(50);
    expect(saved.layers.map((l) => l.id)).toEqual(['resized']);
    // 見ていないページは触られない
    expect(state.pages.find((page) => page.id === 'p1')!.width).toBe(100);
  });
});

describe('pageIndexOf', () => {
  it('位置を返し、無ければ -1', () => {
    const pages = [page('a'), page('b')];
    expect(pageIndexOf(pages, 'b')).toBe(1);
    expect(pageIndexOf(pages, 'z')).toBe(-1);
  });
});
