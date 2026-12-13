import { seededRandom } from '@/engine/brush';
import type { BuiltinBrushSpec } from './types';
import { carveHairGaps } from './tips';

/**
 * 毛筆・筆ペンの先。丸くまとまった毛の束に、毛先の隙間を入れる。
 */
function createTip(size = 256): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const radius = size / 2 - 1;
  const random = seededRandom(0x27d4eb2f);
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, radius);
  gradient.addColorStop(0, 'rgba(0,0,0,1)');
  gradient.addColorStop(0.7, 'rgba(0,0,0,0.98)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.translate(size / 2, size / 2);
  // 筆ペンは毛先がよく揃っているので、隙間は控えめにする
  carveHairGaps(ctx, radius, 14, random, 0.4);
  return canvas;
}

export const brushPen: BuiltinBrushSpec = {
  id: 'builtin-brush-pen',
  name: '筆ペン',
  category: 'pen',
  spacingRatio: 0.015,
  // 穂先がしなるので、触れた瞬間から太さが大きく変わる。
  // 押し込んで初めて効く G ペンとは、効き始めの早さが逆になる
  defaults: { size: 26, opacity: 1, pressureSize: true, pressureOpacity: false },
  feel: { sizeResponse: { min: 0.3, max: 3.4, curve: 0.65 } },
  createTip,
};
