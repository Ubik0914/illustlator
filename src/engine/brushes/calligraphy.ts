import type { BuiltinBrushSpec } from './types';

function createTip(size = 256): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.translate(size / 2, size / 2);
  ctx.rotate(-Math.PI / 4);
  ctx.beginPath();
  ctx.ellipse(0, 0, size * 0.46, size * 0.14, 0, 0, Math.PI * 2);
  ctx.fill();
  return canvas;
}

export const calligraphy: BuiltinBrushSpec = {
  id: 'builtin-calligraphy',
  name: 'カリグラフィ',
  category: 'pen',
  spacingRatio: 0.01,
  // 平たい金属の先。太さは押す強さではなく引く向きで決まるので、
  // 筆圧はほとんど効かせない。しなる平筆とはここで分かれる
  feel: { sizeResponse: { min: 0.95, max: 1.25, curve: 1.2 } },
  createTip,
};
