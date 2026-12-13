/**
 * ページの占有（ロック）。
 *
 * 原稿は画像なので、同じページを 2 人が同時に直すと後から出した方の絵が
 * 消える。文字と違って途中で混ぜられないため、直す前に「いま自分が持つ」と
 * 宣言してもらう。宣言そのものは Git LFS のファイルロックに任せ、ここでは
 * その結果をページ一覧と突き合わせるだけにしてある。
 *
 * git を呼ぶ処理は入れない。突き合わせの規則をテストで確かめられるようにするため
 */

import type { PageEntry, TeamMember } from './schema';

/** Git LFS が持っているロック 1 件 */
export interface LfsLock {
  id: string;
  /** リポジトリの根からの相対パス */
  path: string;
  /** 持ち主の名前（GitHub のユーザー名） */
  owner: string;
}

/** ページ 1 枚の占有の様子 */
export interface PageLockState {
  pageId: string;
  file: string;
  assignee: string | null;
  /** 誰が持っているか。誰も持っていなければ null */
  heldBy: string | null;
  /** 自分が持っているか */
  mine: boolean;
  /** 手元で書き換えられているか */
  edited: boolean;
  /** そのまま進めると絵が消えかねないこと。無ければ null */
  warning: string | null;
  /** 気に留めておくとよいこと。止めるほどではない。無ければ null */
  note: string | null;
}

export interface LockReport {
  pages: PageLockState[];
  /** ページ一覧に無いのにロックされているファイル */
  strayLocks: LfsLock[];
}

/**
 * `git lfs locks --json` の出力を読み取る。
 *
 * 形が違うものは黙って読み飛ばす。ロックの一覧が 1 件おかしいだけで
 * 全部が見えなくなるほうが困るため
 */
export function parseLfsLocks(json: string): LfsLock[] {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) {
    return [];
  }
  const locks: LfsLock[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) {
      continue;
    }
    const record = entry as Record<string, unknown>;
    const path = record.path;
    if (typeof path !== 'string' || path === '') {
      continue;
    }
    const owner = record.owner;
    const name =
      typeof owner === 'object' && owner !== null
        ? (owner as Record<string, unknown>).name
        : undefined;
    locks.push({
      id: typeof record.id === 'string' ? record.id : String(record.id ?? ''),
      path: normalizePath(path),
      owner: typeof name === 'string' && name !== '' ? name : '(不明)',
    });
  }
  return locks;
}

/**
 * `git status --porcelain` の出力から、中身が変わったファイルを拾う。
 *
 * 名前が変わったもの（R）は「変わった後の名前」を見る。直しているのは
 * そちらのファイルのため
 */
export function parseChangedFiles(porcelain: string): string[] {
  const files: string[] = [];
  for (const line of porcelain.split('\n')) {
    if (line.trim() === '') {
      continue;
    }
    // 先頭 2 文字が状態、3 文字目が空白、そのあとがパス
    const body = line.slice(3);
    const arrow = body.indexOf(' -> ');
    const path = arrow >= 0 ? body.slice(arrow + 4) : body;
    files.push(normalizePath(unquote(path)));
  }
  return files;
}

/** git が空白などを含む名前に付ける引用符を外す */
function unquote(path: string): string {
  if (path.length >= 2 && path.startsWith('"') && path.endsWith('"')) {
    return path.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  }
  return path;
}

/** 比較できるようにパスの書き方を揃える */
function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '');
}

/**
 * 担当者に対応する GitHub のユーザー名。
 *
 * pages.yaml の担当は人が読む名前で書くので、ロックの持ち主（GitHub の
 * ユーザー名）とは一致しないことがある。project.yaml の members で
 * 対応付けてもらう。対応が無ければ、担当名をそのまま使う
 */
export function githubUserOf(members: TeamMember[], assignee: string | null): string | null {
  if (assignee === null) {
    return null;
  }
  const found = members.find((member) => member.name === assignee);
  return found?.github ?? assignee;
}

/**
 * ページ一覧・ロック・手元の変更を突き合わせる
 *
 * @param me 自分の GitHub ユーザー名。分からなければ null
 */
export function planLocks(
  pages: PageEntry[],
  locks: LfsLock[],
  changedFiles: string[],
  me: string | null,
  members: TeamMember[] = [],
): LockReport {
  const byPath = new Map(locks.map((lock) => [lock.path, lock]));
  const changed = new Set(changedFiles.map(normalizePath));
  const usedPaths = new Set<string>();

  const states = pages.map((page) => {
    const file = normalizePath(page.file);
    usedPaths.add(file);
    const lock = byPath.get(file) ?? null;
    const heldBy = lock?.owner ?? null;
    const mine = heldBy !== null && me !== null && heldBy === me;
    const edited = changed.has(file);
    return {
      pageId: page.id,
      file,
      assignee: page.assignee,
      heldBy,
      mine,
      edited,
      warning: warningFor({ heldBy, mine, edited }),
      note: noteFor({ heldBy, mine, edited, assignee: page.assignee, members }),
    };
  });

  return {
    pages: states,
    strayLocks: locks.filter((lock) => !usedPaths.has(lock.path)),
  };
}

/** そのまま進めると誰かの絵が消えるもの。CI で止めたいのはこれだけ */
function warningFor(input: { heldBy: string | null; mine: boolean; edited: boolean }): string | null {
  const { heldBy, mine, edited } = input;
  // 他人が持っているページを直している。このまま出すと相手の絵を消してしまう
  if (edited && heldBy !== null && !mine) {
    return `${heldBy} が占有しています。このまま出すと ${heldBy} の直しが消えます`;
  }
  // 誰も持っていないページを直している。途中で誰かが触ると衝突する
  if (edited && heldBy === null) {
    return '占有せずに直しています。manga lock で先に占有してください';
  }
  return null;
}

/**
 * 止めるほどではないが、気に留めてほしいもの。
 *
 * 「占有したまま」は、これから直すところなのか、直し終えたのかを
 * 手元の変更だけでは見分けられない。だから促すだけにしてある
 */
function noteFor(input: {
  heldBy: string | null;
  mine: boolean;
  edited: boolean;
  assignee: string | null;
  members: TeamMember[];
}): string | null {
  const { heldBy, mine, edited, assignee, members } = input;
  // 担当ではない人が持っている。間違えて触っている可能性がある
  const expected = githubUserOf(members, assignee);
  if (heldBy !== null && expected !== null && heldBy !== expected) {
    return `担当は ${assignee}（${expected}）ですが、${heldBy} が占有しています`;
  }
  if (mine && !edited) {
    return '占有したままです。直し終えたら manga unlock で手放してください';
  }
  return null;
}

/** ページ id からファイルを引く。見つからなければ null */
export function fileOfPage(pages: PageEntry[], pageId: string): string | null {
  return pages.find((page) => page.id === pageId)?.file ?? null;
}

/** 人が読む一覧。1 行 1 ページ */
export function formatLockLines(report: LockReport): string[] {
  return report.pages.map((state) => {
    const holder =
      state.heldBy === null ? '空き' : state.mine ? `${state.heldBy}（自分）` : state.heldBy;
    const marks = [state.edited ? '手元に変更あり' : null, state.assignee ? `担当 ${state.assignee}` : null]
      .filter((mark) => mark !== null)
      .join(' / ');
    const head = `  ${state.pageId.padEnd(10)} ${holder}`;
    return marks === '' ? head : `${head}  [${marks}]`;
  });
}
