'use client';

import { usePaintStore, findPaperLayerId } from '@/state/store';
import { tip } from '@/components/tipAttrs';
import { history, createStrokeEntry } from '@/history/history';
import { applyAlphaLock } from '@/engine/alphaLock';

export function CommandBar() {
  usePaintStore((state) => state.revision);
  const layers = usePaintStore((state) => state.layers);
  const activeLayerId = usePaintStore((state) => state.activeLayerId);
  const mobileDrawer = usePaintStore((state) => state.mobileDrawer);
  const setMobileDrawer = usePaintStore((state) => state.setMobileDrawer);

  const activeLayer = layers.find((layer) => layer.id === activeLayerId);
  const isPaperActive = activeLayer?.id === findPaperLayerId(layers);

  const clearLayer = () => {
    if (!activeLayer || isPaperActive) {
      return;
    }
    const { docWidth, docHeight } = usePaintStore.getState();
    const ctx = activeLayer.canvas.getContext('2d', { willReadFrequently: true })!;
    const rect = { x: 0, y: 0, width: docWidth, height: docHeight };
    const before = ctx.getImageData(0, 0, docWidth, docHeight);
    ctx.clearRect(0, 0, docWidth, docHeight);
    const cleared = ctx.getImageData(0, 0, docWidth, docHeight);
    // 不透明度ロック中は透明にできないので、消去しても何も起きない
    const after = applyAlphaLock(activeLayer.alphaLock, ctx, rect, before, cleared);
    history.push(
      createStrokeEntry('レイヤークリア', activeLayer.canvas, rect, before, after, () =>
        usePaintStore.getState().bumpRevision(),
      ),
    );
    usePaintStore.getState().bumpRevision();
  };

  return (
    <div className="command-bar">
      <button
        disabled={!history.canUndo()}
        {...tip('元に戻す (Ctrl+Z)')}
        onClick={() => history.undo()}
      >
        <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
          <path
            d="M6.5 3.5 3 7 6.5 10.5 M3 7 h6.5 a3.5 3.5 0 0 1 0 7 H8"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      <button
        disabled={!history.canRedo()}
        {...tip('やり直し (Ctrl+Shift+Z)')}
        onClick={() => history.redo()}
      >
        <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
          <path
            d="M9.5 3.5 13 7 9.5 10.5 M13 7 H6.5 a3.5 3.5 0 0 0 0 7 H8"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      <span className="separator" />
      <button
        disabled={!activeLayer || isPaperActive}
        {...tip('レイヤーの内容を全削除')}
        onClick={clearLayer}
      >
        <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
          <g fill="currentColor">
            <rect x="7" y="1" width="2" height="4" rx="1" />
            <rect x="7" y="1" width="2" height="4" rx="1" transform="rotate(45 8 8)" />
            <rect x="7" y="1" width="2" height="4" rx="1" transform="rotate(90 8 8)" />
            <rect x="7" y="1" width="2" height="4" rx="1" transform="rotate(135 8 8)" />
            <rect x="7" y="1" width="2" height="4" rx="1" transform="rotate(180 8 8)" />
            <rect x="7" y="1" width="2" height="4" rx="1" transform="rotate(225 8 8)" />
            <rect x="7" y="1" width="2" height="4" rx="1" transform="rotate(270 8 8)" />
            <rect x="7" y="1" width="2" height="4" rx="1" transform="rotate(315 8 8)" />
          </g>
        </svg>
      </button>
      <span className="mobile-drawer-toggles">
        <button
          className={mobileDrawer === 'left' ? 'active' : ''}
          {...tip('カラー・ツールプロパティ')}
          onClick={() => setMobileDrawer(mobileDrawer === 'left' ? 'none' : 'left')}
        >
          <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
            <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.4" />
            <circle cx="8" cy="8" r="2.4" fill="currentColor" />
          </svg>
        </button>
        <button
          className={mobileDrawer === 'right' ? 'active' : ''}
          {...tip('ブラシ・レイヤー')}
          onClick={() => setMobileDrawer(mobileDrawer === 'right' ? 'none' : 'right')}
        >
          <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
            <rect x="2" y="2.5" width="12" height="3.4" rx="1" fill="currentColor" />
            <rect x="2" y="7" width="12" height="3.4" rx="1" fill="none" stroke="currentColor" strokeWidth="1.2" />
            <rect x="2" y="11.5" width="12" height="2.2" rx="1" fill="currentColor" opacity="0.5" />
          </svg>
        </button>
      </span>
    </div>
  );
}
