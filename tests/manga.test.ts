import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import {
  validateProjectConfig,
  validatePages,
  validatePageFiles,
  DEFAULT_STATUSES,
  PAGE_SIZE_PRESETS,
  type PageEntry,
  type PaginationConfig,
  type ProjectConfig,
  type ExportSettings,
} from '@/manga/schema';
import { loadProject, formatIssues } from '@/manga/load';
import { createScaffold, pageSourcePath } from '@/manga/scaffold';
import {
  addPage,
  duplicatePage,
  movePage,
  nextPageId,
  removePage,
  setAssignee,
  setSpread,
  setStatus,
  summarize,
  type PageOpResult,
} from '@/manga/pages';
import { serializePages } from '@/manga/serialize';
import { assignPageNumbers, resolvePosition, totalPageCount } from '@/manga/pagination';
import {
  countByPage,
  groupByPage,
  listCharacters,
  parseStory,
  replaceInStory,
  searchStory,
  textLength,
  validateStory,
} from '@/manga/story';
import {
  BUNDLED_PRESETS,
  bundledPresetNames,
  loadPrinterPreset,
  resolvePrinterPreset,
  serializePrinterPreset,
  validatePrinterPreset,
  type PrinterPreset,
} from '@/manga/printer';
import { inspect } from '@/manga/inspect';
import {
  formatOutputName,
  needsRebuild,
  planExport,
  safeFileName,
  type ExportTask,
} from '@/manga/export';
import { detectImageKind, mmToPt, planPdf } from '@/manga/pdf';

function baseProject() {
  return { project: { title: 'Example Manga' } };
}

/** 誤りの位置だけを取り出す */
function paths(issues: { path: string }[]) {
  return issues.map((issue) => issue.path);
}

describe('validateProjectConfig', () => {
  it('題名だけでも通り、残りは既定値で埋まる', () => {
    const result = validateProjectConfig(baseProject());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.title).toBe('Example Manga');
    expect(result.value.binding).toBe('right');
    expect(result.value.resolution).toBe(600);
    expect(result.value.colorMode).toBe('grayscale');
    expect(result.value.bleedMm).toBe(3);
    expect(result.value.pageSize).toEqual({ name: 'B5', ...PAGE_SIZE_PRESETS.B5 });
  });

  it('題名が無ければ拒否する', () => {
    const result = validateProjectConfig({ project: {} });
    expect(result.ok).toBe(false);
    expect(paths(result.issues)).toContain('project.title');
  });

  it('判型を名前で指定できる', () => {
    const result = validateProjectConfig({ project: { title: 'x', page_size: 'a4' } });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.pageSize).toEqual({ name: 'A4', ...PAGE_SIZE_PRESETS.A4 });
  });

  it('判型を実寸で指定できる', () => {
    const result = validateProjectConfig({
      project: { title: 'x', page_size: { width_mm: 200, height_mm: 280 } },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.pageSize).toEqual({ name: null, widthMm: 200, heightMm: 280 });
  });

  it('未知の判型は拒否する', () => {
    const result = validateProjectConfig({ project: { title: 'x', page_size: 'B7' } });
    expect(result.ok).toBe(false);
    expect(paths(result.issues)).toContain('project.page_size');
  });

  it('綴じ位置と色の指定が想定外なら拒否する', () => {
    const result = validateProjectConfig({
      project: { title: 'x', binding: 'top', color_mode: 'cmyk' },
    });
    expect(result.ok).toBe(false);
    expect(paths(result.issues)).toEqual(
      expect.arrayContaining(['project.binding', 'project.color_mode']),
    );
  });

  it('解像度が範囲外なら拒否する', () => {
    const result = validateProjectConfig({ project: { title: 'x', resolution: 10 } });
    expect(result.ok).toBe(false);
    expect(paths(result.issues)).toContain('project.resolution');
  });

  it('誤りは最初の 1 件で止めず、まとめて返す', () => {
    const result = validateProjectConfig({
      project: { title: '', binding: 'top', resolution: 10, bleed_mm: 999 },
    });
    expect(result.ok).toBe(false);
    expect(result.issues.length).toBeGreaterThanOrEqual(4);
  });

  it('状態名の重複を拒否する', () => {
    const result = validateProjectConfig({
      project: { title: 'x', statuses: ['draft', 'done', 'draft'] },
    });
    expect(result.ok).toBe(false);
    expect(paths(result.issues)).toContain('project.statuses');
  });

  it('ノンブルの設定を読み取れる', () => {
    const result = validateProjectConfig({
      project: { title: 'x' },
      pagination: {
        enabled: true,
        start_number: 3,
        position: 'bottom-outer',
        font_size: 9,
        font_family: 'Noto Sans JP',
      },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.pagination).toEqual({
      enabled: true,
      startNumber: 3,
      position: 'bottom-outer',
      fontSize: 9,
      fontFamily: 'Noto Sans JP',
    });
  });
});

