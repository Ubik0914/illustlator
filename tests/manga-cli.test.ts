import { describe, expect, it } from 'vitest';
import { zipSync } from 'fflate';
import { parseArgs } from '@/manga/cli/args';
import { runCli, EXIT, CLI_VERSION, type CliIO } from '@/manga/cli/run';

/** ディスクを使わずにコマンドを動かすための、覚えておくだけの読み書き */
function memoryIO(
  initial: Record<string, string> = {},
): CliIO & {
  files: Map<string, string>;
  binaries: Map<string, Uint8Array>;
  touch: (path: string) => void;
} {
  const files = new Map(Object.entries(initial));
  // 画像などは別に持つ。文字として読めないものを無理に文字で持たないため
  const binaries = new Map<string, Uint8Array>();
  // 更新時刻の代わりに、書き込んだ順を数えて持つ。
  // 「元のほうが新しいか」を確かめられれば足りるため
  const times = new Map<string, number>();
  let clock = 1;
  for (const path of files.keys()) {
    times.set(path, clock++);
  }
  return {
    files,
    binaries,
    touch: (path: string) => {
      times.set(path, ++clock);
    },
    readFile: (path) => files.get(path) ?? null,
    writeFile: (path, content) => {
      files.set(path, content);
      times.set(path, clock++);
    },
    exists: (path) => files.has(path),
    listDir: (path) => {
      const prefix = path === '.' ? '' : `${path}/`;
      const names = [...files.keys()]
        .filter((name) => name.startsWith(prefix))
        .map((name) => name.slice(prefix.length).split('/')[0]);
      return names.length > 0 ? [...new Set(names)] : null;
    },
    stat: (path) => {
      const content = files.get(path);
      return content === undefined
        ? null
        : { size: content.length, mtimeMs: times.get(path) ?? 0 };
    },
    copyFile: (from, to) => {
      const content = files.get(from);
      if (content === undefined) {
        throw new Error(`元のファイルがありません: ${from}`);
      }
      files.set(to, content);
      binaries.set(to, binaries.get(from) ?? new TextEncoder().encode(content));
      times.set(to, clock++);
    },
    readBinary: (path) => {
      const raw = binaries.get(path);
      if (raw) {
        return raw;
      }
      const content = files.get(path);
      return content === undefined ? null : new TextEncoder().encode(content);
    },
    writeBinary: (path, data) => {
      binaries.set(path, data);
      // 中身の確認は文字として行わないが、あるかどうかは同じ場所で見たい
      files.set(path, `<${data.length} バイト>`);
      times.set(path, clock++);
    },
  };
}

const VALID_PROJECT = 'project:\n  title: "夏の話"\n  page_size: B5\n';

describe('parseArgs', () => {
  it('コマンドと位置引数を分ける', () => {
    const parsed = parseArgs(['init', '夏の話']);
    expect(parsed.command).toBe('init');
    expect(parsed.positionals).toEqual(['夏の話']);
  });

  it('値を伴う指定を読み取る（空白区切りと = の両方）', () => {
    expect(parseArgs(['validate', '--project', 'work']).options.project).toBe('work');
    expect(parseArgs(['validate', '--project=work']).options.project).toBe('work');
  });

  it('真偽の指定を読み取る', () => {
    const parsed = parseArgs(['init', 'x', '--json', '--dry-run', '--force']);
    expect(parsed.options.json).toBe(true);
    expect(parsed.options.dryRun).toBe(true);
    expect(parsed.options.force).toBe(true);
  });

  it('値が必要な指定に値が無ければ誤りにする', () => {
    expect(parseArgs(['validate', '--project']).errors).toHaveLength(1);
    expect(parseArgs(['validate', '--project', '--json']).errors).toHaveLength(1);
  });

  it('知らない指定を誤りにする', () => {
    expect(parseArgs(['validate', '--unknown']).errors[0]).toContain('--unknown');
  });

  it('値を取らない指定に値を渡したら誤りにする', () => {
    expect(parseArgs(['validate', '--json=yes']).errors).toHaveLength(1);
  });

  it('短い指定も受け付ける', () => {
    expect(parseArgs(['-h']).options.help).toBe(true);
    expect(parseArgs(['-v']).options.version).toBe(true);
  });
});

describe('runCli / 使い方', () => {
  it('--version は版を出して成功する', () => {
    const result = runCli(['--version'], memoryIO());
    expect(result.code).toBe(EXIT.ok);
    expect(result.stdout).toEqual([CLI_VERSION]);
  });

  it('--help は使い方を出して成功する', () => {
    const result = runCli(['--help'], memoryIO());
    expect(result.code).toBe(EXIT.ok);
    expect(result.stdout.join('\n')).toContain('使い方:');
  });

  it('コマンド無しは使い方の誤りにする', () => {
    const result = runCli([], memoryIO());
    expect(result.code).toBe(EXIT.usage);
  });

  it('知らないコマンドは使い方の誤りにする', () => {
    const result = runCli(['frobnicate'], memoryIO());
    expect(result.code).toBe(EXIT.usage);
    expect(result.stderr[0]).toContain('frobnicate');
  });

  it('未実装のコマンドは、知らないコマンドと区別して案内する', () => {
    const result = runCli(['build'], memoryIO());
    expect(result.code).toBe(EXIT.usage);
    expect(result.stderr[0]).toContain('まだ実装されていません');
  });

  it('引数の誤りは実行せずに使い方を出す', () => {
    const result = runCli(['validate', '--nope'], memoryIO());
    expect(result.code).toBe(EXIT.usage);
    expect(result.stderr.join('\n')).toContain('使い方:');
  });
});

