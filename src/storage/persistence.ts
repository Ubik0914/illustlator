import { isBlendMode, type BlendMode } from '@/engine/blend';
import type { BrushPreset } from '@/engine/brush';
import { normalizeKeymap, type Keymap } from '@/config/keymap';
import {
  createLayerCanvas,
  DEFAULT_PANEL_LAYOUT,
  DEFAULT_SETTINGS,
  type AppSettings,
  type LayerData,
  type PanelId,
  type PageDoc,
  type PanelLayout,
  type ToolPreset,
} from '@/state/store';
import type { LevelsConfig, CurvePoint } from '@/engine/adjust';
import { normalizeGloss, type GlossConfig } from '@/engine/gloss';
import {
  parseManifest,
  PLUGIN_FORMAT,
  PLUGIN_VERSION,
  type PluginManifest,
} from '@/plugins/manifest';
import type { TextContent } from '@/engine/text';
import { normalizeWorkspaces, type Workspace } from '@/automation/workspace';
import { normalizeToolbarLayout } from '@/state/toolbarLayout';
import {
  DEFAULT_TOOL_SETTINGS,
  normalizeToolSettings,
  type ToolSettingsMap,
} from '@/state/toolSettings';
import {
  normalizeAutoActions,
  normalizeQuickAccess,
  type AutoAction,
} from '@/automation/macro';
import { normalizeVectorContent, type VectorContent } from '@/engine/vector';
import {
  fromStoredLayerSource,
  parseStoredLayerSource,
  toStoredLayerSource,
  type StoredLayerSource,
} from '@/engine/layerSource';

const DB_NAME = 'abr-paint';
const DB_VERSION = 1;
const STORE_NAME = 'kv';
const PROJECT_KEY = 'project';
const BRUSHES_KEY = 'brushes';
const PALETTE_KEY = 'palette';
const COLOR_HISTORY_KEY = 'colorHistory';
const KEYMAP_KEY = 'keymap';
const LAYOUT_KEY = 'panelLayout';
const SETTINGS_KEY = 'settings';
const TOOL_CONFIG_KEY = 'toolConfig';
const TOOL_PRESETS_KEY = 'toolPresets';
const PLUGINS_KEY = 'plugins';
const WORKSPACES_KEY = 'workspaces';
const QUICK_ACCESS_KEY = 'quickAccess';
const AUTO_ACTIONS_KEY = 'autoActions';

interface StoredLayer {
  name: string;
  opacity: number;
  visible: boolean;
  clipped?: boolean;
  alphaLock?: boolean;
  blendMode?: string;
  kind?: 'layer' | 'folder' | 'adjustment' | 'text' | 'gloss' | 'vector';
  expanded?: boolean;
  parentIndex?: number;
  maskBlob?: Blob;
  maskEnabled?: boolean;
  blob: Blob;
  adjustmentType?: 'levels' | 'curve';
  adjustmentConfig?: LevelsConfig | CurvePoint[];
  // テキストレイヤーの元の文字と体裁。自動保存から戻したあとも文字を直せるように残す
  text?: TextContent;
  // 光沢レイヤーの光り方
  glossConfig?: GlossConfig;
  // ベクターレイヤーの線
  vector?: VectorContent;
  // べた塗り・画像素材・ファイルオブジェクトレイヤーの元になるもの
  source?: StoredLayerSource<Blob>;
}

interface StoredPage {
  id: string;
  name: string;
  width: number;
  height: number;
  layers: StoredLayer[];
  activeIndex: number;
}

interface StoredProject {
  // 1 ページだけを持っていた頃のもの。開くときは 1 ページの一覧として読む
  width?: number;
  height?: number;
  layers?: StoredLayer[];
  activeIndex?: number;
  pages?: StoredPage[];
  activePageIndex?: number;
  savedAt: number;
}

interface StoredBrush {
  name: string;
  spacingRatio: number;
  blob: Blob;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function put(key: string, value: unknown): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function get<T>(key: string): Promise<T | undefined> {
  const db = await openDb();
  const result = await new Promise<T | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const request = tx.objectStore(STORE_NAME).get(key);
    request.onsuccess = () => resolve(request.result as T | undefined);
    request.onerror = () => reject(request.error);
  });
  db.close();
  return result;
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error('キャンバスの保存に失敗しました'));
      }
    }, 'image/png');
  });
}