describe('validatePages', () => {
  const page = (over: Record<string, unknown> = {}) => ({
    id: 'page-001',
    file: 'pages/page-001/source.kra',
    order: 1,
    ...over,
  });

  it('ページが無い状態も認める', () => {
    expect(validatePages({ pages: [] }).ok).toBe(true);
    expect(validatePages({}).ok).toBe(true);
  });

  it('order の昇順に並べ替えて返す', () => {
    const result = validatePages({
      pages: [
        page({ id: 'c', order: 3 }),
        page({ id: 'a', order: 1 }),
        page({ id: 'b', order: 2 }),
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.map((entry) => entry.id)).toEqual(['a', 'b', 'c']);
  });

  it('id の重複を拒否する', () => {
    const result = validatePages({ pages: [page({ order: 1 }), page({ order: 2 })] });
    expect(result.ok).toBe(false);
    expect(paths(result.issues)).toContain('pages[1].id');
  });

  it('order の重複を拒否する（順序が決まらないため）', () => {
    const result = validatePages({
      pages: [page({ id: 'a', order: 1 }), page({ id: 'b', order: 1 })],
    });
    expect(result.ok).toBe(false);
    expect(paths(result.issues)).toContain('pages[1].order');
  });

  it('プロジェクトの外を指すパスを拒否する', () => {
    const result = validatePages({ pages: [page({ file: '../../etc/passwd' })] });
    expect(result.ok).toBe(false);
    expect(paths(result.issues)).toContain('pages[0].file');
  });

  it('絶対パスを拒否する', () => {
    const result = validatePages({ pages: [page({ file: '/tmp/source.kra' })] });
    expect(result.ok).toBe(false);
    expect(paths(result.issues)).toContain('pages[0].file');
  });

  it('id に使えない文字を拒否する', () => {
    const result = validatePages({ pages: [page({ id: 'page 001' })] });
    expect(result.ok).toBe(false);
    expect(paths(result.issues)).toContain('pages[0].id');
  });

  it('見開きと担当者を読み取れる', () => {
    const result = validatePages({ pages: [page({ spread: true, assignee: 'alice' })] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value[0].spread).toBe(true);
    expect(result.value[0].assignee).toBe('alice');
  });

  it('定義にない状態名を拒否する', () => {
    const result = validatePages({ pages: [page({ status: 'unknown' })] }, ['draft', 'done']);
    expect(result.ok).toBe(false);
    expect(paths(result.issues)).toContain('pages[0].status');
  });

  it('状態名の一覧を渡さなければ状態は検査しない', () => {
    expect(validatePages({ pages: [page({ status: 'whatever' })] }).ok).toBe(true);
  });
});

describe('validatePageFiles', () => {
  it('原稿ファイルが無いページを報告する', () => {
    const pages = [
      { id: 'a', file: 'pages/a/source.kra', order: 1, spread: false, status: null, assignee: null },
      { id: 'b', file: 'pages/b/source.kra', order: 2, spread: false, status: null, assignee: null },
    ];
    const issues = validatePageFiles(pages, (path) => path === 'pages/a/source.kra');
    expect(issues).toHaveLength(1);
    expect(issues[0].path).toBe('pages[1].file');
  });
});

describe('loadProject', () => {
  const projectYaml = 'project:\n  title: "Example"\n  page_size: B5\n';

  it('YAML から作品を読み込める', () => {
    const pagesYaml = 'pages:\n  - id: page-001\n    file: pages/page-001/source.kra\n    order: 1\n';
    const result = loadProject(projectYaml, pagesYaml);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.config.title).toBe('Example');
    expect(result.value.pages).toHaveLength(1);
  });

  it('pages.yaml が無くても読み込める', () => {
    const result = loadProject(projectYaml);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.pages).toEqual([]);
  });

  it('YAML として壊れていれば、その旨を返す', () => {
    const result = loadProject('project:\n  title: "閉じ忘れ\n');
    expect(result.ok).toBe(false);
    expect(result.issues[0].path).toBe('project.yaml');
  });

  it('project と pages の誤りをまとめて返す', () => {
    const result = loadProject('project: {}\n', 'pages:\n  - id: a\n');
    expect(result.ok).toBe(false);
    expect(paths(result.issues)).toEqual(
      expect.arrayContaining(['project.title', 'pages[0].file', 'pages[0].order']),
    );
  });

  it('誤りを人が読める形にできる', () => {
    const result = loadProject('project: {}\n');
    expect(result.ok).toBe(false);
    expect(formatIssues(result.issues)[0]).toContain('project.title:');
  });
});

describe('createScaffold', () => {
  it('必要なファイルを一式そろえる', () => {
    const files = createScaffold({ title: 'テスト作品' });
    const names = files.map((file) => file.path);
    expect(names).toEqual(
      expect.arrayContaining([
        'project.yaml',
        'pages.yaml',
        'story.md',
        '.gitattributes',
        'README.md',
      ]),
    );
  });

  it('生成した project.yaml と pages.yaml がそのまま検証を通る', () => {
    const files = createScaffold({ title: 'テスト作品', episode: 3, pageSize: 'A5' });
    const project = files.find((file) => file.path === 'project.yaml')!.content;
    const pages = files.find((file) => file.path === 'pages.yaml')!.content;
    const result = loadProject(project, pages);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.config.title).toBe('テスト作品');
    expect(result.value.config.episode).toBe(3);
    expect(result.value.config.pageSize.name).toBe('A5');
  });

  it('原稿を Git LFS へ回す設定を含む', () => {
    const files = createScaffold({ title: 'x' });
    const attributes = files.find((file) => file.path === '.gitattributes')!.content;
    expect(attributes).toContain('*.kra filter=lfs');
    expect(attributes).toContain('*.psd filter=lfs');
    // 設定やセリフはテキストのまま置き、差分を読めるようにする
    expect(attributes).not.toContain('*.yaml filter=lfs');
  });

  it('題名に引用符が含まれても壊れない', () => {
    const files = createProjectWithTitle('He said "hi"');
    expect(files.ok).toBe(true);
  });

  function createProjectWithTitle(title: string) {
    const files = createScaffold({ title });
    const project = files.find((file) => file.path === 'project.yaml')!.content;
    return loadProject(project);
  }
});

describe('pageSourcePath', () => {
  it('ページの原稿の置き場所を組み立てる', () => {
    expect(pageSourcePath('page-001')).toBe('pages/page-001/source.kra');
    expect(pageSourcePath('page-001', 'psd')).toBe('pages/page-001/source.psd');
  });
});

function page(id: string, order: number, extra: Partial<PageEntry> = {}): PageEntry {
  return {
    id,
    file: `pages/${id}/source.kra`,
    order,
    spread: false,
    status: null,
    assignee: null,
    ...extra,
  };
}

const THREE = [page('page-001', 1), page('page-002', 2), page('page-003', 3)];

/** 失敗しないはずの操作の結果からページを取り出す */
function pagesOf(result: PageOpResult): PageEntry[] {
  expect(result.ok).toBe(true);
  return result.pages!;
}

