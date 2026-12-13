import { history } from '@/history/history';
import {
  createVectorLayer,
  isVectorLayer,
  usePaintStore,
  type LayerData,
} from '@/state/store';
import { renderVectorContent, type VectorContent } from '@/engine/vector';
import { exportVectorSvg, importVectorSvg } from '@/engine/vectorSvg';

/** 選択中のレイヤーがベクターレイヤーなら返す */
export function activeVectorLayer(): LayerData | null {
  const state = usePaintStore.getState();
  const layer = state.layers.find((entry) => entry.id === state.activeLayerId);
  return layer && isVectorLayer(layer) ? layer : null;
}

/**
 * レイヤーの線を差し替え、絵を描き直す。履歴には積まない。
 * なぞっている途中のように、まだ確定していない変化を見せるときに使う
 */
export function applyVectorContent(layerId: string, content: VectorContent): void {
  const store = usePaintStore.getState();
  const layer = store.layers.find((entry) => entry.id === layerId);
  if (!layer) {
    return;
  }
  renderVectorContent(layer.canvas, content);
  store.updateLayer(layerId, { vector: content });
}

/**
 * 線の変更を確定し、元に戻せるよう履歴に積む。
 * after を当てたうえで、前の線 before へ戻せるようにする
 */
export function commitVectorChange(
  layerId: string,
  before: VectorContent,
  after: VectorContent,
  label: string,
): void {
  applyVectorContent(layerId, after);
  if (before === after) {
    return;
  }
  history.push({
    label,
    // 線のデータは小さいので、絵の大きさでは数えない
    bytes: 0,
    undo: () => applyVectorContent(layerId, before),
    redo: () => applyVectorContent(layerId, after),
  });
}

/** 選択中のレイヤーの上にベクターレイヤーを足して選ぶ */
export function addVectorLayer(content?: VectorContent, name?: string): LayerData {
  const state = usePaintStore.getState();
  const count = state.layers.filter((entry) => entry.kind === 'vector').length;
  const layer = createVectorLayer(name ?? `ベクター ${count + 1}`, state.docWidth, state.docHeight);
  if (content) {
    layer.vector = content;
    renderVectorContent(layer.canvas, content);
  }
  const activeIndex = state.layers.findIndex((entry) => entry.id === state.activeLayerId);
  const index = activeIndex >= 0 ? activeIndex + 1 : state.layers.length;
  state.addLayer(layer, index);
  history.push({
    label: 'ベクターレイヤー追加',
    bytes: layer.canvas.width * layer.canvas.height * 4,
    undo: () => usePaintStore.getState().removeLayer(layer.id),
    redo: () => usePaintStore.getState().addLayer(layer, index),
  });
  return layer;
}

/** 線を捨てて、描いてある絵だけの普通のレイヤーにする */
export function rasterizeVectorLayer(layerId: string): void {
  const layer = usePaintStore.getState().layers.find((entry) => entry.id === layerId);
  if (!layer || !isVectorLayer(layer)) {
    return;
  }
  const before = layer.vector;
  const setVector = (vector: VectorContent | undefined) => {
    usePaintStore.getState().updateLayer(layerId, { kind: vector ? 'vector' : 'layer', vector });
  };
  setVector(undefined);
  history.push({
    label: 'ベクターのラスタライズ',
    bytes: 0,
    undo: () => setVector(before),
    redo: () => setVector(undefined),
  });
}

/** いまのページのベクターレイヤーをすべて 1 枚の SVG にする。無ければ null */
export function buildVectorSvg(): string | null {
  const state = usePaintStore.getState();
  const layers = state.layers.filter((layer) => isVectorLayer(layer) && !layer.excludeFromExport);
  if (layers.length === 0) {
    return null;
  }
  return exportVectorSvg(
    state.docWidth,
    state.docHeight,
    layers.map((layer) => ({ name: layer.name, content: layer.vector! })),
  );
}

/**
 * SVG の線を新しいベクターレイヤーに読み込む。
 * 読める線が 1 本も無ければエラーにする
 */
export function importSvgAsVectorLayer(text: string, name: string): LayerData {
  const content = importVectorSvg(text);
  if (content.strokes.length === 0) {
    throw new Error('読み込める線がありません');
  }
  return addVectorLayer(content, name);
}
