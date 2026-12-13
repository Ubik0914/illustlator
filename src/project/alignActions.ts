import { usePaintStore, findPaperLayerId, type LayerData } from '@/state/store';
import { history } from '@/history/history';
import {
  alignOffsets,
  contentBounds,
  distributeOffsets,
  unionRect,
  ALIGN_LABELS,
  DISTRIBUTE_LABELS,
  type AlignKind,
  type AlignOffset,
  type AlignRect,
  type DistributeKind,
} from '@/engine/align';

/** 絵を持ち、画素を動かしてよいレイヤーか。フォルダー・補正レイヤー・用紙は動かさない */
function isMovable(layer: LayerData, paperId: string | null): boolean {
  if (layer.id === paperId) {
    return false;
  }
  // べた塗り・画像素材は元の画像から描き直すので、画素だけを動かすと描き直しで戻ってしまう
  if (layer.source) {
    return false;
  }
  return layer.kind === undefined || layer.kind === 'layer' || layer.kind === 'text' || layer.kind === 'gloss';
}

/**
 * 整列・分布で動かすレイヤーを選ぶ。
 * フォルダーを選んでいるときはその中のレイヤーをまとめて扱い、
 * それ以外は選んでいるレイヤー 1 枚だけを扱う
 */
export function pickAlignTargets(layers: LayerData[], activeLayerId: string): LayerData[] {
  const paperId = findPaperLayerId(layers);
  const active = layers.find((layer) => layer.id === activeLayerId);
  if (!active) {
    return [];
  }
  if (active.kind === 'folder') {
    return layers.filter((layer) => layer.parentId === active.id && isMovable(layer, paperId));
  }
  return isMovable(active, paperId) ? [active] : [];
}

interface ShiftSnapshot {
  layer: LayerData;
  before: ImageData;
  after: ImageData;
  maskBefore: ImageData | null;
  maskAfter: ImageData | null;
  textBefore: LayerData['text'];
  textAfter: LayerData['text'];
}

function shiftCanvas(canvas: HTMLCanvasElement, offset: AlignOffset): { before: ImageData; after: ImageData } {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const before = ctx.getImageData(0, 0, canvas.width, canvas.height);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.putImageData(before, offset.dx, offset.dy);
  const after = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { before, after };
}

function applyOffsets(label: string, targets: LayerData[], offsets: AlignOffset[]): number {
  const snapshots: ShiftSnapshot[] = [];
  targets.forEach((layer, index) => {
    const offset = offsets[index];
    if (offset.dx === 0 && offset.dy === 0) {
      return;
    }
    const { before, after } = shiftCanvas(layer.canvas, offset);
    const mask = layer.mask ? shiftCanvas(layer.mask, offset) : null;
    const textAfter = layer.text
      ? { ...layer.text, x: layer.text.x + offset.dx, y: layer.text.y + offset.dy }
      : undefined;
    snapshots.push({
      layer,
      before,
      after,
      maskBefore: mask?.before ?? null,
      maskAfter: mask?.after ?? null,
      textBefore: layer.text,
      textAfter,
    });
    if (textAfter) {
      usePaintStore.getState().updateLayer(layer.id, { text: textAfter });
    }
  });
  if (snapshots.length === 0) {
    return 0;
  }
  const restore = (useAfter: boolean) => {
    for (const snapshot of snapshots) {
      snapshot.layer.canvas
        .getContext('2d')!
        .putImageData(useAfter ? snapshot.after : snapshot.before, 0, 0);
      const maskData = useAfter ? snapshot.maskAfter : snapshot.maskBefore;
      if (snapshot.layer.mask && maskData) {
        snapshot.layer.mask.getContext('2d')!.putImageData(maskData, 0, 0);
      }
      if (snapshot.textBefore) {
        usePaintStore
          .getState()
          .updateLayer(snapshot.layer.id, { text: useAfter ? snapshot.textAfter : snapshot.textBefore });
      }
    }
    usePaintStore.getState().bumpRevision();
  };
  history.push({
    label,
    bytes: snapshots.reduce(
      (sum, snapshot) =>
        sum +
        snapshot.before.data.byteLength * 2 +
        (snapshot.maskBefore ? snapshot.maskBefore.data.byteLength * 2 : 0),
      0,
    ),
    undo: () => restore(false),
    redo: () => restore(true),
  });
  usePaintStore.getState().bumpRevision();
  return snapshots.length;
}

function measure(targets: LayerData[]): { layers: LayerData[]; bounds: AlignRect[] } {
  const layers: LayerData[] = [];
  const bounds: AlignRect[] = [];
  for (const layer of targets) {
    const { width, height } = layer.canvas;
    const data = layer.canvas
      .getContext('2d', { willReadFrequently: true })!
      .getImageData(0, 0, width, height).data;
    const rect = contentBounds(data, width, height);
    if (rect) {
      layers.push(layer);
      bounds.push(rect);
    }
  }
  return { layers, bounds };
}

type Notify = (message: string) => void;

/**
 * 選んでいるレイヤー（フォルダーなら中のレイヤー）の絵を揃える。
 * 1 枚のときは選択範囲、無ければキャンバスに揃える。
 * 複数のときは、それらをまとめて囲む四角形に揃える
 */
export function alignLayers(kind: AlignKind, notify: Notify): void {
  const state = usePaintStore.getState();
  const { layers, bounds } = measure(pickAlignTargets(state.layers, state.activeLayerId));
  if (layers.length === 0) {
    notify('揃える絵がありません');
    return;
  }
  const reference =
    layers.length >= 2
      ? unionRect(bounds)!
      : (state.selection?.bounds ?? { x: 0, y: 0, width: state.docWidth, height: state.docHeight });
  applyOffsets(ALIGN_LABELS[kind], layers, alignOffsets(bounds, reference, kind));
}

/** フォルダーの中のレイヤーの絵を、中心の間隔がそろうように並べる */
export function distributeLayers(kind: DistributeKind, notify: Notify): void {
  const state = usePaintStore.getState();
  const { layers, bounds } = measure(pickAlignTargets(state.layers, state.activeLayerId));
  if (layers.length < 3) {
    notify('均等配置は、絵のあるレイヤーを 3 枚以上入れたフォルダーを選んで使います');
    return;
  }
  applyOffsets(DISTRIBUTE_LABELS[kind], layers, distributeOffsets(bounds, kind));
}