async function blobToCanvas(blob: Blob, width: number, height: number): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(blob);
  const canvas = createLayerCanvas(width, height);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas;
}

export async function saveProject(pages: PageDoc[], activePageId: string): Promise<number> {
  const stored: StoredProject = {
    activePageIndex: Math.max(
      0,
      pages.findIndex((page) => page.id === activePageId),
    ),
    pages: await Promise.all(pages.map((page) => storePage(page))),
    savedAt: Date.now(),
  };
  await put(PROJECT_KEY, stored);
  return stored.savedAt;
}

async function storePage(page: PageDoc): Promise<StoredPage> {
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
    layers: await Promise.all(
      layers.map(async (layer) => ({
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
        blob: await canvasToBlob(layer.canvas),
        maskBlob: layer.mask ? await canvasToBlob(layer.mask) : undefined,
        maskEnabled: layer.maskEnabled ?? true,
        adjustmentType: layer.adjustmentType,
        adjustmentConfig: layer.adjustmentConfig,
        text: layer.kind === 'text' ? layer.text : undefined,
        glossConfig: layer.kind === 'gloss' ? normalizeGloss(layer.glossConfig) : undefined,
        vector: layer.kind === 'vector' ? layer.vector : undefined,
        source: layer.source ? await toStoredLayerSource(layer.source, canvasToBlob) : undefined,
      })),
    ),
  };
}

export interface RestoredProject {
  pages: PageDoc[];
  activePageIndex: number;
  savedAt: number;
}

export async function loadProject(): Promise<RestoredProject | null> {
  const stored = await get<StoredProject>(PROJECT_KEY);
  if (!stored) {
    return null;
  }
  // 1 ページだけを持っていた頃の自動保存も読めるようにしておく
  const storedPages: StoredPage[] =
    stored.pages && stored.pages.length > 0
      ? stored.pages
      : stored.layers && typeof stored.width === 'number' && typeof stored.height === 'number'
        ? [
            {
              id: 'page-1',
              name: 'ページ 1',
              width: stored.width,
              height: stored.height,
              layers: stored.layers,
              activeIndex: stored.activeIndex ?? 0,
            },
          ]
        : [];
  if (storedPages.length === 0) {
    return null;
  }
  const pages = await Promise.all(storedPages.map((page) => restoreStoredPage(page)));
  return {
    pages,
    activePageIndex: Math.min(Math.max(0, stored.activePageIndex ?? 0), pages.length - 1),
    savedAt: stored.savedAt,
  };
}

