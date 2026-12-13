import { describe, expect, it } from 'vitest';
import { unzipSync } from 'fflate';
import { bookIdentifier } from '@/manga/epub';
import { readImageSize, mediaTypeOf } from '@/manga/imageSize';
import { makeZip } from '@/manga/zip';
import { runCliAsync, EXIT, type CliIO } from '@/manga/cli/run';

const PNG_1X1 = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  ),
  (char) => char.charCodeAt(0),
);

function memoryIO(initial: Record<string, string> = {}): CliIO & {
  files: Map<string, string>;
  binaries: Map<string, Uint8Array>;
} {
  const files = new Map(Object.entries(initial));
  const binaries = new Map<string, Uint8Array>();
  return {
    files,
    binaries,
    readFile: (path) => files.get(path) ?? null,
    writeFile: (path, content) => {
      files.set(path, content);
    },
    exists: (path) => files.has(path),
    listDir: () => null,
    stat: (path) => (files.has(path) ? { size: 1, mtimeMs: 1 } : null),
    copyFile: () => {},
    readBinary: (path) => binaries.get(path) ?? null,
    writeBinary: (path, data) => {
      binaries.set(path, data);
      files.set(path, `<${data.length} バイト>`);
    },
  };
}

function project(extra = '') {
  const io = memoryIO({
    'project.yaml': `project:\n  title: "夏の話"\n  page_size: B5\n  binding: right\n  author: "作者"\n  language: ja\n${extra}`,
    'pages.yaml':
      'pages:\n' +
      '  - id: page-001\n    file: pages/page-001/source.png\n    order: 1\n' +
      '  - id: page-002\n    file: pages/page-002/source.png\n    order: 2\n',
  });
  for (const id of ['page-001', 'page-002']) {
    io.files.set(`pages/${id}/source.png`, 'PNG');
    io.binaries.set(`pages/${id}/source.png`, PNG_1X1);
  }
  return io;
}

function openEpub(io: ReturnType<typeof project>) {
  const bytes = io.binaries.get('out/夏の話.epub');
  expect(bytes).toBeDefined();
  const entries = unzipSync(bytes!);
  const text = (path: string) => new TextDecoder().decode(entries[path]);
  return { entries, text };
}

