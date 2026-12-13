'use client';

import { useRef, useState } from 'react';
import { usePaintStore, type ToolId } from '@/state/store';
import { hint, tip, type TipSide } from '@/components/tipAttrs';
import { savePanelLayout } from '@/storage/persistence';
import {
  clampFloatPosition,
  clampThickness,
  dockFromPoint,
  isHorizontalDock,
  moveToolbarItem,
  toolbarLines,
  type ToolbarDock,
  type ToolbarItemId,
} from '@/state/toolbarLayout';

const BRUSH_ICON = (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M20 4 L9 15 L6.5 18.5 C5.5 20 3.5 20.5 3.5 20.5 C3.5 20.5 4 18.5 5.5 17.5 L9 15" />
    <path d="M15 9 L20 4" />
  </svg>
);

const ERASER_ICON = (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M4 16 L12 8 L19 15 L14 20 L8 20 Z" />
    <path d="M4 20 L20 20" />
  </svg>
);

const TOOLS: Array<{ id: Exclude<ToolId, 'brush' | 'eraser'>; label: string; icon: React.ReactNode }> = [
  {
    id: 'blur',
    label: '色混ぜ',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M12 3 C12 3 6 10 6 14.5 a6 6 0 0 0 12 0 C18 10 12 3 12 3 Z" />
        <path d="M9.5 14.5 a2.5 2.5 0 0 0 2.5 2.5" strokeWidth="1.5" />
      </svg>
    ),
  },
  {
    id: 'clone',
    label: 'コピースタンプ (Alt+クリックでコピー元)',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M9 4 h6 v4 a2 2 0 0 1 -1 1.7 L14 13 H10 L10 9.7 A2 2 0 0 1 9 8 Z" />
        <path d="M5 13 h14 v4 H5 Z" />
        <path d="M6 20 h12" />
      </svg>
    ),
  },
  {
    id: 'liquify',
    label: '液状化',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M3 8 C7 4 10 12 14 8 S20 5 21 7" strokeLinecap="round" />
        <path d="M3 16 C7 12 10 20 14 16 S20 13 21 15" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'select',
    label: '選択 (M)',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="3 2.5">
        <rect x="4" y="4" width="16" height="16" rx="1" />
      </svg>
    ),
  },
  {
    id: 'shape',
    label: '図形 (U)',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="3" y="3" width="11" height="11" rx="1" />
        <circle cx="16" cy="16" r="5" />
      </svg>
    ),
  },
  {
    id: 'gradient',
    label: 'グラデーション',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <defs>
          <linearGradient id="tool-gradient-icon" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="currentColor" stopOpacity="1" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        <rect x="3.5" y="3.5" width="17" height="17" rx="1.5" fill="url(#tool-gradient-icon)" />
      </svg>
    ),
  },
  {
    id: 'text',
    label: 'テキスト',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M5 5h14" strokeLinecap="round" />
        <path d="M12 5v14" strokeLinecap="round" />
        <path d="M9 19h6" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'vector',
    label: '線修正（ベクターレイヤー）',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M4 19 C8 6 16 18 20 5" />
        <rect x="2.5" y="17.5" width="3" height="3" fill="currentColor" stroke="none" />
        <rect x="10.5" y="10.5" width="3" height="3" fill="currentColor" stroke="none" />
        <rect x="18.5" y="3.5" width="3" height="3" fill="currentColor" stroke="none" />
      </svg>
    ),
  },
  {
    id: 'fill',
    label: '塗りつぶし (G)',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M10 3 L18 11 L11 18 a2 2 0 0 1 -2.8 0 L4 13.8 a2 2 0 0 1 0 -2.8 Z" />
        <path d="M4.5 12.5 L15.5 12.5" />
        <path d="M20.5 15.5 c0 1.5 -1 2.8 -1 2.8 s-1 -1.3 -1 -2.8 c0 -1 1 -2.2 1 -2.2 s1 1.2 1 2.2 Z" />
      </svg>
    ),
  },
  {
    id: 'eyedropper',
    label: 'スポイト (I / Alt+クリック)',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M19 5 a2.2 2.2 0 0 0 -3.1 0 L13.5 7.4 L16.6 10.5 L19 8.1 a2.2 2.2 0 0 0 0 -3.1 Z" />
        <path d="M14.5 8.5 L6 17 L5 20 L8 19 L15.5 11.5" />
      </svg>
    ),
  },
  {
    id: 'hand',
    label: '手のひら (Space)',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M7 11 V6 a1.5 1.5 0 0 1 3 0 V10 M10 10 V4.5 a1.5 1.5 0 0 1 3 0 V10 M13 10 V6 a1.5 1.5 0 0 1 3 0 V12 M16 12 l2-2 a1.4 1.4 0 0 1 2 2 l-4 6 a5 5 0 0 1 -4.5 3 H11 a5 5 0 0 1 -4-2 L5 16 a1.6 1.6 0 0 1 2.4-2 L7 11" />
      </svg>
    ),
  },
];

