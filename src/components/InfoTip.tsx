'use client';

import { useEffect, useRef, useState } from 'react';

interface InfoTipProps {
  children: React.ReactNode;
}

// 見出しの隣に置く「？」の印。クリックすると説明の吹き出しが開いたり閉じたりする
export function InfoTip({ children }: InfoTipProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [open]);

  return (
    <span className="info-tip" ref={rootRef}>
      <button
        type="button"
        className="info-tip-btn"
        aria-label="説明を表示"
        onClick={(event) => {
          event.stopPropagation();
          setOpen((prev) => !prev);
        }}
      >
        ?
      </button>
      {open && (
        <div className="info-tip-popover" onClick={(event) => event.stopPropagation()}>
          {children}
        </div>
      )}
    </span>
  );
}
