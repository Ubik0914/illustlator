/**
 * べた塗り・画像素材・ファイルオブジェクトレイヤーの中身。
 *
 * どれもレイヤーの絵（canvas）とは別に「元になるもの」を持ち、絵はそこから
 * 作り直す。絵はふつうのレイヤーと同じく canvas に描いておくので、
 * 表示・書き出し・結合はふつうのレイヤーのまま扱える
 */

import { drawWarped, type Quad } from '@/engine/transform';

/** 全面を 1 色で塗る */
export interface FillSource {
  type: 'fill';
  color: string;
}

/**
 * 画像を置く。image は取り込んだときの画像そのもの（縮めない）で、
 * quad はその四隅を絵のどこへ置くか。変形しても元の画像から描き直すので荒れない
 */
export interface ImageSource {
  type: 'image';
  image: HTMLCanvasElement;
  quad: Quad;
  fileName?: string;
}

/**
 * 外のファイルとつながった画像。ImageSource と同じく置いたうえで、
 * 読み込み元のパスを覚えておき、あとから読み込み直せる。
 * ブラウザ版ではパスが分からないので、filePath は null で画像を埋め込んだまま扱う
 */
export interface FileSource {
  type: 'file';
  image: HTMLCanvasElement;
  quad: Quad;
  filePath: string | null;
  fileName: string;
}

export type LayerSource = FillSource | ImageSource | FileSource;

export type LayerSourceType = LayerSource['type'];

export const LAYER_SOURCE_LABELS: Record<LayerSourceType, string> = {
  fill: 'べた塗り',
  image: '画像素材',
  file: 'ファイルオブジェクト',
};

/** レイヤーの絵を、元になるものから描き直す */
export function renderLayerSource(canvas: HTMLCanvasElement, source: LayerSource): void {
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (source.type === 'fill') {
    ctx.fillStyle = source.color;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return;
  }
  drawWarped(ctx, source.image, source.quad);
}

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR.test(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isPoint(value: unknown): value is { x: number; y: number } {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const point = value as Record<string, unknown>;
  return isFiniteNumber(point.x) && isFiniteNumber(point.y);
}

export function isQuad(value: unknown): value is Quad {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const quad = value as Record<string, unknown>;
  return isPoint(quad.tl) && isPoint(quad.tr) && isPoint(quad.br) && isPoint(quad.bl);
}

/**
 * 保存するときの形。画像は保存先ごとに持ち方が違う（ファイルは PNG の文字列、
 * 自動保存は Blob）ので、その部分だけ型を差し替えられるようにしてある
 */
export type StoredLayerSource<TImage> =
  | { type: 'fill'; color: string }
  | { type: 'image'; image: TImage; quad: Quad; fileName?: string }
  | { type: 'file'; image: TImage; quad: Quad; filePath: string | null; fileName: string };

/**
 * 保存されていた中身が正しい形かを確かめて返す。
 * 形が違うときは undefined を返し、ふつうのレイヤーとして読む（絵は残る）
 *
 * @param raw 保存されていた値
 * @param isImage 画像の部分が正しい形かを確かめる関数
 */
export function parseStoredLayerSource<TImage>(
  raw: unknown,
  isImage: (value: unknown) => value is TImage,
): StoredLayerSource<TImage> | undefined {
  if (typeof raw !== 'object' || raw === null) {
    return undefined;
  }
  const source = raw as Record<string, unknown>;
  if (source.type === 'fill') {
    return isHexColor(source.color) ? { type: 'fill', color: source.color } : undefined;
  }
  if (source.type !== 'image' && source.type !== 'file') {
    return undefined;
  }
  if (!isImage(source.image) || !isQuad(source.quad)) {
    return undefined;
  }
  if (source.type === 'image') {
    return {
      type: 'image',
      image: source.image,
      quad: source.quad,
      fileName: typeof source.fileName === 'string' ? source.fileName : undefined,
    };
  }
  return {
    type: 'file',
    image: source.image,
    quad: source.quad,
    filePath: typeof source.filePath === 'string' && source.filePath ? source.filePath : null,
    fileName: typeof source.fileName === 'string' ? source.fileName : '',
  };
}

/** 保存の形へ移す。画像の部分だけを toStored で変換する */
export async function toStoredLayerSource<TImage>(
  source: LayerSource,
  toStored: (image: HTMLCanvasElement) => Promise<TImage> | TImage,
): Promise<StoredLayerSource<TImage>> {
  if (source.type === 'fill') {
    return { type: 'fill', color: source.color };
  }
  const image = await toStored(source.image);
  if (source.type === 'image') {
    return { type: 'image', image, quad: source.quad, fileName: source.fileName };
  }
  return {
    type: 'file',
    image,
    quad: source.quad,
    filePath: source.filePath,
    fileName: source.fileName,
  };
}

/** 保存の形から戻す。画像の部分だけを fromStored で変換する */
export async function fromStoredLayerSource<TImage>(
  stored: StoredLayerSource<TImage>,
  fromStored: (image: TImage) => Promise<HTMLCanvasElement>,
): Promise<LayerSource> {
  if (stored.type === 'fill') {
    return { type: 'fill', color: stored.color };
  }
  const image = await fromStored(stored.image);
  if (stored.type === 'image') {
    return { type: 'image', image, quad: stored.quad, fileName: stored.fileName };
  }
  return {
    type: 'file',
    image,
    quad: stored.quad,
    filePath: stored.filePath,
    fileName: stored.fileName,
  };
}

/** パスからファイル名を取り出す（/ と \ の両方を区切りとみなす） */
export function fileNameOfPath(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}