async function restoreStoredPage(page: StoredPage): Promise<PageDoc> {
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
                : layer.kind === 'vector' && normalizeVectorContent(layer.vector)
                  ? 'vector'
                  : 'layer',
      expanded: layer.expanded ?? true,
      parentId: typeof layer.parentIndex === 'number' ? (ids[layer.parentIndex] ?? null) : null,
      canvas: await blobToCanvas(layer.blob, page.width, page.height),
      mask: layer.maskBlob ? await blobToCanvas(layer.maskBlob, page.width, page.height) : null,
      maskEnabled: layer.maskEnabled ?? true,
      adjustmentType: layer.adjustmentType,
      adjustmentConfig: layer.adjustmentConfig,
      glossConfig: layer.kind === 'gloss' ? normalizeGloss(layer.glossConfig) : undefined,
      text: layer.kind === 'text' ? layer.text : undefined,
      vector: layer.kind === 'vector' ? normalizeVectorContent(layer.vector) : undefined,
      source: await restoreStoredSource(layer.source),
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

// 形が違う・画像が壊れているときは中身を捨て、絵だけのふつうのレイヤーとして戻す
async function restoreStoredSource(raw: unknown): Promise<LayerData['source']> {
  const stored = parseStoredLayerSource(raw, (value): value is Blob => value instanceof Blob);
  if (!stored) {
    return undefined;
  }
  try {
    return await fromStoredLayerSource(stored, async (blob) => {
      const bitmap = await createImageBitmap(blob);
      const canvas = createLayerCanvas(bitmap.width, bitmap.height);
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
      bitmap.close();
      return canvas;
    });
  } catch {
    return undefined;
  }
}

/**
 * 入れたプラグインを覚えておく。
 *
 * 同梱ぶんは毎回コードから作り直すので、ここには入れない
 */
export async function savePlugins(plugins: PluginManifest[]): Promise<void> {
  await put(PLUGINS_KEY, plugins);
}

/** 覚えているプラグインを読み出す。形が変わっていたものは落とす */
export async function loadPlugins(): Promise<PluginManifest[]> {
  const stored = await get<unknown[]>(PLUGINS_KEY);
  if (!Array.isArray(stored)) {
    return [];
  }
  const plugins: PluginManifest[] = [];
  for (const entry of stored) {
    // 保存したときの形のままとは限らないので、読むたびに確かめ直す
    const parsed = parseManifest({ format: PLUGIN_FORMAT, version: PLUGIN_VERSION, ...(entry as object) });
    if (parsed.ok) {
      plugins.push(parsed.value);
    }
  }
  return plugins;
}

export async function saveBrushes(brushes: BrushPreset[]): Promise<void> {
  const imported = brushes.filter((brush) => !brush.builtin);
  const stored: StoredBrush[] = await Promise.all(
    imported.map(async (brush) => ({
      name: brush.name,
      spacingRatio: brush.spacingRatio,
      blob: await canvasToBlob(brush.tip),
    })),
  );
  await put(BRUSHES_KEY, stored);
}

export async function loadBrushes(): Promise<BrushPreset[]> {
  const stored = await get<StoredBrush[]>(BRUSHES_KEY);
  if (!stored) {
    return [];
  }
  return Promise.all(
    stored.map(async (brush) => {
      const bitmap = await createImageBitmap(brush.blob);
      const canvas = createLayerCanvas(bitmap.width, bitmap.height);
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
      bitmap.close();
      return {
        id: crypto.randomUUID(),
        name: brush.name,
        spacingRatio: brush.spacingRatio,
        tip: canvas,
        builtin: false,
        category: 'imported' as const,
      };
    }),
  );
}

export async function savePalette(palette: string[]): Promise<void> {
  await put(PALETTE_KEY, palette);
}

export async function loadPalette(): Promise<string[]> {
  return (await get<string[]>(PALETTE_KEY)) ?? [];
}

export async function saveColorHistory(historyColors: string[]): Promise<void> {
  await put(COLOR_HISTORY_KEY, historyColors);
}

export async function loadColorHistory(): Promise<string[]> {
  return (await get<string[]>(COLOR_HISTORY_KEY)) ?? [];
}

export async function saveKeymap(keymap: Keymap): Promise<void> {
  await put(KEYMAP_KEY, keymap);
}

export async function loadKeymap(): Promise<Keymap> {
  return normalizeKeymap(await get<unknown>(KEYMAP_KEY));
}

export async function savePanelLayout(layout: PanelLayout): Promise<void> {
  await put(LAYOUT_KEY, layout);
}

const ALL_PANELS: PanelId[] = ['color', 'history', 'toolprop', 'brush', 'layer', 'page', 'quick'];

export async function loadPanelLayout(): Promise<PanelLayout> {
  return normalizePanelLayout(await get<unknown>(LAYOUT_KEY));
}

/** 保存されていた並びを、今あるパネルだけの正しい並びに直す。ワークスペースの読み込みでも使う */
export function normalizePanelLayout(raw: unknown): PanelLayout {
  const stored = (typeof raw === 'object' && raw !== null ? raw : null) as Partial<PanelLayout> | null;
  if (!stored || !Array.isArray(stored.left) || !Array.isArray(stored.right)) {
    return DEFAULT_PANEL_LAYOUT;
  }
  // 道具箱の配置を持たない前の版の保存は、既定の配置（左端に縦）で読む
  const seen = new Set<PanelId>();
  const sanitize = (ids: unknown[]): PanelId[] =>
    ids.filter((id): id is PanelId => {
      if (typeof id === 'string' && ALL_PANELS.includes(id as PanelId) && !seen.has(id as PanelId)) {
        seen.add(id as PanelId);
        return true;
      }
      return false;
    });
  const left = sanitize(stored.left);
  const right = sanitize(stored.right);
  // 保存データに欠けたパネル（あとから増えたもの）は、既定で隠すものなら隠したまま足す
  const missing = ALL_PANELS.filter((id) => !seen.has(id));
  for (const id of missing) {
    // 保存データに欠けたパネルは既定の側に補う
    (DEFAULT_PANEL_LAYOUT.left.includes(id) ? left : right).push(id);
  }
  const heights: Partial<Record<PanelId, number>> = {};
  if (stored.heights && typeof stored.heights === 'object') {
    for (const id of ALL_PANELS) {
      const value = (stored.heights as Record<string, unknown>)[id];
      if (typeof value === 'number' && value >= 80 && value <= 800) {
        heights[id] = value;
      }
    }
  }
  const hidden = Array.isArray(stored.hidden)
    ? stored.hidden.filter((id): id is PanelId => ALL_PANELS.includes(id as PanelId))
    : [];
  for (const id of missing) {
    if (DEFAULT_PANEL_LAYOUT.hidden.includes(id) && !hidden.includes(id)) {
      hidden.push(id);
    }
  }
  return {
    left,
    right,
    leftWidth: typeof stored.leftWidth === 'number' ? stored.leftWidth : DEFAULT_PANEL_LAYOUT.leftWidth,
    rightWidth:
      typeof stored.rightWidth === 'number' ? stored.rightWidth : DEFAULT_PANEL_LAYOUT.rightWidth,
    heights,
    hidden,
    toolbar: normalizeToolbarLayout(stored.toolbar),
  };
}

export interface ToolConfig {
  tool: string;
  brushSize: number;
  brushOpacity: number;
  spacingRatio: number;
  stabilizerStrength: number;
  taperIn: number;
  taperOut: number;
  fillTolerance: number;
  fillGapClose: number;
  shapeKind: string;
  selectKind: string;
  pressureSize: boolean;
  pressureOpacity: boolean;
  color: { h: number; s: number; v: number };
  activeBrushId: string;
  toolSettings: ToolSettingsMap;
}

export async function saveToolConfig(config: ToolConfig): Promise<void> {
  await put(TOOL_CONFIG_KEY, config);
}

function pickNumber(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback;
}

export async function loadToolConfig(): Promise<Partial<ToolConfig> | null> {
  const stored = await get<Partial<ToolConfig>>(TOOL_CONFIG_KEY);
  if (!stored || typeof stored !== 'object') {
    return null;
  }
  return parseToolConfig(stored);
}

/** 保存されていたペン・道具の設定を読める形に直す */
export function parseToolConfig(raw: unknown): Partial<ToolConfig> | null {
  const stored = (typeof raw === 'object' && raw !== null ? raw : null) as Partial<ToolConfig> | null;
  if (!stored) {
    return null;
  }
  const config: Partial<ToolConfig> = {
    brushSize: pickNumber(stored.brushSize, 1, 500, 24),
    brushOpacity: pickNumber(stored.brushOpacity, 0.01, 1, 1),
    spacingRatio: pickNumber(stored.spacingRatio, 0.01, 2, 0.01),
    stabilizerStrength: pickNumber(stored.stabilizerStrength, 0, 100, 20),
    taperIn: pickNumber(stored.taperIn, 0, 200, 0),
    taperOut: pickNumber(stored.taperOut, 0, 200, 0),
    fillTolerance: pickNumber(stored.fillTolerance, 0, 255, 32),
    fillGapClose: pickNumber(stored.fillGapClose, 0, 10, 0),
    pressureSize: stored.pressureSize === true,
    pressureOpacity: stored.pressureOpacity === true,
  };
  // 道具ごとの設定を持たない前の版の保存では、共通で使っていた値を全道具に入れる
  config.toolSettings = normalizeToolSettings(stored.toolSettings, {
    size: config.brushSize ?? DEFAULT_TOOL_SETTINGS.size,
    opacity: config.brushOpacity ?? DEFAULT_TOOL_SETTINGS.opacity,
    pressureSize: config.pressureSize ?? DEFAULT_TOOL_SETTINGS.pressureSize,
    pressureOpacity: config.pressureOpacity ?? DEFAULT_TOOL_SETTINGS.pressureOpacity,
  });
  if (['brush', 'eraser', 'blur', 'clone', 'fill', 'shape', 'select', 'eyedropper', 'hand'].includes(
    stored.tool as string,
  )) {
    config.tool = stored.tool;
  }
  if (['line', 'rect', 'ellipse', 'curve', 'arrow'].includes(stored.shapeKind as string)) {
    config.shapeKind = stored.shapeKind;
  }
  if (['rect', 'ellipse', 'lasso', 'auto'].includes(stored.selectKind as string)) {
    config.selectKind = stored.selectKind;
  }
  if (
    stored.color &&
    typeof stored.color === 'object' &&
    typeof stored.color.h === 'number' &&
    typeof stored.color.s === 'number' &&
    typeof stored.color.v === 'number'
  ) {
    config.color = {
      h: pickNumber(stored.color.h, 0, 360, 0),
      s: pickNumber(stored.color.s, 0, 1, 0),
      v: pickNumber(stored.color.v, 0, 1, 0),
    };
  }
  if (typeof stored.activeBrushId === 'string' && stored.activeBrushId.startsWith('builtin-')) {
    config.activeBrushId = stored.activeBrushId;
  }
  return config;
}

export async function saveToolPresets(presets: ToolPreset[]): Promise<void> {
  await put(TOOL_PRESETS_KEY, presets);
}

export async function loadToolPresets(): Promise<ToolPreset[]> {
  const stored = await get<Partial<ToolPreset>[]>(TOOL_PRESETS_KEY);
  if (!Array.isArray(stored)) {
    return [];
  }
  return stored.filter(
    (preset): preset is ToolPreset =>
      typeof preset.id === 'string' &&
      typeof preset.name === 'string' &&
      typeof preset.brushId === 'string' &&
      typeof preset.brushName === 'string' &&
      typeof preset.brushSize === 'number' &&
      typeof preset.brushOpacity === 'number' &&
      typeof preset.spacingRatio === 'number' &&
      typeof preset.pressureSize === 'boolean' &&
      typeof preset.pressureOpacity === 'boolean',
  );
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  await put(SETTINGS_KEY, settings);
}

export async function loadSettings(): Promise<AppSettings> {
  return normalizeSettings(await get<unknown>(SETTINGS_KEY));
}

/** 保存されていた設定を、足りない項目を既定値で補った形に直す */
export function normalizeSettings(raw: unknown): AppSettings {
  const stored = (typeof raw === 'object' && raw !== null ? raw : null) as Partial<AppSettings> | null;
  return {
    ...DEFAULT_SETTINGS,
    ...(stored && typeof stored.antialias === 'boolean' ? { antialias: stored.antialias } : {}),
    ...(stored && typeof stored.uiTheme === 'string' ? { uiTheme: stored.uiTheme } : {}),
  };
}

export async function saveWorkspaces(workspaces: Workspace[]): Promise<void> {
  await put(WORKSPACES_KEY, workspaces);
}

export async function loadWorkspaces(): Promise<Workspace[]> {
  return normalizeWorkspaces(await get<unknown>(WORKSPACES_KEY), normalizePanelLayout, normalizeSettings);
}

export async function saveQuickAccess(items: string[]): Promise<void> {
  await put(QUICK_ACCESS_KEY, items);
}

export async function loadQuickAccess(): Promise<string[] | null> {
  const stored = await get<unknown>(QUICK_ACCESS_KEY);
  // 一度も保存していなければ既定の並びを使うので、空の一覧とは分けて返す
  return stored === undefined ? null : normalizeQuickAccess(stored);
}

export async function saveAutoActions(actions: AutoAction[]): Promise<void> {
  await put(AUTO_ACTIONS_KEY, actions);
}

export async function loadAutoActions(): Promise<AutoAction[]> {
  return normalizeAutoActions(await get<unknown>(AUTO_ACTIONS_KEY));
}
