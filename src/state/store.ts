import { create } from 'zustand';
import type { BlendMode } from '@/engine/blend';
import type { BrushPreset } from '@/engine/brush';
import type { SelectionState } from '@/engine/selection';
import type { TextContent } from '@/engine/text';
import type { VectorContent } from '@/engine/vector';
import { insertPageAt, movePageTo, pageIndexOf, removePageFrom } from '@/engine/pages';
import type { ShapeKind } from '@/engine/shapes';
import type { LiquifyMode } from '@/engine/liquify';
import { DEFAULT_KEYMAP, assignKey, type KeyAction, type Keymap } from '@/config/keymap';
import type { Hsv } from '@/util/color';
import type { CurvePoint, LevelsConfig } from '@/engine/adjust';
import { DEFAULT_GLOSS, type GlossConfig } from '@/engine/gloss';
import type { PluginManifest } from '@/plugins/manifest';
import {
  clampOpacity,
  clampSize,
  patchToolSettings,
  seedToolSettings,
  toolSettingsKey,
  type ToolSettings,
  type ToolSettingsMap,
} from '@/state/toolSettings';
import { DEFAULT_TOOLBAR_LAYOUT, type ToolbarLayout } from '@/state/toolbarLayout';
import type { MixKind } from '@/engine/mix';
import type { PaperTextureKind } from '@/engine/texture';
import { NO_DYNAMICS, type BrushDynamics } from '@/engine/dynamics';
import type { LayerSource } from '@/engine/layerSource';

export type ToolId =
  | 'brush'
  | 'eraser'
  | 'blur'
  | 'clone'
  | 'liquify'
  | 'fill'
  | 'shape'
  | 'gradient'
  | 'text'
  | 'vector'
  | 'select'
  | 'eyedropper'
  | 'hand';

// polyline は点を打って囲む折れ線選択、pen はなぞった所を選択に足す選択ペン、
// penErase はなぞった所を選択から削る選択消し
export type SelectKind = 'rect' | 'ellipse' | 'lasso' | 'polyline' | 'pen' | 'penErase' | 'auto';

// 塗りつぶしの種類。bucket はクリックした場所とつながる範囲、lasso は囲んだ内側を描画色で、
// contour は囲んだ内側を縁からの距離に沿ったグラデーションで塗る
export type FillKind = 'bucket' | 'lasso' | 'contour';

export type GradientKind = 'linear' | 'radial';

export type GradientStyle = 'fgTransparent' | 'fgBg';

export type SymmetryKind = 'mirror' | 'radial';

export interface SymmetryConfig {
  kind: SymmetryKind;
  visible: boolean;
  center: { x: number; y: number };
  // 左右対称の軸の角度（度）。0 で水平、90 で垂直
  angle: number;
  // 放射対称の分割数（2〜16）
  count: number;
}

// 集中線定規。ブラシ・消しゴムで引く線を、
// 「中心から描き始めた点へ向かう向き」の直線上に沿わせる
export interface RadialGuideConfig {
  visible: boolean;
  center: { x: number; y: number };
}

// パース定規（1〜3 点透視）。描き始めた点にいちばん近い消失点へ向かう
// 直線に沿わせて線を引く
export interface PerspectiveConfig {
  visible: boolean;
  // 消失点は1〜3個
  points: { x: number; y: number }[];
}

// 直線定規・曲線定規。描き始めた点が定規の近くなら、線を定規の上に沿わせる。
// 直線は 2 点（始点・終点）、曲線は 3 点（始点・曲がり具合・終点）を持つ
export interface LineRulerConfig {
  kind: 'line' | 'curve';
  visible: boolean;
  points: { x: number; y: number }[];
}

// 流線定規。どこから描いても、決めた角度の平行な線になる
export interface ParallelGuideConfig {
  visible: boolean;
  // 線の向き（度）。0 で水平、90 で垂直
  angle: number;
  // 画面に出す取っ手の位置。線の沿わせ方には関わらない
  center: { x: number; y: number };
}

export type PanelId = 'color' | 'history' | 'toolprop' | 'brush' | 'layer' | 'page' | 'quick';

export interface PanelLayout {
  left: PanelId[];
  right: PanelId[];
  leftWidth: number;
  rightWidth: number;
  heights: Partial<Record<PanelId, number>>;
  hidden: PanelId[];
  // 道具箱の置き場所・並び・太さ
  toolbar: ToolbarLayout;
}

export interface AppSettings {
  antialias: boolean;
  // UIカラーテーマのID（'default' またはテーマ集からインポートしたテーマのID）
  uiTheme: string;
}

// ブラシの種類とサイズ・不透明度・間隔・筆圧の設定に名前を付けて保存したもの
export interface ToolPreset {
  id: string;
  name: string;
  brushId: string;
  brushName: string;
  brushSize: number;
  brushOpacity: number;
  spacingRatio: number;
  pressureSize: boolean;
  pressureOpacity: boolean;
}

export const DEFAULT_PANEL_LAYOUT: PanelLayout = {
  left: ['color', 'history', 'toolprop', 'quick'],
  right: ['page', 'brush', 'layer'],
  leftWidth: 220,
  rightWidth: 250,
  heights: {},
  // クイックアクセスは使う人だけがウィンドウメニューから出す
  hidden: ['quick'],
  toolbar: DEFAULT_TOOLBAR_LAYOUT,
};

