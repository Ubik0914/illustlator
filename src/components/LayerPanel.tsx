'use client';

import { useEffect, useRef, useState } from 'react';
import {
  usePaintStore,
  createLayer,
  createFolder,
  createMaskCanvas,
  createAdjustmentLayer,
  createGlossLayer,
  findPaperLayerId,
  isTextLayer,
  isVectorLayer,
  isSourceLayer,
  type LayerData,
} from '@/state/store';
import {
  AddSourceLayerButton,
  SOURCE_LAYER_ICON,
  SourceLayerEditor,
} from '@/components/SourceLayerControls';
import { LAYER_SOURCE_LABELS } from '@/engine/layerSource';
import { rasterizeSourceLayer } from '@/project/sourceLayerActions';
import { BLEND_MODES, type BlendMode } from '@/engine/blend';
import { compositeLayers } from '@/engine/renderer';
import { history } from '@/history/history';
import { addVectorLayer, rasterizeVectorLayer } from '@/project/vectorActions';
import { SliderRow } from '@/components/SliderRow';
import { CurveEditor } from '@/components/CurveEditor';
import { InfoTip } from '@/components/InfoTip';
import { tip, hint } from '@/components/tipAttrs';
import { DEFAULT_LEVELS_CONFIG, type LevelsConfig, type CurvePoint } from '@/engine/adjust';
import { GLOSS_BLENDS, normalizeGloss, type GlossBlend, type GlossConfig } from '@/engine/gloss';

interface DropTarget {
  id: string;
  above: boolean;
  into: boolean;
}

const FOLDER_ICON = (
  <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
    <path
      d="M2 4.5a1 1 0 0 1 1-1h3.2l1.2 1.4H13a1 1 0 0 1 1 1v6.1a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1Z"
      fill="currentColor"
    />
  </svg>
);

const ADJUSTMENT_ICON = (
  <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
    <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.3" />
    <path d="M8 2 A6 6 0 0 1 8 14 Z" fill="currentColor" />
  </svg>
);

// テキストレイヤーの目印。文字を持ったままのレイヤーだと一目で分かるようにする
const TEXT_ICON = (
  <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
    <path d="M3 3.5h10M8 3.5v9M6 12.5h4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" fill="none" />
  </svg>
);

// ベクターレイヤーの目印。線を制御点のまま持っていると一目で分かるようにする
const VECTOR_ICON = (
  <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
    <path d="M2.5 12.5 C5 4 11 12 13.5 3.5" stroke="currentColor" strokeWidth="1.3" fill="none" />
    <rect x="1.5" y="11.5" width="2.5" height="2.5" fill="currentColor" />
    <rect x="12.5" y="2.5" width="2.5" height="2.5" fill="currentColor" />
  </svg>
);