describe('runCli / validate', () => {
  it('project.yaml が無ければ実行できなかったとして扱う', () => {
    const result = runCli(['validate'], memoryIO());
    expect(result.code).toBe(EXIT.failed);
    expect(result.stderr.join('\n')).toContain('project.yaml が見つかりません');
  });

  it('問題が無ければ成功する', () => {
    const result = runCli(['validate'], memoryIO({ 'project.yaml': VALID_PROJECT }));
    expect(result.code).toBe(EXIT.ok);
    expect(result.stdout.join('\n')).toContain('問題なし');
  });

  it('設定に不備があれば 1 で終わる', () => {
    const result = runCli(['validate'], memoryIO({ 'project.yaml': 'project: {}\n' }));
    expect(result.code).toBe(EXIT.invalid);
    expect(result.stdout.join('\n')).toContain('project.title');
  });

  it('原稿ファイルが無いページを報告する', () => {
    const io = memoryIO({
      'project.yaml': VALID_PROJECT,
      'pages.yaml': 'pages:\n  - id: p1\n    file: pages/p1/source.kra\n    order: 1\n',
    });
    const result = runCli(['validate'], io);
    expect(result.code).toBe(EXIT.invalid);
    expect(result.stdout.join('\n')).toContain('原稿ファイルが見つかりません');
  });

  it('原稿ファイルがあれば通る', () => {
    const io = memoryIO({
      'project.yaml': VALID_PROJECT,
      'pages.yaml': 'pages:\n  - id: p1\n    file: pages/p1/source.kra\n    order: 1\n',
      'pages/p1/source.kra': 'dummy',
    });
    const result = runCli(['validate'], io);
    expect(result.code).toBe(EXIT.ok);
    expect(result.stdout.join('\n')).toContain('1 ページ');
  });

  it('--project で場所を指定できる', () => {
    const io = memoryIO({ 'work/project.yaml': VALID_PROJECT });
    expect(runCli(['validate'], io).code).toBe(EXIT.failed);
    expect(runCli(['validate', '--project', 'work'], io).code).toBe(EXIT.ok);
  });

  it('--json は機械が読める形で出す', () => {
    const result = runCli(['validate', '--json'], memoryIO({ 'project.yaml': 'project: {}\n' }));
    const payload = JSON.parse(result.stdout.join('\n'));
    expect(payload.ok).toBe(false);
    expect(payload.command).toBe('validate');
    expect(payload.issues[0]).toHaveProperty('path');
    expect(payload.issues[0]).toHaveProperty('message');
  });
});

describe('runCli / init', () => {
  it('題名が無ければ使い方の誤りにする', () => {
    const result = runCli(['init'], memoryIO());
    expect(result.code).toBe(EXIT.usage);
  });

  it('ひな形を書き出し、そのまま validate が通る', () => {
    const io = memoryIO();
    expect(runCli(['init', '夏の話'], io).code).toBe(EXIT.ok);
    expect(io.files.has('project.yaml')).toBe(true);
    expect(io.files.has('.gitattributes')).toBe(true);
    expect(runCli(['validate'], io).code).toBe(EXIT.ok);
  });

  it('--dry-run では書き込まない', () => {
    const io = memoryIO();
    const result = runCli(['init', '夏の話', '--dry-run'], io);
    expect(result.code).toBe(EXIT.ok);
    expect(io.files.size).toBe(0);
    expect(result.stdout.join('\n')).toContain('書き込みません');
  });

  it('すでにファイルがあれば止める', () => {
    const io = memoryIO({ 'project.yaml': VALID_PROJECT });
    const result = runCli(['init', '夏の話'], io);
    expect(result.code).toBe(EXIT.failed);
    expect(result.stderr.join('\n')).toContain('--force');
    // 止めた以上、中身は書き換わっていない
    expect(io.files.get('project.yaml')).toBe(VALID_PROJECT);
  });

  it('--force なら上書きする', () => {
    const io = memoryIO({ 'project.yaml': VALID_PROJECT });
    expect(runCli(['init', '冬の話', '--force'], io).code).toBe(EXIT.ok);
    expect(io.files.get('project.yaml')).toContain('冬の話');
  });

  it('--project で作る場所を指定できる', () => {
    const io = memoryIO();
    expect(runCli(['init', '夏の話', '--project', 'work'], io).code).toBe(EXIT.ok);
    expect(io.files.has('work/project.yaml')).toBe(true);
  });

  it('書き込みに失敗したら 3 で終わる', () => {
    const io = memoryIO();
    io.writeFile = () => {
      throw new Error('disk full');
    };
    const result = runCli(['init', '夏の話'], io);
    expect(result.code).toBe(EXIT.failed);
    expect(result.stderr.join('\n')).toContain('disk full');
  });
});