describe('ページ操作 / 追加と削除', () => {
  it('id を省くと空いている番号を割り当てる', () => {
    expect(nextPageId([])).toBe('page-001');
    expect(nextPageId(THREE)).toBe('page-004');
    // 途中が抜けていても、最大値の次から続ける
    expect(nextPageId([page('page-001', 1), page('page-009', 2)])).toBe('page-010');
  });

  it('末尾に足す', () => {
    const result = addPage(THREE);
    const pages = pagesOf(result);
    expect(pages).toHaveLength(4);
    expect(pages[3].id).toBe('page-004');
    expect(pages[3].file).toBe('pages/page-004/source.kra');
  });

  it('位置を指定すると差し込み、order を振り直す', () => {
    const pages = pagesOf(addPage(THREE, { id: 'insert', at: 2 }));
    expect(pages.map((entry) => entry.id)).toEqual(['page-001', 'insert', 'page-002', 'page-003']);
    expect(pages.map((entry) => entry.order)).toEqual([1, 2, 3, 4]);
  });

  it('見開きの指定を引き継ぐ', () => {
    expect(pagesOf(addPage([], { spread: true }))[0].spread).toBe(true);
  });

  it('同じ id は足せない', () => {
    expect(addPage(THREE, { id: 'page-002' }).ok).toBe(false);
  });

  it('範囲外の位置は断る', () => {
    expect(addPage(THREE, { at: 0 }).ok).toBe(false);
    expect(addPage(THREE, { at: 9 }).ok).toBe(false);
    // 末尾のひとつ先までは足せる
    expect(addPage(THREE, { at: 4 }).ok).toBe(true);
  });

  it('削除すると order を詰める', () => {
    const pages = pagesOf(removePage(THREE, 'page-001'));
    expect(pages.map((entry) => entry.id)).toEqual(['page-002', 'page-003']);
    expect(pages.map((entry) => entry.order)).toEqual([1, 2]);
  });

  it('無い id の削除は断る', () => {
    expect(removePage(THREE, 'page-009').ok).toBe(false);
  });

  it('複製は元の次に入り、原稿の置き場所は新しい id のものにする', () => {
    const source = [page('page-001', 1, { spread: true, status: 'draft', assignee: 'aya' })];
    const pages = pagesOf(duplicatePage(source, 'page-001'));
    expect(pages.map((entry) => entry.id)).toEqual(['page-001', 'page-002']);
    expect(pages[1].file).toBe('pages/page-002/source.kra');
    expect(pages[1].spread).toBe(true);
    expect(pages[1].status).toBe('draft');
  });

  it('複製は元の拡張子を保つ', () => {
    const source = [{ ...page('page-001', 1), file: 'pages/page-001/source.psd' }];
    expect(pagesOf(duplicatePage(source, 'page-001'))[1].file).toBe('pages/page-002/source.psd');
  });
});

describe('ページ操作 / 並び替えと属性', () => {
  it('前へ移す', () => {
    const pages = pagesOf(movePage(THREE, 'page-003', 1));
    expect(pages.map((entry) => entry.id)).toEqual(['page-003', 'page-001', 'page-002']);
    expect(pages.map((entry) => entry.order)).toEqual([1, 2, 3]);
  });

  it('後ろへ移す', () => {
    const pages = pagesOf(movePage(THREE, 'page-001', 3));
    expect(pages.map((entry) => entry.id)).toEqual(['page-002', 'page-003', 'page-001']);
  });

  it('範囲外の移動先は断る', () => {
    expect(movePage(THREE, 'page-001', 0).ok).toBe(false);
    expect(movePage(THREE, 'page-001', 4).ok).toBe(false);
  });

  it('見開きを切り替える', () => {
    expect(pagesOf(setSpread(THREE, 'page-002', true))[1].spread).toBe(true);
  });

  it('状態は project.statuses にあるものだけ受け付ける', () => {
    expect(pagesOf(setStatus(THREE, 'page-001', 'draft', DEFAULT_STATUSES))[0].status).toBe('draft');
    expect(setStatus(THREE, 'page-001', 'unknown', DEFAULT_STATUSES).ok).toBe(false);
    // null は「外す」なので、一覧に無くても通す
    expect(pagesOf(setStatus(THREE, 'page-001', null, DEFAULT_STATUSES))[0].status).toBeNull();
  });

  it('担当を付け外しする', () => {
    expect(pagesOf(setAssignee(THREE, 'page-001', 'aya'))[0].assignee).toBe('aya');
    expect(pagesOf(setAssignee(THREE, 'page-001', null))[0].assignee).toBeNull();
  });

  it('元の配列は書き換えない', () => {
    const original = [...THREE];
    removePage(THREE, 'page-001');
    setStatus(THREE, 'page-001', 'draft', DEFAULT_STATUSES);
    expect(THREE).toEqual(original);
    expect(THREE[0].status).toBeNull();
  });
});

describe('ページ操作 / まとめ', () => {
  it('状態ごとの数と、担当が付いていない数を数える', () => {
    const pages = [
      page('page-001', 1, { status: 'draft', assignee: 'aya' }),
      page('page-002', 2, { status: 'draft' }),
      page('page-003', 3, { status: 'done', spread: true }),
      page('page-004', 4),
    ];
    const summary = summarize(pages, ['draft', 'done']);
    expect(summary.total).toBe(4);
    expect(summary.spreads).toBe(1);
    expect(summary.unassigned).toBe(3);
    expect(summary.byStatus).toEqual([
      { status: 'draft', count: 2 },
      { status: 'done', count: 1 },
      { status: '(未設定)', count: 1 },
    ]);
  });

  it('使われていない状態も 0 として並べる', () => {
    expect(summarize([], ['draft', 'done']).byStatus).toEqual([
      { status: 'draft', count: 0 },
      { status: 'done', count: 0 },
    ]);
  });
});

describe('pages.yaml の書き戻し', () => {
  it('もとのファイルの説明書きを残す', () => {
    const existing = '# ページの一覧\n# 並び替えは order で行う\n\npages: []\n';
    const output = serializePages([page('page-001', 1)], existing);
    expect(output).toContain('# ページの一覧');
    expect(output).toContain('# 並び替えは order で行う');
    expect(output).toContain('id: page-001');
  });

  it('中身の無い項目は書かない', () => {
    const output = serializePages([page('page-001', 1)]);
    expect(output).not.toContain('status:');
    expect(output).not.toContain('assignee:');
    expect(output).not.toContain('spread:');
  });

  it('設定されている項目は書く', () => {
    const output = serializePages([
      page('page-001', 1, { spread: true, status: 'draft', assignee: 'aya' }),
    ]);
    expect(output).toContain('spread: true');
    expect(output).toContain('status: draft');
    expect(output).toContain('assignee: aya');
  });

  it('order の順に並べて書く', () => {
    const output = serializePages([page('b', 2), page('a', 1)]);
    expect(output.indexOf('id: a')).toBeLessThan(output.indexOf('id: b'));
  });

  it('書き戻したものを読み直すと同じ内容になる', () => {
    const pages = [page('page-001', 1, { status: 'draft' }), page('page-002', 2, { spread: true })];
    const result = validatePages(parseYaml(serializePages(pages)));
    expect(result.ok).toBe(true);
    expect(result.value).toEqual(pages);
  });

  it('読めないファイルを渡されても書き出せる', () => {
    const output = serializePages([page('page-001', 1)], 'pages: [\n');
    expect(output).toContain('id: page-001');
  });
});

