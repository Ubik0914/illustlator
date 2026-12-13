'use client';

import { useEffect, useRef, useState } from 'react';
import { TopBar } from '@/components/TopBar';
import { CommandBar } from '@/components/CommandBar';
import { ToolBar } from '@/components/ToolBar';
import { ColorPanel } from '@/components/ColorPanel';
import { HistoryPanel } from '@/components/HistoryPanel';
import { ToolProperty } from '@/components/ToolProperty';
import { BrushPanel } from '@/components/BrushPanel';
import { LayerPanel } from '@/components/LayerPanel';
import { PagePanel } from '@/components/PagePanel';
import { QuickAccessPanel } from '@/components/QuickAccessPanel';
import { loadAutomationState } from '@/automation/init';
import { CanvasView } from '@/components/CanvasView';
import { StatusBar } from '@/components/StatusBar';
import { isTauri } from '@/platform/tauri';
import { checkForUpdate } from '@/platform/update';
import { flushPendingSave, setPendingSave } from '@/project/autosave';
import { HoverTipLayer } from '@/components/HoverTip';
import { hint as hoverHint } from '@/components/tipAttrs';
import { usePaintStore, createLayer, type PageDoc, type PanelId } from '@/state/store';
import { createBuiltinBrushes } from '@/engine/brushes';
import { builtinPlugin } from '@/plugins/builtin';
import { applyTheme } from '@/theme/applyTheme';
import {
  loadProject,
  loadBrushes,
  loadPlugins,
  loadPalette,
  loadColorHistory,
  loadKeymap,
  loadPanelLayout,
  loadSettings,
  loadToolConfig,
  loadToolPresets,
  savePanelLayout,
  saveProject,
  saveToolConfig,
} from '@/storage/persistence';
import { history as undoHistory } from '@/history/history';

const DEFAULT_WIDTH = 1600;
const DEFAULT_HEIGHT = 1200;
const AUTOSAVE_DELAY_MS = 2000;

const PANEL_COMPONENTS: Record<PanelId, () => React.ReactNode> = {
  color: () => <ColorPanel />,
  history: () => <HistoryPanel />,
  toolprop: () => <ToolProperty />,
  brush: () => <BrushPanel />,
  layer: () => <LayerPanel />,
  page: () => <PagePanel />,
  quick: () => <QuickAccessPanel />,
};

const PANEL_NAMES: Record<PanelId, string> = {
  color: 'カラー',
  history: '色履歴',
  toolprop: 'ツールプロパティ',
  brush: 'ブラシ',
  layer: 'レイヤー',
  page: 'ページ',
  quick: 'クイックアクセス',
};

type DropHint = { column: 'left' | 'right'; panelId?: PanelId; before?: boolean } | null;

