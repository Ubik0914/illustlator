/**
 * EPUB の組み立て。
 *
 * EPUB は決まった名前の XML と画像をまとめた ZIP なので、専用のライブラリを
 * 使わずに中身を組み立てる。何が入るかがそのまま見えるほうが、うまく開けない
 * ときに追いやすいため。
 *
 * 漫画は固定レイアウト（pre-paginated）で出す。文字を流し込むのではなく、
 * 1 ページ 1 枚の絵をそのまま見せるものなので
 */

import type { ExportTask } from './export';
import { mediaTypeOf, type ImageSize } from './imageSize';
import type { ProjectConfig, ValidationIssue } from './schema';

/** ZIP に入れる中身。無圧縮で入れるものは store を立てる */
export interface EpubEntry {
  path: string;
  data: Uint8Array;
  /** 圧縮せずにそのまま入れる。mimetype だけがこれに当たる */
  store: boolean;
}

export interface EpubPage {
  /** ページの中の通し番号（1 から） */
  index: number;
  pageId: string;
  /** 画像の置き場所（EPUB の中での相対パス） */
  imageHref: string;
  /** 元の画像 */
  source: string;
  size: ImageSize;
  /** 見開きの左右どちらに置くか。決められなければ null */
  spreadSide: 'left' | 'right' | null;
}

export interface EpubPlan {
  pages: EpubPage[];
  issues: ValidationIssue[];
  /** 右から左へ読むか */
  rightToLeft: boolean;
  title: string;
  author: string | null;
  language: string;
  /** 作品を表す変わらない名前 */
  identifier: string;
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * 作品を表す変わらない名前を作る。
 *
 * 作り直すたびに変わる値を使うと、電子書籍の側では毎回「別の本」に見える。
 * 題名と話数から決めておけば、同じ作品はいつ作り直しても同じ名前になる
 */
export function bookIdentifier(title: string, episode: number | null): string {
  const slug = title
    .trim()
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, '-')
    .replace(/^-|-$/g, '');
  return episode === null ? `urn:manga:${slug}` : `urn:manga:${slug}:${episode}`;
}

/**
 * EPUB に入れるページを決める
 *
 * @param sizes 画像の大きさを調べる手段。読めなければ null
 */
export function planEpub(
  config: ProjectConfig,
  tasks: ExportTask[],
  sizes: (path: string) => ImageSize | null,
): EpubPlan {
  const issues: ValidationIssue[] = [];
  const pages: EpubPage[] = [];

  tasks.forEach((task, index) => {
    const size = sizes(task.source);
    if (size === null) {
      issues.push({
        path: `pages[${index}].file`,
        message: `画像の大きさが読めません: ${task.source}（png か jpg にしてください）`,
      });
      return;
    }
    const extension = /\.([a-zA-Z0-9]+)$/.exec(task.source)?.[1].toLowerCase() ?? 'png';
    pages.push({
      index: pages.length + 1,
      pageId: task.pageId,
      imageHref: `images/${String(pages.length + 1).padStart(4, '0')}.${extension}`,
      source: task.source,
      size,
      // 見開きのときは、どちら側に置くかをノンブルの割り当てから借りる
      spreadSide: task.pagination.length > 0 ? task.pagination[0].side : null,
    });
  });

  if (pages.length === 0 && issues.length === 0) {
    issues.push({ path: 'pages', message: 'EPUB にするページがありません' });
  }

  return {
    pages,
    issues,
    rightToLeft: config.binding === 'right',
    title: config.title,
    author: config.author,
    language: config.language,
    identifier: bookIdentifier(config.title, config.episode),
  };
}

function containerXml(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
`;
}

function styleCss(): string {
  return `html, body { margin: 0; padding: 0; }
body { text-align: center; }
img { display: block; width: 100%; height: 100%; }
`;
}

/** 1 ページぶんの XHTML。表示領域を画素数に合わせるのが固定レイアウトの要 */
function pageXhtml(page: EpubPage, language: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${escapeXml(language)}" lang="${escapeXml(language)}">
<head>
  <meta charset="utf-8"/>
  <title>${page.index}</title>
  <meta name="viewport" content="width=${page.size.width}, height=${page.size.height}"/>
  <link rel="stylesheet" type="text/css" href="style.css"/>
</head>
<body>
  <img src="${page.imageHref}" alt=""/>
</body>
</html>
`;
}