function exportSettings(overrides: Partial<ExportSettings> = {}): ExportSettings {
  return { dir: 'out', naming: '{n:3}_{id}', format: 'png', resolution: null, colorMode: null, ...overrides };
}

function pagination(overrides: Partial<PaginationConfig> = {}): PaginationConfig {
  return {
    enabled: true,
    startNumber: 1,
    position: 'bottom-outer',
    fontSize: 10,
    fontFamily: null,
    ...overrides,
  };
}

describe('ノンブル', () => {
  it('右綴じは 1 ページ目が右、以降は左右交互', () => {
    const numbering = assignPageNumbers(THREE, pagination(), 'right');
    expect(numbering.map((entry) => entry.placements[0].side)).toEqual(['right', 'left', 'right']);
    expect(numbering.map((entry) => entry.placements[0].number)).toEqual([1, 2, 3]);
  });

  it('左綴じは 1 ページ目が左', () => {
    const numbering = assignPageNumbers(THREE, pagination(), 'left');
    expect(numbering.map((entry) => entry.placements[0].side)).toEqual(['left', 'right', 'left']);
  });

  it('開始番号を変えると全ページが付け直される', () => {
    const numbering = assignPageNumbers(THREE, pagination({ startNumber: 5 }), 'right');
    expect(numbering.map((entry) => entry.placements[0].number)).toEqual([5, 6, 7]);
  });

  it('見開きは 2 番号を消費し、置き場所も 2 つになる', () => {
    const pages = [page('page-001', 1), page('page-002', 2, { spread: true }), page('page-003', 3)];
    const numbering = assignPageNumbers(pages, pagination(), 'right');
    expect(numbering[1].placements.map((place) => place.number)).toEqual([2, 3]);
    expect(numbering[1].placements.map((place) => place.side)).toEqual(['left', 'right']);
    // 見開きのあとは 2 つ進んだ番号になる
    expect(numbering[2].placements[0].number).toBe(4);
  });

  it('冊子としてのページ数は見開きを 2 と数える', () => {
    expect(totalPageCount([page('a', 1), page('b', 2, { spread: true })])).toBe(3);
  });

  it('outer は綴じの反対側、inner は綴じ側に置く', () => {
    expect(resolvePosition('bottom-outer', 'right')).toBe('bottom-right');
    expect(resolvePosition('bottom-outer', 'left')).toBe('bottom-left');
    expect(resolvePosition('bottom-inner', 'right')).toBe('bottom-left');
    expect(resolvePosition('top-inner', 'left')).toBe('top-right');
  });

  it('center はページの側によらない', () => {
    expect(resolvePosition('bottom-center', 'left')).toBe('bottom-center');
    expect(resolvePosition('top-center', 'right')).toBe('top-center');
  });

  it('無効でも計算はする（設定を変える前に確かめられるように）', () => {
    expect(assignPageNumbers(THREE, pagination({ enabled: false }), 'right')).toHaveLength(3);
  });
});

const STORY = `# セリフ

この file の説明。ここは読み飛ばされる。

## page-001

A: 今日は帰らない。
B: どうして？
夕暮れの教室

## page-002

A: 行こう。
`;

describe('セリフの読み取り', () => {
  it('ページごとに、発言者とセリフを読み取る', () => {
    const { lines, issues } = parseStory(STORY);
    expect(issues).toEqual([]);
    expect(lines).toHaveLength(4);
    expect(lines[0]).toMatchObject({ pageId: 'page-001', character: 'A', text: '今日は帰らない。' });
    expect(lines[3]).toMatchObject({ pageId: 'page-002', character: 'A', text: '行こう。' });
  });

  it('発言者のない行はト書きとして扱う', () => {
    const { lines } = parseStory(STORY);
    expect(lines[2]).toMatchObject({ character: null, text: '夕暮れの教室' });
  });

  it('句読点を含む長い前置きは発言者にしない', () => {
    const { lines } = parseStory('## p1\n\n夕方、誰もいない教室: 窓が開いている\n');
    expect(lines[0].character).toBeNull();
    expect(lines[0].text).toBe('夕方、誰もいない教室: 窓が開いている');
  });

  it('全角のコロンも区切りとして読む', () => {
    expect(parseStory('## p1\n\nA：行こう。\n').lines[0]).toMatchObject({
      character: 'A',
      text: '行こう。',
    });
  });

  it('同じページの見出しが離れて二度あれば誤りにする', () => {
    const { issues } = parseStory('## p1\n\nA: あ\n\n## p2\n\n## p1\n\nB: い\n');
    expect(issues).toHaveLength(1);
    expect(issues[0].message).toContain('p1');
  });

  it('何行目かを覚えておく', () => {
    expect(parseStory(STORY).lines[0].line).toBe(7);
  });
});

