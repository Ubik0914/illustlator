import type { LayerData } from '@/state/store';
import { canvasOperationOf } from './blend';
import { drawWarped, drawMeshWarped, type Quad, type MeshGrid } from './transform';
import { applyLevels, applyCurve, blendTowardOriginal, type LevelsConfig, type CurvePoint } from './adjust';
import { normalizeGloss, renderGloss } from './gloss';

export interface PickedColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface ActiveStroke {
  layerId: string;
  buffer: HTMLCanvasElement;
  opacity: number;
  erasing: boolean;
}

export interface ActiveTransform {
  layerId: string;
  source: HTMLCanvasElement;
  quad: Quad;
  mesh?: MeshGrid | null;
}

export interface RenderExtras {
  selectionMask?: HTMLCanvasElement | null;
  selectionOutline?: HTMLCanvasElement | null;
  transform?: ActiveTransform | null;
}

interface ClipGroup {
  base: LayerData;
  clips: LayerData[];
}

interface ScratchPool {
  group?: HTMLCanvasElement;
  mask?: HTMLCanvasElement;
  folderCanvas?: HTMLCanvasElement;
  folders?: Map<string, ScratchPool>;
  layerMasks?: Map<string, HTMLCanvasElement>;
  layerTints?: Map<string, HTMLCanvasElement>;
  gloss?: HTMLCanvasElement;
  glossBelow?: HTMLCanvasElement;
}

export function buildClipGroups(layers: LayerData[]): ClipGroup[] {
  const groups: ClipGroup[] = [];
  for (const layer of layers) {
    if (!layer.clipped || groups.length === 0) {
      groups.push({ base: layer, clips: [] });
    } else {
      groups[groups.length - 1].clips.push(layer);
    }
  }
  return groups;
}

