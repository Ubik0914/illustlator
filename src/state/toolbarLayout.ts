/** 道具箱を寄せる場所。float は窓の上の好きな位置に浮かせる */
export type ToolbarDock = 'left' | 'right' | 'top' | 'bottom' | 'float';

/** 道具箱に並ぶ項目。pen はブラシと消しゴムを切り替える 1 つのボタン */
export type ToolbarItemId =
  | 'pen'
  | 'blur'
  | 'clone'
  | 'liquify'
  | 'select'
  | 'shape'
  | 'gradient'
  | 'text'
  | 'vector'
  | 'fill'
  | 'eyedropper'
  | 'hand';

export interface ToolbarLayout {
  dock: ToolbarDock;
  // 浮かせたときの左上の位置（画面の左上からの px）
  floatX: number;
  floatY: number;
  order: ToolbarItemId[];
  // 道具箱の太さ（縦に置くときは幅、横に置くときは高さ）
  thickness: number;
}

export const TOOLBAR_ITEM_IDS: ToolbarItemId[] = [
  'pen',
  'blur',
  'clone',
  'liquify',
  'select',
  'shape',
  'gradient',
  'text',
  'vector',
  'fill',
  'eyedropper',
  'hand',
];

const DOCKS: ToolbarDock[] = ['left', 'right', 'top', 'bottom', 'float'];

export const TOOLBAR_THICKNESS_MIN = 56;
export const TOOLBAR_THICKNESS_MAX = 150;
// ボタン 1 つの大きさと間隔、道具箱の内側の余白。globals.css の .tool-bar とそろえる
export const TOOLBAR_BUTTON_PX = 38;
export const TOOLBAR_GAP_PX = 4;
export const TOOLBAR_PADDING_PX = 8;
export const TOOLBAR_MAX_LINES = 3;
// 窓の端からこの距離までに落とすと、その端に寄せる
export const TOOLBAR_SNAP_PX = 48;

export const DEFAULT_TOOLBAR_LAYOUT: ToolbarLayout = {
  dock: 'left',
  floatX: 80,
  floatY: 120,
  order: TOOLBAR_ITEM_IDS,
  thickness: TOOLBAR_THICKNESS_MIN,
};

export function isHorizontalDock(dock: ToolbarDock): boolean {
  return dock === 'top' || dock === 'bottom';
}

export function clampThickness(value: number): number {
  return Math.round(Math.min(TOOLBAR_THICKNESS_MAX, Math.max(TOOLBAR_THICKNESS_MIN, value)));
}

/** 太さに入るボタンの列の数（横に置くときは行の数）。1〜3 */
export function toolbarLines(thickness: number): number {
  const inner = thickness - TOOLBAR_PADDING_PX * 2 + TOOLBAR_GAP_PX;
  const lines = Math.floor(inner / (TOOLBAR_BUTTON_PX + TOOLBAR_GAP_PX));
  return Math.min(TOOLBAR_MAX_LINES, Math.max(1, lines));
}

/** 知っている項目だけを重なりなく残し、足りない項目（あとから増えたもの）は末尾に足す */
export function normalizeToolbarOrder(raw: unknown): ToolbarItemId[] {
  const seen = new Set<ToolbarItemId>();
  const order: ToolbarItemId[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (TOOLBAR_ITEM_IDS.includes(item as ToolbarItemId) && !seen.has(item as ToolbarItemId)) {
        seen.add(item as ToolbarItemId);
        order.push(item as ToolbarItemId);
      }
    }
  }
  for (const item of TOOLBAR_ITEM_IDS) {
    if (!seen.has(item)) {
      order.push(item);
    }
  }
  return order;
}

/** 保存されていた道具箱の配置を読める形に直す。壊れた項目は既定値にする */
export function normalizeToolbarLayout(raw: unknown): ToolbarLayout {
  const stored = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const pickPosition = (value: unknown, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
  return {
    dock: DOCKS.includes(stored.dock as ToolbarDock)
      ? (stored.dock as ToolbarDock)
      : DEFAULT_TOOLBAR_LAYOUT.dock,
    floatX: pickPosition(stored.floatX, DEFAULT_TOOLBAR_LAYOUT.floatX),
    floatY: pickPosition(stored.floatY, DEFAULT_TOOLBAR_LAYOUT.floatY),
    order: normalizeToolbarOrder(stored.order),
    thickness:
      typeof stored.thickness === 'number' && Number.isFinite(stored.thickness)
        ? clampThickness(stored.thickness)
        : DEFAULT_TOOLBAR_LAYOUT.thickness,
  };
}

/** 項目を、取り除いたあとの並びで index の位置へ差し込む */
export function moveToolbarItem(
  order: ToolbarItemId[],
  item: ToolbarItemId,
  index: number,
): ToolbarItemId[] {
  if (!order.includes(item)) {
    return order;
  }
  const rest = order.filter((entry) => entry !== item);
  const position = Math.min(Math.max(0, index), rest.length);
  return [...rest.slice(0, position), item, ...rest.slice(position)];
}

/**
 * 運んだ道具箱を離した位置から、寄せる端を決める。
 * area は上のメニューと下の状態表示を除いた作業の範囲。範囲の外に出たときも、いちばん近い端に寄せる。
 * どの端にも近くなければ浮かせる
 */
export function dockFromPoint(
  x: number,
  y: number,
  area: { left: number; top: number; right: number; bottom: number },
): ToolbarDock {
  const distances: Array<[ToolbarDock, number]> = [
    ['left', x - area.left],
    ['right', area.right - x],
    ['top', y - area.top],
    ['bottom', area.bottom - y],
  ];
  const nearest = distances.reduce((best, entry) => (entry[1] < best[1] ? entry : best));
  return nearest[1] <= TOOLBAR_SNAP_PX ? nearest[0] : 'float';
}

/** 浮かせた道具箱が窓の外へ出ないように位置を収める */
export function clampFloatPosition(
  x: number,
  y: number,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
): { x: number; y: number } {
  return {
    x: Math.round(Math.min(Math.max(0, x), Math.max(0, viewport.width - size.width))),
    y: Math.round(Math.min(Math.max(0, y), Math.max(0, viewport.height - size.height))),
  };
}