describe('セリフとページの照合', () => {
  const pages = [page('page-001', 1), page('page-002', 2)];

  it('実在するページだけなら通る', () => {
    expect(validateStory(parseStory(STORY).lines, pages)).toEqual([]);
  });

  it('pages.yaml に無いページを指していたら報告する', () => {
    const { lines } = parseStory('## page-009\n\nA: あ\nB: い\n');
    const issues = validateStory(lines, pages);
    // 同じページは何行あっても 1 件にまとめる
    expect(issues).toHaveLength(1);
    expect(issues[0].message).toContain('page-009');
  });

  it('ページを並び替えてもセリフの対応は崩れない', () => {
    const { lines } = parseStory(STORY);
    const moved = movePage(pages, 'page-002', 1);
    expect(moved.ok).toBe(true);
    const grouped = groupByPage(lines, moved.pages!);
    // 並びは入れ替わるが、どのページに何のセリフが付くかは変わらない
    expect(grouped.map((entry) => entry.pageId)).toEqual(['page-002', 'page-001']);
    expect(grouped[0].lines.map((line) => line.text)).toEqual(['行こう。']);
    expect(grouped[1].lines).toHaveLength(3);
  });

  it('セリフの無いページも空として並べる', () => {
    const grouped = groupByPage([], pages);
    expect(grouped).toEqual([
      { pageId: 'page-001', lines: [] },
      { pageId: 'page-002', lines: [] },
    ]);
  });
});

describe('セリフの集計と検索', () => {
  const { lines } = parseStory(STORY);

  it('発言者ごとに数と文字数をまとめ、多い順に並べる', () => {
    const characters = listCharacters(lines);
    expect(characters[0]).toEqual({ character: 'A', count: 2, characters: 12 });
    expect(characters.map((entry) => entry.character)).toEqual(['A', 'B', null]);
  });

  it('文字数は空白を数えない', () => {
    expect(textLength('あ い　う')).toBe(3);
  });

  it('ページごとの文字数と、いちばん長いセリフを出す', () => {
    const counts = countByPage(lines);
    expect(counts[0]).toEqual({ pageId: 'page-001', lines: 3, characters: 19, longest: 8 });
    expect(counts[1].longest).toBe(4);
  });

  it('セリフと発言者名の両方から探す', () => {
    expect(searchStory(lines, '帰らない')).toHaveLength(1);
    expect(searchStory(lines, 'B')).toHaveLength(1);
    expect(searchStory(lines, 'いない')).toHaveLength(0);
  });
});

describe('セリフの置き換え', () => {
  it('本文だけを置き換え、見出しや説明はそのまま残す', () => {
    const { text, replaced } = replaceInStory(STORY, '帰らない', '帰らないよ');
    expect(replaced).toBe(1);
    expect(text).toContain('A: 今日は帰らないよ。');
    expect(text).toContain('# セリフ');
    expect(text).toContain('## page-001');
  });

  it('発言者の名前は変えない', () => {
    const { text, replaced } = replaceInStory('## p1\n\nA: Aだよ\n', 'A', 'B');
    expect(replaced).toBe(1);
    expect(text).toContain('A: Bだよ');
  });

  it('最初の見出しより前は触らない', () => {
    const { replaced } = replaceInStory('# セリフ\n\n説明の帰らない\n\n## p1\n', '帰らない', 'x');
    expect(replaced).toBe(0);
  });

  it('見つからなければ何も変えない', () => {
    const { text, replaced } = replaceInStory(STORY, 'いない語', 'x');
    expect(replaced).toBe(0);
    expect(text).toBe(STORY);
  });

  it('同じ行に何度出てきても数える', () => {
    const { replaced } = replaceInStory('## p1\n\nA: あああ\n', 'あ', 'い');
    expect(replaced).toBe(3);
  });
});

const PRESET_YAML = `printer:
  name: my-printer
  trim_size: B5
  bleed_mm: 3
  resolution: 600
  color_mode: monochrome
  page_count_multiple: 4
  min_pages: 4
  file_extensions: [.psd, TIF]
`;

describe('印刷所プリセット', () => {
  it('YAML から読み取れる', () => {
    const result = loadPrinterPreset(PRESET_YAML);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.name).toBe('my-printer');
    expect(result.value.trimSize).toEqual({ name: 'B5', ...PAGE_SIZE_PRESETS.B5 });
    expect(result.value.pageCountMultiple).toBe(4);
  });

  it('拡張子は . の有無と大文字小文字を揃えて持つ', () => {
    const result = loadPrinterPreset(PRESET_YAML);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.fileExtensions).toEqual(['psd', 'tif']);
  });

  it('名前が無ければ拒否する', () => {
    const result = validatePrinterPreset({ printer: {} });
    expect(result.ok).toBe(false);
    expect(paths(result.issues)).toContain('printer.name');
  });

  it('判型と色の指定が想定外なら拒否する', () => {
    const result = validatePrinterPreset({
      printer: { name: 'x', trim_size: 'B7', color_mode: 'cmyk' },
    });
    expect(result.ok).toBe(false);
    expect(paths(result.issues)).toEqual(
      expect.arrayContaining(['printer.trim_size', 'printer.color_mode']),
    );
  });

  it('min_pages より小さい max_pages を拒否する', () => {
    const result = validatePrinterPreset({
      printer: { name: 'x', min_pages: 10, max_pages: 4 },
    });
    expect(result.ok).toBe(false);
    expect(paths(result.issues)).toContain('printer.max_pages');
  });

  it('YAML として読めなければ誤りにする', () => {
    expect(loadPrinterPreset('printer: [\n').ok).toBe(false);
  });

  it('同梱プリセットは名前だけで引ける', () => {
    const resolved = resolvePrinterPreset('sample-b5-mono', () => null);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.value.source).toBe('bundled');
    expect(resolved.value.preset.colorMode).toBe('monochrome');
  });

  it('同梱に無ければファイルとして読む', () => {
    const resolved = resolvePrinterPreset('printers/mine.yaml', (path) =>
      path === 'printers/mine.yaml' ? PRESET_YAML : null,
    );
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.value.source).toBe('file');
    expect(resolved.value.path).toBe('printers/mine.yaml');
  });

  it('どちらでも見つからなければ誤りにする', () => {
    const resolved = resolvePrinterPreset('nope', () => null);
    expect(resolved.ok).toBe(false);
    expect(resolved.issues[0].message).toContain('sample-b5-mono');
  });

  it('同梱プリセットは、書き出して読み直しても同じ内容になる', () => {
    for (const name of bundledPresetNames()) {
      const round = loadPrinterPreset(serializePrinterPreset(BUNDLED_PRESETS[name]));
      expect(round.ok).toBe(true);
      if (!round.ok) return;
      expect(round.value).toEqual(BUNDLED_PRESETS[name]);
    }
  });
});