export function toolCursorIcon(tool: ToolId): React.ReactNode {
  if (tool === 'brush') {
    return BRUSH_ICON;
  }
  if (tool === 'eraser') {
    return ERASER_ICON;
  }
  return TOOLS.find((entry) => entry.id === tool)?.icon ?? null;
}

// 上のメニューと下の状態表示を除いた、道具箱を寄せられる範囲
function workArea() {
  const top = document.querySelector('.command-bar')?.getBoundingClientRect().bottom ?? 0;
  const bottom =
    document.querySelector('.status-bar')?.getBoundingClientRect().top ?? window.innerHeight;
  return { left: 0, top, right: window.innerWidth, bottom };
}

// 浮かせた道具箱を窓に収めるとき、少なくとも見えている高さ
const FLOAT_MIN_VISIBLE_PX = 160;

function persistLayout() {
  void savePanelLayout(usePaintStore.getState().panelLayout);
}

type BarDrag = { pointerId: number; startX: number; startY: number; grabX: number; grabY: number };
type ItemDrag = { pointerId: number; item: ToolbarItemId; startX: number; startY: number; moved: boolean };
type DropTarget = { item: ToolbarItemId; before: boolean } | null;

export function ToolBar() {
  const tool = usePaintStore((state) => state.tool);
  const setTool = usePaintStore((state) => state.setTool);
  const layout = usePaintStore((state) => state.panelLayout.toolbar);
  const barRef = useRef<HTMLDivElement>(null);
  const barDragRef = useRef<BarDrag | null>(null);
  const resizeRef = useRef<{ pointerId: number; x: number; y: number; thickness: number } | null>(null);
  const itemDragRef = useRef<ItemDrag | null>(null);
  const suppressClickRef = useRef(false);
  // 道具箱を運んでいる間の位置と、離すと寄る端
  const [barDrag, setBarDrag] = useState<{ x: number; y: number; dock: ToolbarDock } | null>(null);
  const [draggingItem, setDraggingItem] = useState<ToolbarItemId | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget>(null);

  const horizontal = isHorizontalDock(layout.dock);
  const lines = toolbarLines(layout.thickness);
  const tipSide: TipSide = layout.dock === 'left' || layout.dock === 'float' ? 'right' : 'bottom';
  const isPenActive = tool === 'brush' || tool === 'eraser';

  // ---- 道具箱そのものを運ぶ ----
  const startBarDrag = (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || !barRef.current) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    const rect = barRef.current.getBoundingClientRect();
    barDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      grabX: event.clientX - rect.left,
      grabY: event.clientY - rect.top,
    };
  };

  const moveBarDrag = (event: React.PointerEvent<HTMLElement>) => {
    const drag = barDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    if (!barDrag && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 4) {
      return;
    }
    setBarDrag({
      x: event.clientX - drag.grabX,
      y: event.clientY - drag.grabY,
      dock: dockFromPoint(event.clientX, event.clientY, workArea()),
    });
  };

  const endBarDrag = (event: React.PointerEvent<HTMLElement>) => {
    const drag = barDragRef.current;
    barDragRef.current = null;
    if (!drag || drag.pointerId !== event.pointerId || !barDrag) {
      setBarDrag(null);
      return;
    }
    const dock = dockFromPoint(event.clientX, event.clientY, workArea());
    const store = usePaintStore.getState();
    if (dock === 'float') {
      // 浮かせると縦に並ぶ。はみ出すぶんは道具箱の中でスクロールするので、上の方だけ窓に収める
      const position = clampFloatPosition(
        event.clientX - drag.grabX,
        event.clientY - drag.grabY,
        { width: layout.thickness - 8, height: FLOAT_MIN_VISIBLE_PX },
        { width: window.innerWidth, height: window.innerHeight },
      );
      store.setToolbarLayout({ dock, floatX: position.x, floatY: position.y });
    } else {
      store.setToolbarLayout({ dock });
    }
    setBarDrag(null);
    persistLayout();
  };

  const cancelBarDrag = () => {
    barDragRef.current = null;
    setBarDrag(null);
  };

  // ---- 太さを変える ----
  const startResize = (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0) {
      return;
    }
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    resizeRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      thickness: layout.thickness,
    };
  };

  const moveResize = (event: React.PointerEvent<HTMLElement>) => {
    const resize = resizeRef.current;
    if (!resize || resize.pointerId !== event.pointerId) {
      return;
    }
    const dx = event.clientX - resize.x;
    const dy = event.clientY - resize.y;
    // 外側から内側へ引くと太くなる
    const delta =
      layout.dock === 'right' ? -dx : layout.dock === 'top' ? dy : layout.dock === 'bottom' ? -dy : dx;
    const thickness = clampThickness(resize.thickness + delta);
    if (thickness !== layout.thickness) {
      usePaintStore.getState().setToolbarLayout({ thickness });
    }
  };

  const endResize = (event: React.PointerEvent<HTMLElement>) => {
    if (resizeRef.current?.pointerId !== event.pointerId) {
      return;
    }
    resizeRef.current = null;
    persistLayout();
  };

  // ---- ボタンの並べ替え ----
  const dropTargetAt = (x: number, y: number, dragged: ToolbarItemId): DropTarget => {
    const element = document
      .elementFromPoint(x, y)
      ?.closest<HTMLElement>('[data-toolbar-item]');
    const item = element?.dataset.toolbarItem as ToolbarItemId | undefined;
    if (!element || !item || item === dragged) {
      return null;
    }
    const rect = element.getBoundingClientRect();
    // 縦置きは左から右へ詰めてから次の段へ、横置きは上から下へ詰めてから次の列へ並ぶ。
    // 1 列なら並ぶ向きで、複数列なら同じ段（列）の中の向きで前後を決める
    const alongX = horizontal ? lines === 1 : lines > 1;
    const before = alongX ? x < rect.left + rect.width / 2 : y < rect.top + rect.height / 2;
    return { item, before };
  };

  const startItemDrag = (item: ToolbarItemId, event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    itemDragRef.current = {
      pointerId: event.pointerId,
      item,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
    };
  };

  const moveItemDrag = (event: React.PointerEvent<HTMLElement>) => {
    const drag = itemDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    if (!drag.moved) {
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 6) {
        return;
      }
      drag.moved = true;
      setDraggingItem(drag.item);
    }
    setDropTarget(dropTargetAt(event.clientX, event.clientY, drag.item));
  };

  const endItemDrag = (event: React.PointerEvent<HTMLElement>) => {
    const drag = itemDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    itemDragRef.current = null;
    setDraggingItem(null);
    setDropTarget(null);
    if (!drag.moved) {
      return;
    }
    // 運んだあとに続けて起きるクリックで道具が切り替わらないようにする
    suppressClickRef.current = true;
    const target = dropTargetAt(event.clientX, event.clientY, drag.item);
    if (!target) {
      return;
    }
    const rest = layout.order.filter((entry) => entry !== drag.item);
    const index = rest.indexOf(target.item) + (target.before ? 0 : 1);
    usePaintStore.getState().setToolbarLayout({ order: moveToolbarItem(layout.order, drag.item, index) });
    persistLayout();
  };

  const cancelItemDrag = () => {
    itemDragRef.current = null;
    setDraggingItem(null);
    setDropTarget(null);
  };

  const itemHandlers = (item: ToolbarItemId, onSelect: () => void) => ({
    'data-toolbar-item': item,
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => startItemDrag(item, event),
    onPointerMove: moveItemDrag,
    onPointerUp: endItemDrag,
    onPointerCancel: cancelItemDrag,
    onClick: () => {
      if (suppressClickRef.current) {
        suppressClickRef.current = false;
        return;
      }
      onSelect();
    },
  });

  const itemClass = (item: ToolbarItemId, active: boolean) =>
    [
      active ? 'active' : '',
      draggingItem === item ? 'drag-source' : '',
      dropTarget?.item === item ? (dropTarget.before ? 'drop-before' : 'drop-after') : '',
    ]
      .filter(Boolean)
      .join(' ');

  const renderItem = (item: ToolbarItemId) => {
    if (item === 'pen') {
      return (
        <button
          key={item}
          {...tip(
            tool === 'eraser'
              ? '消しゴム ／ タップでブラシに切替 (B)'
              : 'ブラシ ／ タップで消しゴムに切替 (E)',
            tipSide,
          )}
          className={itemClass(item, isPenActive)}
          {...itemHandlers(item, () => setTool(tool === 'brush' ? 'eraser' : 'brush'))}
        >
          {tool === 'eraser' ? ERASER_ICON : BRUSH_ICON}
        </button>
      );
    }
    const entry = TOOLS.find((candidate) => candidate.id === item);
    if (!entry) {
      return null;
    }
    return (
      <button
        key={item}
        {...tip(entry.label, tipSide)}
        className={itemClass(item, tool === entry.id)}
        {...itemHandlers(item, () => setTool(entry.id))}
      >
        {entry.icon}
      </button>
    );
  };

  const floating = layout.dock === 'float' || barDrag !== null;
  const floatTop = barDrag ? barDrag.y : layout.floatY;
  const barStyle: React.CSSProperties = floating
    ? {
        position: 'fixed',
        left: barDrag ? barDrag.x : layout.floatX,
        top: floatTop,
        // 浮かせている間は縦に並べ、太さはそのまま幅にする。窓の下端を越えるぶんはスクロールで見せる
        width: horizontal && barDrag ? undefined : layout.thickness - 8,
        maxHeight: `calc(100dvh - ${Math.max(0, floatTop)}px - 8px)`,
      }
    : {};
  const itemsStyle: React.CSSProperties = horizontal
    ? { gridTemplateRows: `repeat(${lines}, var(--tool-button))` }
    : { gridTemplateColumns: `repeat(${lines}, var(--tool-button))` };

  return (
    <>
      <div
        ref={barRef}
        className={`tool-bar dock-${layout.dock} ${horizontal ? 'horizontal' : 'vertical'} ${
          floating ? 'floating' : ''
        } ${barDrag ? 'moving' : ''}`}
        style={barStyle}
        data-toolbar-dock={layout.dock}
      >
        <div
          className="tool-bar-grip"
          {...hint('道具箱（ドラッグで移動。窓の端に寄せると固定）', tipSide)}
          onPointerDown={startBarDrag}
          onPointerMove={moveBarDrag}
          onPointerUp={endBarDrag}
          onPointerCancel={cancelBarDrag}
        >
          <span className="grip-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        </div>
        <div className="tool-bar-items" style={itemsStyle}>
          {layout.order.map(renderItem)}
        </div>
        <div
          className="tool-bar-resizer"
          {...hint('ドラッグで道具箱の幅を変更', tipSide)}
          onPointerDown={startResize}
          onPointerMove={moveResize}
          onPointerUp={endResize}
          onPointerCancel={endResize}
        />
      </div>
      {barDrag && barDrag.dock !== 'float' && <DockHint dock={barDrag.dock} thickness={layout.thickness} />}
    </>
  );
}

// 離すと道具箱が寄る端を示す枠
function DockHint({ dock, thickness }: { dock: ToolbarDock; thickness: number }) {
  const area = workArea();
  const style: React.CSSProperties =
    dock === 'left'
      ? { left: area.left, top: area.top, width: thickness, height: area.bottom - area.top }
      : dock === 'right'
        ? { left: area.right - thickness, top: area.top, width: thickness, height: area.bottom - area.top }
        : dock === 'top'
          ? { left: area.left, top: area.top, width: area.right - area.left, height: thickness }
          : { left: area.left, top: area.bottom - thickness, width: area.right - area.left, height: thickness };
  return <div className="tool-bar-dock-hint" style={style} />;
}
