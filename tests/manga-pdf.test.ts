import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName } from 'pdf-lib';
import { runCli, runCliAsync, EXIT, type CliIO } from '@/manga/cli/run';
import { BUNDLED_PRESETS } from '@/manga/printer';

// 1x1 の PNG。埋め込みが通るかを見るだけなので、絵の中身は問わない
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
    copyFile: (from, to) => {
      files.set(to, files.get(from) ?? '');
      const raw = binaries.get(from);
      if (raw) {
        binaries.set(to, raw);
      }
    },
    readBinary: (path) => binaries.get(path) ?? null,
    writeBinary: (path, data) => {
      binaries.set(path, data);
      files.set(path, `<${data.length} バイト>`);
    },
  };
}

/** B5・右綴じ・見開き 1 つを含む 3 ページの作品を用意する */
function project(extra = '') {
  const io = memoryIO({
    'project.yaml': `project:\n  title: "夏の話"\n  page_size: B5\n  bleed_mm: 3\n  binding: right\n${extra}`,
    'pages.yaml':
      'pages:\n' +
      '  - id: page-001\n    file: pages/page-001/source.png\n    order: 1\n' +
      '  - id: page-002\n    file: pages/page-002/source.png\n    order: 2\n    spread: true\n' +
      '  - id: page-003\n    file: pages/page-003/source.png\n    order: 3\n',
  });
  for (const id of ['page-001', 'page-002', 'page-003']) {
    io.files.set(`pages/${id}/source.png`, 'PNG');
    io.binaries.set(`pages/${id}/source.png`, PNG_1X1);
  }
  return io;
}

/** できあがった PDF を読み直す */
async function readPdf(io: ReturnType<typeof project>, path: string) {
  const bytes = io.binaries.get(path);
  expect(bytes).toBeDefined();
  return PDFDocument.load(bytes!);
}

const mm = (pt: number) => (pt * 25.4) / 72;

