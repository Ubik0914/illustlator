import { isBlendMode, type BlendMode } from '@/engine/blend';
import { compositeLayers } from '@/engine/renderer';
import { createLayerCanvas, type LayerData, type PageDoc } from '@/state/store';
import type { TextContent } from '@/engine/text';
import type { RestoredProject } from '@/storage/persistence';
import type { LevelsConfig, CurvePoint } from '@/engine/adjust';
import { normalizeGloss, type GlossConfig } from '@/engine/gloss';
import { normalizeVectorContent, type VectorContent } from '@/engine/vector';
import {
  fromStoredLayerSource,
  parseStoredLayerSource,
  type StoredLayerSource,
} from '@/engine/layerSource';

const FORMAT_NAME = 'abrpaint';
// 2 で複数ページに対応した。1 のファイル（1 ページだけ）も読める
const SUPPORTED_VERSION = 2;
const LEGACY_SINGLE_PAGE_VERSION = 1;
const MAX_CANVAS_SIZE = 8000;

export interface ProjectFileLayer {
  name: string;
  opacity: number;
  visible: boolean;
  clipped?: boolean;
  alphaLock?: boolean;
  blendMode?: string;
  kind?: 'layer' | 'folder' | 'adjustment' | 'text' | 'gloss' | 'vector';
  expanded?: boolean;
  // 親フォルダーの配列上の位置。ルート直下の場合は undefined
  parentIndex?: number;
  png: string;
  // グレースケールマスク（アルファ値が強さ）の PNG。存在しない場合は undefined
  maskPng?: string;
  maskEnabled?: boolean;
  // 補正レイヤー（kind: 'adjustment'）の種別と設定
  adjustmentType?: 'levels' | 'curve';
  adjustmentConfig?: LevelsConfig | CurvePoint[];
  // テキストレイヤー（kind: 'text'）の元の文字と体裁。
  // 絵とは別に持っておくことで、開き直したあとでも文字を直せる
  text?: TextContent;
  // 光沢レイヤー（kind: 'gloss'）の光り方
  glossConfig?: GlossConfig;
  // ベクターレイヤー（kind: 'vector'）の線。png はこの線から描いた絵
  vector?: VectorContent;
  // べた塗り・画像素材・ファイルオブジェクトレイヤーの元になるもの。画像は PNG の base64。
  // これを持たない古いファイルは、ふつうのレイヤーとして読む
  source?: StoredLayerSource<string>;
}

/** 1 ページ分。ページごとに大きさを変えられるよう、幅と高さはページが持つ */
export interface ProjectFilePage {
  id: string;
  name: string;
  width: number;
  height: number;
  activeIndex: number;
  layers: ProjectFileLayer[];
}

export interface ProjectFileData {
  format: string;
  version: number;
  activePageIndex: number;
  pages: ProjectFilePage[];
}

export class InvalidProjectFileError extends Error {}

/**
 * 読み込んだプロジェクトファイルの中身が、想定どおりの形かを確かめる。
 * 形が違えばエラーにする。選択中のレイヤー番号がレイヤー数を超えていれば、範囲内に収める
 *
 * @param raw ファイルの文字列を読み取った直後の値
 * @return 確認済みのプロジェクトデータ
 */
export function validateProjectJson(raw: unknown): ProjectFileData {
  if (typeof raw !== 'object' || raw === null) {
    throw new InvalidProjectFileError('プロジェクトファイルの形式が不正です');
  }
  const data = raw as Record<string, unknown>;
  if (data.format !== FORMAT_NAME) {
    throw new InvalidProjectFileError('このアプリのプロジェクトファイルと認識できません');
  }
  if (data.version !== SUPPORTED_VERSION && data.version !== LEGACY_SINGLE_PAGE_VERSION) {
    throw new InvalidProjectFileError(`未対応のバージョンです (${String(data.version)})`);
  }
  // 版 1 は 1 ページだけの形だった。中身は同じなので、1 ページの一覧として読む
  const rawPages = Array.isArray(data.pages) ? data.pages : [data];
  if (rawPages.length === 0) {
    throw new InvalidProjectFileError('ページがありません');
  }
  const pages = rawPages.map((page, index) => validatePage(page, index));
  const activePageIndex =
    typeof data.activePageIndex === 'number' && Number.isInteger(data.activePageIndex)
      ? Math.min(Math.max(0, data.activePageIndex), pages.length - 1)
      : 0;
  return {
    format: FORMAT_NAME,
    version: SUPPORTED_VERSION,
    activePageIndex,
    pages,
  };
}

