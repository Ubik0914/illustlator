'use client';

import { useEffect, useRef } from 'react';
import { hsvToRgb } from '@/util/color';
import { signedArea2, svTriangleVertices } from './geometry';
import { usePickerSize } from './usePickerSize';
import type { PickerProps } from './types';

// パネルの幅に合わせて伸び縮みさせる範囲
const CIRCLE_MIN_SIZE = 120;
const CIRCLE_MAX_SIZE = 260;
// 色あいの輪の太さ。大きさに対する割合で決めて、どの幅でも同じ見た目にする
const RING_RATIO = 0.11;
const RING_MIN_THICKNESS = 14;

// 輪で色あいを、内側の三角形で鮮やかさと明るさを選ぶ方式（SAI などのカラーサークル相当）
export function CirclePicker({ color, setColor }: PickerProps) {
  const holderRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragModeRef = useRef<'ring' | 'triangle' | null>(null);
  const size = usePickerSize(holderRef, { min: CIRCLE_MIN_SIZE, max: CIRCLE_MAX_SIZE });
  const radius = size / 2;
  const innerRadius = radius - Math.max(RING_MIN_THICKNESS, Math.round(size * RING_RATIO));
  const triRadius = innerRadius - 4;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const ctx = canvas.getContext('2d')!;
    const image = ctx.createImageData(size, size);
    const [hVert, wVert, kVert] = svTriangleVertices(radius, radius, triRadius, color.h);
    const triArea = signedArea2(hVert, wVert, kVert);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = x + 0.5 - radius;
        const dy = y + 0.5 - radius;
        const distance = Math.hypot(dx, dy);
        const index = (y * size + x) * 4;
        if (distance <= innerRadius) {
          const point = { x: x + 0.5, y: y + 0.5 };
          const wH = signedArea2(point, wVert, kVert) / triArea;
          const wW = signedArea2(hVert, point, kVert) / triArea;
          const wK = signedArea2(hVert, wVert, point) / triArea;
          if (wH >= -0.003 && wW >= -0.003 && wK >= -0.003) {
            const v = wH + wW;
            const s = v > 0 ? wH / v : 0;
            const [r, g, b] = hsvToRgb({
              h: color.h,
              s: Math.min(1, Math.max(0, s)),
              v: Math.min(1, Math.max(0, v)),
            });
            image.data[index] = r;
            image.data[index + 1] = g;
            image.data[index + 2] = b;
            image.data[index + 3] = 255;
          }
        } else if (distance <= radius) {
          const hue = (((Math.atan2(dy, dx) * 180) / Math.PI) + 360) % 360;
          const [r, g, b] = hsvToRgb({ h: hue, s: 1, v: 1 });
          image.data[index] = r;
          image.data[index + 1] = g;
          image.data[index + 2] = b;
          image.data[index + 3] = 255;
        }
      }
    }
    ctx.putImageData(image, 0, 0);

    const hueRad = (color.h * Math.PI) / 180;
    const ringMarkerRadius = (innerRadius + radius) / 2;
    const hx = radius + Math.cos(hueRad) * ringMarkerRadius;
    const hy = radius + Math.sin(hueRad) * ringMarkerRadius;
    ctx.beginPath();
    ctx.arc(hx, hy, 4, 0, Math.PI * 2);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1;
    ctx.stroke();

    const svMarker = {
      x: hVert.x * (color.s * color.v) + wVert.x * (color.v * (1 - color.s)) + kVert.x * (1 - color.v),
      y: hVert.y * (color.s * color.v) + wVert.y * (color.v * (1 - color.s)) + kVert.y * (1 - color.v),
    };
    ctx.beginPath();
    ctx.arc(svMarker.x, svMarker.y, 5, 0, Math.PI * 2);
    ctx.strokeStyle = color.v > 0.5 ? '#000' : '#fff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }, [color, size, radius, innerRadius, triRadius]);

  const pickFromEvent = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * size;
    const y = ((event.clientY - rect.top) / rect.height) * size;

    if (dragModeRef.current === 'ring') {
      const hue = (((Math.atan2(y - radius, x - radius) * 180) / Math.PI) + 360) % 360;
      setColor({ ...color, h: hue });
      return;
    }

    const [hVert, wVert, kVert] = svTriangleVertices(radius, radius, triRadius, color.h);
    const point = { x, y };
    const triArea = signedArea2(hVert, wVert, kVert);
    let wH = Math.max(0, signedArea2(point, wVert, kVert) / triArea);
    let wW = Math.max(0, signedArea2(hVert, point, kVert) / triArea);
    let wK = Math.max(0, signedArea2(hVert, wVert, point) / triArea);
    const sum = wH + wW + wK || 1;
    wH /= sum;
    wW /= sum;
    wK /= sum;
    const v = wH + wW;
    const s = v > 0 ? wH / v : 0;
    setColor({ h: color.h, s: Math.min(1, Math.max(0, s)), v: Math.min(1, Math.max(0, v)) });
  };

  return (
    // 幅を測るための入れ物。canvas 自身の幅を測ると、canvas を縮めた結果として
    // 入れ物も縮む、という繰り返しになってしまう
    <div className="color-picker-holder" ref={holderRef}>
      <canvas
        ref={canvasRef}
        className="color-circle"
        width={size}
        height={size}
        onPointerDown={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          const x = ((event.clientX - rect.left) / rect.width) * size;
          const y = ((event.clientY - rect.top) / rect.height) * size;
          const distance = Math.hypot(x - radius, y - radius);
          dragModeRef.current = distance > innerRadius ? 'ring' : 'triangle';
          event.currentTarget.setPointerCapture(event.pointerId);
          pickFromEvent(event);
        }}
        onPointerMove={(event) => {
          if (dragModeRef.current) {
            pickFromEvent(event);
          }
        }}
        onPointerUp={(event) => {
          dragModeRef.current = null;
          event.currentTarget.releasePointerCapture(event.pointerId);
        }}
      />
    </div>
  );
}
