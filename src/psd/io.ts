import {
  readPsd,
  writePsd,
  type Layer,
  type AdjustmentLayer,
  type LevelsAdjustment,
  type CurvesAdjustment,
} from 'ag-psd';
import { toPsdBlendMode, fromPsdBlendMode } from '@/engine/blend';
import { createLayer, createLayerCanvas, type LayerData } from '@/state/store';
import { DEFAULT_LEVELS_CONFIG, type LevelsConfig, type CurvePoint } from '@/engine/adjust';
import { normalizeGloss, renderGloss, type GlossBlend } from '@/engine/gloss';
import { compositeLayers } from '@/engine/renderer';

// このアプリのレベル補正・トーンカーブの設定と、
// PSD ファイル側の同じ役割のデータとを、行き来できるように変換する
function levelsConfigToPsd(config: LevelsConfig): LevelsAdjustment {
  return {
    type: 'levels',
    rgb: {
      shadowInput: config.inBlack,
      highlightInput: config.inWhite,
      midtoneInput: config.gamma,
      shadowOutput: config.outBlack,
      highlightOutput: config.outWhite,
    },
  };
}

function psdLevelsToConfig(adjustment: LevelsAdjustment): LevelsConfig {
  const channel = adjustment.rgb;
  if (!channel) {
    return DEFAULT_LEVELS_CONFIG;
  }
  return {
    inBlack: channel.shadowInput,
    inWhite: channel.highlightInput,
    gamma: channel.midtoneInput,
    outBlack: channel.shadowOutput,
    outWhite: channel.highlightOutput,
  };
}

function curveConfigToPsd(points: CurvePoint[]): CurvesAdjustment {
  return {
    type: 'curves',
    rgb: points.map((point) => ({ input: point.x, output: point.y })),
  };
}

function psdCurveToConfig(adjustment: CurvesAdjustment): CurvePoint[] {
  const channel = adjustment.rgb;
  if (!channel || channel.length === 0) {
    return [
      { x: 0, y: 0 },
      { x: 255, y: 255 },
    ];
  }
  return channel.map((point) => ({ x: point.input, y: point.output }));
}

function adjustmentLayerToPsd(layer: LayerData): AdjustmentLayer {
  if (layer.adjustmentType === 'curve') {
    return curveConfigToPsd((layer.adjustmentConfig as CurvePoint[]) ?? []);
  }
  return levelsConfigToPsd((layer.adjustmentConfig as LevelsConfig) ?? DEFAULT_LEVELS_CONFIG);
}

// このアプリのマスクは「濃さ」がそのまま効き具合を表す（選択範囲と同じ持ち方）。
// PSD 側のマスクは赤の値として読み書きされるので、
// 書き出しと読み込みのときに互いの形式へ変換する
function maskToPsdCanvas(mask: HTMLCanvasElement): HTMLCanvasElement {
  const ctx = mask.getContext('2d', { willReadFrequently: true })!;
  const source = ctx.getImageData(0, 0, mask.width, mask.height);
  const out = document.createElement('canvas');
  out.width = mask.width;
  out.height = mask.height;
  const outCtx = out.getContext('2d')!;
  const outData = outCtx.createImageData(mask.width, mask.height);
  for (let i = 0; i < source.data.length; i += 4) {
    const value = source.data[i + 3];
    outData.data[i] = value;
    outData.data[i + 1] = value;
    outData.data[i + 2] = value;
    outData.data[i + 3] = 255;
  }
  outCtx.putImageData(outData, 0, 0);
  return out;
}

function psdCanvasToMask(
  source: HTMLCanvasElement,
  left: number,
  top: number,
  defaultColor: number,
  width: number,
  height: number,
): HTMLCanvasElement {
  const out = createLayerCanvas(width, height);
  const outCtx = out.getContext('2d')!;
  outCtx.fillStyle = `rgba(255,255,255,${defaultColor / 255})`;
  outCtx.fillRect(0, 0, width, height);
  const srcCtx = source.getContext('2d', { willReadFrequently: true })!;
  const srcData = srcCtx.getImageData(0, 0, source.width, source.height);
  const patch = outCtx.createImageData(source.width, source.height);
  for (let i = 0; i < srcData.data.length; i += 4) {
    const value = srcData.data[i];
    patch.data[i] = 255;
    patch.data[i + 1] = 255;
    patch.data[i + 2] = 255;
    patch.data[i + 3] = value;
  }
  const patchCanvas = document.createElement('canvas');
  patchCanvas.width = source.width;
  patchCanvas.height = source.height;
  patchCanvas.getContext('2d')!.putImageData(patch, 0, 0);
  outCtx.drawImage(patchCanvas, left, top);
  return out;
}