function inspectWith(
  overrides: Partial<ProjectConfig> = {},
  pages: PageEntry[] = [],
  presetOverrides: Partial<PrinterPreset> = {},
  exists: (path: string) => boolean = () => true,
) {
  const config: ProjectConfig = {
    title: '夏の話',
    episode: null,
    author: null,
    language: 'ja',
    binding: 'right',
    startPage: 'right',
    pageSize: { name: 'B5', ...PAGE_SIZE_PRESETS.B5 },
    resolution: 600,
    colorMode: 'monochrome',
    bleedMm: 3,
    statuses: DEFAULT_STATUSES,
    printer: null,
    members: [],
    pagination: pagination(),
    exportSettings: exportSettings(),
    ...overrides,
  };
  return inspect(config, pages, { ...BUNDLED_PRESETS['sample-b5-mono'], ...presetOverrides }, exists);
}

/** 検査結果から 1 項目を取り出す（ページ単位の指摘は除く） */
function check(report: ReturnType<typeof inspectWith>, id: string) {
  return report.results.find((entry) => entry.id === id && entry.pageId === undefined)!;
}

const FOUR = [page('page-001', 1), page('page-002', 2), page('page-003', 3), page('page-004', 4)];

describe('入稿チェック', () => {
  it('条件を満たしていれば誤りなしになる', () => {
    const report = inspectWith({}, FOUR);
    expect(report.errors).toBe(0);
    expect(check(report, 'trim_size').status).toBe('ok');
  });

  it('判型が違えば誤りにする', () => {
    const report = inspectWith({ pageSize: { name: 'A5', ...PAGE_SIZE_PRESETS.A5 } }, FOUR);
    expect(check(report, 'trim_size').status).toBe('error');
    expect(report.errors).toBeGreaterThan(0);
  });

  it('塗り足しと解像度は、足りないときだけ誤りにする', () => {
    expect(check(inspectWith({ bleedMm: 2 }, FOUR), 'bleed').status).toBe('error');
    expect(check(inspectWith({ bleedMm: 5 }, FOUR), 'bleed').status).toBe('ok');
    expect(check(inspectWith({ resolution: 350 }, FOUR), 'resolution').status).toBe('error');
    expect(check(inspectWith({ resolution: 1200 }, FOUR), 'resolution').status).toBe('ok');
  });

  it('色は、指定より情報量が少ないぶんには通す', () => {
    // モノクロ二値の入稿にグレースケールは入れられない
    expect(check(inspectWith({ colorMode: 'grayscale' }, FOUR), 'color_mode').status).toBe('error');
    // カラー入稿にモノクロ二値は入れられる
    const color = inspectWith({ colorMode: 'monochrome' }, FOUR, { colorMode: 'color' });
    expect(check(color, 'color_mode').status).toBe('ok');
  });

  it('ページ数が倍数でなければ、あと何ページかを伝える', () => {
    const report = inspectWith({}, [...FOUR, page('page-005', 5)]);
    const entry = check(report, 'page_count_multiple');
    expect(entry.status).toBe('error');
    expect(entry.message).toContain('あと 3 ページ');
  });

  it('見開きは 2 ページとして数える', () => {
    const pages = [page('page-001', 1, { spread: true }), page('page-002', 2), page('page-003', 3)];
    const report = inspectWith({}, pages);
    expect(report.totalPages).toBe(4);
    expect(check(report, 'page_count_multiple').status).toBe('ok');
  });

  it('最少ページ数を下回れば誤りにする', () => {
    const report = inspectWith({}, []);
    expect(check(report, 'min_pages').status).toBe('error');
  });

  it('最多ページ数を超えれば誤りにする', () => {
    const report = inspectWith({}, FOUR, { maxPages: 2 });
    expect(check(report, 'max_pages').status).toBe('error');
  });

  it('order が 1 から順でなければ誤りにする', () => {
    const report = inspectWith({}, [page('a', 1), page('b', 3), page('c', 4), page('d', 5)]);
    expect(check(report, 'page_order').status).toBe('error');
  });

  it('原稿ファイルが無いページを、ページ単位で報告する', () => {
    const report = inspectWith({}, FOUR, {}, (path) => path !== 'pages/page-002/source.kra');
    const perPage = report.results.filter(
      (entry) => entry.id === 'files_present' && entry.pageId !== undefined,
    );
    expect(perPage).toHaveLength(1);
    expect(perPage[0].pageId).toBe('page-002');
  });

  it('作業ファイルのままなのは注意に留める（誤りにはしない）', () => {
    const report = inspectWith({}, FOUR);
    const entry = check(report, 'file_extension');
    expect(entry.status).toBe('warn');
    expect(report.errors).toBe(0);
  });

  it('入稿できる形式なら通す', () => {
    const pages = FOUR.map((entry) => ({ ...entry, file: `pages/${entry.id}/source.psd` }));
    expect(check(inspectWith({}, pages), 'file_extension').status).toBe('ok');
  });

  it('決まりと違う場所は注意に留める', () => {
    const pages = [...FOUR];
    pages[0] = { ...pages[0], file: 'raw/1.kra' };
    const report = inspectWith({}, pages);
    expect(check(report, 'file_naming').status).toBe('warn');
    expect(report.warnings).toBeGreaterThan(0);
    expect(report.errors).toBe(0);
  });

  it('原稿の中身を見ていないことを結果に必ず出す', () => {
    expect(check(inspectWith({}, FOUR), 'canvas_size').status).toBe('skipped');
  });

  it('プリセットを差し替えるだけで判定が変わる', () => {
    const a5 = inspectWith({}, FOUR, BUNDLED_PRESETS['sample-a5-mono']);
    expect(check(a5, 'trim_size').status).toBe('error');
    const b5 = inspectWith({}, FOUR, BUNDLED_PRESETS['sample-b5-mono']);
    expect(check(b5, 'trim_size').status).toBe('ok');
  });
});