describe('runCli / pages', () => {
  /** ページが 2 枚あるプロジェクトを用意する */
  function withPages() {
    return memoryIO({
      'project.yaml': VALID_PROJECT,
      'pages.yaml':
        '# 説明書き\npages:\n' +
        '  - id: page-001\n    file: pages/page-001/source.kra\n    order: 1\n' +
        '  - id: page-002\n    file: pages/page-002/source.kra\n    order: 2\n',
    });
  }

  it('操作を省いたら使い方の誤りにする', () => {
    expect(runCli(['pages'], withPages()).code).toBe(EXIT.usage);
  });

  it('知らない操作は使い方の誤りにする', () => {
    const result = runCli(['pages', 'frobnicate'], withPages());
    expect(result.code).toBe(EXIT.usage);
    expect(result.stderr[0]).toContain('frobnicate');
  });

  it('project.yaml が無ければ実行できなかったとして扱う', () => {
    expect(runCli(['pages', 'list'], memoryIO()).code).toBe(EXIT.failed);
  });

  it('pages.yaml が壊れていたら編集せずに止める', () => {
    const io = memoryIO({
      'project.yaml': VALID_PROJECT,
      'pages.yaml': 'pages:\n  - id: page-001\n',
    });
    const before = io.files.get('pages.yaml');
    const result = runCli(['pages', 'add'], io);
    expect(result.code).toBe(EXIT.invalid);
    expect(io.files.get('pages.yaml')).toBe(before);
  });

  it('list はページを順に出す', () => {
    const result = runCli(['pages', 'list'], withPages());
    expect(result.code).toBe(EXIT.ok);
    expect(result.stdout.join('\n')).toContain('page-001');
    expect(result.stdout.join('\n')).toContain('page-002');
  });

  it('ページが無ければ list はその旨を伝える', () => {
    const result = runCli(['pages', 'list'], memoryIO({ 'project.yaml': VALID_PROJECT }));
    expect(result.code).toBe(EXIT.ok);
    expect(result.stdout.join('\n')).toContain('まだありません');
  });

  it('add はページを足して pages.yaml へ書き戻す', () => {
    const io = withPages();
    const result = runCli(['pages', 'add'], io);
    expect(result.code).toBe(EXIT.ok);
    const written = io.files.get('pages.yaml')!;
    expect(written).toContain('id: page-003');
    // もとの説明書きは残す
    expect(written).toContain('# 説明書き');
  });

  it('add --at で位置を指定できる', () => {
    const io = withPages();
    expect(runCli(['pages', 'add', 'intro', '--at', '1'], io).code).toBe(EXIT.ok);
    const written = io.files.get('pages.yaml')!;
    expect(written.indexOf('id: intro')).toBeLessThan(written.indexOf('id: page-001'));
  });

  it('add --spread は見開きとして足す', () => {
    const io = withPages();
    runCli(['pages', 'add', '--spread'], io);
    expect(io.files.get('pages.yaml')).toContain('spread: true');
  });

  it('--dry-run では書き込まない', () => {
    const io = withPages();
    const before = io.files.get('pages.yaml');
    const result = runCli(['pages', 'add', '--dry-run'], io);
    expect(result.code).toBe(EXIT.ok);
    expect(io.files.get('pages.yaml')).toBe(before);
    expect(result.stdout.join('\n')).toContain('書き込みません');
  });

  it('remove は一覧から外し、原稿ファイルは残す', () => {
    const io = withPages();
    io.files.set('pages/page-001/source.kra', 'dummy');
    expect(runCli(['pages', 'remove', 'page-001'], io).code).toBe(EXIT.ok);
    expect(io.files.get('pages.yaml')).not.toContain('id: page-001');
    expect(io.files.has('pages/page-001/source.kra')).toBe(true);
  });

  it('無い id を指定したら不備として扱う', () => {
    const result = runCli(['pages', 'remove', 'page-999'], withPages());
    expect(result.code).toBe(EXIT.invalid);
    expect(result.stdout.join('\n')).toContain('page-999');
  });

  it('対象の id を省いたら使い方の誤りにする', () => {
    expect(runCli(['pages', 'remove'], withPages()).code).toBe(EXIT.usage);
  });

  it('move は順序を入れ替える', () => {
    const io = withPages();
    expect(runCli(['pages', 'move', 'page-002', '1'], io).code).toBe(EXIT.ok);
    const written = io.files.get('pages.yaml')!;
    expect(written.indexOf('id: page-002')).toBeLessThan(written.indexOf('id: page-001'));
  });

  it('move に位置が無ければ使い方の誤りにする', () => {
    expect(runCli(['pages', 'move', 'page-001'], withPages()).code).toBe(EXIT.usage);
    expect(runCli(['pages', 'move', 'page-001', 'first'], withPages()).code).toBe(EXIT.usage);
  });

  it('duplicate は設定を写して次に足す', () => {
    const io = withPages();
    expect(runCli(['pages', 'duplicate', 'page-001', 'page-001b'], io).code).toBe(EXIT.ok);
    const written = io.files.get('pages.yaml')!;
    expect(written).toContain('id: page-001b');
    expect(written).toContain('file: pages/page-001b/source.kra');
  });

  it('spread は on / off で切り替える', () => {
    const io = withPages();
    expect(runCli(['pages', 'spread', 'page-001', 'on'], io).code).toBe(EXIT.ok);
    expect(io.files.get('pages.yaml')).toContain('spread: true');
    expect(runCli(['pages', 'spread', 'page-001', 'off'], io).code).toBe(EXIT.ok);
    expect(io.files.get('pages.yaml')).not.toContain('spread:');
  });

  it('spread に on / off 以外を渡したら使い方の誤りにする', () => {
    expect(runCli(['pages', 'spread', 'page-001', 'maybe'], withPages()).code).toBe(EXIT.usage);
  });

  it('status は project.statuses にあるものだけ受け付ける', () => {
    const io = withPages();
    expect(runCli(['pages', 'status', 'page-001', 'draft'], io).code).toBe(EXIT.ok);
    expect(io.files.get('pages.yaml')).toContain('status: draft');
    const rejected = runCli(['pages', 'status', 'page-001', 'unknown'], io);
    expect(rejected.code).toBe(EXIT.invalid);
    expect(rejected.stdout.join('\n')).toContain('unknown');
  });

  it('status none は状態を外す', () => {
    const io = withPages();
    runCli(['pages', 'status', 'page-001', 'draft'], io);
    expect(runCli(['pages', 'status', 'page-001', 'none'], io).code).toBe(EXIT.ok);
    expect(io.files.get('pages.yaml')).not.toContain('status:');
  });

  it('assign は担当を付け外しする', () => {
    const io = withPages();
    expect(runCli(['pages', 'assign', 'page-001', 'aya'], io).code).toBe(EXIT.ok);
    expect(io.files.get('pages.yaml')).toContain('assignee: aya');
    runCli(['pages', 'assign', 'page-001', 'none'], io);
    expect(io.files.get('pages.yaml')).not.toContain('assignee:');
  });

  it('summary は状態ごとの数を出す', () => {
    const io = withPages();
    runCli(['pages', 'status', 'page-001', 'draft'], io);
    const result = runCli(['pages', 'summary'], io);
    expect(result.code).toBe(EXIT.ok);
    const text = result.stdout.join('\n');
    expect(text).toContain('全 2 ページ');
    expect(text).toContain('draft');
    expect(text).toContain('担当未設定: 2');
  });

  it('--json は機械が読める形で出す', () => {
    const result = runCli(['pages', 'list', '--json'], withPages());
    const payload = JSON.parse(result.stdout.join('\n'));
    expect(payload.ok).toBe(true);
    expect(payload.command).toBe('pages list');
    expect(payload.pages).toHaveLength(2);
  });

  it('書き込みに失敗したら 3 で終わる', () => {
    const io = withPages();
    io.writeFile = () => {
      throw new Error('disk full');
    };
    const result = runCli(['pages', 'add'], io);
    expect(result.code).toBe(EXIT.failed);
    expect(result.stderr.join('\n')).toContain('disk full');
  });

  it('init 直後のプロジェクトにも足せる', () => {
    const io = memoryIO();
    runCli(['init', '夏の話'], io);
    expect(runCli(['pages', 'add'], io).code).toBe(EXIT.ok);
    expect(io.files.get('pages.yaml')).toContain('id: page-001');
    // 原稿がまだ無いので、検証は不備として報告する
    expect(runCli(['validate'], io).code).toBe(EXIT.invalid);
  });

  it('--at に整数以外を渡したら使い方の誤りにする', () => {
    expect(parseArgs(['pages', 'add', '--at', '0']).errors).toHaveLength(1);
    expect(parseArgs(['pages', 'add', '--at', 'x']).errors).toHaveLength(1);
    expect(parseArgs(['pages', 'add', '--at', '2']).options.at).toBe(2);
  });
});

const STORY_MD = `# セリフ

説明。ここは読み飛ばされる。

## page-001

A: 今日は帰らない。
B: どうして？

## page-002

A: 行こう。
`;