export default function Page() {
  const initialized = useRef(false);
  const panelLayout = usePaintStore((state) => state.panelLayout);
  const [dragPanel, setDragPanel] = useState<PanelId | null>(null);
  const [dropHint, setDropHint] = useState<DropHint>(null);
  const panelDragRef = useRef<{
    id: PanelId;
    x: number;
    y: number;
    grabX: number;
    grabY: number;
    ghost: HTMLDivElement | null;
  } | null>(null);
  const slotRefs = useRef<Map<PanelId, HTMLDivElement>>(new Map());
  const mobileDrawer = usePaintStore((state) => state.mobileDrawer);
  const uiTheme = usePaintStore((state) => state.settings.uiTheme);

  useEffect(() => {
    applyTheme(uiTheme);
  }, [uiTheme]);

  useEffect(() => {
    if ('serviceWorker' in navigator && !isTauri()) {
      void navigator.serviceWorker.register('/sw.js');
    }
  }, []);

  useEffect(() => {
    if (initialized.current) {
      return;
    }
    initialized.current = true;
    const state = usePaintStore.getState();
    state.setBrushes(createBuiltinBrushes());
    // 同梱ぶんを先に置き、覚えていたものを足す。同じ id は覚えていた方を残す
    state.setPlugins([builtinPlugin()]);
    void loadPlugins().then((saved) => {
      const store = usePaintStore.getState();
      const kept = store.plugins.filter((plugin) => !saved.some((entry) => entry.id === plugin.id));
      store.setPlugins([...kept, ...saved]);
    });
    void loadBrushes().then((imported) => {
      if (imported.length > 0) {
        usePaintStore.getState().addBrushes(imported);
        usePaintStore.getState().setActiveBrush('builtin-hard-round');
      }
    });
    void loadPalette().then((palette) => {
      if (palette.length > 0) {
        usePaintStore.getState().setPalette(palette);
      }
    });
    void loadColorHistory().then((colorHistory) => {
      if (colorHistory.length > 0) {
        usePaintStore.getState().setColorHistory(colorHistory);
      }
    });
    void loadKeymap().then((keymap) => {
      usePaintStore.getState().setKeymap(keymap);
    });
    void loadPanelLayout().then((layout) => {
      usePaintStore.getState().setPanelLayout(layout);
    });
    void loadSettings().then((settings) => {
      usePaintStore.getState().setSettings(settings);
    });
    loadAutomationState();
    void loadToolPresets().then((presets) => {
      if (presets.length > 0) {
        usePaintStore.getState().setToolPresets(presets);
      }
    });
    void loadToolConfig().then((config) => {
      if (!config) {
        return;
      }
      const store = usePaintStore.getState();
      if (config.activeBrushId) {
        store.setActiveBrush(config.activeBrushId);
      }
      if (config.tool) {
        store.setTool(config.tool as Parameters<typeof store.setTool>[0]);
      }
      if (config.shapeKind) {
        store.setShapeKind(config.shapeKind as Parameters<typeof store.setShapeKind>[0]);
      }
      if (config.selectKind) {
        store.setSelectKind(config.selectKind as Parameters<typeof store.setSelectKind>[0]);
      }
      if (config.color) {
        store.setColor(config.color);
      }
      // 太さ・不透明度・筆圧は道具ごとの一覧から戻す。選んだブラシの初期値より保存した値を優先する
      if (config.toolSettings) {
        store.setToolSettings(config.toolSettings);
      }
      store.setSpacingRatio(config.spacingRatio ?? 0.01);
      store.setStabilizerStrength(config.stabilizerStrength ?? 20);
      store.setTaperIn(config.taperIn ?? 0);
      store.setTaperOut(config.taperOut ?? 0);
      store.setFillTolerance(config.fillTolerance ?? 32);
      store.setFillGapClose(config.fillGapClose ?? 0);
    });
    void loadProject()
      .then((restored) => {
        if (restored) {
          usePaintStore
            .getState()
            .setPages(restored.pages, restored.pages[restored.activePageIndex]?.id);
          usePaintStore.getState().setSavedAt(restored.savedAt);
        } else {
          createDefaultDocument();
        }
      })
      .catch(() => {
        createDefaultDocument();
      });
  }, []);

  useEffect(() => {
    // ペン・ツール設定は変更のたびに保存し、次回起動時に復元する
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = usePaintStore.subscribe((state, previous) => {
      const changed =
        state.tool !== previous.tool ||
        state.toolSettings !== previous.toolSettings ||
        state.brushSize !== previous.brushSize ||
        state.brushOpacity !== previous.brushOpacity ||
        state.spacingRatio !== previous.spacingRatio ||
        state.stabilizerStrength !== previous.stabilizerStrength ||
        state.taperIn !== previous.taperIn ||
        state.taperOut !== previous.taperOut ||
        state.fillTolerance !== previous.fillTolerance ||
        state.fillGapClose !== previous.fillGapClose ||
        state.shapeKind !== previous.shapeKind ||
        state.selectKind !== previous.selectKind ||
        state.pressureSize !== previous.pressureSize ||
        state.pressureOpacity !== previous.pressureOpacity ||
        state.color !== previous.color ||
        state.activeBrushId !== previous.activeBrushId;
      if (!changed) {
        return;
      }
      if (timer) {
        clearTimeout(timer);
      }
      timer = setTimeout(() => {
        const current = usePaintStore.getState();
        void saveToolConfig({
          tool: current.tool,
          brushSize: current.brushSize,
          brushOpacity: current.brushOpacity,
          spacingRatio: current.spacingRatio,
          stabilizerStrength: current.stabilizerStrength,
          taperIn: current.taperIn,
          taperOut: current.taperOut,
          fillTolerance: current.fillTolerance,
          fillGapClose: current.fillGapClose,
          shapeKind: current.shapeKind,
          selectKind: current.selectKind,
          pressureSize: current.pressureSize,
          pressureOpacity: current.pressureOpacity,
          color: current.color,
          activeBrushId: current.activeBrushId,
          toolSettings: current.toolSettings,
        });
      }, 600);
    });
    return () => {
      unsubscribe();
      if (timer) {
        clearTimeout(timer);
      }
    };
  }, []);

  useEffect(() => {
    // ブラウザの「戻る」を undo に割り当てる。番兵の履歴を積んでおき、
    // 戻る操作のたびに undo を実行して番兵を積み直す（ページ離脱も防ぐ）
    window.history.pushState({ undoTrap: true }, '');
    const undoOnBack = () => {
      if (undoHistory.undo()) {
        usePaintStore.getState().bumpRevision();
      }
      window.history.pushState({ undoTrap: true }, '');
    };
    window.addEventListener('popstate', undoOnBack);
    return () => window.removeEventListener('popstate', undoOnBack);
  }, []);

  useEffect(() => {
    let lastSavedRevision = usePaintStore.getState().revision;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = usePaintStore.subscribe((state, previous) => {
      if (state.revision === previous.revision || state.revision === lastSavedRevision) {
        return;
      }
      if (timer) {
        clearTimeout(timer);
      }
      const save = async () => {
        const current = usePaintStore.getState();
        lastSavedRevision = current.revision;
        // 見ているページの絵は store の docWidth・layers 側が最新なので、
        // 書き戻したものを保存する
        await saveProject(activePagesSnapshot(), current.activePageId)
          .then((savedAt) => usePaintStore.getState().setSavedAt(savedAt))
          .catch(() => {
            // 保存失敗時は次の変更で再試行する
          });
      };
      setPendingSave(save);
      timer = setTimeout(() => void flushPendingSave(), AUTOSAVE_DELAY_MS);
    });
    return () => {
      unsubscribe();
      if (timer) {
        clearTimeout(timer);
      }
    };
  }, []);

  useEffect(() => {
    if (!isTauri()) {
      return;
    }
    void checkForUpdate(true, usePaintStore.getState().showNotice);
    // 閉じる直前の線が自動保存の待ち時間に消えないようにする
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) =>
        getCurrentWindow().onCloseRequested(async () => {
          // 保存に失敗しても閉じる操作は止めない
          await flushPendingSave().catch((error) => console.error(error));
        }),
      )
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const persistLayout = () => {
    void savePanelLayout(usePaintStore.getState().panelLayout);
  };

  const dropTargetAt = (x: number, y: number): DropHint => {
    const element = document.elementFromPoint(x, y);
    const column = element?.closest<HTMLElement>('[data-column]')?.dataset.column as
      | 'left'
      | 'right'
      | undefined;
    if (!column) {
      return null;
    }
    const slot = element?.closest<HTMLElement>('[data-panel]');
    if (!slot) {
      return { column };
    }
    const rect = slot.getBoundingClientRect();
    return { column, panelId: slot.dataset.panel as PanelId, before: y < rect.top + rect.height / 2 };
  };

  // 運んでいるパネルの見た目を写して、指やカーソルについて来させる
  const createDragGhost = (slot: HTMLElement) => {
    const ghost = slot.cloneNode(true) as HTMLDivElement;
    ghost.removeAttribute('data-panel');
    ghost.className = 'panel-ghost';
    ghost.style.cssText = `width: ${slot.offsetWidth}px`;
    // 写しただけでは canvas の中身が空になるので、描き写す
    const originals = slot.querySelectorAll('canvas');
    ghost.querySelectorAll('canvas').forEach((copy, index) => {
      const original = originals[index];
      if (original.width > 0 && original.height > 0) {
        copy.getContext('2d')?.drawImage(original, 0, 0);
      }
    });
    document.body.appendChild(ghost);
    return ghost;
  };

  const startPanelDrag = (id: PanelId, event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    const slot = slotRefs.current.get(id);
    if (!slot) {
      return;
    }
    const rect = slot.getBoundingClientRect();
    panelDragRef.current = {
      id,
      x: event.clientX,
      y: event.clientY,
      grabX: event.clientX - rect.left,
      grabY: event.clientY - rect.top,
      ghost: null,
    };
  };

  const movePanelDrag = (event: React.PointerEvent<HTMLElement>) => {
    const drag = panelDragRef.current;
    if (!drag) {
      return;
    }
    // 少し動かすまでは、ただ押しただけとして扱う
    if (!drag.ghost) {
      const slot = slotRefs.current.get(drag.id);
      if (!slot || Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) {
        return;
      }
      drag.ghost = createDragGhost(slot);
    }
    drag.ghost.style.transform = `translate(${event.clientX - drag.grabX}px, ${event.clientY - drag.grabY}px)`;
    setDragPanel(drag.id);
    setDropHint(dropTargetAt(event.clientX, event.clientY));
  };

  const cancelPanelDrag = () => {
    panelDragRef.current?.ghost?.remove();
    panelDragRef.current = null;
    setDragPanel(null);
    setDropHint(null);
  };

  const endPanelDrag = (event: React.PointerEvent<HTMLElement>) => {
    const drag = panelDragRef.current;
    const target = drag?.ghost ? dropTargetAt(event.clientX, event.clientY) : null;
    cancelPanelDrag();
    if (!drag || !target || target.panelId === drag.id) {
      return;
    }
    const ids = usePaintStore
      .getState()
      .panelLayout[target.column].filter((id) => id !== drag.id);
    const targetIndex = target.panelId ? ids.indexOf(target.panelId) : ids.length;
    usePaintStore
      .getState()
      .movePanel(drag.id, target.column, target.before === false ? targetIndex + 1 : targetIndex);
    persistLayout();
  };

  const renderColumn = (column: 'left' | 'right', ids: PanelId[]) => {
    const visibleIds = ids.filter((id) => !panelLayout.hidden.includes(id));
    const columnClass = column === 'left' ? 'left-panels' : 'right-panels';
    const dropReady = dragPanel ? 'drop-ready' : '';
    const dropHover = dragPanel && dropHint?.column === column && !dropHint.panelId ? 'drop-hover' : '';
    const drawerOpen = mobileDrawer === column ? 'drawer-open' : '';
    return (
      <div
        className={`${columnClass} ${dropReady} ${dropHover} ${drawerOpen}`}
        data-column={column}
      >
        {visibleIds.map((id, index) => {
          const isLast = index === visibleIds.length - 1;
          const fixedHeight = !isLast ? panelLayout.heights[id] : undefined;
          const grows = isLast || (!fixedHeight && (id === 'brush' || id === 'layer'));
          const hint =
            dropHint?.column === column && dropHint.panelId === id
              ? dropHint.before
                ? 'drop-above'
                : 'drop-below'
              : '';
          return (
            <div key={id} style={{ display: 'contents' }}>
              {index > 0 && (
                <VerticalSplitter
                  onResize={(delta, commit) => {
                    const previousId = visibleIds[index - 1];
                    const element = slotRefs.current.get(previousId);
                    if (!element) {
                      return;
                    }
                    usePaintStore
                      .getState()
                      .setPanelHeight(previousId, element.getBoundingClientRect().height + delta);
                    if (commit) {
                      persistLayout();
                    }
                  }}
                />
              )}
              <div
                ref={(element) => {
                  if (element) {
                    slotRefs.current.set(id, element);
                  } else {
                    slotRefs.current.delete(id);
                  }
                }}
                className={`panel-slot ${grows ? 'grow' : ''} ${dragPanel === id ? 'drag-source' : ''} ${hint}`}
                style={fixedHeight ? { height: fixedHeight, flex: '0 0 auto' } : undefined}
                data-panel={id}
              >
                <div
                  className="panel-header draggable"
                  {...hoverHint(`${PANEL_NAMES[id]}（ドラッグで移動）`)}
                  onPointerDown={(event) => startPanelDrag(id, event)}
                  onPointerMove={movePanelDrag}
                  onPointerUp={endPanelDrag}
                  onPointerCancel={cancelPanelDrag}
                >
                  <span>{PANEL_NAMES[id]}</span>
                  <span className="grip-dots" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                </div>
                {PANEL_COMPONENTS[id]()}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const leftVisible = panelLayout.left.filter((id) => !panelLayout.hidden.includes(id));
  const rightVisible = panelLayout.right.filter((id) => !panelLayout.hidden.includes(id));
  const leftWidth = leftVisible.length > 0 ? panelLayout.leftWidth : dragPanel ? 56 : 0;
  const rightWidth = rightVisible.length > 0 ? panelLayout.rightWidth : dragPanel ? 56 : 0;
  // 道具箱を寄せた端の列（段）だけに、道具箱の太さぶんの幅を取る
  const toolbar = panelLayout.toolbar;
  const toolbarTrack = (dock: string) => `${toolbar.dock === dock ? toolbar.thickness : 0}px`;

  return (
    <div
      className="app"
      style={
        {
          '--left-w': `${leftWidth}px`,
          '--right-w': `${rightWidth}px`,
          '--tools-left-w': toolbarTrack('left'),
          '--tools-right-w': toolbarTrack('right'),
          '--tools-top-h': toolbarTrack('top'),
          '--tools-bottom-h': toolbarTrack('bottom'),
        } as React.CSSProperties
      }
    >
      <TopBar />
      <CommandBar />
      <ToolBar />
      {renderColumn('left', panelLayout.left)}
      <div style={{ gridArea: 'canvas', position: 'relative', minWidth: 0 }}>
        <CanvasView />
        {leftVisible.length > 0 && <ColumnSplitter side="left" />}
        {rightVisible.length > 0 && <ColumnSplitter side="right" />}
      </div>
      {renderColumn('right', panelLayout.right)}
      {mobileDrawer !== 'none' && (
        <div
          className="mobile-drawer-scrim"
          onClick={() => usePaintStore.getState().setMobileDrawer('none')}
        />
      )}
      <StatusBar />
      <HoverTipLayer />
    </div>
  );
}

function VerticalSplitter({
  onResize,
}: {
  onResize: (delta: number, commit: boolean) => void;
}) {
  const stateRef = useRef<{ pointerId: number; lastY: number } | null>(null);

  return (
    <div
      className="v-splitter"
      {...hoverHint('ドラッグで上下の幅を変更')}
      onPointerDown={(event) => {
        stateRef.current = { pointerId: event.pointerId, lastY: event.clientY };
        event.currentTarget.setPointerCapture(event.pointerId);
        event.stopPropagation();
      }}
      onPointerMove={(event) => {
        const state = stateRef.current;
        if (!state || state.pointerId !== event.pointerId) {
          return;
        }
        const delta = event.clientY - state.lastY;
        state.lastY = event.clientY;
        if (delta !== 0) {
          onResize(delta, false);
        }
      }}
      onPointerUp={(event) => {
        if (stateRef.current?.pointerId === event.pointerId) {
          stateRef.current = null;
          event.currentTarget.releasePointerCapture(event.pointerId);
          onResize(0, true);
        }
      }}
    >
      <span className="grip" />
    </div>
  );
}

function ColumnSplitter({ side }: { side: 'left' | 'right' }) {
  const draggingRef = useRef(false);

  return (
    <div
      className={`column-splitter ${side}`}
      {...hoverHint('ドラッグで左右の幅を変更')}
      onPointerDown={(event) => {
        draggingRef.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        event.stopPropagation();
      }}
      onPointerMove={(event) => {
        if (!draggingRef.current) {
          return;
        }
        event.stopPropagation();
        const store = usePaintStore.getState();
        // 道具箱を同じ側に寄せているときは、その幅ぶんを引くと列の幅になる
        const toolbar = store.panelLayout.toolbar;
        const toolbarWidth = toolbar.dock === side ? toolbar.thickness : 0;
        if (side === 'left') {
          store.setPanelWidth('left', event.clientX - toolbarWidth);
        } else {
          store.setPanelWidth('right', window.innerWidth - event.clientX - toolbarWidth);
        }
      }}
      onPointerUp={(event) => {
        draggingRef.current = false;
        event.currentTarget.releasePointerCapture(event.pointerId);
        void savePanelLayout(usePaintStore.getState().panelLayout);
      }}
    />
  );
}

/**
 * いま見ているページの絵を書き戻した、ページ一覧を返す。
 * 保存はこれを通す。忘れると、見ていたページだけ古い絵が保存される
 */
function activePagesSnapshot(): PageDoc[] {
  const state = usePaintStore.getState();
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

function createDefaultDocument(): void {
  const paper = createLayer('用紙', DEFAULT_WIDTH, DEFAULT_HEIGHT, '#ffffff');
  const drawing = createLayer('レイヤー 1', DEFAULT_WIDTH, DEFAULT_HEIGHT);
  usePaintStore.getState().setDocument(DEFAULT_WIDTH, DEFAULT_HEIGHT, [paper, drawing], drawing.id);
}
