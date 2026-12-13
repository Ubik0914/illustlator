import { seededRandom } from '@/engine/brush';
import type { BuiltinBrushSpec } from './types';

/**
 * 色鉛筆。芯がやわらかく、紙の目に色を乗せていくので、
 * 鉛筆より薄く、縁のざらつきもゆるやかにする。
 */
function createTip(size = 256): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const random = seededRandom(0x3243f6a8);
  const radius = size / 2 - 1;

  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, radius);
  gradient.addColorStop(0, 'rgba(0,0,0,0.72)');
  gradient.addColorStop(0.7, 'rgba(0,0,0,0.6)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.translate(size / 2, size / 2);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#000';
  for (let i = 0; i < 26; i++) {
    const angle = random() * Math.PI * 2;
    const distance = radius * (0.7 + random() * 0.32);
    ctx.globalAlpha = 0.3 + random() * 0.5;
    ctx.beginPath();
    ctx.arc(Math.cos(angle) * distance, Math.sin(angle) * distance, radius * (0.08 + random() * 0.1), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  return canvas;
}

export const colorPencil: BuiltinBrushSpec = {
  id: 'builtin-color-pencil',
  name: '色鉛筆',
  category: 'pencil',
  spacingRatio: 0.05,
  textured: true,
  rotateJitter: true,
  // やわらかい芯。一度では色が乗りきらず、重ねるほど濃くなる
  defaults: { size: 12, opacity: 0.75, pressureSize: false, pressureOpacity: true },
  feel: {
    opacityResponse: { min: 0.3, max: 1, curve: 1 },
    flow: 0.5,
    grainStrength: 0.85,
  },
  createTip,
};