function validatePage(raw: unknown, index: number): ProjectFilePage {
  if (typeof raw !== 'object' || raw === null) {
    throw new InvalidProjectFileError('ページの形式が不正です');
  }
  const page = raw as Record<string, unknown>;
  if (!isCanvasSize(page.width) || !isCanvasSize(page.height)) {
    throw new InvalidProjectFileError('キャンバスサイズが不正です');
  }
  if (!Array.isArray(page.layers) || page.layers.length === 0) {
    throw new InvalidProjectFileError('レイヤーがありません');
  }
  const layers = page.layers.map((layer) => validateLayer(layer));
  const activeIndex =
    typeof page.activeIndex === 'number' && Number.isInteger(page.activeIndex)
      ? Math.min(Math.max(0, page.activeIndex), layers.length - 1)
      : 0;
  return {
    // 版 1 のファイルには id も名前も無いので、読み込む側で振る
    id: typeof page.id === 'string' && page.id ? page.id : `page-${index + 1}`,
    name: typeof page.name === 'string' && page.name.trim() ? page.name : `ページ ${index + 1}`,
    width: page.width,
    height: page.height,
    activeIndex,
    layers,
  };
}

function isCanvasSize(value: unknown): value is number {
  return (
    typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_CANVAS_SIZE
  );
}

function isValidLevelsConfig(value: unknown): value is LevelsConfig {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const config = value as Record<string, unknown>;
  return (
    typeof config.inBlack === 'number' &&
    typeof config.inWhite === 'number' &&
    typeof config.gamma === 'number' &&
    typeof config.outBlack === 'number' &&
    typeof config.outWhite === 'number'
  );
}

function isValidTextContent(value: unknown): value is TextContent {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const content = value as Record<string, unknown>;
  return (
    typeof content.text === 'string' &&
    typeof content.x === 'number' &&
    typeof content.y === 'number' &&
    typeof content.fontFamily === 'string' &&
    typeof content.fontSize === 'number' &&
    typeof content.color === 'string' &&
    typeof content.vertical === 'boolean'
  );
}

function isValidCurvePoints(value: unknown): value is CurvePoint[] {
  return (
    Array.isArray(value) &&
    value.every(
      (point) =>
        typeof point === 'object' &&
        point !== null &&
        typeof (point as Record<string, unknown>).x === 'number' &&
        typeof (point as Record<string, unknown>).y === 'number',
    )
  );
}

function validateLayer(raw: unknown): ProjectFileLayer {
  if (typeof raw !== 'object' || raw === null) {
    throw new InvalidProjectFileError('レイヤーの形式が不正です');
  }
  const layer = raw as Record<string, unknown>;
  if (
    typeof layer.name !== 'string' ||
    typeof layer.opacity !== 'number' ||
    layer.opacity < 0 ||
    layer.opacity > 1 ||
    typeof layer.visible !== 'boolean' ||
    typeof layer.png !== 'string' ||
    (layer.clipped !== undefined && typeof layer.clipped !== 'boolean') ||
    (layer.alphaLock !== undefined && typeof layer.alphaLock !== 'boolean') ||
    (layer.blendMode !== undefined && typeof layer.blendMode !== 'string') ||
    (layer.kind !== undefined &&
      layer.kind !== 'layer' &&
      layer.kind !== 'folder' &&
      layer.kind !== 'adjustment' &&
      layer.kind !== 'gloss' &&
      layer.kind !== 'vector' &&
      layer.kind !== 'text') ||
    (layer.expanded !== undefined && typeof layer.expanded !== 'boolean') ||
    (layer.parentIndex !== undefined &&
      (typeof layer.parentIndex !== 'number' || !Number.isInteger(layer.parentIndex))) ||
    (layer.maskPng !== undefined && typeof layer.maskPng !== 'string') ||
    (layer.maskEnabled !== undefined && typeof layer.maskEnabled !== 'boolean') ||
    (layer.adjustmentType !== undefined &&
      layer.adjustmentType !== 'levels' &&
      layer.adjustmentType !== 'curve')
  ) {
    throw new InvalidProjectFileError('レイヤーの形式が不正です');
  }
  const adjustmentType =
    layer.adjustmentType === 'levels' || layer.adjustmentType === 'curve'
      ? layer.adjustmentType
      : undefined;
  let adjustmentConfig: LevelsConfig | CurvePoint[] | undefined;
  if (adjustmentType === 'levels' && isValidLevelsConfig(layer.adjustmentConfig)) {
    adjustmentConfig = layer.adjustmentConfig;
  } else if (adjustmentType === 'curve' && isValidCurvePoints(layer.adjustmentConfig)) {
    adjustmentConfig = layer.adjustmentConfig;
  }
  // 線が読めないベクターレイヤーは、描いてある絵だけのレイヤーとして扱う
  const vector = layer.kind === 'vector' ? normalizeVectorContent(layer.vector) : undefined;
  return {
    name: layer.name,
    opacity: layer.opacity,
    visible: layer.visible,
    clipped: layer.clipped === true,
    alphaLock: layer.alphaLock === true,
    blendMode: isBlendMode(layer.blendMode) ? layer.blendMode : 'normal',
    kind:
      layer.kind === 'folder'
        ? 'folder'
        : layer.kind === 'adjustment'
          ? 'adjustment'
          : layer.kind === 'gloss'
            ? 'gloss'
            : layer.kind === 'text' && isValidTextContent(layer.text)
              ? 'text'
              : vector
                ? 'vector'
                : 'layer',
    expanded: layer.expanded !== false,
    parentIndex: layer.parentIndex,
    png: layer.png,
    maskPng: typeof layer.maskPng === 'string' ? layer.maskPng : undefined,
    maskEnabled: layer.maskEnabled !== false,
    adjustmentType,
    adjustmentConfig,
    // 文字が読み取れないものは、ただの絵のレイヤーとして扱う
    text: isValidTextContent(layer.text) ? layer.text : undefined,
    // 値が欠けていても描けるよう、扱える範囲に収めてから持つ
    glossConfig:
      layer.kind === 'gloss'
        ? normalizeGloss(layer.glossConfig as Partial<GlossConfig> | undefined)
        : undefined,
    vector,
    // 読み取れない中身は捨て、絵だけのふつうのレイヤーとして読む
    source:
      layer.kind === undefined || layer.kind === 'layer'
        ? parseStoredLayerSource(layer.source, isBase64String)
        : undefined,
  };
}