describe('runCli / pages numbers', () => {
  function withPages(project = VALID_PROJECT, pagesBody?: string) {
    return memoryIO({
      'project.yaml': project,
      'pages.yaml':
        pagesBody ??
        'pages:\n' +
          '  - id: page-001\n    file: pages/page-001/source.kra\n    order: 1\n' +
          '  - id: page-002\n    file: pages/page-002/source.kra\n    order: 2\n',
    });
  }

  it('割り当てを表示する', () => {
    const result = runCli(['pages', 'numbers'], withPages());
    expect(result.code).toBe(EXIT.ok);
    expect(result.stdout.join('\n')).toContain('page-001');
  });

  it('無効なら、そう伝えたうえで結果も出す', () => {
    const result = runCli(['pages', 'numbers', '--json'], withPages());
    const payload = JSON.parse(result.stdout.join('\n'));
    expect(payload.enabled).toBe(false);
    expect(payload.numbering).toHaveLength(2);
    expect(payload.numbering[0].placements[0].number).toBe(1);
  });

  it('綴じ位置と開始番号を反映する', () => {
    const project =
      'project:\n  title: "x"\n  binding: left\n  start_page: left\n' +
      'pagination:\n  enabled: true\n  start_number: 3\n  position: bottom-outer\n';
    const result = runCli(['pages', 'numbers', '--json'], withPages(project));
    const payload = JSON.parse(result.stdout.join('\n'));
    expect(payload.enabled).toBe(true);
    expect(payload.numbering[0].placements[0]).toMatchObject({
      number: 3,
      side: 'left',
      position: 'bottom-left',
    });
    expect(payload.numbering[1].placements[0].position).toBe('bottom-right');
  });

  it('見開きは 2 番号を消費する', () => {
    const io = withPages(
      VALID_PROJECT,
      'pages:\n' +
        '  - id: page-001\n    file: pages/page-001/source.kra\n    order: 1\n    spread: true\n' +
        '  - id: page-002\n    file: pages/page-002/source.kra\n    order: 2\n',
    );
    const payload = JSON.parse(runCli(['pages', 'numbers', '--json'], io).stdout.join('\n'));
    expect(payload.total).toBe(3);
    expect(payload.numbering[0].placements).toHaveLength(2);
    expect(payload.numbering[1].placements[0].number).toBe(3);
  });
});

describe('runCli / story', () => {
  function withStory(story = STORY_MD) {
    return memoryIO({
      'project.yaml': VALID_PROJECT,
      'pages.yaml':
        'pages:\n' +
        '  - id: page-001\n    file: pages/page-001/source.kra\n    order: 1\n' +
        '  - id: page-002\n    file: pages/page-002/source.kra\n    order: 2\n',
      'story.md': story,
    });
  }

  it('操作を省いたら使い方の誤りにする', () => {
    expect(runCli(['story'], withStory()).code).toBe(EXIT.usage);
  });

  it('知らない操作は使い方の誤りにする', () => {
    expect(runCli(['story', 'frobnicate'], withStory()).code).toBe(EXIT.usage);
  });

  it('story.md が無ければ実行できなかったとして扱う', () => {
    const result = runCli(['story', 'list'], memoryIO({ 'project.yaml': VALID_PROJECT }));
    expect(result.code).toBe(EXIT.failed);
    expect(result.stderr.join('\n')).toContain('story.md が見つかりません');
  });

  it('list はページ順に出す', () => {
    const result = runCli(['story', 'list'], withStory());
    expect(result.code).toBe(EXIT.ok);
    const text = result.stdout.join('\n');
    expect(text).toContain('## page-001');
    expect(text).toContain('今日は帰らない。');
    expect(text.indexOf('page-001')).toBeLessThan(text.indexOf('page-002'));
  });

  it('list はページを指定して絞り込める', () => {
    const result = runCli(['story', 'list', 'page-002'], withStory());
    expect(result.code).toBe(EXIT.ok);
    expect(result.stdout.join('\n')).not.toContain('今日は帰らない。');
  });

  it('無いページを指定したら不備として扱う', () => {
    expect(runCli(['story', 'list', 'page-009'], withStory()).code).toBe(EXIT.invalid);
  });

  it('characters は発言者ごとにまとめる', () => {
    const payload = JSON.parse(runCli(['story', 'characters', '--json'], withStory()).stdout.join('\n'));
    expect(payload.characters[0]).toEqual({ character: 'A', count: 2, characters: 12 });
  });

  it('count はページごとの文字数を出す', () => {
    const payload = JSON.parse(runCli(['story', 'count', '--json'], withStory()).stdout.join('\n'));
    expect(payload.characters).toBe(17);
    expect(payload.counts[0]).toMatchObject({ pageId: 'page-001', lines: 2 });
  });

  it('search は見つかった行を出す', () => {
    const result = runCli(['story', 'search', '帰らない'], withStory());
    expect(result.code).toBe(EXIT.ok);
    expect(result.stdout.join('\n')).toContain('1 件');
  });

  it('search に語が無ければ使い方の誤りにする', () => {
    expect(runCli(['story', 'search'], withStory()).code).toBe(EXIT.usage);
  });

  it('replace は story.md を書き換える', () => {
    const io = withStory();
    const result = runCli(['story', 'replace', '帰らない', '帰らないよ'], io);
    expect(result.code).toBe(EXIT.ok);
    const written = io.files.get('story.md')!;
    expect(written).toContain('A: 今日は帰らないよ。');
    // 見出しや説明はそのまま
    expect(written).toContain('## page-001');
    expect(written).toContain('説明。ここは読み飛ばされる。');
  });

  it('replace --dry-run では書き込まない', () => {
    const io = withStory();
    const result = runCli(['story', 'replace', '帰らない', 'x', '--dry-run'], io);
    expect(result.code).toBe(EXIT.ok);
    expect(io.files.get('story.md')).toBe(STORY_MD);
    expect(result.stdout.join('\n')).toContain('書き込みません');
  });

  it('replace は前後の指定が要る', () => {
    expect(runCli(['story', 'replace', '帰らない'], withStory()).code).toBe(EXIT.usage);
  });

  it('check は問題が無ければ成功する', () => {
    const result = runCli(['story', 'check'], withStory());
    expect(result.code).toBe(EXIT.ok);
    expect(result.stdout.join('\n')).toContain('問題なし');
  });

  it('check は pages.yaml に無いページを報告する', () => {
    const result = runCli(['story', 'check'], withStory('## page-009\n\nA: あ\n'));
    expect(result.code).toBe(EXIT.invalid);
    expect(result.stdout.join('\n')).toContain('page-009');
  });

  it('validate もセリフの参照先を確かめる', () => {
    const io = withStory('## page-009\n\nA: あ\n');
    io.files.set('pages/page-001/source.kra', 'dummy');
    io.files.set('pages/page-002/source.kra', 'dummy');
    const result = runCli(['validate'], io);
    expect(result.code).toBe(EXIT.invalid);
    expect(result.stdout.join('\n')).toContain('page-009');
  });

  it('ひな形の story.md は validate を通る', () => {
    const io = memoryIO();
    runCli(['init', '夏の話'], io);
    expect(runCli(['story', 'check'], io).code).toBe(EXIT.ok);
    expect(runCli(['validate'], io).code).toBe(EXIT.ok);
  });
});

