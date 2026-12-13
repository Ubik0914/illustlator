/**
 * 面付けの計画（pdf.ts）から、実際の PDF を組み立てる。
 *
 * PDF の仕様は公開されていて、扱えるライブラリも揃っている。自前で書く理由が
 * ないので、ここはライブラリを呼ぶだけの薄い層にしてある。
 * 何ページになるか・どの大きさかを決めるのは pdf.ts の側で、こちらは持ち込まない
 */

import { PDFDocument, PDFName, rgb } from 'pdf-lib';
import { detectImageKind, type PdfPlan } from './pdf';

export interface PdfBuildResult {
  bytes: Uint8Array;
  pageCount: number;
}

/** トンボの線の太さ（ポイント）。細すぎると刷ったときに消える */
const MARK_WIDTH_PT = 0.3;

/**
 * 計画どおりの PDF を作る
 *
 * @param plan 面付けの計画
 * @param readImage 画像を読む手段。読めなければ null
 */
export async function buildPdf(
  plan: PdfPlan,
  readImage: (path: string) => Uint8Array | null,
): Promise<PdfBuildResult> {
  const doc = await PDFDocument.create();

  // 右綴じの作品は右から左へ読む。ページの並びは物理的な順のままにして、
  // 読む向きは PDF 側の設定で伝える（並べ替えると通し番号と食い違うため）
  if (plan.rightToLeft) {
    doc.catalog.set(
      PDFName.of('ViewerPreferences'),
      doc.context.obj({ Direction: PDFName.of('R2L') }),
    );
  }

  // 同じ原稿を何度も埋め込まないよう、読み込んだものを覚えておく。
  // 見開きを 2 面に分けると、同じ画像を 2 回置くことになるため
  const embedded = new Map<string, Awaited<ReturnType<typeof doc.embedPng>>>();

  for (const spec of plan.pages) {
    const page = doc.addPage([spec.widthPt, spec.heightPt]);

    let image = embedded.get(spec.source);
    if (!image) {
      const bytes = readImage(spec.source);
      if (bytes === null) {
        throw new Error(`画像が読めません: ${spec.source}`);
      }
      const kind = detectImageKind(bytes);
      if (kind === null) {
        throw new Error(`PDF に入れられない画像です: ${spec.source}（png か jpg にしてください）`);
      }
      image = kind === 'png' ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
      embedded.set(spec.source, image);
    }

    page.drawImage(image, {
      x: spec.image.x,
      y: spec.image.y,
      width: spec.image.width,
      height: spec.image.height,
    });

    // 断ち切る位置を PDF 自身にも持たせる。印刷所の面付けソフトが見る
    page.node.set(
      PDFName.of('TrimBox'),
      doc.context.obj([
        spec.trimBox.x,
        spec.trimBox.y,
        spec.trimBox.x + spec.trimBox.width,
        spec.trimBox.y + spec.trimBox.height,
      ]),
    );

    for (const mark of spec.trimMarks) {
      page.drawLine({
        start: { x: mark.x1, y: mark.y1 },
        end: { x: mark.x2, y: mark.y2 },
        thickness: MARK_WIDTH_PT,
        color: rgb(0, 0, 0),
      });
    }
  }

  const bytes = await doc.save();
  return { bytes, pageCount: plan.pages.length };
}
