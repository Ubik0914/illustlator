'use client';

import { useEffect, useRef } from 'react';
import type { PickerProps } from './types';

const SV_WIDTH = 196;
const SV_HEIGHT = 140;

// 四角で鮮やかさと明るさを、横棒で色あいを選ぶ方式（お絵描きソフトでよくある配置）
export function CurrentPicker({ color, setColor }: PickerProps) {
  const svRef = useRef<HTMLCanvasElement>(null);
  const draggingRef = useRef(false);

  useEffect(() => {
    const canvas = svRef.current;
    if (!canvas) {
      return;
    }
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = `hsl(${color.h}, 100%, 50%)`;
    ctx.fillRect(0, 0, SV_WIDTH, SV_HEIGHT);
    const white = ctx.createLinearGradient(0, 0, SV_WIDTH, 0);
    white.addColorStop(0, 'rgba(255,255,255,1)');
    white.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = white;
    ctx.fillRect(0, 0, SV_WIDTH, SV_HEIGHT);
    const black = ctx.createLinearGradient(0, 0, 0, SV_HEIGHT);
    black.addColorStop(0, 'rgba(0,0,0,0)');
    black.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.fillStyle = black;
    ctx.fillRect(0, 0, SV_WIDTH, SV_HEIGHT);
  }, [color]);

  const pickFromEvent = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const s = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const v = Math.min(1, Math.max(0, 1 - (event.clientY - rect.top) / rect.height));
    setColor({ h: color.h, s, v });
  };

  return (
    <>
      <canvas
        ref={svRef}
        className="color-sv"
        width={SV_WIDTH}
        height={SV_HEIGHT}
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
      <input
        type="range"
        className="hue-slider"
        min={0}
        max={359}
        value={Math.round(color.h)}
        onChange={(event) => setColor({ ...color, h: Number(event.target.value) })}
      />
    </>
  );
}