describe('manga export epub', () => {
  it('決まったファイルが入る', async () => {
    const io = project();
    expect((await runCliAsync(['export', 'epub'], io)).code).toBe(EXIT.ok);
    const { entries } = openEpub(io);
    for (const path of [
      'mimetype',
      'META-INF/container.xml',
      'OEBPS/content.opf',
      'OEBPS/nav.xhtml',
      'OEBPS/toc.ncx',
      'OEBPS/page-0001.xhtml',
      'OEBPS/images/0001.png',
    ]) {
      expect(Object.keys(entries)).toContain(path);
    }
  });

  it('mimetype が先頭に、圧縮されずに入る', async () => {
    const io = project();
    await runCliAsync(['export', 'epub'], io);
    const bytes = io.binaries.get('out/夏の話.epub')!;
    // ZIP の最初の項目の名前がそのまま読める位置にある
    const head = new TextDecoder().decode(bytes.slice(30, 38));
    expect(head).toBe('mimetype');
    // 無圧縮なら、中身がそのまま続く
    expect(new TextDecoder().decode(bytes.slice(38, 58))).toBe('application/epub+zip');
  });

  it('固定レイアウトで、右綴じの読み順を書く', async () => {
    const io = project();
    await runCliAsync(['export', 'epub'], io);
    const { text } = openEpub(io);
    const opf = text('OEBPS/content.opf');
    expect(opf).toContain('rendition:layout">pre-paginated');
    expect(opf).toContain('page-progression-direction="rtl"');
  });

  it('左綴じなら読み順も逆になる', async () => {
    const io = project();
    io.files.set(
      'project.yaml',
      io.files.get('project.yaml')!.replace('binding: right', 'binding: left'),
    );
    await runCliAsync(['export', 'epub'], io);
    expect(openEpub(io).text('OEBPS/content.opf')).toContain('page-progression-direction="ltr"');
  });

  it('書名・著者・言語を反映する', async () => {
    const io = project();
    await runCliAsync(['export', 'epub'], io);
    const opf = openEpub(io).text('OEBPS/content.opf');
    expect(opf).toContain('<dc:title>夏の話</dc:title>');
    expect(opf).toContain('<dc:creator id="creator">作者</dc:creator>');
    expect(opf).toContain('<dc:language>ja</dc:language>');
  });

  it('目次を作る', async () => {
    const io = project();
    await runCliAsync(['export', 'epub'], io);
    const { text } = openEpub(io);
    expect(text('OEBPS/nav.xhtml')).toContain('page-0001.xhtml');
    expect(text('OEBPS/toc.ncx')).toContain('navPoint');
  });

  it('ページの表示領域を画像の画素数に合わせる', async () => {
    const io = project();
    await runCliAsync(['export', 'epub'], io);
    // 1x1 の PNG なので width=1, height=1
    expect(openEpub(io).text('OEBPS/page-0001.xhtml')).toContain('content="width=1, height=1"');
  });

  it('作り直しても同じファイルになる', async () => {
    const a = project();
    await runCliAsync(['export', 'epub'], a);
    const b = project();
    await runCliAsync(['export', 'epub'], b);
    expect(a.binaries.get('out/夏の話.epub')).toEqual(b.binaries.get('out/夏の話.epub'));
  });

  it('識別子は題名と話数から決まる', () => {
    expect(bookIdentifier('夏の話', null)).toBe('urn:manga:夏の話');
    expect(bookIdentifier('夏の話', 3)).toBe('urn:manga:夏の話:3');
    expect(bookIdentifier('Summer Story', 1)).toBe('urn:manga:summer-story:1');
  });

  it('題名に使えない文字が入っていても書き出せる', async () => {
    const io = project();
    io.files.set('project.yaml', io.files.get('project.yaml')!.replace('夏の話', '夏/の:話'));
    const result = await runCliAsync(['export', 'epub'], io);
    expect(result.code).toBe(EXIT.ok);
    expect(io.binaries.has('out/夏_の_話.epub')).toBe(true);
  });

  it('--dry-run では作らない', async () => {
    const io = project();
    const result = await runCliAsync(['export', 'epub', '--dry-run'], io);
    expect(result.code).toBe(EXIT.ok);
    expect(io.binaries.has('out/夏の話.epub')).toBe(false);
  });

  it('大きさが読めない画像は理由を添えて止める', async () => {
    const io = project();
    io.binaries.set('pages/page-001/source.png', new Uint8Array([0x42, 0x4d, 0x00]));
    const result = await runCliAsync(['export', 'epub'], io);
    expect(result.code).toBe(EXIT.invalid);
    expect(result.stdout.join('\n')).toContain('大きさが読めません');
  });
});

describe('画像の大きさ', () => {
  it('PNG の大きさを読む', () => {
    expect(readImageSize(PNG_1X1)).toEqual({ width: 1, height: 1 });
  });

  it('分からない形式は null', () => {
    expect(readImageSize(new Uint8Array([0x42, 0x4d]))).toBeNull();
  });

  it('ファイル名から種類を決める', () => {
    expect(mediaTypeOf('a/b.png')).toBe('image/png');
    expect(mediaTypeOf('a/b.JPG')).toBe('image/jpeg');
    expect(mediaTypeOf('a/b.kra')).toBeNull();
  });
});

describe('ZIP', () => {
  it('無圧縮の指定が効く', () => {
    const zip = makeZip([
      { path: 'plain.txt', data: new TextEncoder().encode('hello'), store: true },
    ]);
    const back = unzipSync(zip);
    expect(new TextDecoder().decode(back['plain.txt'])).toBe('hello');
  });

  it('同じ中身なら同じ ZIP になる', () => {
    const make = () => makeZip([{ path: 'a.txt', data: new TextEncoder().encode('x') }]);
    expect(make()).toEqual(make());
  });
});