function isBase64String(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/**
 * 今の絵の状態を、保存できる 1 つのファイルの形にまとめる
 *
 * @param width キャンバスの幅
 * @param height キャンバスの高さ
 * @param layers すべてのレイヤー
 * @param activeLayerId 選択中のレイヤーの ID
 * @return 保存用のファイルデータ
 */
export function serializeProject(pages: PageDoc[], activePageId: string): Blob {
  const data: ProjectFileData = {
    format: FORMAT_NAME,
    version: SUPPORTED_VERSION,
    activePageIndex: Math.max(
      0,
      pages.findIndex((page) => page.id === activePageId),
    ),
    pages: pages.map((page) => serializePage(page)),
  };
  return new Blob([JSON.stringify(data)], { type: 'application/json' });
}

function serializePage(page: PageDoc): ProjectFilePage {
  const layers = page.layers;
  return {
    id: page.id,
    name: page.name,
    width: page.width,
    height: page.height,
    activeIndex: Math.max(
      0,
      layers.findIndex((layer) => layer.id === page.activeLayerId),
    ),
    layers: layers.map((layer) => ({
      name: layer.name,
      opacity: layer.opacity,
      visible: layer.visible,
      clipped: layer.clipped ?? false,
      alphaLock: layer.alphaLock ?? false,
      blendMode: layer.blendMode ?? 'normal',
      kind:
        layer.kind === 'folder'
          ? 'folder'
          : layer.kind === 'adjustment'
            ? 'adjustment'
            : layer.kind === 'gloss'
              ? 'gloss'
              : layer.kind === 'text' && layer.text
                ? 'text'
                : layer.kind === 'vector' && layer.vector
                  ? 'vector'
                  : 'layer',
      expanded: layer.expanded ?? true,
      parentIndex: (() => {
        if (!layer.parentId) {
          return undefined;
        }
        const index = layers.findIndex((entry) => entry.id === layer.parentId);
        return index >= 0 ? index : undefined;
      })(),
      png: layer.canvas.toDataURL('image/png').split(',')[1],
      maskPng: layer.mask ? layer.mask.toDataURL('image/png').split(',')[1] : undefined,
      maskEnabled: layer.maskEnabled ?? true,
      adjustmentType: layer.adjustmentType,
      adjustmentConfig: layer.adjustmentConfig,
      text: layer.kind === 'text' ? layer.text : undefined,
      glossConfig: layer.kind === 'gloss' ? normalizeGloss(layer.glossConfig) : undefined,
      vector: layer.kind === 'vector' ? layer.vector : undefined,
      source: layer.source ? serializeLayerSource(layer.source) : undefined,
    })),
  };
}

function serializeLayerSource(source: NonNullable<LayerData['source']>): StoredLayerSource<string> {
  if (source.type === 'fill') {
    return { type: 'fill', color: source.color };
  }
  const image = source.image.toDataURL('image/png').split(',')[1];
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

/**
 * プロジェクトファイルの中身から、元の絵の状態を組み立て直す。
 * 形が違うときや画像を戻せなかったときはエラーにする
 *
 * @param text プロジェクトファイルの中身の文字列
 * @return 復元した絵の状態
 */
export async function deserializeProject(text: string): Promise<RestoredProject> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new InvalidProjectFileError('JSON として読み取れません');
  }
  const data = validateProjectJson(parsed);
  const pages = await Promise.all(data.pages.map((page) => restorePage(page)));
  return {
    pages,
    activePageIndex: data.activePageIndex,
    savedAt: Date.now(),
  };
}