export const DEFAULT_SETTINGS: AppSettings = {
  antialias: true,
  uiTheme: 'default',
};

export interface LayerData {
  id: string;
  name: string;
  opacity: number;
  visible: boolean;
  clipped?: boolean;
  blendMode?: BlendMode;
  canvas: HTMLCanvasElement;
  // フォルダー・補正レイヤーはピクセルを持たず、仮想レイヤーとして扱う。
  // テキストレイヤーは絵も持つが、元の文字を text に残してあるので描き直せる
  kind?: 'layer' | 'folder' | 'adjustment' | 'text' | 'gloss' | 'vector';
  expanded?: boolean;
  // ネストは 1 段まで。フォルダー自身の parentId は常に null 扱いにする
  parentId?: string | null;
  // グレースケールマスク。アルファ値がそのままマスクの強さ（255 = 全表示）
  mask?: HTMLCanvasElement | null;
  maskEnabled?: boolean;
  // 下描き・参照用レイヤー。画面には表示されるが画像・PSD書き出しからは除外する
  excludeFromExport?: boolean;
  // 不透明度ロック。有効な間はこのレイヤーの透明度を変えない。
  // すでに描かれている部分だけ塗り替えられ、透明な部分は透明のまま残るので、
  // 線からはみ出さずに色を塗れる。消しゴムでも穴は開かない
  alphaLock?: boolean;
  // レイヤーカラー。設定中は不透明ピクセルの形状を保ったまま表示色をこの色に
  // 置き換える（非破壊。ピクセルデータ自体は変更しない）
  layerColor?: string | null;
  // 補正レイヤー（kind: 'adjustment'）の種別と設定。自分より下（同じ階層内）の
  // 合成結果に対して、表示・書き出し時にのみ非破壊に適用される
  adjustmentType?: 'levels' | 'curve';
  adjustmentConfig?: LevelsConfig | CurvePoint[];
  // テキストレイヤー（kind: 'text'）の元の文字と体裁。
  // これがある限り、確定したあとでも文字を直して描き直せる
  text?: TextContent;
  // 光沢レイヤー（kind: 'gloss'）の光り方。canvas には光らせたいところを塗る。
  // 塗った形をこの設定で作り直し、下の合成結果へ非破壊に重ねる
  glossConfig?: GlossConfig;
  // ベクターレイヤー（kind: 'vector'）の線。canvas はこの線から描き直した絵で、
  // 線を直すたびに描き直す
  vector?: VectorContent;
  // べた塗り・画像素材・ファイルオブジェクトレイヤーの元になるもの。
  // 絵（canvas）はここから作り直すので、直接描くのは断り、ラスタライズに回す
  source?: LayerSource;
}

export function isFolderLayer(layer: LayerData): boolean {
  return layer.kind === 'folder';
}

/** 文字を持ったまま描かれているレイヤーか。直接描くのは断り、書き直しに回す */
export function isTextLayer(layer: LayerData): boolean {
  return layer.kind === 'text' && layer.text !== undefined;
}

/** 線を制御点のまま持っているレイヤーか。直接の塗りは断り、線の編集に回す */
export function isVectorLayer(layer: LayerData): boolean {
  return layer.kind === 'vector' && layer.vector !== undefined;
}
/** べた塗り・画像素材・ファイルオブジェクトレイヤーか。直接描くのは断り、ラスタライズに回す */
export function isSourceLayer(layer: LayerData): boolean {
  return layer.source !== undefined;
}

export function isAdjustmentLayer(layer: LayerData): boolean {
  return layer.kind === 'adjustment';
}

/** 光らせたいところを塗って使うレイヤーか。塗る手順は普通のレイヤーと同じ */
export function isGlossLayer(layer: LayerData): boolean {
  return layer.kind === 'gloss';
}

export interface ViewTransform {
  scale: number;
  x: number;
  y: number;
  rotation: number;
}

/**
 * 1 ページ分の中身。
 *
 * いま見ているページの中身は docWidth・layers などの側に置いたまま扱い、
 * ここには「見ていないページ」をしまっておく。こうすると、描画やレイヤー操作は
 * ページのことを知らないままで済む
 */
export interface PageDoc {
  id: string;
  name: string;
  width: number;
  height: number;
  layers: LayerData[];
  activeLayerId: string;
}