/**
 * 光沢レイヤーを、見た目そのままの絵のレイヤーにする。
 *
 * PSD には光沢という種別が無い。設定を持ち回れないので、ここで焼き込む。
 * 照りは「下に何が描かれているか」で形が決まるため、同じ階層の自分より下を
 * いったん重ねてから作る
 */
/** 光沢の重ね方を PSD の言い方に直す */
function glossBlendToPsd(blend: GlossBlend): 'screen' | 'linear dodge' | 'overlay' | 'soft light' {
  // lighter（加算）に当たる PSD の重ね方は linear dodge。
  // soft-light は PSD では語の区切りが空白になる
  if (blend === 'lighter') {
    return 'linear dodge';
  }
  return blend === 'soft-light' ? 'soft light' : blend;
}

function bakeGloss(
  layer: LayerData,
  layers: LayerData[],
  width: number,
  height: number,
): HTMLCanvasElement {
  const siblings = layers.filter((entry) => (entry.parentId ?? null) === (layer.parentId ?? null));
  const below = siblings.slice(0, siblings.indexOf(layer));
  const belowIds = new Set(below.map((entry) => entry.id));
  // フォルダーが混ざっていれば、その中身も要る。親を外してこの一覧の最上位に据える
  const subset = layers
    .filter((entry) => belowIds.has(entry.id) || (entry.parentId !== null && entry.parentId !== undefined && belowIds.has(entry.parentId)))
    .map((entry) => (belowIds.has(entry.id) ? { ...entry, parentId: null } : entry));

  const belowCanvas = document.createElement('canvas');
  belowCanvas.width = width;
  belowCanvas.height = height;
  compositeLayers(belowCanvas.getContext('2d')!, subset, width, height);

  const baked = document.createElement('canvas');
  baked.width = width;
  baked.height = height;
  renderGloss(baked, layer.canvas, belowCanvas, normalizeGloss(layer.glossConfig), width, height);
  return baked;
}

export function buildPsd(width: number, height: number, layers: LayerData[]): ArrayBuffer {
  const toPsdLayer = (layer: LayerData): Layer => {
    if (layer.kind === 'folder') {
      const children = layers.filter((entry) => entry.parentId === layer.id);
      return {
        name: layer.name,
        opacity: layer.opacity,
        hidden: !layer.visible,
        opened: layer.expanded ?? true,
        children: children.map(toPsdLayer),
      };
    }
    if (layer.kind === 'adjustment') {
      return {
        name: layer.name,
        opacity: layer.opacity,
        hidden: !layer.visible,
        adjustment: adjustmentLayerToPsd(layer),
      };
    }
    if (layer.kind === 'gloss') {
      const config = normalizeGloss(layer.glossConfig);
      return {
        name: layer.name,
        // 強さは重ねるときの濃さなので、焼き込むときは不透明度に畳む
        opacity: layer.opacity * config.intensity,
        hidden: !layer.visible,
        blendMode: glossBlendToPsd(config.blend),
        canvas: bakeGloss(layer, layers, width, height),
      };
    }
    return {
      name: layer.name,
      opacity: layer.opacity,
      hidden: !layer.visible,
      clipping: layer.clipped ?? false,
      transparencyProtected: layer.alphaLock ?? false,
      blendMode: toPsdBlendMode(layer.blendMode),
      canvas: layer.canvas,
      mask: layer.mask
        ? { canvas: maskToPsdCanvas(layer.mask), disabled: layer.maskEnabled === false }
        : undefined,
    };
  };
  return writePsd(
    {
      width,
      height,
      children: layers.filter((layer) => !layer.parentId).map(toPsdLayer),
    },
    { generateThumbnail: false },
  );
}

export interface ImportedPsd {
  width: number;
  height: number;
  layers: LayerData[];
  skipped: string[];
}