/** ファイル 1 ページ分から、絵を持ったページを組み立て直す */
export async function restorePage(page: ProjectFilePage): Promise<PageDoc> {
  const ids = page.layers.map(() => crypto.randomUUID());
  const layers: LayerData[] = await Promise.all(
    page.layers.map(async (layer, index) => ({
      id: ids[index],
      name: layer.name,
      opacity: layer.opacity,
      visible: layer.visible,
      clipped: layer.clipped ?? false,
      alphaLock: layer.alphaLock ?? false,
      blendMode: isBlendMode(layer.blendMode) ? (layer.blendMode as BlendMode) : 'normal',
      kind:
        layer.kind === 'folder'
          ? 'folder'
          : layer.kind === 'adjustment'
            ? 'adjustment'
            : layer.kind === 'gloss'
              ? 'gloss'
              : layer.kind === 'text' && layer.text
                ? 'text'
                : layer.kind === 'vector' && layer.vector
                  ? 'vector'
                  : 'layer',
      expanded: layer.expanded ?? true,
      parentId: typeof layer.parentIndex === 'number' ? (ids[layer.parentIndex] ?? null) : null,
      canvas: await pngBase64ToCanvas(layer.png, page.width, page.height),
      mask: layer.maskPng ? await pngBase64ToCanvas(layer.maskPng, page.width, page.height) : null,
      maskEnabled: layer.maskEnabled ?? true,
      adjustmentType: layer.adjustmentType,
      adjustmentConfig: layer.adjustmentConfig,
      text: layer.kind === 'text' ? layer.text : undefined,
      glossConfig: layer.kind === 'gloss' ? normalizeGloss(layer.glossConfig) : undefined,
      vector: layer.kind === 'vector' ? layer.vector : undefined,
      source: layer.source
        ? await fromStoredLayerSource(layer.source, pngBase64ToImageCanvas)
        : undefined,
    })),
  );
  return {
    id: page.id,
    name: page.name,
    width: page.width,
    height: page.height,
    layers,
    activeLayerId: layers[page.activeIndex]?.id ?? layers[layers.length - 1]?.id ?? '',
  };
}

async function pngBase64ToCanvas(
  png: string,
  width: number,
  height: number,
): Promise<HTMLCanvasElement> {
  let bitmap: ImageBitmap;
  try {
    const binary = atob(png);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  } catch {
    throw new InvalidProjectFileError('レイヤー画像を復元できません');
  }
  const canvas = createLayerCanvas(width, height);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas;
}

/** 画像素材の元の画像を、画像そのものの大きさのまま戻す */
async function pngBase64ToImageCanvas(png: string): Promise<HTMLCanvasElement> {
  let bitmap: ImageBitmap;
  try {
    const binary = atob(png);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  } catch {
    throw new InvalidProjectFileError('画像素材を復元できません');
  }
  const canvas = createLayerCanvas(bitmap.width, bitmap.height);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas;
}

export interface ExportImageOptions {
  type: 'image/png' | 'image/jpeg';
  quality?: number;
  background?: string;
}

/**
 * 表示中のレイヤーを、それぞれの不透明度を反映しながら 1 枚の画像に重ね合わせる。
 * 背景色を指定した場合は、いちばん後ろに敷いてから重ねる
 *
 * @param width キャンバスの幅
 * @param height キャンバスの高さ
 * @param layers すべてのレイヤー（非表示のものは重ねない）
 * @param options 保存形式（PNG / JPEG）と、JPEG の画質（0〜1）・背景色
 * @return 画像データ
 */
export function compositeImage(
  width: number,
  height: number,
  layers: LayerData[],
  options: ExportImageOptions,
): Promise<Blob> {
  const canvas = createLayerCanvas(width, height);
  const ctx = canvas.getContext('2d')!;
  if (options.background) {
    ctx.fillStyle = options.background;
    ctx.fillRect(0, 0, width, height);
  }
  compositeLayers(ctx, layers, width, height);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('画像の生成に失敗しました'));
        }
      },
      options.type,
      options.quality,
    );
  });
}
