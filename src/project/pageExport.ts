/**
 * 全ページをまとめて書き出す。
 *
 * 1 ページずつダウンロードさせるとファイルが散らばるので、画像は ZIP に
 * 詰め、PDF は 1 冊にまとめる。ページの並びは一覧の並びそのままにする
 */

import { PDFDocument } from 'pdf-lib';
import { makeZip } from '@/manga/zip';
import { compositeImage, type ExportImageOptions } from '@/project/file';
import type { PageDoc } from '@/state/store';

export type PageExportFormat = 'png' | 'jpeg';

export interface PageExportOptions {
  format: PageExportFormat;
  /** JPEG のときだけ使う。1〜100 */
  quality: number;
}

/**
 * 連番の名前。ページ数の桁でそろえるので、並べ替えても順が崩れない。
 *
 * 名前そのものはページ名を使わない。使えない文字が入っていたり同じ名前が
 * あったりすると、書き出したあとに並びが分からなくなるため
 */
export function pageFileName(index: number, total: number, extension: string): string {
  const digits = Math.max(3, String(total).length);
  return `page-${String(index + 1).padStart(digits, '0')}.${extension}`;
}

function imageOptions(options: PageExportOptions): ExportImageOptions {
  const isJpeg = options.format === 'jpeg';
  return {
    type: isJpeg ? 'image/jpeg' : 'image/png',
    quality: isJpeg ? options.quality / 100 : undefined,
    // JPEG は透明を扱えないので、白を敷いてから重ねる
    background: isJpeg ? '#ffffff' : undefined,
  };
}

/** 書き出しに含めるレイヤーだけを取り出す（下描き・参照レイヤーは外す） */
function exportableLayers(page: PageDoc) {
  return page.layers.filter((layer) => !layer.excludeFromExport);
}

/** 全ページを 1 枚ずつ画像にして、ZIP へ詰める */
export async function buildPagesZip(
  pages: PageDoc[],
  options: PageExportOptions,
): Promise<Blob> {
  const extension = options.format === 'jpeg' ? 'jpg' : 'png';
  const entries = [];
  for (const [index, page] of pages.entries()) {
    const blob = await compositeImage(
      page.width,
      page.height,
      exportableLayers(page),
      imageOptions(options),
    );
    entries.push({
      path: pageFileName(index, pages.length, extension),
      data: new Uint8Array(await blob.arrayBuffer()),
    });
  }
  const zipped = makeZip(entries);
  // Uint8Array をそのまま渡すと型の食い違いになる環境があるので、実体を切り出す
  return new Blob([zipped.slice()], { type: 'application/zip' });
}

/**
 * 全ページを 1 冊の PDF にする。
 *
 * ページの大きさは絵の画素数をそのまま点として使う。印刷用の面付けやトンボは
 * ここでは扱わない（それは manga コマンドの受け持ち）
 */
export async function buildPagesPdf(
  pages: PageDoc[],
  options: PageExportOptions,
): Promise<Blob> {
  const doc = await PDFDocument.create();
  for (const page of pages) {
    const blob = await compositeImage(
      page.width,
      page.height,
      exportableLayers(page),
      imageOptions(options),
    );
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const image =
      options.format === 'jpeg' ? await doc.embedJpg(bytes) : await doc.embedPng(bytes);
    const pdfPage = doc.addPage([page.width, page.height]);
    pdfPage.drawImage(image, { x: 0, y: 0, width: page.width, height: page.height });
  }
  const saved = await doc.save();
  return new Blob([saved.slice()], { type: 'application/pdf' });
}