interface PaintState {
  docWidth: number;
  docHeight: number;
  layers: LayerData[];
  activeLayerId: string;
  revision: number;
  brushes: BrushPreset[];
  // 入れてあるフィルタープラグイン。同梱ぶんも入れて 1 つの一覧にする
  plugins: PluginManifest[];
  activeBrushId: string;
  toolPresets: ToolPreset[];
  tool: ToolId;
  // 道具ごとの太さ・不透明度・筆圧。brushSize・brushOpacity・pressureSize・pressureOpacity は
  // いま選んでいる道具のぶんを写したもので、読む側はこちらを見る
  toolSettings: ToolSettingsMap;
  brushSize: number;
  brushOpacity: number;
  spacingRatio: number;
  stabilizerStrength: number;
  taperIn: number;
  taperOut: number;
  fillTolerance: number;
  fillGapClose: number;
  fillKind: FillKind;
  liquifyMode: LiquifyMode;
  shapeKind: ShapeKind;
  gradientKind: GradientKind;
  gradientStyle: GradientStyle;
  bgColor: string;
  textFontFamily: string;
  textFontSize: number;
  textVertical: boolean;
  symmetry: SymmetryConfig | null;
  radialGuide: RadialGuideConfig | null;
  perspective: PerspectiveConfig | null;
  lineRuler: LineRulerConfig | null;
  parallelGuide: ParallelGuideConfig | null;
  selectKind: SelectKind;
  selection: SelectionState | null;
  // クイックマスク。オンの間はブラシで選択範囲を描き、消しゴムで削る
  quickMask: boolean;
  // スマホ幅で左右パネルをオーバーレイ表示する際、どちらを開いているか
  mobileDrawer: 'none' | 'left' | 'right';
  // マスク編集中のレイヤー ID。設定中はブラシ・消しゴムがそのレイヤーの mask へ描く
  editingMaskId: string | null;
  // 線画参照レイヤー ID。設定中は塗りつぶし・ブラシがこのレイヤーの輪郭内に制限される
  referenceLayerId: string | null;
  colorHistory: string[];
  keymap: Keymap;
  transformRequestId: number;
  // 変形を始める範囲。画像や文字を置いた直後は、置いたところだけを囲みたい。
  // null のときは選択範囲、それも無ければ絵の全体
  transformRequestBounds: { x: number; y: number; width: number; height: number } | null;
  // 画面の隅に出す短い知らせ。同じ文言が続いても出し直せるよう、回数も持つ
  notice: string | null;
  noticeId: number;
  panelLayout: PanelLayout;
  settings: AppSettings;
  pressureSize: boolean;
  pressureOpacity: boolean;
  // ブラシの詳細（issue #8）
  // 色混ぜツールの種類
  mixKind: MixKind;
  // 紙質と、その食い込む強さ（0〜1）
  paperTexture: PaperTextureKind;
  paperTextureStrength: number;
  // デュアルブラシ。2 種類目のブラシの id。null で使わない
  dualBrushId: string | null;
  dualBrushScale: number;
  dualBrushScatter: number;
  // 筆圧のほかにサイズ・不透明度を変える影響元
  dynamics: BrushDynamics;
  // コピースタンプのコピー元。null ならまだ指定していない
  cloneSource: { x: number; y: number } | null;
  // コピー元とのずれ。コピー元を指定し直すまで保つ
  cloneOffset: { x: number; y: number } | null;
  // 次に触れた場所をコピー元にする（Alt が使えないタッチ操作用）
  clonePickingSource: boolean;
  // 表示しているレイヤーを重ねた絵から写すか。false なら選んでいるレイヤーから写す
  cloneAllLayers: boolean;
  color: Hsv;
  view: ViewTransform;
  savedAt: number | null;
  palette: string[];
  // ページ一覧。いま見ているページの中身は docWidth・layers 側が持つので、
  // ここに入っている同じ id の中身は「切り替えた時点のもの」になる
  pages: PageDoc[];
  activePageId: string;
  bumpRevision: () => void;
  setDocument: (width: number, height: number, layers: LayerData[], activeLayerId?: string) => void;
  setPageContent: (
    width: number,
    height: number,
    layers: LayerData[],
    activeLayerId?: string,
  ) => void;
  setPages: (pages: PageDoc[], activePageId?: string) => void;
  addPage: (page: PageDoc, at: number) => void;
  duplicateActivePage: (page: PageDoc) => void;
  removePage: (id: string) => void;
  movePage: (id: string, toIndex: number) => void;
  renamePage: (id: string, name: string) => void;
  setActivePage: (id: string) => void;
  addLayer: (layer: LayerData, index: number) => void;
  removeLayer: (id: string) => void;
  moveLayer: (id: string, direction: 1 | -1) => void;
  reorderLayer: (id: string, toIndex: number) => void;
  updateLayer: (id: string, patch: Partial<Omit<LayerData, 'id' | 'canvas'>>) => void;
  setActiveLayer: (id: string) => void;
  setBrushes: (brushes: BrushPreset[]) => void;
  setPlugins: (plugins: PluginManifest[]) => void;
  addBrushes: (brushes: BrushPreset[]) => void;
  setActiveBrush: (id: string) => void;
  setToolPresets: (presets: ToolPreset[]) => void;
  setTool: (tool: ToolId) => void;
  setToolSettings: (map: ToolSettingsMap) => void;
  setBrushSize: (value: number) => void;
  setBrushOpacity: (value: number) => void;
  setSpacingRatio: (value: number) => void;
  setStabilizerStrength: (value: number) => void;
  setTaperIn: (value: number) => void;
  setTaperOut: (value: number) => void;
  setFillTolerance: (value: number) => void;
  setFillGapClose: (value: number) => void;
  setFillKind: (kind: FillKind) => void;
  setLiquifyMode: (mode: LiquifyMode) => void;
  setShapeKind: (kind: ShapeKind) => void;
  setGradientKind: (kind: GradientKind) => void;
  setGradientStyle: (style: GradientStyle) => void;
  setBgColor: (hex: string) => void;
  setTextFontFamily: (font: string) => void;
  setTextFontSize: (size: number) => void;
  setTextVertical: (vertical: boolean) => void;
  setSymmetry: (config: SymmetryConfig | null) => void;
  updateSymmetry: (patch: Partial<SymmetryConfig>) => void;
  setRadialGuide: (config: RadialGuideConfig | null) => void;
  updateRadialGuide: (patch: Partial<RadialGuideConfig>) => void;
  setPerspective: (config: PerspectiveConfig | null) => void;
  setPerspectivePoint: (index: number, point: { x: number; y: number }) => void;
  setPerspectiveVisible: (visible: boolean) => void;
  setLineRuler: (config: LineRulerConfig | null) => void;
  setLineRulerPoint: (index: number, point: { x: number; y: number }) => void;
  updateLineRuler: (patch: Partial<LineRulerConfig>) => void;
  setParallelGuide: (config: ParallelGuideConfig | null) => void;
  updateParallelGuide: (patch: Partial<ParallelGuideConfig>) => void;
  setSelectKind: (kind: SelectKind) => void;
  setSelection: (selection: SelectionState | null) => void;
  // クイックマスクを入れるときは、選択範囲を描くためにブラシへ切り替える
  toggleQuickMask: () => void;
  setEditingMaskId: (id: string | null) => void;
  setMobileDrawer: (drawer: 'none' | 'left' | 'right') => void;
  setReferenceLayerId: (id: string | null) => void;
  pushColorHistory: (hex: string) => void;
  setColorHistory: (history: string[]) => void;
  setKeymap: (keymap: Keymap) => void;
  setKeyBinding: (action: KeyAction, key: string) => void;
  requestTransform: (bounds?: { x: number; y: number; width: number; height: number }) => void;
  clearTransformRequestBounds: () => void;
  showNotice: (message: string) => void;
  clearNotice: () => void;
  setPanelLayout: (layout: PanelLayout) => void;
  setToolbarLayout: (patch: Partial<ToolbarLayout>) => void;
  movePanel: (panel: PanelId, column: 'left' | 'right', index: number) => void;
  setPanelWidth: (column: 'left' | 'right', width: number) => void;
  setPanelHeight: (panel: PanelId, height: number | null) => void;
  setPanelHidden: (panel: PanelId, hidden: boolean) => void;
  setSettings: (patch: Partial<AppSettings>) => void;
  setPressureSize: (value: boolean) => void;
  setPressureOpacity: (value: boolean) => void;
  setMixKind: (kind: MixKind) => void;
  setPaperTexture: (kind: PaperTextureKind) => void;
  setPaperTextureStrength: (value: number) => void;
  setDualBrushId: (id: string | null) => void;
  setDualBrushScale: (value: number) => void;
  setDualBrushScatter: (value: number) => void;
  setDynamics: (dynamics: BrushDynamics) => void;
  setCloneSource: (point: { x: number; y: number } | null) => void;
  setCloneOffset: (offset: { x: number; y: number } | null) => void;
  setClonePickingSource: (value: boolean) => void;
  setCloneAllLayers: (value: boolean) => void;
  setColor: (color: Hsv) => void;
  setView: (view: ViewTransform) => void;
  setSavedAt: (time: number) => void;
  setPalette: (palette: string[]) => void;
}

