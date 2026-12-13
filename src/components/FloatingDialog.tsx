'use client';

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';

interface FloatingDialogProps {
  title: ReactNode;
  /** 見出しを掴んで動かせるので、外側を押しての取り消しは受け付けない。Esc で取り消す */
  onCancel: () => void;
  className?: string;
  children: ReactNode;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * 色調補正やフィルターのように、下の絵を見ながら調整する窓。
 * 背景は暗くせず、見出しを掴んで好きな場所へ動かせる。
 */
export function FloatingDialog({ title, onCancel, className, children }: FloatingDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  // 動かすまでは中央に置いたままにしたいので、掴まれるまで座標は持たない
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const grabRef = useRef<{ dx: number; dy: number } | null>(null);

  useEffect(() => {
    const cancelOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', cancelOnEscape);
    return () => window.removeEventListener('keydown', cancelOnEscape);
  }, [onCancel]);

  // 窓を動かしたあとに画面が狭くなっても、掴む場所が画面外へ出ないように引き戻す
  useEffect(() => {
    const pullBackIntoView = () => {
      const element = dialogRef.current;
      if (!element) {
        return;
      }
      setPosition((current) =>
        current === null
          ? current
          : {
              x: clamp(current.x, 0, Math.max(0, window.innerWidth - element.offsetWidth)),
              y: clamp(current.y, 0, Math.max(0, window.innerHeight - element.offsetHeight)),
            },
      );
    };
    window.addEventListener('resize', pullBackIntoView);
    return () => window.removeEventListener('resize', pullBackIntoView);
  }, []);

  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const element = dialogRef.current;
    if (!element || (event.pointerType === 'mouse' && event.button !== 0)) {
      return;
    }
    const rect = element.getBoundingClientRect();
    grabRef.current = { dx: event.clientX - rect.left, dy: event.clientY - rect.top };
    // 中央寄せから座標指定へ移る瞬間に飛ばないよう、今いる場所をそのまま座標にする
    setPosition({ x: rect.left, y: rect.top });
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  };

  const moveDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const grab = grabRef.current;
    const element = dialogRef.current;
    if (!grab || !element) {
      return;
    }
    setPosition({
      x: clamp(event.clientX - grab.dx, 0, Math.max(0, window.innerWidth - element.offsetWidth)),
      y: clamp(event.clientY - grab.dy, 0, Math.max(0, window.innerHeight - element.offsetHeight)),
    });
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    grabRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  return (
    <div className="floating-overlay">
      <div
        ref={dialogRef}
        className={`modal floating-dialog${className ? ` ${className}` : ''}`}
        style={position ? { position: 'absolute', left: position.x, top: position.y } : undefined}
      >
        <h2
          className="dialog-title-row dialog-drag-handle"
          onPointerDown={startDrag}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          {title}
        </h2>
        <div className="floating-body">{children}</div>
      </div>
    </div>
  );
}