describe('書き出しの名前', () => {
  const base = { numbers: [3], pageId: 'page-002', order: 2, title: '夏の話', format: 'png' };

  it('ページ番号・id・順番・題名を差し込める', () => {
    expect(formatOutputName('{n}_{id}_{order}_{title}', base)).toBe('3_page-002_2_夏の話');
  });

  it('桁数をそろえられる', () => {
    expect(formatOutputName('{n:3}', base)).toBe('003');
    expect(formatOutputName('{order:2}', base)).toBe('02');
  });

  it('見開きは 2 つの番号をつなぐ', () => {
    expect(formatOutputName('{n:3}', { ...base, numbers: [3, 4] })).toBe('003-004');
  });

  it('知らない差し込みはそのまま残す（書き間違いに気づけるように）', () => {
    expect(formatOutputName('{nope}_{id}', base)).toBe('{nope}_page-002');
  });

  it('ファイル名に使えない文字を落とす', () => {
    expect(safeFileName('夏の話/第 1 話:上')).toBe('夏の話_第_1_話_上');
  });
});

describe('書き出しの計画', () => {
  function plan(
    pages: PageEntry[],
    exists: (path: string) => boolean,
    overrides: Partial<ProjectConfig> = {},
  ) {
    const config: ProjectConfig = {
      title: '夏の話',
      episode: null,
      author: null,
      language: 'ja',
      binding: 'right',
      startPage: 'right',
      pageSize: { name: 'B5', ...PAGE_SIZE_PRESETS.B5 },
      resolution: 600,
      colorMode: 'monochrome',
      bleedMm: 3,
      statuses: DEFAULT_STATUSES,
      printer: null,
      members: [],
      pagination: pagination({ enabled: false }),
      exportSettings: exportSettings(),
      ...overrides,
    };
    return planExport(config, pages, exists);
  }

  const png = (id: string, order: number, extra: Partial<PageEntry> = {}): PageEntry => ({
    id,
    file: `pages/${id}/source.png`,
    order,
    spread: false,
    status: null,
    assignee: null,
    ...extra,
  });

  it('ページ順に、決めた名前で並べる', () => {
    const result = plan([png('a', 1), png('b', 2)], () => true);
    expect(result.issues).toEqual([]);
    expect(result.tasks.map((task) => task.output)).toEqual(['out/001_a.png', 'out/002_b.png']);
    expect(result.tasks[0].source).toBe('pages/a/source.png');
  });

  it('見開きは 2 番号を消費し、その先も番号がずれる', () => {
    const pages = [png('a', 1), png('b', 2, { spread: true }), png('c', 3)];
    const result = plan(pages, () => true, { pagination: pagination({ enabled: true }) });
    expect(result.tasks.map((task) => task.output)).toEqual([
      'out/001_a.png',
      'out/002-003_b.png',
      'out/004_c.png',
    ]);
  });

  it('そのまま使えない原稿は、書き出した画像を探す', () => {
    const kra = { ...png('a', 1), file: 'pages/a/source.kra' };
    const result = plan([kra], (path) => path === 'pages/a/export.png');
    expect(result.issues).toEqual([]);
    expect(result.tasks[0].source).toBe('pages/a/export.png');
  });

  it('書き出した画像が無ければ、どこへ置けばよいかを伝える', () => {
    const kra = { ...png('a', 1), file: 'pages/a/source.kra' };
    const result = plan([kra], () => false);
    expect(result.tasks).toEqual([]);
    expect(result.issues[0].message).toContain('pages/a/export.png');
  });

  it('画像そのものが無ければ報告する', () => {
    const result = plan([png('a', 1)], () => false);
    expect(result.issues[0].message).toContain('画像が見つかりません');
  });

  it('出力名が重なる指定を拒否する（片方が消えるため）', () => {
    const result = plan([png('a', 1), png('b', 2)], () => true, {
      exportSettings: exportSettings({ naming: '{title}' }),
    });
    expect(result.tasks).toHaveLength(1);
    expect(result.issues[0].message).toContain('重なります');
  });

  it('ノンブルが無効なら置き場所を持たせない', () => {
    const off = plan([png('a', 1)], () => true);
    expect(off.tasks[0].pagination).toEqual([]);
    const on = plan([png('a', 1)], () => true, { pagination: pagination({ enabled: true }) });
    expect(on.tasks[0].pagination).toHaveLength(1);
  });

  it('書き出し先を変えられる', () => {
    const result = plan([png('a', 1)], () => true, {
      exportSettings: exportSettings({ dir: 'dist', format: 'jpg' }),
    });
    expect(result.tasks[0].output).toBe('dist/001_a.jpg');
  });
});

describe('書き直しの判断', () => {
  it('出力が無ければ書き直す', () => {
    expect(needsRebuild({ size: 1, mtimeMs: 10 }, null)).toBe(true);
  });

  it('元のほうが新しければ書き直す', () => {
    expect(needsRebuild({ size: 1, mtimeMs: 20 }, { size: 1, mtimeMs: 10 })).toBe(true);
  });

  it('出力のほうが新しければ、そのままにする', () => {
    expect(needsRebuild({ size: 1, mtimeMs: 10 }, { size: 1, mtimeMs: 20 })).toBe(false);
  });

  it('元が読めなければ書き直して、失敗はそのとき報告する', () => {
    expect(needsRebuild(null, { size: 1, mtimeMs: 20 })).toBe(true);
  });
});

describe('書き出しの設定', () => {
  it('省略すると既定値で埋まる', () => {
    const result = validateProjectConfig(baseProject());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.exportSettings).toEqual({
      dir: 'out',
      naming: '{n:3}_{id}',
      format: 'png',
      resolution: null,
      colorMode: null,
    });
  });

  it('ページごとに違う名前にならない指定を拒否する', () => {
    const result = validateProjectConfig({
      project: { title: 'x' },
      export: { naming: '{title}' },
    });
    expect(result.ok).toBe(false);
    expect(paths(result.issues)).toContain('export.naming');
  });

  it('プロジェクトの外へ書き出す指定を拒否する', () => {
    expect(
      validateProjectConfig({ project: { title: 'x' }, export: { dir: '../out' } }).ok,
    ).toBe(false);
    expect(validateProjectConfig({ project: { title: 'x' }, export: { dir: '/tmp' } }).ok).toBe(
      false,
    );
  });

  it('知らない形式を拒否する', () => {
    const result = validateProjectConfig({
      project: { title: 'x' },
      export: { format: 'bmp' },
    });
    expect(result.ok).toBe(false);
    expect(paths(result.issues)).toContain('export.format');
  });
});

