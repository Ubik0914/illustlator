'use client';

import { useRef } from 'react';
import { usePaintStore } from '@/state/store';
import { directionPoint, lineAngleDeg } from '@/engine/rulers';

interface RulerOverlayProps {
  docWidth: number;
  docHeight: number;
  docTransform: string;
  scale: number;
  toDocPoint: (clientX: number, clientY: number) => { x: number; y: number };
}

// 取っ手をつかんで動かす間だけ、どの取っ手かを覚えておく
function useHandleDrag(
  onMove: (index: number, point: { x: number; y: number }) => void,
  props: RulerOverlayProps,
) {
  const dragRef = useRef<{ pointerId: number; index: number } | null>(null);
  return (index: number) => ({
    onPointerDown: (event: React.PointerEvent) => {
      event.stopPropagation();
      dragRef.current = { pointerId: event.pointerId, index };
      (event.target as Element).setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: React.PointerEvent) => {
      if (dragRef.current?.pointerId !== event.pointerId || dragRef.current.index !== index) {
        return;
      }
      onMove(index, props.toDocPoint(event.clientX, event.clientY));
    },
    onPointerUp: (event: React.PointerEvent) => {
      if (dragRef.current?.pointerId === event.pointerId) {
        dragRef.current = null;
      }
    },
  });
}

/** 直線定規・曲線定規の線と、端と曲がり具合の取っ手 */
export function LineRulerOverlay(props: RulerOverlayProps) {
  const lineRuler = usePaintStore((state) => state.lineRuler);
  const handle = useHandleDrag(
    (index, point) => usePaintStore.getState().setLineRulerPoint(index, point),
    props,
  );
  if (!lineRuler || !lineRuler.visible) {
    return null;
  }
  const [p0, p1, p2] = lineRuler.points;
  const radius = 9 / props.scale;
  return (
    <svg
      className="symmetry-preview"
      width={props.docWidth}
      height={props.docHeight}
      style={{ transform: props.docTransform }}
    >
      {lineRuler.kind === 'line' && p0 && p1 && <line x1={p0.x} y1={p0.y} x2={p1.x} y2={p1.y} />}
      {lineRuler.kind === 'curve' && p0 && p1 && p2 && (
        <>
          <path className="ruler-curve" d={`M ${p0.x} ${p0.y} Q ${p1.x} ${p1.y} ${p2.x} ${p2.y}`} />
          <line className="ruler-control-line" x1={p0.x} y1={p0.y} x2={p1.x} y2={p1.y} />
          <line className="ruler-control-line" x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} />
        </>
      )}
      {lineRuler.points.map((point, index) => (
        <circle
          key={index}
          className="symmetry-handle"
          cx={point.x}
          cy={point.y}
          r={lineRuler.kind === 'curve' && index === 1 ? radius * 0.75 : radius}
          {...handle(index)}
        />
      ))}
    </svg>
  );
}

const PARALLEL_LINE_COUNT = 9;

/** 流線定規の向きを示す平行な線と、位置・向きの取っ手 */
export function ParallelGuideOverlay(props: RulerOverlayProps) {
  const guide = usePaintStore((state) => state.parallelGuide);
  const handle = useHandleDrag((index, point) => {
    const store = usePaintStore.getState();
    const current = store.parallelGuide;
    if (!current) {
      return;
    }
    if (index === 0) {
      store.updateParallelGuide({ center: point });
    } else {
      store.updateParallelGuide({ angle: Math.round(lineAngleDeg(current.center, point)) });
    }
  }, props);
  if (!guide || !guide.visible) {
    return null;
  }
  const len = Math.max(props.docWidth, props.docHeight) * 1.5;
  const gap = Math.max(props.docWidth, props.docHeight) / (PARALLEL_LINE_COUNT + 1);
  const knob = directionPoint(guide.center, guide.angle, 80 / props.scale);
  return (
    <svg
      className="symmetry-preview"
      width={props.docWidth}
      height={props.docHeight}
      style={{ transform: props.docTransform }}
    >
      {Array.from({ length: PARALLEL_LINE_COUNT }, (_, i) => {
        // 線の向きに直角な向きへ等間隔にずらして並べる
        const offset = (i - (PARALLEL_LINE_COUNT - 1) / 2) * gap;
        const origin = directionPoint(guide.center, guide.angle + 90, offset);
        const a = directionPoint(origin, guide.angle, -len);
        const b = directionPoint(origin, guide.angle, len);
        return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />;
      })}
      <circle
        className="symmetry-handle"
        cx={guide.center.x}
        cy={guide.center.y}
        r={9 / props.scale}
        {...handle(0)}
      />
      <circle
        className="symmetry-handle ruler-angle-handle"
        cx={knob.x}
        cy={knob.y}
        r={7 / props.scale}
        {...handle(1)}
      />
    </svg>
  );
}
