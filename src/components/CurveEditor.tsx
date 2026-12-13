'use client';

import { useRef } from 'react';
import { buildCurveLut, type CurvePoint } from '@/engine/adjust';

const CURVE_EDITOR_SIZE = 220;

export function CurveEditor({
  points,
  onChange,
}: {
  points: CurvePoint[];
  onChange: (points: CurvePoint[]) => void;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const dragIndexRef = useRef<number | null>(null);

  const toDocPoint = (clientX: number, clientY: number): CurvePoint => {
    const rect = svgRef.current!.getBoundingClientRect();
    const x = Math.min(255, Math.max(0, ((clientX - rect.left) / rect.width) * 255));
    const y = Math.min(255, Math.max(0, 255 - ((clientY - rect.top) / rect.height) * 255));
    return { x, y };
  };

  const findNearestIndex = (point: CurvePoint): number => {
    const hitRadius = (10 / CURVE_EDITOR_SIZE) * 255;
    let nearest = -1;
    let nearestDist = Infinity;
    points.forEach((entry, index) => {
      const dist = Math.hypot(entry.x - point.x, entry.y - point.y);
      if (dist < hitRadius && dist < nearestDist) {
        nearestDist = dist;
        nearest = index;
      }
    });
    return nearest;
  };

  const lut = buildCurveLut(points);
  const pathD = Array.from({ length: 256 }, (_, x) => `${x === 0 ? 'M' : 'L'} ${x} ${255 - lut[x]}`).join(
    ' ',
  );

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 255 255"
      width={CURVE_EDITOR_SIZE}
      height={CURVE_EDITOR_SIZE}
      style={{
        background: 'var(--bg-input)',
        border: '1px solid var(--border-light)',
        borderRadius: 4,
        touchAction: 'none',
        cursor: 'crosshair',
        marginBottom: 10,
        display: 'block',
      }}
      onPointerDown={(event) => {
        const point = toDocPoint(event.clientX, event.clientY);
        const nearest = findNearestIndex(point);
        if (nearest >= 0) {
          dragIndexRef.current = nearest;
        } else {
          const nextPoints = [...points, point].sort((a, b) => a.x - b.x);
          dragIndexRef.current = nextPoints.indexOf(point);
          onChange(nextPoints);
        }
        (event.target as Element).setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const index = dragIndexRef.current;
        if (index === null) {
          return;
        }
        const point = toDocPoint(event.clientX, event.clientY);
        const isEndpoint = index === 0 || index === points.length - 1;
        const minX = index === 0 ? 0 : (points[index - 1]?.x ?? 0) + 1;
        const maxX = index === points.length - 1 ? 255 : (points[index + 1]?.x ?? 255) - 1;
        const nextPoints = [...points];
        nextPoints[index] = {
          x: isEndpoint ? points[index].x : Math.min(maxX, Math.max(minX, point.x)),
          y: point.y,
        };
        onChange(nextPoints);
      }}
      onPointerUp={() => {
        dragIndexRef.current = null;
      }}
      onDoubleClick={(event) => {
        const point = toDocPoint(event.clientX, event.clientY);
        const index = findNearestIndex(point);
        if (index > 0 && index < points.length - 1) {
          onChange(points.filter((_, i) => i !== index));
        }
      }}
    >
      <line x1={0} y1={255} x2={255} y2={0} stroke="var(--border-light)" strokeDasharray="4 4" />
      {[64, 128, 192].map((v) => (
        <g key={v}>
          <line x1={v} y1={0} x2={v} y2={255} stroke="var(--border)" />
          <line x1={0} y1={255 - v} x2={255} y2={255 - v} stroke="var(--border)" />
        </g>
      ))}
      <path d={pathD} fill="none" stroke="var(--accent)" strokeWidth={2} />
      {points.map((point, index) => (
        <circle
          key={index}
          cx={point.x}
          cy={255 - point.y}
          r={5}
          fill="var(--accent)"
          stroke="#fff"
          strokeWidth={1}
        />
      ))}
    </svg>
  );
}