describe('PDF の面付け', () => {
  const B5_W = mmToPt(182);
  const B5_H = mmToPt(257);
  const BLEED = mmToPt(3);

  function task(id: string, over: Partial<ExportTask> = {}): ExportTask {
    return {
      pageId: id,
      order: 1,
      numbers: [1],
      spread: false,
      source: `pages/${id}/export.png`,
      from: 'exported',
      output: `out/001_${id}.png`,
      pagination: [],
      ...over,
    };
  }

  function config(over: Partial<ProjectConfig> = {}): ProjectConfig {
    return {
      title: '夏の話',
      episode: null,
      author: null,
      language: 'ja',
      binding: 'right',
      startPage: 'right',
      pageSize: { name: 'B5', ...PAGE_SIZE_PRESETS.B5 },
      resolution: 600,
      colorMode: 'monochrome',
      bleedMm: 3,
      statuses: DEFAULT_STATUSES,
      printer: null,
      members: [],
      pagination: pagination({ enabled: false }),
      exportSettings: exportSettings(),
      ...over,
    };
  }

  it('閲覧用の紙面は仕上がりサイズちょうど', () => {
    const plan = planPdf(config(), [task('a')], { purpose: 'view', spreads: 'keep' });
    expect(plan.pages[0].widthPt).toBeCloseTo(B5_W, 5);
    expect(plan.pages[0].heightPt).toBeCloseTo(B5_H, 5);
  });

  it('閲覧用は塗り足しを紙面の外へ追い出す', () => {
    const plan = planPdf(config(), [task('a')], { purpose: 'view', spreads: 'keep' });
    const image = plan.pages[0].image;
    expect(image.x).toBeCloseTo(-BLEED, 5);
    expect(image.width).toBeCloseTo(B5_W + BLEED * 2, 5);
  });

  it('印刷用の紙面は塗り足しを含む', () => {
    const plan = planPdf(config(), [task('a')], { purpose: 'print', spreads: 'split' });
    expect(plan.pages[0].widthPt).toBeCloseTo(B5_W + BLEED * 2, 5);
    expect(plan.pages[0].heightPt).toBeCloseTo(B5_H + BLEED * 2, 5);
  });

  it('印刷用の仕上がり枠は、塗り足しのぶん内側にある', () => {
    const plan = planPdf(config(), [task('a')], { purpose: 'print', spreads: 'split' });
    expect(plan.pages[0].trimBox).toEqual({
      x: BLEED,
      y: BLEED,
      width: B5_W,
      height: B5_H,
    });
  });

  it('印刷用にはトンボが付き、閲覧用には付かない', () => {
    const print = planPdf(config(), [task('a')], { purpose: 'print', spreads: 'split' });
    // 四隅に縦横 1 本ずつ
    expect(print.pages[0].trimMarks).toHaveLength(8);
    const view = planPdf(config(), [task('a')], { purpose: 'view', spreads: 'keep' });
    expect(view.pages[0].trimMarks).toEqual([]);
  });

  it('トンボは仕上がりの外側だけに引く', () => {
    const plan = planPdf(config(), [task('a')], { purpose: 'print', spreads: 'split' });
    for (const mark of plan.pages[0].trimMarks) {
      const insideX = mark.x1 > BLEED + 0.01 && mark.x1 < BLEED + B5_W - 0.01;
      const insideY = mark.y1 > BLEED + 0.01 && mark.y1 < BLEED + B5_H - 0.01;
      expect(insideX && insideY).toBe(false);
    }
  });

  it('見開きをそのまま出すと、紙面が横に 2 倍になる', () => {
    const spread = task('a', { spread: true, numbers: [1, 2] });
    const plan = planPdf(config(), [spread], { purpose: 'view', spreads: 'keep' });
    expect(plan.pages).toHaveLength(1);
    expect(plan.pages[0].widthPt).toBeCloseTo(B5_W * 2, 5);
  });

  it('見開きを分けると 2 面になり、それぞれ仕上がりサイズになる', () => {
    const spread = task('a', { spread: true, numbers: [2, 3] });
    const plan = planPdf(config(), [spread], { purpose: 'view', spreads: 'split' });
    expect(plan.pages).toHaveLength(2);
    expect(plan.pages.map((page) => page.numbers)).toEqual([[2], [3]]);
    for (const page of plan.pages) {
      expect(page.widthPt).toBeCloseTo(B5_W, 5);
    }
  });

  it('見開きを分けたとき、使う半分だけが紙面に来る', () => {
    const spread = task('a', {
      spread: true,
      numbers: [2, 3],
      pagination: [
        { number: 2, side: 'left', position: 'bottom-left' },
        { number: 3, side: 'right', position: 'bottom-right' },
      ],
    });
    const plan = planPdf(config(), [spread], { purpose: 'view', spreads: 'split' });
    // 左ページは原稿の左半分。ずらさない
    expect(plan.pages[0].image.x).toBeCloseTo(-mmToPt(3), 5);
    // 右ページは原稿の右半分。1 ページぶん左へずらして残りをはみ出させる
    expect(plan.pages[1].image.x).toBeCloseTo(-mmToPt(3) - B5_W, 5);
  });

  it('右綴じなら右から左へ読む形にする', () => {
    expect(planPdf(config(), [task('a')], { purpose: 'view', spreads: 'keep' }).rightToLeft).toBe(
      true,
    );
    const left = config({ binding: 'left' });
    expect(planPdf(left, [task('a')], { purpose: 'view', spreads: 'keep' }).rightToLeft).toBe(
      false,
    );
  });

  it('ページが無ければ不備として報告する', () => {
    const plan = planPdf(config(), [], { purpose: 'view', spreads: 'keep' });
    expect(plan.issues).toHaveLength(1);
  });

  it('ミリメートルとポイントの換算', () => {
    expect(mmToPt(25.4)).toBeCloseTo(72, 10);
    expect(mmToPt(0)).toBe(0);
  });

  it('画像の種類を中身から見分ける', () => {
    expect(detectImageKind(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]))).toBe('png');
    expect(detectImageKind(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpg');
    expect(detectImageKind(new Uint8Array([0x42, 0x4d]))).toBeNull();
  });
});