export function importPsd(buffer: ArrayBuffer): ImportedPsd {
  const psd = readPsd(buffer);
  const layers: LayerData[] = [];
  const skipped: string[] = [];

  const pushRasterLayer = (child: Layer, parentId: string | null) => {
    if (!child.canvas) {
      skipped.push(child.name || '(名称なし)');
      return;
    }
    const canvas = createLayerCanvas(psd.width, psd.height);
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(child.canvas, child.left ?? 0, child.top ?? 0);
    const maskCanvas = child.mask?.canvas;
    const mask = maskCanvas
      ? psdCanvasToMask(
          maskCanvas,
          child.mask?.left ?? 0,
          child.mask?.top ?? 0,
          child.mask?.defaultColor ?? 255,
          psd.width,
          psd.height,
        )
      : null;
    layers.push({
      id: crypto.randomUUID(),
      name: child.name || `レイヤー ${layers.length + 1}`,
      opacity: child.opacity ?? 1,
      visible: !child.hidden,
      clipped: child.clipping ?? false,
      alphaLock: child.transparencyProtected ?? false,
      blendMode: fromPsdBlendMode(child.blendMode),
      canvas,
      kind: 'layer',
      parentId,
      mask,
      maskEnabled: mask ? child.mask?.disabled !== true : true,
    });
  };

  // レベル補正・トーンカーブは補正レイヤーとして取り込む。
  // それ以外の種類（色相・彩度など、まだ未対応）は補正として扱わず、
  // 普通の絵のレイヤーと同じ扱いにする
  const pushChildLayer = (child: Layer, parentId: string | null) => {
    if (child.adjustment?.type === 'levels') {
      layers.push({
        id: crypto.randomUUID(),
        name: child.name || `レベル補正 ${layers.length + 1}`,
        opacity: child.opacity ?? 1,
        visible: !child.hidden,
        clipped: false,
        canvas: createLayerCanvas(1, 1),
        kind: 'adjustment',
        parentId,
        adjustmentType: 'levels',
        adjustmentConfig: psdLevelsToConfig(child.adjustment),
      });
      return;
    }
    if (child.adjustment?.type === 'curves') {
      layers.push({
        id: crypto.randomUUID(),
        name: child.name || `トーンカーブ ${layers.length + 1}`,
        opacity: child.opacity ?? 1,
        visible: !child.hidden,
        clipped: false,
        canvas: createLayerCanvas(1, 1),
        kind: 'adjustment',
        parentId,
        adjustmentType: 'curve',
        adjustmentConfig: psdCurveToConfig(child.adjustment),
      });
      return;
    }
    pushRasterLayer(child, parentId);
  };

  // フォルダーの入れ子が 1 段に収まるようにしながら中身を取り込む
  // （さらに深いグループがあれば、いちばん上のフォルダーの直下に並べ直す）
  const flattenInto = (children: Layer[], parentId: string | null) => {
    for (const child of children) {
      if (child.children) {
        flattenInto(child.children, parentId);
        continue;
      }
      pushChildLayer(child, parentId);
    }
  };

  const walkTopLevel = (children: Layer[]) => {
    for (const child of children) {
      if (child.children) {
        const folder: LayerData = {
          id: crypto.randomUUID(),
          name: child.name || `フォルダー ${layers.filter((entry) => entry.kind === 'folder').length + 1}`,
          opacity: child.opacity ?? 1,
          visible: !child.hidden,
          clipped: false,
          canvas: createLayerCanvas(1, 1),
          kind: 'folder',
          expanded: child.opened ?? true,
          parentId: null,
        };
        layers.push(folder);
        flattenInto(child.children, folder.id);
        continue;
      }
      pushChildLayer(child, null);
    }
  };

  if (psd.children && psd.children.length > 0) {
    walkTopLevel(psd.children);
  }
  if (layers.length === 0) {
    if (!psd.canvas) {
      throw new Error('読み込めるレイヤーがありません');
    }
    const layer = createLayer('レイヤー 1', psd.width, psd.height);
    layer.canvas.getContext('2d')!.drawImage(psd.canvas, 0, 0);
    layers.push(layer);
  }
  return { width: psd.width, height: psd.height, layers, skipped };
}