// いちばん下の「用紙」は下敷きとして扱い、削除・移動・描き込みの対象にしない
export function findPaperLayerId(layers: LayerData[]): string | null {
  return layers[0]?.name === '用紙' ? layers[0].id : null;
}

export function createLayerCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export function createLayer(
  name: string,
  width: number,
  height: number,
  fill?: string,
): LayerData {
  const canvas = createLayerCanvas(width, height);
  if (fill) {
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, width, height);
  }
  return {
    id: crypto.randomUUID(),
    name,
    opacity: 1,
    visible: true,
    clipped: false,
    canvas,
    kind: 'layer',
    parentId: null,
  };
}

export function createFolder(name: string): LayerData {
  return {
    id: crypto.randomUUID(),
    name,
    opacity: 1,
    visible: true,
    clipped: false,
    canvas: createLayerCanvas(1, 1),
    kind: 'folder',
    expanded: true,
    parentId: null,
  };
}

export function createAdjustmentLayer(
  name: string,
  adjustmentType: 'levels' | 'curve',
): LayerData {
  return {
    id: crypto.randomUUID(),
    name,
    opacity: 1,
    visible: true,
    clipped: false,
    canvas: createLayerCanvas(1, 1),
    kind: 'adjustment',
    parentId: null,
    adjustmentType,
    adjustmentConfig:
      adjustmentType === 'levels'
        ? { inBlack: 0, inWhite: 255, gamma: 1, outBlack: 0, outWhite: 255 }
        : [
            { x: 0, y: 0 },
            { x: 255, y: 255 },
          ],
  };
}

/**
 * 光沢レイヤーを作る。
 *
 * 絵を持つ点は普通のレイヤーと同じなので、画布も同じ大きさで用意する。
 * 描いたものがそのまま出るのではなく、光り方の設定を通してから重なる
 */
export function createGlossLayer(name: string, width: number, height: number): LayerData {
  return {
    id: crypto.randomUUID(),
    name,
    opacity: 1,
    visible: true,
    clipped: false,
    canvas: createLayerCanvas(width, height),
    kind: 'gloss',
    parentId: null,
    glossConfig: { ...DEFAULT_GLOSS },
  };
}

/** ベクターレイヤーを作る。線はまだ無い */
export function createVectorLayer(name: string, width: number, height: number): LayerData {
  return {
    id: crypto.randomUUID(),
    name,
    opacity: 1,
    visible: true,
    clipped: false,
    canvas: createLayerCanvas(width, height),
    kind: 'vector',
    parentId: null,
    vector: { strokes: [] },
  };
}