function navXhtml(plan: EpubPlan): string {
  const items = plan.pages
    .map(
      (page) =>
        `      <li><a href="page-${String(page.index).padStart(4, '0')}.xhtml">${page.index}</a></li>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${escapeXml(plan.language)}" lang="${escapeXml(plan.language)}">
<head>
  <meta charset="utf-8"/>
  <title>${escapeXml(plan.title)}</title>
</head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>目次</h1>
    <ol>
${items}
    </ol>
  </nav>
</body>
</html>
`;
}

function tocNcx(plan: EpubPlan): string {
  const points = plan.pages
    .map(
      (page, index) => `    <navPoint id="np-${page.index}" playOrder="${index + 1}">
      <navLabel><text>${page.index}</text></navLabel>
      <content src="page-${String(page.index).padStart(4, '0')}.xhtml"/>
    </navPoint>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="${escapeXml(plan.identifier)}"/>
    <meta name="dtb:depth" content="1"/>
    <meta name="dtb:totalPageCount" content="0"/>
    <meta name="dtb:maxPageNumber" content="0"/>
  </head>
  <docTitle><text>${escapeXml(plan.title)}</text></docTitle>
  <navMap>
${points}
  </navMap>
</ncx>
`;
}

function contentOpf(plan: EpubPlan, modified: string): string {
  const manifest: string[] = [
    '    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    '    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
    '    <item id="css" href="style.css" media-type="text/css"/>',
  ];
  const spine: string[] = [];
  for (const page of plan.pages) {
    const name = String(page.index).padStart(4, '0');
    manifest.push(
      `    <item id="p${page.index}" href="page-${name}.xhtml" media-type="application/xhtml+xml"/>`,
    );
    manifest.push(
      `    <item id="i${page.index}" href="${page.imageHref}" media-type="${mediaTypeOf(page.imageHref) ?? 'image/png'}"/>`,
    );
    // 見開きのどちら側に置くかを伝える。指定が無ければ見る側に任せる
    const side =
      page.spreadSide === null
        ? ''
        : ` properties="page-spread-${page.spreadSide}"`;
    spine.push(`    <itemref idref="p${page.index}"${side}/>`);
  }

  const creator =
    plan.author === null
      ? ''
      : `    <dc:creator id="creator">${escapeXml(plan.author)}</dc:creator>\n`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${escapeXml(plan.language)}" prefix="rendition: http://www.idpf.org/vocab/rendition/#">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${escapeXml(plan.identifier)}</dc:identifier>
    <dc:title>${escapeXml(plan.title)}</dc:title>
    <dc:language>${escapeXml(plan.language)}</dc:language>
${creator}    <meta property="dcterms:modified">${modified}</meta>
    <meta property="rendition:layout">pre-paginated</meta>
    <meta property="rendition:spread">landscape</meta>
  </metadata>
  <manifest>
${manifest.join('\n')}
  </manifest>
  <spine toc="ncx" page-progression-direction="${plan.rightToLeft ? 'rtl' : 'ltr'}">
${spine.join('\n')}
  </spine>
</package>
`;
}

/**
 * EPUB に入れるファイルを全部組み立てる
 *
 * @param readImage 画像を読む手段
 * @param modified 更新日時。作り直すたびに変わらないよう、呼び出し側で決める
 */
export function buildEpubEntries(
  plan: EpubPlan,
  readImage: (path: string) => Uint8Array | null,
  modified: string,
): EpubEntry[] {
  const text = (path: string, content: string): EpubEntry => ({
    path,
    data: new TextEncoder().encode(content),
    store: false,
  });

  const entries: EpubEntry[] = [
    // mimetype は必ず先頭に、圧縮せずに入れる。EPUB を開く側がここを見て
    // 中身を判断するため
    { path: 'mimetype', data: new TextEncoder().encode('application/epub+zip'), store: true },
    text('META-INF/container.xml', containerXml()),
    text('OEBPS/content.opf', contentOpf(plan, modified)),
    text('OEBPS/nav.xhtml', navXhtml(plan)),
    text('OEBPS/toc.ncx', tocNcx(plan)),
    text('OEBPS/style.css', styleCss()),
  ];

  for (const page of plan.pages) {
    entries.push(
      text(`OEBPS/page-${String(page.index).padStart(4, '0')}.xhtml`, pageXhtml(page, plan.language)),
    );
    const bytes = readImage(page.source);
    if (bytes === null) {
      throw new Error(`画像が読めません: ${page.source}`);
    }
    entries.push({ path: `OEBPS/${page.imageHref}`, data: bytes, store: false });
  }

  return entries;
}
