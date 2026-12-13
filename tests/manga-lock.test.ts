import { describe, expect, it } from 'vitest';
import {
  fileOfPage,
  formatLockLines,
  githubUserOf,
  parseChangedFiles,
  parseLfsLocks,
  planLocks,
} from '@/manga/lock';
import type { PageEntry, TeamMember } from '@/manga/schema';

function page(id: string, file: string, assignee: string | null = null): PageEntry {
  return { id, file, order: 1, spread: false, status: null, assignee };
}

describe('parseLfsLocks', () => {
  it('git lfs locks --json の形を読み取る', () => {
    const locks = parseLfsLocks(
      '[{"id":"12","path":"pages/page-001/source.kra","owner":{"name":"hanako"}}]',
    );
    expect(locks).toEqual([{ id: '12', path: 'pages/page-001/source.kra', owner: 'hanako' }]);
  });

  it('持ち主が分からないものも落とさずに残す', () => {
    expect(parseLfsLocks('[{"id":"1","path":"a.kra"}]')[0].owner).toBe('(不明)');
  });

  it('形の違うものだけを読み飛ばす', () => {
    const locks = parseLfsLocks('[null, {"id":"1"}, {"id":"2","path":"b.kra","owner":{"name":"t"}}]');
    expect(locks.map((lock) => lock.path)).toEqual(['b.kra']);
  });

  it('JSON として読めなければ空にする（一覧全体が見えなくなるより良い）', () => {
    expect(parseLfsLocks('not json')).toEqual([]);
    expect(parseLfsLocks('{}')).toEqual([]);
  });
});

describe('parseChangedFiles', () => {
  it('状態の記号を外してパスだけを拾う', () => {
    expect(parseChangedFiles(' M pages/a.kra\n?? pages/b.kra\nA  pages/c.kra\n')).toEqual([
      'pages/a.kra',
      'pages/b.kra',
      'pages/c.kra',
    ]);
  });

  it('名前が変わったものは変わった後を見る', () => {
    expect(parseChangedFiles('R  old.kra -> new.kra')).toEqual(['new.kra']);
  });

  it('空白を含む名前の引用符を外す', () => {
    expect(parseChangedFiles(' M "pages/夏 の話.kra"')).toEqual(['pages/夏 の話.kra']);
  });

  it('空の出力は空のまま', () => {
    expect(parseChangedFiles('')).toEqual([]);
  });
});

describe('githubUserOf', () => {
  const members: TeamMember[] = [
    { name: '太郎', github: 'taro-example' },
    { name: 'hanako', github: null },
  ];

  it('対応が書いてあれば GitHub のユーザー名にする', () => {
    expect(githubUserOf(members, '太郎')).toBe('taro-example');
  });

  it('対応が無ければ担当名をそのまま使う', () => {
    expect(githubUserOf(members, '未登録')).toBe('未登録');
    expect(githubUserOf(members, 'hanako')).toBe('hanako');
  });

  it('担当がいなければ null', () => {
    expect(githubUserOf(members, null)).toBe(null);
  });
});

describe('planLocks', () => {
  const pages = [page('page-001', 'pages/page-001/source.kra', '太郎'), page('page-002', 'pages/page-002/source.kra')];
  const members: TeamMember[] = [{ name: '太郎', github: 'taro-example' }];

  it('誰も持っていないページは空きとして返す', () => {
    const report = planLocks(pages, [], [], 'me');
    expect(report.pages[1].heldBy).toBe(null);
    expect(report.pages[1].warning).toBe(null);
  });

  it('自分が持っているページを見分ける', () => {
    const locks = [{ id: '1', path: 'pages/page-002/source.kra', owner: 'me' }];
    const report = planLocks(pages, locks, ['pages/page-002/source.kra'], 'me');
    expect(report.pages[1].mine).toBe(true);
    expect(report.pages[1].warning).toBe(null);
  });

  it('他人が持っているページを直していたら警告する', () => {
    const locks = [{ id: '1', path: 'pages/page-002/source.kra', owner: 'someone' }];
    const report = planLocks(pages, locks, ['pages/page-002/source.kra'], 'me');
    expect(report.pages[1].warning).toContain('someone');
    expect(report.pages[1].warning).toContain('消えます');
  });

  it('占有せずに直していたら警告する', () => {
    const report = planLocks(pages, [], ['pages/page-002/source.kra'], 'me');
    expect(report.pages[1].warning).toContain('manga lock');
  });

  it('担当と持ち主が食い違っていたら知らせる（止めるほどではないので note）', () => {
    const locks = [{ id: '1', path: 'pages/page-001/source.kra', owner: 'jiro' }];
    const report = planLocks(pages, locks, [], 'me', members);
    expect(report.pages[0].warning).toBe(null);
    expect(report.pages[0].note).toContain('太郎');
    expect(report.pages[0].note).toContain('jiro');
  });

  it('担当の GitHub 名で持っていれば食い違いにしない', () => {
    const locks = [{ id: '1', path: 'pages/page-001/source.kra', owner: 'taro-example' }];
    expect(planLocks(pages, locks, [], 'me', members).pages[0].note).toBe(null);
  });

  it('自分が持ったままなら手放すよう促す。ただし止めはしない', () => {
    const locks = [{ id: '1', path: 'pages/page-002/source.kra', owner: 'me' }];
    const state = planLocks(pages, locks, [], 'me').pages[1];
    expect(state.warning).toBe(null);
    expect(state.note).toContain('unlock');
  });

  it('ページ一覧に無いのに占有されているファイルを分けて返す', () => {
    const locks = [{ id: '9', path: 'materials/tone.psd', owner: 'someone' }];
    const report = planLocks(pages, locks, [], 'me');
    expect(report.strayLocks.map((lock) => lock.path)).toEqual(['materials/tone.psd']);
  });

  it('パスの書き方が違っても同じファイルとして扱う', () => {
    const locks = [{ id: '1', path: 'pages/page-001/source.kra', owner: 'me' }];
    const report = planLocks(
      [page('page-001', './pages/page-001/source.kra')],
      locks,
      [],
      'me',
    );
    expect(report.pages[0].mine).toBe(true);
    expect(report.strayLocks).toEqual([]);
  });
});

describe('fileOfPage', () => {
  it('ページ id からファイルを引く', () => {
    const pages = [page('page-001', 'a.kra')];
    expect(fileOfPage(pages, 'page-001')).toBe('a.kra');
    expect(fileOfPage(pages, 'page-999')).toBe(null);
  });
});

describe('formatLockLines', () => {
  it('持ち主と担当、手元の変更を 1 行にまとめる', () => {
    const report = planLocks(
      [page('page-001', 'a.kra', '太郎')],
      [{ id: '1', path: 'a.kra', owner: 'me' }],
      ['a.kra'],
      'me',
    );
    const line = formatLockLines(report)[0];
    expect(line).toContain('page-001');
    expect(line).toContain('自分');
    expect(line).toContain('手元に変更あり');
    expect(line).toContain('担当 太郎');
  });

  it('空きのページは印を付けない', () => {
    const report = planLocks([page('page-001', 'a.kra')], [], [], 'me');
    expect(formatLockLines(report)[0]).toContain('空き');
    expect(formatLockLines(report)[0]).not.toContain('[');
  });
});