// マスクを新しく作る。濃さがそのまま効き具合になり、初期状態は全面が最大＝すべて表示
export function createMaskCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = createLayerCanvas(width, height);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  return canvas;
}

/**
 * いま描いている分をページ一覧へ書き戻したものを返す。
 *
 * 見ているページの中身は docWidth・layers 側にあるので、ページを切り替える前に
 * 必ずこれを通す。忘れると、戻ってきたときに切り替え前の絵に巻き戻ってしまう
 */
/** レイヤーの選択が指定されていないときの既定。上のほうの、絵を持つレイヤーを選ぶ */
function defaultActiveLayerId(layers: LayerData[], activeLayerId?: string): string {
  return (
    activeLayerId ??
    [...layers].reverse().find((layer) => layer.kind !== 'folder' && layer.kind !== 'adjustment')
      ?.id ??
    layers[layers.length - 1]?.id ??
    ''
  );
}

function withActivePageSaved(state: {
  pages: PageDoc[];
  activePageId: string;
  docWidth: number;
  docHeight: number;
  layers: LayerData[];
  activeLayerId: string;
}): PageDoc[] {
  return state.pages.map((page) =>
    page.id === state.activePageId
      ? {
          ...page,
          width: state.docWidth,
          height: state.docHeight,
          layers: state.layers,
          activeLayerId: state.activeLayerId,
        }
      : page,
  );
}