describe('runCli / printers', () => {
  it('同梱プリセットを一覧し、サンプルであることを伝える', () => {
    const result = runCli(['printers'], memoryIO());
    expect(result.code).toBe(EXIT.ok);
    const text = result.stdout.join('\n');
    expect(text).toContain('サンプル');
    expect(text).toContain('sample-b5-mono');
  });

  it('--json でも出せる', () => {
    const payload = JSON.parse(runCli(['printers', '--json'], memoryIO()).stdout.join('\n'));
    expect(payload.presets.length).toBeGreaterThan(0);
    expect(payload.presets[0]).toHaveProperty('trimSize');
  });
});

describe('runCli / check', () => {
  const CHECKABLE_PROJECT =
    'project:\n  title: "夏の話"\n  page_size: B5\n  resolution: 600\n' +
    '  color_mode: monochrome\n  bleed_mm: 3\n  printer: sample-b5-mono\n';

  function fourPages() {
    const entries = [1, 2, 3, 4]
      .map(
        (index) =>
          `  - id: page-00${index}\n    file: pages/page-00${index}/source.psd\n    order: ${index}\n`,
      )
      .join('');
    return `pages:\n${entries}`;
  }

  function checkable(project = CHECKABLE_PROJECT) {
    const io = memoryIO({ 'project.yaml': project, 'pages.yaml': fourPages() });
    for (const index of [1, 2, 3, 4]) {
      io.files.set(`pages/page-00${index}/source.psd`, 'dummy');
    }
    return io;
  }

  it('project.yaml が無ければ実行できなかったとして扱う', () => {
    expect(runCli(['check'], memoryIO()).code).toBe(EXIT.failed);
  });

  it('プリセットの指定が無ければ使い方の誤りにする', () => {
    const io = memoryIO({ 'project.yaml': VALID_PROJECT });
    const result = runCli(['check'], io);
    expect(result.code).toBe(EXIT.usage);
    expect(result.stderr.join('\n')).toContain('sample-b5-mono');
  });

  it('条件を満たしていれば成功する', () => {
    const result = runCli(['check'], checkable());
    expect(result.code).toBe(EXIT.ok);
    expect(result.stdout.join('\n')).toContain('入稿できる形です');
  });

  it('満たしていなければ 1 で終わり、期待値と実際の値を出す', () => {
    const result = runCli(['check'], checkable(CHECKABLE_PROJECT.replace('bleed_mm: 3', 'bleed_mm: 1')));
    expect(result.code).toBe(EXIT.invalid);
    const text = result.stdout.join('\n');
    expect(text).toContain('塗り足し');
    expect(text).toContain('1mm → 3mm 以上');
  });

  it('--printer は project.yaml の指定より優先する', () => {
    const io = checkable();
    expect(runCli(['check'], io).code).toBe(EXIT.ok);
    // A5 のプリセットで見れば判型が合わなくなる
    expect(runCli(['check', '--printer', 'sample-a5-mono'], io).code).toBe(EXIT.invalid);
  });

  it('自分で書いたプリセットを読める', () => {
    const io = checkable(CHECKABLE_PROJECT.replace('sample-b5-mono', 'printers/mine.yaml'));
    io.files.set(
      'printers/mine.yaml',
      'printer:\n  name: mine\n  trim_size: A4\n  color_mode: monochrome\n',
    );
    const result = runCli(['check'], io);
    expect(result.code).toBe(EXIT.invalid);
    expect(result.stdout.join('\n')).toContain('mine');
  });

  it('プリセットが見つからなければ不備として扱う', () => {
    const result = runCli(['check', '--printer', 'nope'], checkable());
    expect(result.code).toBe(EXIT.invalid);
    expect(result.stdout.join('\n')).toContain('nope');
  });

  it('設定に不備があれば入稿チェックまで進まない', () => {
    const io = memoryIO({ 'project.yaml': 'project: {}\n' });
    const result = runCli(['check', '--printer', 'sample-b5-mono'], io);
    expect(result.code).toBe(EXIT.invalid);
    expect(result.stdout.join('\n')).toContain('manga validate');
  });

  it('原稿ファイルが無いページを、ページ単位で報告する', () => {
    const io = checkable();
    io.files.delete('pages/page-002/source.psd');
    const result = runCli(['check'], io);
    expect(result.code).toBe(EXIT.invalid);
    expect(result.stdout.join('\n')).toContain('page-002');
  });

  it('--json は検査結果をそのまま出す', () => {
    const payload = JSON.parse(runCli(['check', '--json'], checkable()).stdout.join('\n'));
    expect(payload.ok).toBe(true);
    expect(payload.printer).toBe('sample-b5-mono');
    expect(payload.printerSource).toBe('bundled');
    expect(payload.totalPages).toBe(4);
    expect(payload.results.some((entry: { id: string }) => entry.id === 'trim_size')).toBe(true);
  });

  it('ひな形のプリセットは読めて、ページが無いことを指摘する', () => {
    const io = memoryIO();
    runCli(['init', '夏の話'], io);
    expect(io.files.has('printers/sample.yaml')).toBe(true);
    const result = runCli(['check'], io);
    // ページがまだ 1 枚も無いので、最少ページ数で引っかかるのが正しい
    expect(result.code).toBe(EXIT.invalid);
    expect(result.stdout.join('\n')).toContain('printers/sample.yaml');
  });
});