const MERGE_ICON = (
  <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
    <rect x="2.5" y="2.5" width="11" height="4.5" rx="1" fill="none" stroke="currentColor" strokeWidth="1.2" />
    <rect x="2.5" y="9" width="11" height="4.5" rx="1" fill="none" stroke="currentColor" strokeWidth="1.2" />
    <path
      d="M8 6 V10.5 M5.8 8.3 8 10.5 10.2 8.3"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const DELETE_ICON = (
  <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
    <path
      d="M2.5 4h11M6.5 4V2.5h3V4M4 4l.8 9.5h6.4L12 4M6.5 6.5v4.5M9.5 6.5v4.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
    />
  </svg>
);

function chevronIcon(expanded: boolean) {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
      <path
        d={expanded ? 'M4 6 8 10 12 6' : 'M6 4 10 8 6 12'}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// レイヤーを画面に並ぶ順（上から下）に並べ替えて ID の一覧を返す。
// フォルダーの中身は、折りたたまれていても常に含める。
// ドラッグして並べ替えたとき、移動先が何番目かを求めるためだけに使う
function buildDisplayIds(layers: LayerData[]): string[] {
  const ids: string[] = [];
  for (const layer of [...layers].reverse()) {
    if (layer.parentId) {
      continue;
    }
    ids.push(layer.id);
    if (layer.kind === 'folder') {
      const children = layers.filter((entry) => entry.parentId === layer.id);
      for (const child of [...children].reverse()) {
        ids.push(child.id);
      }
    }
  }
  return ids;
}

const DELETE_ANIM_MS = 280;

export function LayerPanel() {
  const [dragId, setDragId] = useState<string | null>(null);
  // 持ち上げたレイヤーが「＋」の上にあるか。ここで離すと複製する
  const [overDuplicate, setOverDuplicate] = useState(false);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [openFolderId, setOpenFolderId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; layer: LayerData } | null>(
    null,
  );
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const layers = usePaintStore((state) => state.layers);
  const activeLayerId = usePaintStore((state) => state.activeLayerId);
  const editingMaskId = usePaintStore((state) => state.editingMaskId);
  const referenceLayerId = usePaintStore((state) => state.referenceLayerId);
  const docWidth = usePaintStore((state) => state.docWidth);
  const docHeight = usePaintStore((state) => state.docHeight);
  const store = usePaintStore.getState();

  useEffect(() => {
    if (!contextMenu) {
      return;
    }
    const closeOnOutsidePress = (event: PointerEvent) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(event.target as Node)) {
        setContextMenu(null);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setContextMenu(null);
      }
    };
    const closeOnScroll = () => setContextMenu(null);
    document.addEventListener('pointerdown', closeOnOutsidePress);
    document.addEventListener('keydown', closeOnEscape);
    document.addEventListener('scroll', closeOnScroll, true);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePress);
      document.removeEventListener('keydown', closeOnEscape);
      document.removeEventListener('scroll', closeOnScroll, true);
    };
  }, [contextMenu]);

  const activeLayer = layers.find((layer) => layer.id === activeLayerId);
  const activeIndex = layers.findIndex((layer) => layer.id === activeLayerId);
  const paperId = findPaperLayerId(layers);
  const minIndex = paperId ? 1 : 0;

  const siblingsOf = (layer: LayerData): LayerData[] =>
    layers.filter(
      (entry) => (entry.parentId ?? null) === (layer.parentId ?? null) && entry.id !== paperId,
    );

  const addLayer = () => {
    const layer = createLayer(`レイヤー ${layers.length}`, docWidth, docHeight);
    if (activeLayer?.parentId) {
      layer.parentId = activeLayer.parentId;
    }
    const index = activeIndex >= 0 ? activeIndex + 1 : layers.length;
    usePaintStore.getState().addLayer(layer, index);
    pushLayerEntry('レイヤー追加', layer, index, 'add');
  };

  const addFolder = () => {
    const previousActiveId = activeLayerId;
    const folderCount = layers.filter((entry) => entry.kind === 'folder').length;
    const folder = createFolder(`フォルダー ${folderCount + 1}`);
    const index = activeIndex >= 0 ? activeIndex + 1 : layers.length;
    usePaintStore.getState().addLayer(folder, index);
    // フォルダーには描けないので、作る前に選んでいたレイヤーへ選択を戻す
    if (previousActiveId) {
      usePaintStore.getState().setActiveLayer(previousActiveId);
    }
    pushLayerEntry('フォルダー追加', folder, index, 'add');
  };

  // 光沢レイヤーは光らせたいところを塗って使うので、作ったらそのまま選んでおく
  const addGlossLayer = () => {
    const { docWidth, docHeight } = usePaintStore.getState();
    const count = layers.filter((entry) => entry.kind === 'gloss').length;
    const layer = createGlossLayer(`光沢 ${count + 1}`, docWidth, docHeight);
    const index = activeIndex >= 0 ? activeIndex + 1 : layers.length;
    usePaintStore.getState().addLayer(layer, index);
    pushLayerEntry('光沢レイヤー追加', layer, index, 'add');
  };

  const addAdjustmentLayer = (adjustmentType: 'levels' | 'curve') => {
    const previousActiveId = activeLayerId;
    const label = adjustmentType === 'levels' ? 'レベル補正' : 'トーンカーブ';
    const count = layers.filter((entry) => entry.adjustmentType === adjustmentType).length;
    const layer = createAdjustmentLayer(`${label} ${count + 1}`, adjustmentType);
    const index = activeIndex >= 0 ? activeIndex + 1 : layers.length;
    usePaintStore.getState().addLayer(layer, index);
    // 補正レイヤーには描けないので、作る前に選んでいたレイヤーへ選択を戻す
    if (previousActiveId) {
      usePaintStore.getState().setActiveLayer(previousActiveId);
    }
    pushLayerEntry(`${label}レイヤー追加`, layer, index, 'add');
  };

  const deleteLayerData = (target: LayerData, index: number) => {
    if (target.kind === 'folder') {
      // フォルダーを消すときは中身まで消さず、一段上へ移す
      for (const child of layers.filter((entry) => entry.parentId === target.id)) {
        usePaintStore.getState().updateLayer(child.id, { parentId: null });
      }
    }
    if (usePaintStore.getState().editingMaskId === target.id) {
      usePaintStore.getState().setEditingMaskId(null);
    }
    usePaintStore.getState().removeLayer(target.id);
    pushLayerEntry('レイヤー削除', target, index, 'remove');
  };

  // 消えていく動きを見せてから、実際にレイヤーを取り除く。
  // その間は開いている詳細表示を閉じておく。こうしないと、削除後に選択が移った
  // 別のレイヤーの詳細が、勝手に開いたままの状態になってしまう
  const requestDelete = (target: LayerData, index: number) => {
    if (deletingId) {
      return;
    }
    setDeletingId(target.id);
    if (target.kind === 'folder') {
      setOpenFolderId((current) => (current === target.id ? null : current));
    } else {
      setDetailOpen(false);
    }
    window.setTimeout(() => {
      deleteLayerData(target, index);
      setDeletingId(null);
    }, DELETE_ANIM_MS);
  };

  const deleteFolder = (folder: LayerData) => {
    if (layers.length <= 1) {
      return;
    }
    const index = layers.findIndex((entry) => entry.id === folder.id);
    requestDelete(folder, index);
  };

  // 文字を捨てて、ただの絵のレイヤーにする。
  // 絵そのものは既に描かれているので、持っている文字を外すだけでよい
  const rasterizeText = (layer: LayerData) => {
    if (!isTextLayer(layer)) {
      return;
    }
    const before = layer.text;
    const setText = (text: typeof before) => {
      usePaintStore
        .getState()
        .updateLayer(layer.id, { kind: text ? 'text' : 'layer', text });
    };
    setText(undefined);
    history.push({
      label: 'テキストのラスタライズ',
      bytes: 0,
      undo: () => setText(before),
      redo: () => setText(undefined),
    });
  };

  const canMergeDown = (layer: LayerData): boolean => {
    if (layer.kind !== 'layer') {
      return false;
    }
    const siblings = siblingsOf(layer);
    const pos = siblings.findIndex((entry) => entry.id === layer.id);
    // 下が元の画像から描き直すレイヤーだと、結合した絵が描き直しで消えてしまう
    return pos > 0 && siblings[pos - 1].kind === 'layer' && !isSourceLayer(siblings[pos - 1]);
  };

  // 上のレイヤー（結合されて消える方）の不透明度・合成モード・マスクなどは、
  // 見た目どおりの絵として下のレイヤーに描き込む。
  // 一方、下のレイヤー自身の不透明度・マスクなどは描き込まずに残す。
  // 結合後もそれらを普通のレイヤーとして調整し続けられるようにするため
  const mergeDown = (layer: LayerData) => {
    if (!canMergeDown(layer)) {
      return;
    }
    const siblings = siblingsOf(layer);
    const pos = siblings.findIndex((entry) => entry.id === layer.id);
    const below = siblings[pos - 1];
    const belowFlat: LayerData = { ...below, opacity: 1, mask: null, maskEnabled: true, layerColor: null };

    const belowCtx = below.canvas.getContext('2d')!;
    const before = belowCtx.getImageData(0, 0, below.canvas.width, below.canvas.height);

    const scratch = document.createElement('canvas');
    scratch.width = docWidth;
    scratch.height = docHeight;
    compositeLayers(scratch.getContext('2d')!, [belowFlat, layer], docWidth, docHeight);
    const after = scratch.getContext('2d')!.getImageData(0, 0, docWidth, docHeight);

    const layerIndex = layers.findIndex((entry) => entry.id === layer.id);

    const apply = () => {
      below.canvas.getContext('2d')!.putImageData(after, 0, 0);
      const s = usePaintStore.getState();
      s.removeLayer(layer.id);
      s.setActiveLayer(below.id);
    };
    const revert = () => {
      below.canvas.getContext('2d')!.putImageData(before, 0, 0);
      const s = usePaintStore.getState();
      s.addLayer(layer, layerIndex);
      s.setActiveLayer(below.id);
    };

    setDetailOpen(false);
    apply();
    history.push({
      label: 'レイヤーを結合',
      bytes: before.data.byteLength + after.data.byteLength,
      undo: revert,
      redo: apply,
    });
  };

  // フォルダーの複製は中身も全部コピーする必要があって複雑なので対応しない。
  // 複製できるのは普通のレイヤーと補正レイヤーだけ（右クリックメニューにも出さない）
  const duplicateLayer = (layer: LayerData) => {
    const previousActiveId = activeLayerId;
    const canvas = document.createElement('canvas');
    canvas.width = layer.canvas.width;
    canvas.height = layer.canvas.height;
    canvas.getContext('2d')!.drawImage(layer.canvas, 0, 0);
    let mask: HTMLCanvasElement | null = null;
    if (layer.mask) {
      mask = document.createElement('canvas');
      mask.width = layer.mask.width;
      mask.height = layer.mask.height;
      mask.getContext('2d')!.drawImage(layer.mask, 0, 0);
    }
    const copy: LayerData = { ...layer, id: crypto.randomUUID(), name: `${layer.name} コピー`, canvas, mask };
    const index = layers.findIndex((entry) => entry.id === layer.id);
    usePaintStore.getState().addLayer(copy, index + 1);
    if (copy.kind === 'adjustment' && previousActiveId) {
      // 補正レイヤーは描画対象にならないため、複製前のアクティブレイヤーへ戻す
      usePaintStore.getState().setActiveLayer(previousActiveId);
    }
    pushLayerEntry('レイヤーを複製', copy, index + 1, 'add');
  };

  // 持ち上げているもののうち、複製できるもの（フォルダーは複製に対応していない）
  const duplicable = layers.find((entry) => entry.id === dragId && entry.kind !== 'folder');

  const addMask = (layer: LayerData) => {
    const mask = createMaskCanvas(docWidth, docHeight);
    usePaintStore.getState().updateLayer(layer.id, { mask, maskEnabled: true });
    usePaintStore.getState().setEditingMaskId(layer.id);
  };

  const toggleMaskEdit = (layer: LayerData) => {
    const current = usePaintStore.getState().editingMaskId;
    usePaintStore.getState().setEditingMaskId(current === layer.id ? null : layer.id);
  };

  const toggleReferenceLayer = (layer: LayerData) => {
    const current = usePaintStore.getState().referenceLayerId;
    usePaintStore.getState().setReferenceLayerId(current === layer.id ? null : layer.id);
  };

  const toggleMaskEnabled = (layer: LayerData) => {
    usePaintStore.getState().updateLayer(layer.id, { maskEnabled: !(layer.maskEnabled ?? true) });
  };

  const DEFAULT_LAYER_COLOR = '#3d7fff';

  const toggleLayerColor = (layer: LayerData) => {
    usePaintStore
      .getState()
      .updateLayer(layer.id, { layerColor: layer.layerColor ? null : DEFAULT_LAYER_COLOR });
  };

  const discardMask = (layer: LayerData) => {
    if (usePaintStore.getState().editingMaskId === layer.id) {
      usePaintStore.getState().setEditingMaskId(null);
    }
    usePaintStore.getState().updateLayer(layer.id, { mask: null, maskEnabled: true });
  };

  const applyMask = (layer: LayerData) => {
    if (!layer.mask) {
      return;
    }
    if (usePaintStore.getState().editingMaskId === layer.id) {
      usePaintStore.getState().setEditingMaskId(null);
    }
    const ctx = layer.canvas.getContext('2d')!;
    const before = ctx.getImageData(0, 0, layer.canvas.width, layer.canvas.height);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(layer.mask, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    const after = ctx.getImageData(0, 0, layer.canvas.width, layer.canvas.height);
    history.push({
      label: 'マスクを適用',
      bytes: before.data.byteLength + after.data.byteLength,
      undo: () => {
        layer.canvas.getContext('2d')!.putImageData(before, 0, 0);
        usePaintStore.getState().updateLayer(layer.id, { mask: layer.mask, maskEnabled: true });
      },
      redo: () => {
        layer.canvas.getContext('2d')!.putImageData(after, 0, 0);
        usePaintStore.getState().updateLayer(layer.id, { mask: null, maskEnabled: true });
      },
    });
    usePaintStore.getState().updateLayer(layer.id, { mask: null, maskEnabled: true });
  };

  const move = (direction: 1 | -1) => {
    if (!activeLayer || activeLayer.id === paperId) {
      return;
    }
    const siblings = siblingsOf(activeLayer);
    const pos = siblings.findIndex((entry) => entry.id === activeLayer.id);
    const targetPos = pos + direction;
    if (pos < 0 || targetPos < 0 || targetPos >= siblings.length) {
      return;
    }
    const target = siblings[targetPos];
    const fromIndex = layers.findIndex((entry) => entry.id === activeLayer.id);
    const toIndex = layers.findIndex((entry) => entry.id === target.id);
    const movedId = activeLayer.id;
    usePaintStore.getState().reorderLayer(movedId, toIndex);
    history.push({
      label: 'レイヤー移動',
      bytes: 0,
      undo: () => usePaintStore.getState().reorderLayer(movedId, fromIndex),
      redo: () => usePaintStore.getState().reorderLayer(movedId, toIndex),
    });
  };

  const canMove = (direction: 1 | -1): boolean => {
    if (!activeLayer || activeLayer.id === paperId) {
      return false;
    }
    const siblings = siblingsOf(activeLayer);
    const pos = siblings.findIndex((entry) => entry.id === activeLayer.id);
    const targetPos = pos + direction;
    return pos >= 0 && targetPos >= 0 && targetPos < siblings.length;
  };

  const dropOnLayer = (target: LayerData) => {
    if (!dragId || !dropTarget || dragId === target.id || dragId === paperId) {
      return;
    }
    const state = usePaintStore.getState();
    const dragged = state.layers.find((entry) => entry.id === dragId);
    if (!dragged) {
      return;
    }
    const into = dropTarget.into;
    if (dragged.kind === 'folder' && (into || target.parentId)) {
      // フォルダーの入れ子は 1 段までなので、フォルダーの中にフォルダーは入れられない
      setDragId(null);
      setDropTarget(null);
      return;
    }
    const newParentId: string | null = into ? target.id : (target.parentId ?? null);
    const displayIds = buildDisplayIds(state.layers);
    const draggedDisplayIndex = displayIds.indexOf(dragId);
    const targetDisplayIndex = displayIds.indexOf(target.id);
    if (draggedDisplayIndex < 0 || targetDisplayIndex < 0) {
      return;
    }
    let insertDisplayIndex =
      dropTarget.above && !into ? targetDisplayIndex : targetDisplayIndex + 1;
    if (draggedDisplayIndex < insertDisplayIndex) {
      insertDisplayIndex -= 1;
    }
    const toIndex = Math.max(minIndex, state.layers.length - 1 - insertDisplayIndex);
    const fromIndex = state.layers.findIndex((entry) => entry.id === dragId);
    const prevParentId = dragged.parentId ?? null;
    const movedId = dragId;
    setDragId(null);
    setDropTarget(null);
    if (toIndex === fromIndex && newParentId === prevParentId) {
      return;
    }
    state.reorderLayer(movedId, toIndex);
    state.updateLayer(movedId, { parentId: newParentId });
    history.push({
      label: 'レイヤー順序変更',
      bytes: 0,
      undo: () => {
        const s = usePaintStore.getState();
        s.reorderLayer(movedId, fromIndex);
        s.updateLayer(movedId, { parentId: prevParentId });
      },
      redo: () => {
        const s = usePaintStore.getState();
        s.reorderLayer(movedId, toIndex);
        s.updateLayer(movedId, { parentId: newParentId });
      },
    });
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>, layer: LayerData) => {
    if (!dragId || dragId === layer.id) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientY - rect.top) / rect.height;
    let above: boolean;
    let into: boolean;
    if (layer.kind === 'folder') {
      above = ratio < 0.25;
      into = ratio >= 0.25 && ratio <= 0.75;
    } else {
      above = ratio < 0.5;
      into = false;
    }
    if (
      dropTarget?.id !== layer.id ||
      dropTarget.above !== above ||
      dropTarget.into !== into
    ) {
      setDropTarget({ id: layer.id, above, into });
    }
  };

  const renderRow = (layer: LayerData, nested: boolean) => {
    const isFolder = layer.kind === 'folder';
    const isAdjustment = layer.kind === 'adjustment';
    const isText = isTextLayer(layer);
    const isVector = isVectorLayer(layer);
    const isBottomOfScope = siblingsOf(layer)[0]?.id === layer.id;

    return (
      <div key={layer.id}>
        <div
          className={`layer-item ${layer.id === activeLayerId ? 'active' : ''} ${
            layer.clipped ? 'clipped' : ''
          } ${layer.id === dragId ? 'dragging' : ''} ${nested ? 'nested' : ''} ${
            isFolder ? 'folder-row' : ''
          } ${layer.id === deletingId ? 'removing' : ''} ${
            dropTarget?.id === layer.id
              ? dropTarget.into
                ? 'drop-into'
                : dropTarget.above
                  ? 'drop-above'
                  : 'drop-below'
              : ''
          }`}
          draggable={layer.id !== paperId && layer.id !== deletingId}
          onClick={() => {
            if (deletingId) {
              return;
            }
            if (isFolder) {
              setOpenFolderId((current) => (current === layer.id ? null : layer.id));
              return;
            }
            if (layer.id === activeLayerId) {
              setDetailOpen((open) => !open);
            } else {
              store.setActiveLayer(layer.id);
              setDetailOpen(true);
              if (usePaintStore.getState().editingMaskId) {
                usePaintStore.getState().setEditingMaskId(null);
              }
            }
          }}
          onContextMenu={(event) => {
            if (layer.id === paperId || layer.id === deletingId) {
              return;
            }
            event.preventDefault();
            event.stopPropagation();
            setContextMenu({ x: event.clientX, y: event.clientY, layer });
          }}
          onDragStart={(event) => {
            if (layer.id === paperId) {
              event.preventDefault();
              return;
            }
            setDragId(layer.id);
            event.dataTransfer.setData('text/plain', layer.id);
            event.dataTransfer.effectAllowed = 'move';
          }}
          onDragOver={(event) => handleDragOver(event, layer)}
          onDrop={(event) => {
            event.preventDefault();
            dropOnLayer(layer);
          }}
          onDragEnd={() => {
            setDragId(null);
            setDropTarget(null);
            setOverDuplicate(false);
          }}
        >
          {nested && <span className="layer-indent" />}
          {isFolder && (
            <button
              className="layer-chevron"
              {...tip(layer.expanded ?? true ? '折りたたむ' : '展開する')}
              onClick={(event) => {
                event.stopPropagation();
                store.updateLayer(layer.id, { expanded: !(layer.expanded ?? true) });
              }}
            >
              {chevronIcon(layer.expanded ?? true)}
            </button>
          )}
          <button
            className={`layer-eye ${layer.visible ? '' : 'hidden-layer'}`}
            {...tip('表示 / 非表示')}
            onClick={(event) => {
              event.stopPropagation();
              store.updateLayer(layer.id, { visible: !layer.visible });
            }}
          >
            {layer.visible ? (
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <path
                  d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.3"
                />
                <circle cx="8" cy="8" r="2" fill="currentColor" />
              </svg>
            ) : (
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <path d="M2 8h12" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
              </svg>
            )}
          </button>
          {isFolder && <span className="layer-folder-icon">{FOLDER_ICON}</span>}
          {isAdjustment && <span className="layer-folder-icon">{ADJUSTMENT_ICON}</span>}
          {isText && (
            <span className="layer-folder-icon" {...hint('テキストレイヤー（文字を直せます）')}>
              {TEXT_ICON}
            </span>
          )}
          {isVector && (
            <span className="layer-folder-icon" {...hint('ベクターレイヤー（線を直せます）')}>
              {VECTOR_ICON}
            </span>
          )}
          {layer.source && (
            <span
              className="layer-folder-icon"
              {...hint(`${LAYER_SOURCE_LABELS[layer.source.type]}レイヤー`)}
            >
              {SOURCE_LAYER_ICON}
            </span>
          )}
          <span className="layer-name" {...hint(layer.name)}>
            {layer.name}
          </span>
          {layer.id !== paperId && (
            <button
              className={`layer-clip ${layer.excludeFromExport ? 'on' : ''}`}
              {...tip(
                layer.excludeFromExport
                  ? '下描き・参照レイヤーを解除（書き出しに含める）'
                  : '下描き・参照レイヤーに設定（書き出しから除外）',
              )}
              onClick={(event) => {
                event.stopPropagation();
                store.updateLayer(layer.id, { excludeFromExport: !layer.excludeFromExport });
              }}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <path
                  d="M3 12.5 6.5 4.5 A1 1 0 0 1 8.3 4.1 L13 11"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path d="M2 14 14 2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
              </svg>
            </button>
          )}
          {layer.id === paperId && (
            <span className="layer-lock" {...hint('用紙は編集できません')}>
              <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                <rect x="3.5" y="7" width="9" height="6" rx="1" fill="currentColor" />
                <path
                  d="M5.5 7 V5 a2.5 2.5 0 0 1 5 0 V7"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                />
              </svg>
            </span>
          )}
          {!isFolder && !isAdjustment && layer.id !== paperId && layer.mask && (
            <button
              className={`layer-clip ${editingMaskId === layer.id ? 'on' : ''} ${
                layer.maskEnabled === false ? 'mask-disabled' : ''
              }`}
              {...tip(
                editingMaskId === layer.id
                  ? 'マスク編集を終了 (Esc)'
                  : 'マスクを編集（ブラシ・消しゴムで描画）',
              )}
              onClick={(event) => {
                event.stopPropagation();
                toggleMaskEdit(layer);
              }}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <rect
                  x="2"
                  y="3"
                  width="12"
                  height="10"
                  rx="1.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.3"
                />
                <circle cx="8" cy="8" r="3" fill="currentColor" />
              </svg>
            </button>
          )}
          {!isFolder && !isAdjustment && layer.id !== paperId && (
            <button
              className={`layer-clip ${referenceLayerId === layer.id ? 'on' : ''}`}
              {...tip(
                referenceLayerId === layer.id
                  ? '線画参照を解除'
                  : '線画参照に設定（塗りつぶし・ブラシを輪郭内に制限）',
              )}
              onClick={(event) => {
                event.stopPropagation();
                toggleReferenceLayer(layer);
              }}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <rect
                  x="2.5"
                  y="2.5"
                  width="11"
                  height="11"
                  rx="1.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.3"
                  strokeDasharray="2.4 1.6"
                />
                <circle cx="8" cy="8" r="1.6" fill="currentColor" />
              </svg>
            </button>
          )}
          {!isFolder && !isAdjustment && layer.id !== paperId && !isBottomOfScope && (
            <button
              className={`layer-clip ${layer.clipped ? 'on' : ''}`}
              {...tip('下のレイヤーでクリッピング')}
              onClick={(event) => {
                event.stopPropagation();
                store.updateLayer(layer.id, { clipped: !layer.clipped });
              }}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <rect x="2.5" y="10" width="11" height="3.5" rx="0.8" fill="currentColor" stroke="none" />
                <path
                  d="M11.5 2.5 V4.5 A2.5 2.5 0 0 1 9 7 H6.8"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
                <path
                  d="M8.6 4.9 6.4 7 8.6 9.1"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          )}
          {!isFolder && !isAdjustment && layer.id !== paperId && (
            <button
              className={`layer-clip ${layer.alphaLock ? 'on' : ''}`}
              {...tip(
                layer.alphaLock
                  ? '不透明度ロックを解除'
                  : '不透明度をロック（描かれている部分だけ塗る）',
              )}
              onClick={(event) => {
                event.stopPropagation();
                store.updateLayer(layer.id, { alphaLock: !layer.alphaLock });
              }}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                {/* 市松模様＝透明部分。その上に鍵を重ねて「透明を固定する」ことを示す */}
                <rect x="2" y="2.5" width="5.5" height="5.5" rx="0.6" fill="currentColor" />
                <rect x="7.5" y="8" width="5.5" height="5.5" rx="0.6" fill="currentColor" />
                <rect
                  x="2"
                  y="2.5"
                  width="11"
                  height="11"
                  rx="1"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.2"
                />
              </svg>
            </button>
          )}
        </div>
        {isFolder && (
          <div className={`layer-detail-wrap ${openFolderId === layer.id ? 'open' : ''}`}>
            <div className="layer-detail">
              <div className="prop-row">
                <label>名前</label>
                <input
                  type="text"
                  className="layer-name-input"
                  value={layer.name}
                  onChange={(event) => store.updateLayer(layer.id, { name: event.target.value })}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.currentTarget.blur();
                    }
                  }}
                />
                <InfoTip>
                  フォルダーの表示・不透明度は中のレイヤーすべてに一括で適用されます。
                </InfoTip>
              </div>
              <SliderRow
                label="不透明度"
                min={0}
                max={100}
                value={Math.round(layer.opacity * 100)}
                unit="%"
                style={{ marginBottom: 0 }}
                onChange={(next) => store.updateLayer(layer.id, { opacity: next / 100 })}
              />
              <button
                className="layer-delete-btn"
                disabled={layers.length <= 1 || !!deletingId}
                {...hint('フォルダーを削除（中身は繰り上げ）')}
                onClick={() => deleteFolder(layer)}
              >
                {DELETE_ICON}
                フォルダーを削除
              </button>
            </div>
          </div>
        )}
        {!isFolder && !isAdjustment && layer.id === activeLayerId && layer.id !== paperId && (
          <div className={`layer-detail-wrap ${detailOpen ? 'open' : ''}`}>
            <div className="layer-detail">
              <div className="prop-row">
                <label>名前</label>
                <input
                  type="text"
                  className="layer-name-input"
                  value={layer.name}
                  onChange={(event) => store.updateLayer(layer.id, { name: event.target.value })}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.currentTarget.blur();
                    }
                  }}
                />
              </div>
              {/* 光沢レイヤーの重ね方は下の「重ね方」で決めるので、ここには出さない */}
              {layer.kind !== 'gloss' && (
                <div className="prop-row">
                  <label>合成</label>
                  <select
                    className="blend-select"
                    value={layer.blendMode ?? 'normal'}
                    onChange={(event) =>
                      store.updateLayer(layer.id, { blendMode: event.target.value as BlendMode })
                    }
                  >
                    {BLEND_MODES.map((entry) => (
                      <option key={entry.mode} value={entry.mode}>
                        {entry.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <SliderRow
                label="不透明度"
                min={0}
                max={100}
                value={Math.round(layer.opacity * 100)}
                unit="%"
                style={{ marginBottom: layer.mask ? 8 : 0 }}
                onChange={(next) => store.updateLayer(layer.id, { opacity: next / 100 })}
              />
              {layer.kind === 'gloss' ? null : layer.mask ? (
                <div className="mask-controls">
                  <label className="prop-check" style={{ marginBottom: 0 }}>
                    <input
                      type="checkbox"
                      checked={layer.maskEnabled ?? true}
                      onChange={() => toggleMaskEnabled(layer)}
                    />
                    マスクを有効化
                  </label>
                  <div className="shape-kind-row" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
                    <button onClick={() => toggleMaskEdit(layer)}>
                      {editingMaskId === layer.id ? '編集終了' : 'マスク編集'}
                    </button>
                    <button onClick={() => applyMask(layer)}>適用</button>
                    <button onClick={() => discardMask(layer)}>破棄</button>
                  </div>
                </div>
              ) : (
                <button style={{ width: '100%' }} onClick={() => addMask(layer)}>
                  マスクを追加
                </button>
              )}
              {/* 光沢は塗った形を照りの色に置き換えるので、レイヤーカラーは効かない */}
              <div
                style={{
                  display: layer.kind === 'gloss' ? 'none' : 'flex',
                  alignItems: 'center',
                  gap: 8,
                  marginTop: 8,
                }}
              >
                <label className="prop-check" style={{ marginBottom: 0 }}>
                  <input
                    type="checkbox"
                    checked={!!layer.layerColor}
                    onChange={() => toggleLayerColor(layer)}
                  />
                  レイヤーカラー
                </label>
                {layer.layerColor && (
                  <input
                    type="color"
                    value={layer.layerColor}
                    onChange={(event) =>
                      store.updateLayer(layer.id, { layerColor: event.target.value })
                    }
                  />
                )}
              </div>
              {layer.kind === 'gloss' && (
                <GlossEditor
                  config={normalizeGloss(layer.glossConfig)}
                  onChange={(config) => store.updateLayer(layer.id, { glossConfig: config })}
                />
              )}
              <SourceLayerEditor layer={layer} />
              <button
                className="layer-merge-btn"
                disabled={!canMergeDown(layer)}
                {...hint('下のレイヤーと結合')}
                onClick={() => mergeDown(layer)}
              >
                {MERGE_ICON}
                下のレイヤーと結合
              </button>
              <button
                className="layer-delete-btn"
                disabled={layers.length <= 1 || !!deletingId}
                {...hint('レイヤーを削除')}
                onClick={() => requestDelete(layer, activeIndex)}
              >
                {DELETE_ICON}
                レイヤーを削除
              </button>
            </div>
          </div>
        )}
        {isAdjustment && layer.id === activeLayerId && (
          <div className={`layer-detail-wrap ${detailOpen ? 'open' : ''}`}>
            <div className="layer-detail">
              <div className="prop-row">
                <label>名前</label>
                <input
                  type="text"
                  className="layer-name-input"
                  value={layer.name}
                  onChange={(event) => store.updateLayer(layer.id, { name: event.target.value })}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.currentTarget.blur();
                    }
                  }}
                />
                <InfoTip>
                  補正レイヤーは、同じ階層内でこのレイヤーより下にあるレイヤーの合成結果にのみ、非破壊で効果を適用します。
                </InfoTip>
              </div>
              <SliderRow
                label="強さ"
                min={0}
                max={100}
                value={Math.round(layer.opacity * 100)}
                unit="%"
                onChange={(next) => store.updateLayer(layer.id, { opacity: next / 100 })}
              />
              {layer.adjustmentType === 'levels' ? (
                <LevelsEditor
                  config={(layer.adjustmentConfig as LevelsConfig) ?? DEFAULT_LEVELS_CONFIG}
                  onChange={(config) => store.updateLayer(layer.id, { adjustmentConfig: config })}
                />
              ) : (
                <CurveEditor
                  points={(layer.adjustmentConfig as CurvePoint[]) ?? []}
                  onChange={(points) => store.updateLayer(layer.id, { adjustmentConfig: points })}
                />
              )}
              <button
                className="layer-delete-btn"
                disabled={layers.length <= 1 || !!deletingId}
                {...hint('補正レイヤーを削除')}
                onClick={() => requestDelete(layer, activeIndex)}
              >
                {DELETE_ICON}
                補正レイヤーを削除
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  const topLevelLayers = [...layers].reverse().filter((layer) => !layer.parentId);

  return (
    <div className="panel layer-panel">
      <div className="panel-actions layer-actions-top">
        <button
          className={`layer-add ${duplicable ? 'drop-ready' : ''} ${overDuplicate ? 'drop-hover' : ''}`}
          onClick={addLayer}
          onDragOver={(event) => {
            if (!duplicable) {
              return;
            }
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
            setOverDuplicate(true);
            setDropTarget(null);
          }}
          onDragLeave={() => setOverDuplicate(false)}
          onDrop={(event) => {
            event.preventDefault();
            setOverDuplicate(false);
            setDragId(null);
            if (duplicable) {
              duplicateLayer(duplicable);
            }
          }}
          {...tip('レイヤーを追加（レイヤーを持ってくると複製）')}
        >
          {overDuplicate ? '複製' : '＋'}
        </button>
        <button onClick={addFolder} {...tip('フォルダーを追加')}>
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
            <path
              d="M2 4.5a1 1 0 0 1 1-1h3.2l1.2 1.4H13a1 1 0 0 1 1 1v6.1a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1Z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.2"
            />
            <path d="M8 6.5v4M6 8.5h4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          </svg>
        </button>
        <button onClick={() => addAdjustmentLayer('levels')} {...tip('レベル補正レイヤーを追加')}>
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
            <path d="M2 13 L8 3 L14 13 Z" fill="none" stroke="currentColor" strokeWidth="1.2" />
            <path d="M5.5 13 V8.5 M8 13 V5.5 M10.5 13 V8.5" stroke="currentColor" strokeWidth="1.2" />
          </svg>
        </button>
        <button onClick={() => addAdjustmentLayer('curve')} {...tip('トーンカーブレイヤーを追加')}>
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
            <rect x="2" y="2" width="12" height="12" rx="1" fill="none" stroke="currentColor" strokeWidth="1.1" />
            <path
              d="M3 13 C6 13 6 3 13 3"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.3"
              strokeLinecap="round"
            />
          </svg>
        </button>
        <button onClick={addGlossLayer} {...tip('光沢レイヤーを追加')}>
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
            <circle cx="8" cy="8" r="5" fill="none" stroke="currentColor" strokeWidth="1.2" />
            <path
              d="M5.6 6.6 C6.4 5.2 7.6 4.7 8.9 4.9"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
            <path d="M13.4 2.6 L14 4 L13.4 5.4 L12.8 4 Z" fill="currentColor" />
          </svg>
        </button>
        <button onClick={() => addVectorLayer()} {...tip('ベクターレイヤーを追加')}>
          {VECTOR_ICON}
        </button>
        <AddSourceLayerButton />
        <button onClick={() => move(1)} disabled={!canMove(1)} {...tip('上へ移動')}>
          ↑
        </button>
        <button onClick={() => move(-1)} disabled={!canMove(-1)} {...tip('下へ移動')}>
          ↓
        </button>
      </div>
      <div className="layer-list">
        {topLevelLayers.map((layer) => (
          <div key={layer.id}>
            {renderRow(layer, false)}
            {layer.kind === 'folder' &&
              (layer.expanded ?? true) &&
              [...layers]
                .reverse()
                .filter((entry) => entry.parentId === layer.id)
                .map((child) => renderRow(child, true))}
          </div>
        ))}
      </div>
      {contextMenu && (
        <div
          ref={contextMenuRef}
          className="context-menu"
          style={{
            left: Math.min(contextMenu.x, window.innerWidth - 190),
            top: Math.min(contextMenu.y, window.innerHeight - 170),
          }}
          onContextMenu={(event) => event.preventDefault()}
        >
          <button
            className="menu-item"
            onClick={() => {
              store.updateLayer(contextMenu.layer.id, { visible: !contextMenu.layer.visible });
              setContextMenu(null);
            }}
          >
            {contextMenu.layer.visible ? '非表示にする' : '表示する'}
          </button>
          {contextMenu.layer.kind !== 'folder' && (
            <button
              className="menu-item"
              onClick={() => {
                duplicateLayer(contextMenu.layer);
                setContextMenu(null);
              }}
            >
              複製
            </button>
          )}
          {contextMenu.layer.kind === 'layer' && (
            <button
              className="menu-item"
              disabled={!canMergeDown(contextMenu.layer)}
              onClick={() => {
                mergeDown(contextMenu.layer);
                setContextMenu(null);
              }}
            >
              下のレイヤーと結合
            </button>
          )}
          {isTextLayer(contextMenu.layer) && (
            <button
              className="menu-item"
              onClick={() => {
                rasterizeText(contextMenu.layer);
                setContextMenu(null);
              }}
            >
              ラスタライズ（文字を絵にする）
            </button>
          )}
          {isVectorLayer(contextMenu.layer) && (
            <button
              className="menu-item"
              onClick={() => {
                rasterizeVectorLayer(contextMenu.layer.id);
                setContextMenu(null);
              }}
            >
              ラスタライズ（線を絵にする）
            </button>
          )}
          {isSourceLayer(contextMenu.layer) && (
            <button
              className="menu-item"
              onClick={() => {
                rasterizeSourceLayer(contextMenu.layer);
                setContextMenu(null);
              }}
            >
              ラスタライズ（絵のレイヤーにする）
            </button>
          )}
          <div className="menu-separator" />
          <button
            className="menu-item danger"
            disabled={layers.length <= 1}
            onClick={() => {
              if (contextMenu.layer.kind === 'folder') {
                deleteFolder(contextMenu.layer);
              } else {
                requestDelete(contextMenu.layer, layers.findIndex((entry) => entry.id === contextMenu.layer.id));
              }
              setContextMenu(null);
            }}
          >
            削除
          </button>
        </div>
      )}
    </div>
  );
}


const GLOSS_BLEND_LABELS: Record<GlossBlend, string> = {
  screen: 'スクリーン',
  lighter: '加算',
  overlay: 'オーバーレイ',
  'soft-light': 'ソフトライト',
};

/**
 * 光沢の光り方を決める。
 *
 * 光の向きは数値より、押した場所がそのまま向きになるほうが分かりやすいので
 * 丸い盤で選ぶ
 */
function GlossEditor({
  config,
  onChange,
}: {
  config: GlossConfig;
  onChange: (config: GlossConfig) => void;
}) {
  const radius = 26;
  const point = {
    x: radius + Math.cos((config.angle * Math.PI) / 180) * (radius - 6),
    y: radius + Math.sin((config.angle * Math.PI) / 180) * (radius - 6),
  };

  const pickAngle = (event: React.MouseEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const dx = event.clientX - box.left - box.width / 2;
    const dy = event.clientY - box.top - box.height / 2;
    onChange({ ...config, angle: Math.round((Math.atan2(dy, dx) * 180) / Math.PI) });
  };

  return (
    <>
      <div className="prop-row">
        <label>照りの色</label>
        <input
          type="color"
          value={config.color}
          onChange={(event) => onChange({ ...config, color: event.target.value })}
        />
        <InfoTip>
          このレイヤーに塗った形が、光の向きへずれ、ぼけて、この色に置き換わって重なります。下に何も描かれていないところには出ません。
        </InfoTip>
      </div>
      <div className="prop-row gloss-angle-row">
        <label>光の向き</label>
        <div
          className="gloss-dial"
          style={{ width: radius * 2, height: radius * 2 }}
          onMouseDown={pickAngle}
          onMouseMove={(event) => {
            if (event.buttons === 1) {
              pickAngle(event);
            }
          }}
          role="slider"
          aria-label="光の向き"
          aria-valuenow={Math.round(config.angle)}
          aria-valuemin={-180}
          aria-valuemax={180}
          tabIndex={0}
          onKeyDown={(event) => {
            const step = event.shiftKey ? 15 : 5;
            if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
              onChange({ ...config, angle: config.angle - step });
            } else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
              onChange({ ...config, angle: config.angle + step });
            }
          }}
        >
          <svg viewBox={`0 0 ${radius * 2} ${radius * 2}`} width={radius * 2} height={radius * 2}>
            <circle cx={radius} cy={radius} r={radius - 1} className="gloss-dial-ring" />
            <line x1={radius} y1={radius} x2={point.x} y2={point.y} className="gloss-dial-ray" />
            <circle cx={point.x} cy={point.y} r="3.5" className="gloss-dial-knob" />
          </svg>
        </div>
        <span className="gloss-angle-value">{Math.round(config.angle)}°</span>
      </div>
      <SliderRow
        label="ずれ"
        min={0}
        max={100}
        value={Math.round(config.distance)}
        unit="px"
        onChange={(next) => onChange({ ...config, distance: next })}
      />
      <SliderRow
        label="ぼかし"
        min={0}
        max={100}
        value={Math.round(config.softness)}
        unit="px"
        onChange={(next) => onChange({ ...config, softness: next })}
      />
      <SliderRow
        label="強さ"
        min={0}
        max={100}
        value={Math.round(config.intensity * 100)}
        unit="%"
        onChange={(next) => onChange({ ...config, intensity: next / 100 })}
      />
      <div className="prop-row">
        <label>重ね方</label>
        <select
          value={config.blend}
          onChange={(event) => onChange({ ...config, blend: event.target.value as GlossBlend })}
        >
          {GLOSS_BLENDS.map((blend) => (
            <option key={blend} value={blend}>
              {GLOSS_BLEND_LABELS[blend]}
            </option>
          ))}
        </select>
      </div>
    </>
  );
}