describe('manga export pdf', () => {
  it('閲覧用は仕上がりサイズちょうどで、見開きはそのまま', async () => {
    const io = project();
    const result = await runCliAsync(['export', 'pdf'], io);
    expect(result.code).toBe(EXIT.ok);

    const doc = await readPdf(io, 'out/夏の話-view.pdf');
    // 見開きをまとめるので 3 面
    expect(doc.getPageCount()).toBe(3);
    const first = doc.getPage(0).getSize();
    expect(mm(first.width)).toBeCloseTo(182, 1);
    expect(mm(first.height)).toBeCloseTo(257, 1);
    // 見開きの面は横に 2 倍
    expect(mm(doc.getPage(1).getSize().width)).toBeCloseTo(364, 1);
  });

  it('印刷用は塗り足しを含み、見開きを単ページに分ける', async () => {
    const io = project();
    const result = await runCliAsync(['export', 'pdf', '--purpose', 'print'], io);
    expect(result.code).toBe(EXIT.ok);

    const doc = await readPdf(io, 'out/夏の話-print.pdf');
    // 見開きが 2 面に分かれるので 4 面
    expect(doc.getPageCount()).toBe(4);
    for (let index = 0; index < doc.getPageCount(); index++) {
      const size = doc.getPage(index).getSize();
      // 仕上がり + 塗り足し 3mm ずつ
      expect(mm(size.width)).toBeCloseTo(188, 1);
      expect(mm(size.height)).toBeCloseTo(263, 1);
    }
  });

  it('印刷用は仕上がり位置を PDF 自身に持たせる', async () => {
    const io = project();
    await runCliAsync(['export', 'pdf', '--purpose', 'print'], io);
    const doc = await readPdf(io, 'out/夏の話-print.pdf');
    const trimBox = doc.getPage(0).node.get(PDFName.of('TrimBox'));
    expect(trimBox).toBeDefined();
    // 3mm 内側から、182x257mm ぶん
    const numbers = String(trimBox).match(/[\d.]+/g)!.map(Number);
    expect(mm(numbers[0])).toBeCloseTo(3, 1);
    expect(mm(numbers[2] - numbers[0])).toBeCloseTo(182, 1);
    expect(mm(numbers[3] - numbers[1])).toBeCloseTo(257, 1);
  });

  it('右綴じなら右から左へ読む形にする', async () => {
    const io = project();
    await runCliAsync(['export', 'pdf'], io);
    const doc = await readPdf(io, 'out/夏の話-view.pdf');
    expect(String(doc.catalog.get(PDFName.of('ViewerPreferences')))).toContain('R2L');
  });

  it('左綴じなら左から右のまま', async () => {
    const io = memoryIO({
      'project.yaml': 'project:\n  title: "Left"\n  page_size: B5\n  binding: left\n',
      'pages.yaml': 'pages:\n  - id: p1\n    file: pages/p1/source.png\n    order: 1\n',
    });
    io.files.set('pages/p1/source.png', 'PNG');
    io.binaries.set('pages/p1/source.png', PNG_1X1);
    await runCliAsync(['export', 'pdf'], io);
    const doc = await readPdf(io as never, 'out/Left-view.pdf');
    expect(String(doc.catalog.get(PDFName.of('ViewerPreferences')))).not.toContain('R2L');
  });

  it('見開きの扱いを指定で上書きできる', async () => {
    const io = project();
    await runCliAsync(['export', 'pdf', '--spreads', 'split'], io);
    expect((await readPdf(io, 'out/夏の話-view.pdf')).getPageCount()).toBe(4);
  });

  it('--dry-run では作らない', async () => {
    const io = project();
    const result = await runCliAsync(['export', 'pdf', '--dry-run'], io);
    expect(result.code).toBe(EXIT.ok);
    expect(io.binaries.has('out/夏の話-view.pdf')).toBe(false);
    expect(result.stdout.join('\n')).toContain('書き込みません');
  });

  it('--json は用途とページ数を出す', async () => {
    const io = project();
    const result = await runCliAsync(['export', 'pdf', '--purpose', 'print', '--json'], io);
    const payload = JSON.parse(result.stdout.join('\n'));
    expect(payload.ok).toBe(true);
    expect(payload.purpose).toBe('print');
    expect(payload.spreads).toBe('split');
    expect(payload.rightToLeft).toBe(true);
    expect(payload.pageCount).toBe(4);
  });

  it('PDF に入れられない画像は、理由を添えて止める', async () => {
    const io = project();
    io.binaries.set('pages/page-001/source.png', new Uint8Array([0x42, 0x4d, 0x00]));
    const result = await runCliAsync(['export', 'pdf'], io);
    expect(result.code).toBe(EXIT.failed);
    expect(result.stderr.join('\n')).toContain('png か jpg');
  });

  it('用途の指定が想定外なら使い方の誤りにする', async () => {
    const result = await runCliAsync(['export', 'pdf', '--purpose', 'web'], project());
    expect(result.code).toBe(EXIT.usage);
    expect(result.stderr.join('\n')).toContain('--purpose');
  });

  it('印刷用 PDF の寸法が、入稿チェックの基準どおりになる', async () => {
    // 同梱プリセット sample-b5-mono は B5・塗り足し 3mm
    const io = project('  printer: sample-b5-mono\n  color_mode: monochrome\n  resolution: 600\n');
    // 3 エントリだが見開きが 1 つあるので、冊子としては 4 ページ（4 の倍数）
    expect(runCli(['check'], io).code).toBe(EXIT.ok);

    await runCliAsync(['export', 'pdf', '--purpose', 'print'], io);
    const doc = await readPdf(io, 'out/夏の話-print.pdf');
    const preset = BUNDLED_PRESETS['sample-b5-mono'];
    for (let index = 0; index < doc.getPageCount(); index++) {
      const size = doc.getPage(index).getSize();
      expect(mm(size.width)).toBeCloseTo(preset.trimSize.widthMm + preset.bleedMm * 2, 1);
      expect(mm(size.height)).toBeCloseTo(preset.trimSize.heightMm + preset.bleedMm * 2, 1);
    }
  });

  it('PDF 以外の種類は今までどおり同期の入口で扱う', async () => {
    const io = project();
    const viaAsync = await runCliAsync(['export', 'images'], io);
    expect(viaAsync.code).toBe(EXIT.ok);
    expect(runCli(['--version'], io).code).toBe(EXIT.ok);
  });
});
