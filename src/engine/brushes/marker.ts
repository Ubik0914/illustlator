import type { BuiltinBrushSpec } from './types';

function createTip(size = 256): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgba(0,0,0,0.85)';
  const inset = size * 0.08;
  const radius = size * 0.18;
  ctx.beginPath();
  ctx.roundRect(inset, size * 0.25, size - inset * 2, size * 0.5, radius);
  ctx.fill();
  return canvas;
}

export const marker: BuiltinBrushSpec = {
  id: 'builtin-marker',
  name: 'マーカー',
  category: 'pen',
  spacingRatio: 0.01,
  createTip,
};
