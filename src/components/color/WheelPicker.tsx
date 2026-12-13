'use client';

import { useEffect, useRef } from 'react';
import { hsvToRgb } from '@/util/color';
import { usePickerSize } from './usePickerSize';
import type { PickerProps } from './types';

// パネルの幅に合わせて伸び縮みさせる範囲
const WHEEL_MIN_SIZE = 120;
const WHEEL_MAX_SIZE = 260;

// 円のまわりで色あいを、中心からの距離で鮮やかさを選ぶ円盤と、明るさのスライダー
export function WheelPicker({ color, setColor }: PickerProps) {
  const holderRef = useRef<HTMLDivElement>(null);
  const wheelRef = useRef<HTMLCanvasElement>(null);
  const draggingRef = useRef(false);
  const size = usePickerSize(holderRef, { min: WHEEL_MIN_SIZE, max: WHEEL_MAX_SIZE });
  const radius = size / 2;

  useEffect(() => {
    const canvas = wheelRef.current;
    if (!canvas) {
      return;
    }
    const ctx = canvas.getContext('2d')!;
    const image = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = x - radius;
        const dy = y - radius;
        const distance = Math.hypot(dx, dy);
        const index = (y * size + x) * 4;
        if (distance > radius) {
          continue;
        }
        const hue = (((Math.atan2(dy, dx) * 180) / Math.PI) + 360) % 360;
        const saturation = Math.min(1, distance / radius);
        const [r, g, b] = hsvToRgb({ h: hue, s: saturation, v: color.v });
        image.data[index] = r;
        image.data[index + 1] = g;
        image.data[index + 2] = b;
        image.data[index + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
    const markerX = radius + Math.cos((color.h * Math.PI) / 180) * color.s * radius;
    const markerY = radius + Math.sin((color.h * Math.PI) / 180) * color.s * radius;
    ctx.beginPath();
    ctx.arc(markerX, markerY, 5, 0, Math.PI * 2);
    ctx.strokeStyle = color.v > 0.5 ? '#000' : '#fff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }, [color, size, radius]);

  const pickFromEvent = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * size - radius;
    const y = ((event.clientY - rect.top) / rect.height) * size - radius;
    const distance = Math.hypot(x, y);
    const hue = (((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360;
    const saturation = Math.min(1, distance / radius);
    setColor({ h: hue, s: saturation, v: color.v });
  };

  return (
    <>
      {/* 幅を測るための入れ物。canvas 自身の幅を測ると、縮めた結果として
          入れ物も縮む、という繰り返しになってしまう */}
      <div className="color-picker-holder" ref={holderRef}>
        <canvas
          ref={wheelRef}
          className="color-wheel"
          width={size}
          height={size}
          onPointerDown={(event) => {
            draggingRef.current = true;
            event.currentTarget.setPointerCapture(event.pointerId);
            pickFromEvent(event);
          }}
          onPointerMove={(event) => {
            if (draggingRef.current) {
              pickFromEvent(event);
            }
          }}
          onPointerUp={(event) => {
            draggingRef.current = false;
            event.currentTarget.releasePointerCapture(event.pointerId);
          }}
        />
      </div>
      <div className="prop-row" style={{ marginTop: 8 }}>
        <label>明度</label>
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(color.v * 100)}
          onChange={(event) => setColor({ ...color, v: Number(event.target.value) / 100 })}
        />
        <span className="value">{Math.round(color.v * 100)}%</span>
      </div>
    </>
  );
}
