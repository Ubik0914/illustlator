import type { BuiltinBrushSpec } from './types';

function createTip(size = 256): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 1, 0, Math.PI * 2);
  ctx.fill();
  return canvas;
}

export const hardRound: BuiltinBrushSpec = {
  id: 'builtin-hard-round',
  name: 'ハード円ブラシ',
  category: 'basic',
  spacingRatio: 0.01,
  createTip,
};