describe('runCli / export images', () => {
  const EXPORT_PROJECT = 'project:\n  title: "夏の話"\n  page_size: B5\n';

  function withImages() {
    const io = memoryIO({
      'project.yaml': EXPORT_PROJECT,
      'pages.yaml':
        'pages:\n' +
        '  - id: page-001\n    file: pages/page-001/source.png\n    order: 1\n' +
        '  - id: page-002\n    file: pages/page-002/source.png\n    order: 2\n',
      'pages/page-001/source.png': 'IMAGE-1',
      'pages/page-002/source.png': 'IMAGE-2',
    });
    return io;
  }

  it('種類を省いたら使い方の誤りにする', () => {
    expect(runCli(['export'], withImages()).code).toBe(EXIT.usage);
  });

  it('知らない種類は使い方の誤りにする', () => {
    const result = runCli(['export', 'pdf'], withImages());
    expect(result.code).toBe(EXIT.usage);
    expect(result.stderr[0]).toContain('pdf');
  });

  it('project.yaml が無ければ実行できなかったとして扱う', () => {
    expect(runCli(['export', 'images'], memoryIO()).code).toBe(EXIT.failed);
  });

  it('ページ順に、決めた名前で書き出す', () => {
    const io = withImages();
    const result = runCli(['export', 'images'], io);
    expect(result.code).toBe(EXIT.ok);
    expect(io.files.get('out/001_page-001.png')).toBe('IMAGE-1');
    expect(io.files.get('out/002_page-002.png')).toBe('IMAGE-2');
  });

  it('変えていないページは作り直さない', () => {
    const io = withImages();
    expect(runCli(['export', 'images'], io).code).toBe(EXIT.ok);
    const again = runCli(['export', 'images'], io);
    const payload = JSON.parse(runCli(['export', 'images', '--json'], io).stdout.join('\n'));
    expect(again.stdout.join('\n')).toContain('そのまま');
    expect(payload.written).toBe(0);
    expect(payload.skipped).toBe(2);
  });

  it('変えたページだけ作り直す', () => {
    const io = withImages();
    runCli(['export', 'images'], io);
    // 1 ページだけ書き換える
    io.files.set('pages/page-002/source.png', 'IMAGE-2b');
    io.touch('pages/page-002/source.png');
    const payload = JSON.parse(runCli(['export', 'images', '--json'], io).stdout.join('\n'));
    expect(payload.written).toBe(1);
    expect(payload.skipped).toBe(1);
    expect(io.files.get('out/002_page-002.png')).toBe('IMAGE-2b');
  });

  it('書き出した画像が無いページを報告する', () => {
    const io = memoryIO({
      'project.yaml': EXPORT_PROJECT,
      'pages.yaml': 'pages:\n  - id: p1\n    file: pages/p1/source.kra\n    order: 1\n',
    });
    const result = runCli(['export', 'images'], io);
    expect(result.code).toBe(EXIT.invalid);
    expect(result.stdout.join('\n')).toContain('pages/p1/export.png');
  });

  it('そのまま使えない原稿でも、書き出した画像があれば使う', () => {
    const io = memoryIO({
      'project.yaml': EXPORT_PROJECT,
      'pages.yaml': 'pages:\n  - id: p1\n    file: pages/p1/source.kra\n    order: 1\n',
      'pages/p1/export.png': 'EXPORTED',
    });
    expect(runCli(['export', 'images'], io).code).toBe(EXIT.ok);
    expect(io.files.get('out/001_p1.png')).toBe('EXPORTED');
  });

  it('--dry-run では書き込まない', () => {
    const io = withImages();
    const result = runCli(['export', 'images', '--dry-run'], io);
    expect(result.code).toBe(EXIT.ok);
    expect(io.files.has('out/001_page-001.png')).toBe(false);
    expect(result.stdout.join('\n')).toContain('書き込みません');
  });

  it('ノンブルが有効なら、置き場所を別に出す', () => {
    const io = withImages();
    io.files.set(
      'project.yaml',
      `${EXPORT_PROJECT}pagination:\n  enabled: true\n  position: bottom-outer\n`,
    );
    expect(runCli(['export', 'images'], io).code).toBe(EXIT.ok);
    const written = JSON.parse(io.files.get('out/pagination.json')!);
    expect(written.pages).toHaveLength(2);
    expect(written.pages[0].pagination[0]).toMatchObject({ number: 1, position: 'bottom-right' });
  });

  it('ノンブルが無効なら置き場所は出さない', () => {
    const io = withImages();
    runCli(['export', 'images'], io);
    expect(io.files.has('out/pagination.json')).toBe(false);
  });

  it('設定に不備があれば書き出さない', () => {
    const io = memoryIO({ 'project.yaml': 'project: {}\n' });
    const result = runCli(['export', 'images'], io);
    expect(result.code).toBe(EXIT.invalid);
    expect(result.stdout.join('\n')).toContain('manga validate');
  });

  it('ページが無ければ、その旨を伝えて成功する', () => {
    const io = memoryIO({ 'project.yaml': EXPORT_PROJECT });
    const result = runCli(['export', 'images'], io);
    expect(result.code).toBe(EXIT.ok);
    expect(result.stdout.join('\n')).toContain('書き出すページがありません');
  });

  it('書き込みに失敗したら 3 で終わる', () => {
    const io = withImages();
    io.copyFile = () => {
      throw new Error('disk full');
    };
    const result = runCli(['export', 'images'], io);
    expect(result.code).toBe(EXIT.failed);
    expect(result.stderr.join('\n')).toContain('disk full');
  });

  it('ひな形は CI の設定と書き出しの設定を含む', () => {
    const io = memoryIO();
    runCli(['init', '夏の話'], io);
    expect(io.files.has('.github/workflows/manuscript-ci.yml')).toBe(true);
    expect(io.files.has('.github/workflows/release.yml')).toBe(true);
    expect(io.files.get('.gitignore')).toContain('out/');
    // 原稿の中身は取ってこない（転送量を抑えるため）
    expect(io.files.get('.github/workflows/manuscript-ci.yml')).toContain('lfs: false');
    // 書き出しには要る
    expect(io.files.get('.github/workflows/release.yml')).toContain('lfs: true');
  });
});

/** git の代わりに、決めた答えを返す差し替え */
function gitStub(answers: Record<string, { code?: number; stdout?: string; stderr?: string }>) {
  const calls: string[][] = [];
  const run = (command: string, args: string[]) => {
    calls.push([command, ...args]);
    const key = args.slice(0, 2).join(' ');
    const found = answers[key] ?? answers[args.join(' ')];
    return { code: found?.code ?? 0, stdout: found?.stdout ?? '', stderr: found?.stderr ?? '' };
  };
  return { run, calls };
}

const TEAM_PROJECT =
  'project:\n  title: "夏の話"\n  page_size: B5\n  members:\n    - name: 太郎\n      github: taro-example\n';
const TEAM_PAGES =
  'pages:\n  - id: page-001\n    file: pages/page-001/source.kra\n    order: 1\n    assignee: 太郎\n' +
  '  - id: page-002\n    file: pages/page-002/source.kra\n    order: 2\n';

function teamIO(git: { run: CliIO['run'] }) {
  const io = memoryIO({
    'project.yaml': TEAM_PROJECT,
    'pages.yaml': TEAM_PAGES,
    'pages/page-001/source.kra': 'x',
    'pages/page-002/source.kra': 'x',
  });
  return { ...io, run: git.run };
}