function LevelsEditor({
  config,
  onChange,
}: {
  config: LevelsConfig;
  onChange: (config: LevelsConfig) => void;
}) {
  return (
    <>
      <SliderRow
        label="入力・黒"
        min={0}
        max={254}
        value={config.inBlack}
        onChange={(next) => onChange({ ...config, inBlack: Math.min(next, config.inWhite - 1) })}
      />
      <SliderRow
        label="入力・白"
        min={1}
        max={255}
        value={config.inWhite}
        onChange={(next) => onChange({ ...config, inWhite: Math.max(next, config.inBlack + 1) })}
      />
      <SliderRow
        label="ガンマ"
        min={10}
        max={300}
        step={1}
        value={Math.round(config.gamma * 100)}
        onChange={(next) => onChange({ ...config, gamma: next / 100 })}
      />
      <SliderRow
        label="出力・黒"
        min={0}
        max={254}
        value={config.outBlack}
        onChange={(next) => onChange({ ...config, outBlack: Math.min(next, config.outWhite - 1) })}
      />
      <SliderRow
        label="出力・白"
        min={1}
        max={255}
        value={config.outWhite}
        onChange={(next) => onChange({ ...config, outWhite: Math.max(next, config.outBlack + 1) })}
      />
    </>
  );
}

function pushLayerEntry(
  label: string,
  layer: LayerData,
  index: number,
  kind: 'add' | 'remove',
): void {
  const apply = () => usePaintStore.getState().addLayer(layer, index);
  const revert = () => usePaintStore.getState().removeLayer(layer.id);
  history.push({
    label,
    bytes: layer.canvas.width * layer.canvas.height * 4,
    undo: kind === 'add' ? revert : apply,
    redo: kind === 'add' ? apply : revert,
  });
}
