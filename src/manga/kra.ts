/**
 * Krita の原稿ファイル（.kra）を読む。
 *
 * 絵を描くところは Krita に任せ、こちらは呼び出しとファイルの取り回しに徹する。
 * そのうえで「Krita が入っていなくてもできること」は、こちらだけで済ませたい。
 *
 * .kra は ZIP に XML と画像を入れたもので、中に mergedimage.png（画面で見て
 * いるとおりの絵）が入っている。ページ画像として要るのはたいていこれなので、
 * Krita を動かさずに取り出せる。判型や解像度も maindoc.xml から読める。
 *
 * 逆に、レイヤーの表示を切り替えて描き直すには Krita 自身が要る。何が
 * こちらだけでできて、何に Krita が要るのかは docs/manga-krita.md に書いた。
 *
 * XML は専用のライブラリを使わずに読む。見るのは決まった数個の属性だけで、
 * そのために依存を増やしたくないため
 */

import { unzipSync } from 'fflate';
import type { ImageSize } from './imageSize';

/** .kra の中の決まった置き場所 */
export const KRA_MERGED_IMAGE = 'mergedimage.png';
export const KRA_MAIN_DOC = 'maindoc.xml';
export const KRA_MIMETYPE = 'mimetype';
export const KRA_MIME = 'application/x-krita';

export interface KraLayer {
  name: string;
  /** 種別。paintlayer / grouplayer / adjustmentlayer など */
  nodeType: string;
  visible: boolean;
  /** 0〜255 */
  opacity: number;
  /** 重ね方（normal など） */
  compositeOp: string;
}

export interface KraMetadata {
  name: string;
  size: ImageSize;
  /** 解像度（dpi）。x と y が違うこともあるので分けて持つ */
  xRes: number;
  yRes: number;
  /** 色の持ち方（RGBA / GRAYA / CMYKA など） */
  colorSpace: string;
  profile: string | null;
  layers: KraLayer[];
  /** 画面で見ているとおりの絵が入っているか */
  hasMergedImage: boolean;
}

export class KraError extends Error {}

/** ZIP を開く。開けなければ分かる言い方で断る */
function openKra(bytes: Uint8Array): Record<string, Uint8Array> {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new KraError('.kra として開けません（ZIP ではありません）');
  }
  const mimetype = files[KRA_MIMETYPE];
  // mimetype が無い .kra もありうるので、あるときだけ中身を確かめる
  if (mimetype && new TextDecoder().decode(mimetype).trim() !== KRA_MIME) {
    throw new KraError('.kra ではありません（mimetype が違います）');
  }
  if (!files[KRA_MAIN_DOC]) {
    throw new KraError(`.kra として読めません（${KRA_MAIN_DOC} がありません）`);
  }
  return files;
}

/** 開いている札から属性を 1 つ取り出す */
function attribute(tag: string, name: string): string | null {
  const match = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`).exec(tag);
  return match ? match[1] : null;
}

function numberAttribute(tag: string, name: string, fallback: number): number {
  const raw = attribute(tag, name);
  const value = raw === null ? Number.NaN : Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

/**
 * maindoc.xml を読む。
 *
 * レイヤーは入れ子になっているが、ここでは順に並べたまま返す。
 * 見たいのは「どんなレイヤーがあるか」であって、木の形ではないため
 */
export function parseMainDoc(xml: string): Omit<KraMetadata, 'hasMergedImage'> {
  const image = /<IMAGE\b[^>]*>/.exec(xml);
  if (!image) {
    throw new KraError(`${KRA_MAIN_DOC} に IMAGE がありません`);
  }
  const tag = image[0];
  const width = numberAttribute(tag, 'width', 0);
  const height = numberAttribute(tag, 'height', 0);
  if (width <= 0 || height <= 0) {
    throw new KraError(`${KRA_MAIN_DOC} の画布の大きさが読めません`);
  }

  const layers: KraLayer[] = [];
  for (const match of xml.matchAll(/<layer\b[^>]*>/g)) {
    const layerTag = match[0];
    layers.push({
      name: attribute(layerTag, 'name') ?? '',
      nodeType: attribute(layerTag, 'nodetype') ?? '',
      // Krita は真偽を 1 / 0 で書く
      visible: (attribute(layerTag, 'visible') ?? '1') !== '0',
      opacity: numberAttribute(layerTag, 'opacity', 255),
      compositeOp: attribute(layerTag, 'compositeop') ?? 'normal',
    });
  }

  return {
    name: attribute(tag, 'name') ?? '',
    size: { width, height },
    // Krita は 1 インチあたりではなく、そのままの数で持っている
    xRes: numberAttribute(tag, 'x-res', 0),
    yRes: numberAttribute(tag, 'y-res', 0),
    colorSpace: attribute(tag, 'colorspacename') ?? '',
    profile: attribute(tag, 'profile'),
    layers,
  };
}

/** .kra の中身を読む。Krita は要らない */
export function readKra(bytes: Uint8Array): KraMetadata {
  const files = openKra(bytes);
  const parsed = parseMainDoc(new TextDecoder().decode(files[KRA_MAIN_DOC]));
  return { ...parsed, hasMergedImage: files[KRA_MERGED_IMAGE] !== undefined };
}

/**
 * 画面で見ているとおりの絵を取り出す。
 *
 * @returns PNG のバイト列。入っていなければ null
 */
export function extractMergedImage(bytes: Uint8Array): Uint8Array | null {
  return openKra(bytes)[KRA_MERGED_IMAGE] ?? null;
}

/** 名前が .kra か */
export function isKraPath(path: string): boolean {
  return /\.kra$/i.test(path);
}

/** Krita の色の持ち方を、こちらの言い方に直す */
export function colorModeOf(colorSpace: string): 'monochrome' | 'grayscale' | 'color' {
  const name = colorSpace.toUpperCase();
  if (name.startsWith('GRAYA') || name.startsWith('GRAY')) {
    return 'grayscale';
  }
  return 'color';
}

/**
 * Krita を呼ぶときの引数を組み立てる。
 *
 * krita --export は「開いて、書き出して、閉じる」を画面なしで行う。
 * Python のプラグイン API は使わない。使う側の Krita へプラグインを入れて
 * もらう必要があり、版によって置き場所も呼び方も変わるため。
 * こちらは同梱せずに動かせる道を選ぶ。
 *
 * ただし --export に解像度や色を変える指定は無い。その 2 つは
 * Python のプラグイン API でしかできないので、いまは対象にしていない
 */
export function kritaExportArgs(source: string, destination: string): string[] {
  return ['--export', '--export-filename', destination, source];
}

/** Krita が動くかを確かめる引数 */
export const KRITA_VERSION_ARGS = ['--version'];

/** Krita として動かすコマンド名。環境変数で差し替えられる */
export function kritaCommand(env: Record<string, string | undefined> = {}): string {
  return env.KRITA_PATH && env.KRITA_PATH.trim() !== '' ? env.KRITA_PATH : 'krita';
}