export const usePaintStore = create<PaintState>((set) => ({
  docWidth: 0,
  docHeight: 0,
  layers: [],
  activeLayerId: '',
  revision: 0,
  brushes: [],
  plugins: [],
  activeBrushId: 'builtin-hard-round',
  toolPresets: [],
  tool: 'brush',
  toolSettings: seedToolSettings(),
  brushSize: 24,
  brushOpacity: 1,
  spacingRatio: 0.01,
  stabilizerStrength: 20,
  taperIn: 0,
  taperOut: 0,
  fillTolerance: 32,
  fillGapClose: 0,
  fillKind: 'bucket',
  liquifyMode: 'push',
  shapeKind: 'line',
  gradientKind: 'linear',
  gradientStyle: 'fgTransparent',
  bgColor: '#ffffff',
  textFontFamily: 'sans-serif',
  textFontSize: 48,
  textVertical: false,
  symmetry: null,
  radialGuide: null,
  perspective: null,
  lineRuler: null,
  parallelGuide: null,
  selectKind: 'rect',
  selection: null,
  quickMask: false,
  mobileDrawer: 'none',
  editingMaskId: null,
  referenceLayerId: null,
  colorHistory: [],
  keymap: DEFAULT_KEYMAP,
  transformRequestId: 0,
  transformRequestBounds: null,
  notice: null,
  noticeId: 0,
  panelLayout: DEFAULT_PANEL_LAYOUT,
  settings: DEFAULT_SETTINGS,
  pressureSize: true,
  pressureOpacity: false,
  mixKind: 'blur',
  paperTexture: 'brush',
  paperTextureStrength: 0.8,
  dualBrushId: null,
  dualBrushScale: 0.4,
  dualBrushScatter: 0.8,
  dynamics: NO_DYNAMICS,
  cloneSource: null,
  cloneOffset: null,
  clonePickingSource: false,
  cloneAllLayers: false,
  color: { h: 0, s: 0, v: 0 },
  view: { scale: 1, x: 0, y: 0, rotation: 0 },
  savedAt: null,
  palette: [],
  pages: [],
  activePageId: '',
  bumpRevision: () => set((state) => ({ revision: state.revision + 1 })),
  // 別の絵として開き直す（新規・PSD 読み込み）。
  // 前の作品のページが混ざらないよう、ページ一覧も 1 枚に作り直す
  setDocument: (width, height, layers, activeLayerId) =>
    set((state) => {
      const nextActiveLayerId = defaultActiveLayerId(layers, activeLayerId);
      const page: PageDoc = {
        id: 'page-1',
        name: 'ページ 1',
        width,
        height,
        layers,
        activeLayerId: nextActiveLayerId,
      };
      return {
        docWidth: width,
        docHeight: height,
        layers,
        activeLayerId: nextActiveLayerId,
        pages: [page],
        activePageId: page.id,
        selection: null,
        editingMaskId: null,
        referenceLayerId: null,
        revision: state.revision + 1,
      };
    }),

  /**
   * いま見ているページの中身だけを差し替える。
   *
   * キャンバスサイズ変更やトリミングはこちらを使う。setDocument だと
   * ほかのページまで消えてしまう
   */
  setPageContent: (width, height, layers, activeLayerId) =>
    set((state) => {
      const nextActiveLayerId = defaultActiveLayerId(layers, activeLayerId);
      return {
        docWidth: width,
        docHeight: height,
        layers,
        activeLayerId: nextActiveLayerId,
        pages: state.pages.map((page) =>
          page.id === state.activePageId
            ? { ...page, width, height, layers, activeLayerId: nextActiveLayerId }
            : page,
        ),
        selection: null,
        editingMaskId: null,
        referenceLayerId: null,
        revision: state.revision + 1,
      };
    }),

  // ---- ページ ----
  // 開いた作品のページ一覧をまとめて差し替える。最初のページを開いた状態にする
  setPages: (pages, activePageId) =>
    set((state) => {
      if (pages.length === 0) {
        return state;
      }
      const active = pages.find((page) => page.id === activePageId) ?? pages[0];
      return {
        pages,
        activePageId: active.id,
        docWidth: active.width,
        docHeight: active.height,
        layers: active.layers,
        activeLayerId: active.activeLayerId,
        selection: null,
        editingMaskId: null,
        referenceLayerId: null,
        revision: state.revision + 1,
      };
    }),

  addPage: (page, at) =>
    set((state) => ({
      // 足したページへそのまま移る。続けて描き始められるようにするため
      pages: insertPageAt(withActivePageSaved(state), page, at),
      activePageId: page.id,
      docWidth: page.width,
      docHeight: page.height,
      layers: page.layers,
      activeLayerId: page.activeLayerId,
      selection: null,
      editingMaskId: null,
      referenceLayerId: null,
      revision: state.revision + 1,
    })),

  duplicateActivePage: (page) =>
    set((state) => {
      const saved = withActivePageSaved(state);
      const at = pageIndexOf(saved, state.activePageId) + 1;
      return {
        pages: insertPageAt(saved, page, at),
        activePageId: page.id,
        docWidth: page.width,
        docHeight: page.height,
        layers: page.layers,
        activeLayerId: page.activeLayerId,
        selection: null,
        editingMaskId: null,
        referenceLayerId: null,
        revision: state.revision + 1,
      };
    }),

  removePage: (id) =>
    set((state) => {
      const result = removePageFrom(withActivePageSaved(state), id);
      if (!result) {
        return state;
      }
      // 消したのが見ていたページなら、隣のページへ移る
      if (id !== state.activePageId) {
        return { pages: result.pages, revision: state.revision + 1 };
      }
      const next = result.pages.find((page) => page.id === result.nextActiveId)!;
      return {
        pages: result.pages,
        activePageId: next.id,
        docWidth: next.width,
        docHeight: next.height,
        layers: next.layers,
        activeLayerId: next.activeLayerId,
        selection: null,
        editingMaskId: null,
        referenceLayerId: null,
        revision: state.revision + 1,
      };
    }),

  movePage: (id, toIndex) =>
    set((state) => ({
      pages: movePageTo(withActivePageSaved(state), id, toIndex),
      revision: state.revision + 1,
    })),

  renamePage: (id, name) =>
    set((state) => ({
      pages: state.pages.map((page) => (page.id === id ? { ...page, name } : page)),
      revision: state.revision + 1,
    })),

  setActivePage: (id) =>
    set((state) => {
      if (id === state.activePageId) {
        return state;
      }
      // いま描いていた分をページ一覧へ書き戻してから、行き先の中身を取り出す
      const saved = withActivePageSaved(state);
      const next = saved.find((page) => page.id === id);
      if (!next) {
        return state;
      }
      return {
        pages: saved,
        activePageId: id,
        docWidth: next.width,
        docHeight: next.height,
        layers: next.layers,
        activeLayerId: next.activeLayerId,
        selection: null,
        editingMaskId: null,
        referenceLayerId: null,
        revision: state.revision + 1,
      };
    }),
  addLayer: (layer, index) =>
    set((state) => {
      const layers = [...state.layers];
      layers.splice(index, 0, layer);
      return { layers, activeLayerId: layer.id, revision: state.revision + 1 };
    }),
  removeLayer: (id) =>
    set((state) => {
      if (state.layers.length <= 1) {
        return state;
      }
      const index = state.layers.findIndex((layer) => layer.id === id);
      if (index < 0) {
        return state;
      }
      const layers = state.layers.filter((layer) => layer.id !== id);
      const nextActive =
        state.activeLayerId === id
          ? layers[Math.min(index, layers.length - 1)].id
          : state.activeLayerId;
      return {
        layers,
        activeLayerId: nextActive,
        referenceLayerId: state.referenceLayerId === id ? null : state.referenceLayerId,
        revision: state.revision + 1,
      };
    }),
  moveLayer: (id, direction) =>
    set((state) => {
      const index = state.layers.findIndex((layer) => layer.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= state.layers.length) {
        return state;
      }
      const layers = [...state.layers];
      [layers[index], layers[target]] = [layers[target], layers[index]];
      return { layers, revision: state.revision + 1 };
    }),
  reorderLayer: (id, toIndex) =>
    set((state) => {
      const fromIndex = state.layers.findIndex((layer) => layer.id === id);
      if (fromIndex < 0) {
        return state;
      }
      const boundedIndex = Math.min(Math.max(0, toIndex), state.layers.length - 1);
      if (boundedIndex === fromIndex) {
        return state;
      }
      const layers = [...state.layers];
      const [moved] = layers.splice(fromIndex, 1);
      layers.splice(boundedIndex, 0, moved);
      return { layers, revision: state.revision + 1 };
    }),
  updateLayer: (id, patch) =>
    set((state) => ({
      layers: state.layers.map((layer) => (layer.id === id ? { ...layer, ...patch } : layer)),
      revision: state.revision + 1,
    })),
  setActiveLayer: (id) => set({ activeLayerId: id }),
  setBrushes: (brushes) => set({ brushes }),
  setPlugins: (plugins) => set({ plugins }),
  addBrushes: (added) =>
    set((state) => ({
      brushes: [...state.brushes, ...added],
      activeBrushId: added[0]?.id ?? state.activeBrushId,
    })),
  setToolPresets: (toolPresets) => set({ toolPresets }),
  setActiveBrush: (id) =>
    set((state) => {
      const preset = state.brushes.find((brush) => brush.id === id);
      if (!preset) {
        return state;
      }
      // ペンの種類は先端の形だけでは決まらず、太さと筆圧の効き方まで含めて
      // ひとつの道具になる。標準の使い方を持つブラシは、選んだ時点でそこへ合わせる。
      // 持っていない項目は今の設定のままにする
      // 当てるのはブラシの設定だけで、消しゴムなどほかの道具の設定は変えない
      const defaults = preset.defaults;
      const current = state.toolSettings.brush;
      const toolSettings = patchToolSettings(state.toolSettings, 'brush', {
        size: defaults?.size !== undefined ? clampSize(defaults.size) : current.size,
        opacity: defaults?.opacity !== undefined ? clampOpacity(defaults.opacity) : current.opacity,
        pressureSize: defaults?.pressureSize ?? current.pressureSize,
        pressureOpacity: defaults?.pressureOpacity ?? current.pressureOpacity,
      });
      return {
        activeBrushId: id,
        spacingRatio: preset.spacingRatio,
        ...withToolSettings(toolSettings, state.tool, state.quickMask),
      };
    }),
  setTool: (tool) =>
    set((state) => ({ tool, ...withToolSettings(state.toolSettings, tool, state.quickMask) })),
  setToolSettings: (map) =>
    set((state) => withToolSettings(map, state.tool, state.quickMask)),
  setBrushSize: (value) => set((state) => patchCurrentTool(state, { size: clampSize(value) })),
  setBrushOpacity: (value) =>
    set((state) => patchCurrentTool(state, { opacity: clampOpacity(value) })),
  setSpacingRatio: (value) => set({ spacingRatio: Math.min(2, Math.max(0.01, value)) }),
  setStabilizerStrength: (value) => set({ stabilizerStrength: Math.min(100, Math.max(0, value)) }),
  setTaperIn: (value) => set({ taperIn: Math.min(200, Math.max(0, value)) }),
  setTaperOut: (value) => set({ taperOut: Math.min(200, Math.max(0, value)) }),
  setFillTolerance: (value) => set({ fillTolerance: Math.min(255, Math.max(0, value)) }),
  setFillGapClose: (value) => set({ fillGapClose: Math.min(10, Math.max(0, value)) }),
  setFillKind: (kind) => set({ fillKind: kind }),
  setLiquifyMode: (mode) => set({ liquifyMode: mode }),
  setShapeKind: (kind) => set({ shapeKind: kind }),
  setGradientKind: (kind) => set({ gradientKind: kind }),
  setGradientStyle: (style) => set({ gradientStyle: style }),
  setBgColor: (hex) => set({ bgColor: hex }),
  setTextFontFamily: (font) => set({ textFontFamily: font }),
  setTextFontSize: (size) => set({ textFontSize: Math.min(500, Math.max(6, size)) }),
  setTextVertical: (vertical) => set({ textVertical: vertical }),
  setSymmetry: (config) => set({ symmetry: config }),
  updateSymmetry: (patch) =>
    set((state) => ({ symmetry: state.symmetry ? { ...state.symmetry, ...patch } : state.symmetry })),
  setRadialGuide: (config) => set({ radialGuide: config }),
  updateRadialGuide: (patch) =>
    set((state) => ({
      radialGuide: state.radialGuide ? { ...state.radialGuide, ...patch } : state.radialGuide,
    })),
  setPerspective: (config) => set({ perspective: config }),
  setPerspectivePoint: (index, point) =>
    set((state) => {
      if (!state.perspective) {
        return state;
      }
      const points = state.perspective.points.map((entry, i) => (i === index ? point : entry));
      return { perspective: { ...state.perspective, points } };
    }),
  setPerspectiveVisible: (visible) =>
    set((state) => ({
      perspective: state.perspective ? { ...state.perspective, visible } : state.perspective,
    })),
  setLineRuler: (config) => set({ lineRuler: config }),
  setLineRulerPoint: (index, point) =>
    set((state) => {
      if (!state.lineRuler) {
        return state;
      }
      const points = state.lineRuler.points.map((entry, i) => (i === index ? point : entry));
      return { lineRuler: { ...state.lineRuler, points } };
    }),
  updateLineRuler: (patch) =>
    set((state) => ({ lineRuler: state.lineRuler ? { ...state.lineRuler, ...patch } : state.lineRuler })),
  setParallelGuide: (config) => set({ parallelGuide: config }),
  updateParallelGuide: (patch) =>
    set((state) => ({
      parallelGuide: state.parallelGuide ? { ...state.parallelGuide, ...patch } : state.parallelGuide,
    })),
  setSelectKind: (kind) => set({ selectKind: kind }),
  setSelection: (selection) => set((state) => ({ selection, revision: state.revision + 1 })),
  toggleQuickMask: () =>
    set((state) => {
      const quickMask = !state.quickMask;
      const tool =
        quickMask && state.tool !== 'brush' && state.tool !== 'eraser' ? 'brush' : state.tool;
      return {
        quickMask,
        tool,
        revision: state.revision + 1,
        ...withToolSettings(state.toolSettings, tool, quickMask),
      };
    }),
  setEditingMaskId: (id) => set({ editingMaskId: id }),
  setMobileDrawer: (drawer) => set({ mobileDrawer: drawer }),
  setReferenceLayerId: (id) => set({ referenceLayerId: id }),
  pushColorHistory: (hex) =>
    set((state) => ({
      colorHistory: [hex, ...state.colorHistory.filter((item) => item !== hex)].slice(0, 20),
    })),
  setColorHistory: (history) => set({ colorHistory: history.slice(0, 20) }),
  setKeymap: (keymap) => set({ keymap }),
  setKeyBinding: (action, key) => set((state) => ({ keymap: assignKey(state.keymap, action, key) })),
  requestTransform: (bounds) =>
    set((state) => ({
      transformRequestId: state.transformRequestId + 1,
      transformRequestBounds: bounds ?? null,
    })),
  clearTransformRequestBounds: () => set({ transformRequestBounds: null }),
  showNotice: (message) =>
    set((state) => ({ notice: message, noticeId: state.noticeId + 1 })),
  clearNotice: () => set({ notice: null }),
  setPanelLayout: (layout) => set({ panelLayout: layout }),
  setToolbarLayout: (patch) =>
    set((state) => ({
      panelLayout: { ...state.panelLayout, toolbar: { ...state.panelLayout.toolbar, ...patch } },
    })),
  movePanel: (panel, column, index) =>
    set((state) => {
      const left = state.panelLayout.left.filter((id) => id !== panel);
      const right = state.panelLayout.right.filter((id) => id !== panel);
      const target = column === 'left' ? left : right;
      target.splice(Math.min(Math.max(0, index), target.length), 0, panel);
      return { panelLayout: { ...state.panelLayout, left, right } };
    }),
  setPanelWidth: (column, width) =>
    set((state) => ({
      panelLayout: {
        ...state.panelLayout,
        [column === 'left' ? 'leftWidth' : 'rightWidth']: Math.min(420, Math.max(170, width)),
      },
    })),
  setPanelHeight: (panel, height) =>
    set((state) => {
      const heights = { ...state.panelLayout.heights };
      if (height === null) {
        delete heights[panel];
      } else {
        heights[panel] = Math.min(800, Math.max(80, height));
      }
      return { panelLayout: { ...state.panelLayout, heights } };
    }),
  setPanelHidden: (panel, hidden) =>
    set((state) => ({
      panelLayout: {
        ...state.panelLayout,
        hidden: hidden
          ? [...state.panelLayout.hidden.filter((id) => id !== panel), panel]
          : state.panelLayout.hidden.filter((id) => id !== panel),
      },
    })),
  setSettings: (patch) => set((state) => ({ settings: { ...state.settings, ...patch } })),
  setPressureSize: (value) => set((state) => patchCurrentTool(state, { pressureSize: value })),
  setPressureOpacity: (value) =>
    set((state) => patchCurrentTool(state, { pressureOpacity: value })),
  setMixKind: (kind) => set({ mixKind: kind }),
  setPaperTexture: (kind) => set({ paperTexture: kind }),
  setPaperTextureStrength: (value) =>
    set({ paperTextureStrength: Math.min(1, Math.max(0, value)) }),
  setDualBrushId: (id) => set({ dualBrushId: id }),
  setDualBrushScale: (value) => set({ dualBrushScale: Math.min(2, Math.max(0.05, value)) }),
  setDualBrushScatter: (value) => set({ dualBrushScatter: Math.min(2, Math.max(0, value)) }),
  setDynamics: (dynamics) => set({ dynamics }),
  // コピー元を指定し直したら、ずれは次に描き始めた位置で決め直す
  setCloneSource: (point) =>
    set({ cloneSource: point, cloneOffset: null, clonePickingSource: false }),
  setCloneOffset: (offset) => set({ cloneOffset: offset }),
  setClonePickingSource: (value) => set({ clonePickingSource: value }),
  setCloneAllLayers: (value) => set({ cloneAllLayers: value }),
  setColor: (color) => set({ color }),
  setView: (view) => set({ view }),
  setSavedAt: (time) => set({ savedAt: time }),
  setPalette: (palette) => set({ palette }),
}));

/**
 * 道具ごとの設定の一覧と、いま選んでいる道具のぶんを写した値をまとめて返す。
 * 道具を切り替えたときはこれで写し直す
 */
function withToolSettings(
  toolSettings: ToolSettingsMap,
  tool: ToolId,
  quickMask: boolean,
): Pick<PaintState, 'toolSettings' | 'brushSize' | 'brushOpacity' | 'pressureSize' | 'pressureOpacity'> {
  const current = toolSettings[toolSettingsKey(tool, quickMask)];
  return {
    toolSettings,
    brushSize: current.size,
    brushOpacity: current.opacity,
    pressureSize: current.pressureSize,
    pressureOpacity: current.pressureOpacity,
  };
}

/** いま選んでいる道具の設定だけを書き換える */
function patchCurrentTool(state: PaintState, patch: Partial<ToolSettings>) {
  const key = toolSettingsKey(state.tool, state.quickMask);
  return withToolSettings(
    patchToolSettings(state.toolSettings, key, patch),
    state.tool,
    state.quickMask,
  );
}