function ensureCanvas(
  existing: HTMLCanvasElement | undefined,
  width: number,
  height: number,
): HTMLCanvasElement {
  if (existing && existing.width === width && existing.height === height) {
    return existing;
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

// 同じ階層に並ぶレイヤーをまとめて 1 枚に重ね合わせる。
// フォルダーの中身を処理するときは、渡された一覧をそのまま使う。
// 中身のレイヤーは親フォルダーを指したままなので、もう一度絞り込むと空になってしまう
function compositeLevel(
  ctx: CanvasRenderingContext2D,
  layersAtThisLevel: LayerData[],
  allLayers: LayerData[],
  width: number,
  height: number,
  effective: (layer: LayerData) => HTMLCanvasElement,
  pool: ScratchPool,
): void {
  if (!pool.folders) {
    pool.folders = new Map();
  }
  const folderPool = pool.folders;
  if (!pool.layerMasks) {
    pool.layerMasks = new Map();
  }
  const layerMaskPool = pool.layerMasks;
  if (!pool.layerTints) {
    pool.layerTints = new Map();
  }
  const layerTintPool = pool.layerTints;
  // 描かれている形はそのままに、見た目の色だけ 1 色に置き換える（元の絵は変えない）
  const tint = (layer: LayerData, source: HTMLCanvasElement): HTMLCanvasElement => {
    const canvas = ensureCanvas(layerTintPool.get(layer.id), width, height);
    layerTintPool.set(layer.id, canvas);
    const tintCtx = canvas.getContext('2d')!;
    tintCtx.setTransform(1, 0, 0, 1, 0, 0);
    tintCtx.globalAlpha = 1;
    tintCtx.globalCompositeOperation = 'source-over';
    tintCtx.clearRect(0, 0, width, height);
    tintCtx.fillStyle = layer.layerColor!;
    tintCtx.fillRect(0, 0, width, height);
    tintCtx.globalCompositeOperation = 'destination-in';
    tintCtx.drawImage(source, 0, 0);
    tintCtx.globalCompositeOperation = 'source-over';
    return canvas;
  };
  const resolve = (layer: LayerData): HTMLCanvasElement => {
    let base: HTMLCanvasElement;
    if (layer.kind !== 'folder') {
      base = effective(layer);
      if (layer.mask && layer.maskEnabled !== false) {
        // マスクの濃さをそのままレイヤーの透明度に掛け合わせる
        const masked = ensureCanvas(layerMaskPool.get(layer.id), width, height);
        layerMaskPool.set(layer.id, masked);
        const maskedCtx = masked.getContext('2d')!;
        maskedCtx.setTransform(1, 0, 0, 1, 0, 0);
        maskedCtx.globalAlpha = 1;
        maskedCtx.globalCompositeOperation = 'source-over';
        maskedCtx.clearRect(0, 0, width, height);
        maskedCtx.drawImage(base, 0, 0);
        maskedCtx.globalCompositeOperation = 'destination-in';
        maskedCtx.drawImage(layer.mask, 0, 0);
        maskedCtx.globalCompositeOperation = 'source-over';
        base = masked;
      }
    } else {
      const children = allLayers.filter((entry) => entry.parentId === layer.id);
      let scratch = folderPool.get(layer.id);
      if (!scratch) {
        scratch = {};
        folderPool.set(layer.id, scratch);
      }
      const canvas = ensureCanvas(scratch.folderCanvas, width, height);
      scratch.folderCanvas = canvas;
      const childCtx = canvas.getContext('2d')!;
      childCtx.setTransform(1, 0, 0, 1, 0, 0);
      childCtx.globalAlpha = 1;
      childCtx.globalCompositeOperation = 'source-over';
      childCtx.clearRect(0, 0, width, height);
      compositeLevel(childCtx, children, allLayers, width, height, effective, scratch);
      base = canvas;
    }
    return layer.layerColor ? tint(layer, base) : base;
  };
  for (const group of buildClipGroups(layersAtThisLevel)) {
    if (!group.base.visible) {
      continue;
    }
    if (group.base.kind === 'gloss') {
      // 光沢レイヤーは塗った形をそのまま出さない。光り方の設定を通して
      // 作り直したものを、ここまで重ねてきた下の結果へ重ねる（元の絵は変えない）
      pool.glossBelow = ensureCanvas(pool.glossBelow, width, height);
      pool.gloss = ensureCanvas(pool.gloss, width, height);
      // 下の結果は書き込み先そのものなので、形を借りるために写しを取る
      const belowCtx = pool.glossBelow.getContext('2d')!;
      belowCtx.setTransform(1, 0, 0, 1, 0, 0);
      belowCtx.globalAlpha = 1;
      belowCtx.globalCompositeOperation = 'source-over';
      belowCtx.clearRect(0, 0, width, height);
      belowCtx.drawImage(ctx.canvas, 0, 0);
      const config = normalizeGloss(group.base.glossConfig);
      renderGloss(pool.gloss, effective(group.base), pool.glossBelow, config, width, height);
      ctx.globalAlpha = config.intensity * group.base.opacity;
      ctx.globalCompositeOperation = config.blend === 'lighter' ? 'lighter' : config.blend;
      ctx.drawImage(pool.gloss, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      continue;
    }
    if (group.base.kind === 'adjustment') {
      // 補正レイヤー自体は絵を持たないので描かない。
      // 代わりに、ここまで重ねてきた下のレイヤーの結果に補正をかける（元の絵は変えない）
      const imageData = ctx.getImageData(0, 0, width, height);
      const original =
        group.base.opacity < 1 ? new Uint8ClampedArray(imageData.data) : null;
      if (group.base.adjustmentType === 'levels') {
        const cfg = group.base.adjustmentConfig as LevelsConfig;
        applyLevels(imageData.data, cfg.inBlack, cfg.inWhite, cfg.gamma, cfg.outBlack, cfg.outWhite);
      } else if (group.base.adjustmentType === 'curve') {
        applyCurve(imageData.data, group.base.adjustmentConfig as CurvePoint[]);
      }
      if (original) {
        blendTowardOriginal(imageData.data, original, group.base.opacity);
      }
      ctx.putImageData(imageData, 0, 0);
      continue;
    }
    const visibleClips = group.clips.filter((clip) => clip.visible);
    if (visibleClips.length === 0) {
      ctx.globalAlpha = group.base.opacity;
      ctx.globalCompositeOperation = canvasOperationOf(group.base.blendMode);
      ctx.drawImage(resolve(group.base), 0, 0);
      continue;
    }
    pool.group = ensureCanvas(pool.group, width, height);
    pool.mask = ensureCanvas(pool.mask, width, height);
    drawClipGroup(pool.group, pool.mask, group.base, visibleClips, resolve);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = canvasOperationOf(group.base.blendMode);
    ctx.drawImage(pool.group, 0, 0);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

export function compositeLayers(
  ctx: CanvasRenderingContext2D,
  layers: LayerData[],
  width: number,
  height: number,
  effective: (layer: LayerData) => HTMLCanvasElement = (layer) => layer.canvas,
  pool: ScratchPool = {},
): void {
  // フォルダー自体は絵を持たない。中身のレイヤーだけを別の場所で 1 枚に重ね、
  // それをフォルダー自身の不透明度・合成モードで 1 枚のレイヤーのように描き込む
  // （フォルダーの入れ子は 1 段まで）
  const topLevel = layers.filter((layer) => !layer.parentId);
  compositeLevel(ctx, topLevel, layers, width, height, effective, pool);
}

function drawClipGroup(
  target: HTMLCanvasElement,
  maskCanvas: HTMLCanvasElement,
  base: LayerData,
  visibleClips: LayerData[],
  effective: (layer: LayerData) => HTMLCanvasElement,
): void {
  const maskCtx = maskCanvas.getContext('2d')!;
  maskCtx.globalAlpha = 1;
  maskCtx.globalCompositeOperation = 'source-over';
  maskCtx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
  maskCtx.drawImage(effective(base), 0, 0);

  const ctx = target.getContext('2d')!;
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, target.width, target.height);
  ctx.globalAlpha = base.opacity;
  ctx.drawImage(effective(base), 0, 0);
  for (const clip of visibleClips) {
    ctx.globalAlpha = clip.opacity;
    ctx.globalCompositeOperation = canvasOperationOf(clip.blendMode);
    ctx.drawImage(effective(clip), 0, 0);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(maskCanvas, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
}

export function pickCompositeColor(
  layers: LayerData[],
  width: number,
  height: number,
  x: number,
  y: number,
): PickedColor | null {
  const composite = document.createElement('canvas');
  composite.width = width;
  composite.height = height;
  const ctx = composite.getContext('2d', { willReadFrequently: true })!;
  compositeLayers(ctx, layers, width, height);
  const data = ctx.getImageData(Math.floor(x), Math.floor(y), 1, 1).data;
  if (data[3] === 0) {
    return null;
  }
  return { r: data[0], g: data[1], b: data[2], a: data[3] };
}

export class DocumentRenderer {
  private checker: CanvasPattern | null = null;
  private strokeScratch: HTMLCanvasElement | null = null;
  private maskedBuffer: HTMLCanvasElement | null = null;
  private transformScratch: HTMLCanvasElement | null = null;
  private docBuffer: HTMLCanvasElement | null = null;
  private pool: ScratchPool = {};

  render(
    display: HTMLCanvasElement,
    layers: LayerData[],
    stroke: ActiveStroke | null,
    extras: RenderExtras = {},
  ): void {
    const ctx = display.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = this.getChecker(ctx);
    ctx.fillRect(0, 0, display.width, display.height);

    this.docBuffer = ensureCanvas(this.docBuffer ?? undefined, display.width, display.height);
    const docCtx = this.docBuffer.getContext('2d')!;
    docCtx.setTransform(1, 0, 0, 1, 0, 0);
    docCtx.globalAlpha = 1;
    docCtx.globalCompositeOperation = 'source-over';
    docCtx.clearRect(0, 0, display.width, display.height);

    const effective = (layer: LayerData): HTMLCanvasElement => {
      if (stroke && stroke.layerId === layer.id) {
        return this.composeStroke(layer, stroke, extras.selectionMask ?? null);
      }
      if (extras.transform && extras.transform.layerId === layer.id) {
        return this.composeTransform(layer, extras.transform);
      }
      return layer.canvas;
    };
    compositeLayers(docCtx, layers, display.width, display.height, effective, this.pool);
    ctx.drawImage(this.docBuffer, 0, 0);
    if (extras.selectionOutline) {
      ctx.drawImage(extras.selectionOutline, 0, 0);
    }
    ctx.globalAlpha = 1;
  }

  private composeStroke(
    layer: LayerData,
    stroke: ActiveStroke,
    selectionMask: HTMLCanvasElement | null,
  ): HTMLCanvasElement {
    this.strokeScratch = ensureCanvas(
      this.strokeScratch ?? undefined,
      layer.canvas.width,
      layer.canvas.height,
    );
    let buffer = stroke.buffer;
    if (selectionMask) {
      this.maskedBuffer = ensureCanvas(
        this.maskedBuffer ?? undefined,
        layer.canvas.width,
        layer.canvas.height,
      );
      const maskedCtx = this.maskedBuffer.getContext('2d')!;
      maskedCtx.globalAlpha = 1;
      maskedCtx.globalCompositeOperation = 'source-over';
      maskedCtx.clearRect(0, 0, this.maskedBuffer.width, this.maskedBuffer.height);
      maskedCtx.drawImage(stroke.buffer, 0, 0);
      maskedCtx.globalCompositeOperation = 'destination-in';
      maskedCtx.drawImage(selectionMask, 0, 0);
      maskedCtx.globalCompositeOperation = 'source-over';
      buffer = this.maskedBuffer;
    }
    const ctx = this.strokeScratch.getContext('2d')!;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, this.strokeScratch.width, this.strokeScratch.height);
    ctx.drawImage(layer.canvas, 0, 0);
    ctx.globalAlpha = stroke.opacity;
    ctx.globalCompositeOperation = stroke.erasing ? 'destination-out' : 'source-over';
    ctx.drawImage(buffer, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    return this.strokeScratch;
  }

  private composeTransform(layer: LayerData, transform: ActiveTransform): HTMLCanvasElement {
    this.transformScratch = ensureCanvas(
      this.transformScratch ?? undefined,
      layer.canvas.width,
      layer.canvas.height,
    );
    const ctx = this.transformScratch.getContext('2d')!;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, this.transformScratch.width, this.transformScratch.height);
    ctx.drawImage(layer.canvas, 0, 0);
    if (transform.mesh) {
      drawMeshWarped(ctx, transform.source, transform.mesh);
    } else {
      drawWarped(ctx, transform.source, transform.quad);
    }
    return this.transformScratch;
  }

  private getChecker(ctx: CanvasRenderingContext2D): CanvasPattern {
    if (this.checker) {
      return this.checker;
    }
    const tile = document.createElement('canvas');
    tile.width = 16;
    tile.height = 16;
    const tileCtx = tile.getContext('2d')!;
    tileCtx.fillStyle = '#bdbdbd';
    tileCtx.fillRect(0, 0, 16, 16);
    tileCtx.fillStyle = '#a3a3a3';
    tileCtx.fillRect(0, 0, 8, 8);
    tileCtx.fillRect(8, 8, 8, 8);
    this.checker = ctx.createPattern(tile, 'repeat')!;
    return this.checker;
  }
}
