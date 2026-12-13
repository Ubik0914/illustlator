/**
 * ページ一覧の操作。
 *
 * ここではファイルを触らず、ページの配列を受け取って新しい配列を返すだけにする。
 * 追加・削除・並び替えの規則をテストで確かめられるようにするため。
 *
 * 構成が変わったあとは order を 1 から振り直す。order は実質そのままページ番号
 * なので、間が飛んでいると読みにくく、書き出しやノンブルの計算も面倒になるため
 */

import type { PageEntry } from './schema';
import { pageSourcePath } from './scaffold';

export type PageOpResult =
  | { ok: true; pages: PageEntry[]; message: string }
  | { ok: false; pages: null; message: string };

function fail(message: string): PageOpResult {
  return { ok: false, pages: null, message };
}

/** order を 1 から振り直す。並びは配列の順そのもの */
function renumber(pages: PageEntry[]): PageEntry[] {
  return pages.map((page, index) => ({ ...page, order: index + 1 }));
}

function indexOf(pages: PageEntry[], id: string): number {
  return pages.findIndex((page) => page.id === id);
}

/** page-001 の形で、まだ使われていない id を作る */
export function nextPageId(pages: PageEntry[]): string {
  let max = 0;
  for (const page of pages) {
    const matched = /^page-(\d+)$/.exec(page.id);
    if (matched) {
      max = Math.max(max, Number(matched[1]));
    }
  }
  // 既存が page-001 の形でなくても、必ず空いている番号まで進める
  let candidate = max + 1;
  const used = new Set(pages.map((page) => page.id));
  while (used.has(`page-${String(candidate).padStart(3, '0')}`)) {
    candidate += 1;
  }
  return `page-${String(candidate).padStart(3, '0')}`;
}

/** 原稿ファイルの拡張子。分からなければ kra とする */
function extensionOf(file: string): string {
  const matched = /\.([a-zA-Z0-9]+)$/.exec(file);
  return matched ? matched[1] : 'kra';
}

export interface AddPageOptions {
  id?: string;
  /** 1 から数えた挿入位置。省略すると末尾 */
  at?: number;
  spread?: boolean;
  extension?: string;
}

export function addPage(pages: PageEntry[], options: AddPageOptions = {}): PageOpResult {
  const id = options.id ?? nextPageId(pages);
  if (indexOf(pages, id) >= 0) {
    return fail(`すでに同じ id のページがあります: ${id}`);
  }
  const entry: PageEntry = {
    id,
    file: pageSourcePath(id, options.extension ?? 'kra'),
    order: 0,
    spread: options.spread ?? false,
    status: null,
    assignee: null,
  };
  const at = options.at === undefined ? pages.length : options.at - 1;
  if (at < 0 || at > pages.length) {
    return fail(`位置は 1 から ${pages.length + 1} の間で指定してください`);
  }
  const next = [...pages];
  next.splice(at, 0, entry);
  return { ok: true, pages: renumber(next), message: `${id} を ${at + 1} ページ目に追加しました` };
}

export function removePage(pages: PageEntry[], id: string): PageOpResult {
  const index = indexOf(pages, id);
  if (index < 0) {
    return fail(`ページが見つかりません: ${id}`);
  }
  const next = pages.filter((page) => page.id !== id);
  return {
    ok: true,
    pages: renumber(next),
    // 原稿ファイルは消さない。取り違えて消すと元に戻せないため
    message: `${id} を一覧から外しました（原稿ファイルは残しています）`,
  };
}

export function duplicatePage(pages: PageEntry[], id: string, newId?: string): PageOpResult {
  const index = indexOf(pages, id);
  if (index < 0) {
    return fail(`ページが見つかりません: ${id}`);
  }
  const source = pages[index];
  const id2 = newId ?? nextPageId(pages);
  if (indexOf(pages, id2) >= 0) {
    return fail(`すでに同じ id のページがあります: ${id2}`);
  }
  const copy: PageEntry = {
    ...source,
    id: id2,
    file: pageSourcePath(id2, extensionOf(source.file)),
    order: 0,
  };
  const next = [...pages];
  next.splice(index + 1, 0, copy);
  return {
    ok: true,
    pages: renumber(next),
    // 一覧に足すだけ。原稿の中身は利用者が複製する
    message: `${id} の設定を写して ${id2} を作りました（原稿ファイルは別途用意してください）`,
  };
}

/** position は 1 から数えた移動先 */
export function movePage(pages: PageEntry[], id: string, position: number): PageOpResult {
  const index = indexOf(pages, id);
  if (index < 0) {
    return fail(`ページが見つかりません: ${id}`);
  }
  if (!Number.isInteger(position) || position < 1 || position > pages.length) {
    return fail(`位置は 1 から ${pages.length} の間で指定してください`);
  }
  const next = [...pages];
  const [moved] = next.splice(index, 1);
  next.splice(position - 1, 0, moved);
  return { ok: true, pages: renumber(next), message: `${id} を ${position} ページ目へ移しました` };
}

export function setSpread(pages: PageEntry[], id: string, spread: boolean): PageOpResult {
  const index = indexOf(pages, id);
  if (index < 0) {
    return fail(`ページが見つかりません: ${id}`);
  }
  const next = pages.map((page) => (page.id === id ? { ...page, spread } : page));
  return { ok: true, pages: next, message: `${id} を${spread ? '見開き' : '単ページ'}にしました` };
}

export function setStatus(
  pages: PageEntry[],
  id: string,
  status: string | null,
  allowed?: string[],
): PageOpResult {
  const index = indexOf(pages, id);
  if (index < 0) {
    return fail(`ページが見つかりません: ${id}`);
  }
  if (status !== null && allowed && !allowed.includes(status)) {
    return fail(`project.statuses にない状態です: ${status}（使えるのは ${allowed.join(' / ')}）`);
  }
  const next = pages.map((page) => (page.id === id ? { ...page, status } : page));
  return {
    ok: true,
    pages: next,
    message: status === null ? `${id} の状態を外しました` : `${id} を ${status} にしました`,
  };
}

export function setAssignee(pages: PageEntry[], id: string, assignee: string | null): PageOpResult {
  const index = indexOf(pages, id);
  if (index < 0) {
    return fail(`ページが見つかりません: ${id}`);
  }
  const next = pages.map((page) => (page.id === id ? { ...page, assignee } : page));
  return {
    ok: true,
    pages: next,
    message: assignee === null ? `${id} の担当を外しました` : `${id} の担当を ${assignee} にしました`,
  };
}

export interface PageSummary {
  total: number;
  spreads: number;
  /** 状態ごとの数。状態が付いていないものは未設定として数える */
  byStatus: { status: string; count: number }[];
  unassigned: number;
}

export function summarize(pages: PageEntry[], statuses: string[]): PageSummary {
  const counts = new Map<string, number>();
  for (const status of statuses) {
    counts.set(status, 0);
  }
  let unset = 0;
  for (const page of pages) {
    if (page.status === null) {
      unset += 1;
      continue;
    }
    counts.set(page.status, (counts.get(page.status) ?? 0) + 1);
  }
  const byStatus = [...counts.entries()].map(([status, count]) => ({ status, count }));
  if (unset > 0) {
    byStatus.push({ status: '(未設定)', count: unset });
  }
  return {
    total: pages.length,
    spreads: pages.filter((page) => page.spread).length,
    byStatus,
    unassigned: pages.filter((page) => page.assignee === null).length,
  };
}