describe('runCli / locks', () => {
  it('誰が何を持っているかを一覧する', () => {
    const git = gitStub({
      'lfs locks': {
        stdout: '[{"id":"1","path":"pages/page-001/source.kra","owner":{"name":"taro-example"}}]',
      },
      'config --get': { stdout: 'taro-example\n' },
    });
    const result = runCli(['locks'], teamIO(git));
    expect(result.code).toBe(EXIT.ok);
    const text = result.stdout.join('\n');
    expect(text).toContain('page-001');
    expect(text).toContain('自分');
    expect(text).toContain('page-002');
    expect(text).toContain('空き');
  });

  it('占有せずに直していたら知らせる', () => {
    const git = gitStub({
      'lfs locks': { stdout: '[]' },
      'status --porcelain': { stdout: ' M pages/page-002/source.kra\n' },
      'config --get': { stdout: 'taro-example\n' },
    });
    const result = runCli(['locks'], teamIO(git));
    expect(result.code).toBe(EXIT.ok);
    expect(result.stdout.join('\n')).toContain('占有せずに直しています');
  });

  it('--strict なら気になるところがあるだけで失敗にする', () => {
    const git = gitStub({
      'lfs locks': { stdout: '[]' },
      'status --porcelain': { stdout: ' M pages/page-002/source.kra\n' },
      'config --get': { stdout: 'taro-example\n' },
    });
    expect(runCli(['locks', '--strict'], teamIO(git)).code).toBe(EXIT.invalid);
  });

  it('--json では警告を issues として出す', () => {
    const git = gitStub({
      'lfs locks': { stdout: '[]' },
      'status --porcelain': { stdout: ' M pages/page-002/source.kra\n' },
      'config --get': { stdout: 'me\n' },
    });
    const result = runCli(['locks', '--json'], teamIO(git));
    const payload = JSON.parse(result.stdout.join('\n'));
    expect(payload.ok).toBe(false);
    expect(payload.me).toBe('me');
    expect(payload.issues[0].path).toBe('page-002');
  });

  it('git lfs が使えなければ、確かめる場所を伝えて失敗する', () => {
    const git = gitStub({ 'lfs locks': { code: 1, stderr: 'lfs: unknown command' } });
    const result = runCli(['locks'], teamIO(git));
    expect(result.code).toBe(EXIT.failed);
    expect(result.stderr.join('\n')).toContain('git lfs install');
  });

  it('コマンドを動かせない環境では、その旨だけを伝える', () => {
    const result = runCli(['locks'], memoryIO({ 'project.yaml': TEAM_PROJECT }));
    expect(result.code).toBe(EXIT.failed);
    expect(result.stderr.join('\n')).toContain('占有を扱えません');
  });
});

describe('runCli / lock・unlock', () => {
  it('ページ id を git lfs lock のパスに置き換える', () => {
    const git = gitStub({});
    const result = runCli(['lock', 'page-001'], teamIO(git));
    expect(result.code).toBe(EXIT.ok);
    expect(git.calls).toEqual([['git', 'lfs', 'lock', 'pages/page-001/source.kra']]);
  });

  it('複数のページをまとめて占有できる', () => {
    const git = gitStub({});
    runCli(['lock', 'page-001', 'page-002'], teamIO(git));
    expect(git.calls).toHaveLength(2);
  });

  it('知らないページ id は失敗として数える', () => {
    const git = gitStub({});
    const result = runCli(['lock', 'page-999'], teamIO(git));
    expect(result.code).toBe(EXIT.invalid);
    expect(result.stdout.join('\n')).toContain('ページ一覧にありません');
    expect(git.calls).toHaveLength(0);
  });

  it('--dry-run では git を呼ばずに、やることだけ見せる', () => {
    const git = gitStub({});
    const result = runCli(['lock', 'page-001', '--dry-run'], teamIO(git));
    expect(result.code).toBe(EXIT.ok);
    expect(git.calls).toHaveLength(0);
    expect(result.stdout.join('\n')).toContain('git lfs lock pages/page-001/source.kra');
  });

  it('unlock は手放し、--force で他人のものも外す', () => {
    const git = gitStub({});
    const io = teamIO(git);
    runCli(['unlock', 'page-001'], io);
    runCli(['unlock', 'page-001', '--force'], io);
    expect(git.calls[0]).toEqual(['git', 'lfs', 'unlock', 'pages/page-001/source.kra']);
    expect(git.calls[1]).toEqual(['git', 'lfs', 'unlock', '--force', 'pages/page-001/source.kra']);
  });

  it('git が断ったときは、その理由を見せる', () => {
    const git = gitStub({ 'lfs lock': { code: 1, stderr: 'already locked by hanako\n' } });
    const result = runCli(['lock', 'page-001'], teamIO(git));
    expect(result.code).toBe(EXIT.invalid);
    expect(result.stdout.join('\n')).toContain('already locked by hanako');
  });

  it('ページを指定しなければ使い方の誤りにする', () => {
    const git = gitStub({});
    expect(runCli(['lock'], teamIO(git)).code).toBe(EXIT.usage);
  });
});

describe('runCli / locks --against', () => {
  it('手元の変更ではなく、指定した参照との差分を見る', () => {
    const git = gitStub({
      'lfs locks': { stdout: '[]' },
      // 手元は綺麗でも、取り込み先との差分があれば直したものとして扱う
      'status --porcelain': { stdout: '' },
      'diff --name-only': { stdout: 'pages/page-001/source.kra\n' },
      'config --get': { stdout: 'me\n' },
    });
    const result = runCli(['locks', '--against', 'origin/main', '--strict'], teamIO(git));
    expect(result.code).toBe(EXIT.invalid);
    expect(result.stdout.join('\n')).toContain('占有せずに直しています');
    expect(git.calls.some((call) => call.includes('origin/main...HEAD'))).toBe(true);
  });

  it('促すだけの知らせでは --strict でも止めない', () => {
    const git = gitStub({
      'lfs locks': {
        stdout: '[{"id":"1","path":"pages/page-001/source.kra","owner":{"name":"me"}}]',
      },
      'status --porcelain': { stdout: '' },
      'config --get': { stdout: 'me\n' },
    });
    const result = runCli(['locks', '--strict'], teamIO(git));
    expect(result.code).toBe(EXIT.ok);
    expect(result.stdout.join('\n')).toContain('お知らせ');
  });
});

/** テスト用の .kra を組み立てる */
function kraBytes(options: { width?: number; height?: number; merged?: boolean } = {}): Uint8Array {
  const { width = 4441, height = 6213, merged = true } = options;
  const encoder = new TextEncoder();
  const files: Record<string, Uint8Array> = {
    mimetype: encoder.encode('application/x-krita'),
    'maindoc.xml': encoder.encode(
      `<DOC><IMAGE name="p" width="${width}" height="${height}" x-res="600" y-res="600" colorspacename="GRAYA">` +
        '<layers><layer name="ペン入れ" nodetype="paintlayer" visible="1" opacity="255" compositeop="normal"/></layers>' +
        '</IMAGE></DOC>',
    ),
  };
  if (merged) {
    files['mergedimage.png'] = new Uint8Array([137, 80, 78, 71, 9, 9, 9]);
  }
  return zipSync(files);
}

function kraProject(printer?: string): string {
  return (
    'project:\n  title: "Krita の試し"\n  page_size: B5\n  resolution: 600\n  bleed_mm: 3\n' +
    (printer ? `  printer: ${printer}\n` : '') +
    'export:\n  dir: out\n  naming: "{n:3}"\n  format: png\n'
  );
}
const KRA_PAGES = 'pages:\n  - id: page-001\n    file: pages/page-001/source.kra\n    order: 1\n';

function kraIO(options: { merged?: boolean; width?: number } = {}) {
  const io = memoryIO({ 'project.yaml': kraProject(), 'pages.yaml': KRA_PAGES });
  io.files.set('pages/page-001/source.kra', '<kra>');
  io.binaries.set('pages/page-001/source.kra', kraBytes(options));
  return io;
}

describe('runCli / kra info', () => {
  it('Krita 無しで中身を読み取る', () => {
    const result = runCli(['kra', 'info', 'pages/page-001/source.kra'], kraIO());
    expect(result.code).toBe(EXIT.ok);
    const text = result.stdout.join('\n');
    expect(text).toContain('4441×6213px');
    expect(text).toContain('600×600dpi');
    expect(text).toContain('GRAYA');
    expect(text).toContain('ペン入れ');
  });

  it('中の絵が無ければ、その旨と直し方を伝える', () => {
    const result = runCli(['kra', 'info', 'pages/page-001/source.kra'], kraIO({ merged: false }));
    expect(result.stdout.join('\n')).toContain('中の絵    なし');
    expect(result.stdout.join('\n')).toContain('Krita で開いて保存し直す');
  });

  it('.kra 以外は断る', () => {
    expect(runCli(['kra', 'info', 'a.png'], kraIO()).code).toBe(EXIT.usage);
  });

  it('操作を書かなければ使い方の誤りにする', () => {
    expect(runCli(['kra'], kraIO()).code).toBe(EXIT.usage);
    expect(runCli(['kra', 'export', 'a.kra'], kraIO()).code).toBe(EXIT.usage);
  });

  it('.kra として読めなければ断る', () => {
    const io = kraIO();
    io.binaries.set('pages/page-001/source.kra', new Uint8Array([1, 2, 3]));
    const result = runCli(['kra', 'info', 'pages/page-001/source.kra'], io);
    expect(result.code).toBe(EXIT.invalid);
    expect(result.stderr.join('\n')).toContain('ZIP ではありません');
  });
});

describe('runCli / export images と .kra', () => {
  it('中の絵をそのままページ画像にする（Krita は呼ばない）', () => {
    const io = kraIO();
    const result = runCli(['export', 'images'], io);
    expect(result.code).toBe(EXIT.ok);
    expect(result.stdout.join('\n')).toContain('（中の絵）');
    expect(io.binaries.get('out/001.png')).toEqual(new Uint8Array([137, 80, 78, 71, 9, 9, 9]));
  });

  it('隣に書き出した画像があればそちらを使う（手で調整したものを優先）', () => {
    const io = kraIO();
    io.files.set('pages/page-001/export.png', 'てで書き出したもの');
    const result = runCli(['export', 'images'], io);
    expect(result.code).toBe(EXIT.ok);
    expect(result.stdout.join('\n')).toContain('← pages/page-001/export.png');
    expect(result.stdout.join('\n')).not.toContain('（中の絵）');
  });

  it('中の絵が無く Krita も無ければ、直し方を伝えて止まる', () => {
    const result = runCli(['export', 'images'], kraIO({ merged: false }));
    expect(result.code).toBe(EXIT.failed);
    expect(result.stderr.join('\n')).toContain('Krita で開いて保存し直す');
  });

  it('中の絵が無くても Krita がいれば描き直してもらう', () => {
    const calls: string[][] = [];
    const io = kraIO({ merged: false });
    const run: CliIO['run'] = (command, args) => {
      calls.push([command, ...args]);
      if (args[0] === '--version') {
        return { code: 0, stdout: 'Krita 5.2.2', stderr: '' };
      }
      // --export --export-filename <out> <src>
      io.files.set(args[2], '<krita が描いたもの>');
      return { code: 0, stdout: '', stderr: '' };
    };
    const result = runCli(['export', 'images'], { ...io, run });
    expect(result.code).toBe(EXIT.ok);
    expect(result.stdout.join('\n')).toContain('（Krita で描き直し）');
    expect(calls[0]).toEqual(['krita', '--version']);
    expect(calls[1]).toEqual([
      'krita',
      '--export',
      '--export-filename',
      'out/001.png',
      'pages/page-001/source.kra',
    ]);
  });

  it('Krita の場所は環境変数で差し替えられる', () => {
    const calls: string[][] = [];
    const io = kraIO({ merged: false });
    const run: CliIO['run'] = (command, args) => {
      calls.push([command, ...args]);
      if (args[0] === '--version') {
        return { code: 0, stdout: '', stderr: '' };
      }
      io.files.set(args[2], 'x');
      return { code: 0, stdout: '', stderr: '' };
    };
    runCli(['export', 'images'], { ...io, run, env: () => ({ KRITA_PATH: '/opt/krita' }) });
    expect(calls[0][0]).toBe('/opt/krita');
  });
});

describe('runCli / check と .kra', () => {
  it('原稿の実寸が設定と合っていれば通す', () => {
    const io = kraIO();
    io.files.set('project.yaml', kraProject('sample-b5-mono'));
    const result = runCli(['check'], io);
    expect(result.stdout.join('\n')).toContain('1 ページとも合っています');
  });

  it('原稿の実寸が違えば見つける', () => {
    const io = kraIO({ width: 800 });
    io.files.set('project.yaml', kraProject('sample-b5-mono'));
    const result = runCli(['check'], io);
    expect(result.code).toBe(EXIT.invalid);
    expect(result.stdout.join('\n')).toContain('page-001: 800×6213px');
  });
});
