import { seededRandom } from '@/engine/brush';
import type { BuiltinBrushSpec } from './types';
import { carveHairGaps } from './tips';

/**
 * 丸筆。筆ペンより毛の隙間をはっきり出して、かすれの残る線にする。
 */
function createTip(size = 256): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const radius = size / 2 - 1;
  const random = seededRandom(0x6c8e9cf5);
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, radius);
  gradient.addColorStop(0, 'rgba(0,0,0,0.92)');
  gradient.addColorStop(0.6, 'rgba(0,0,0,0.8)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.translate(size / 2, size / 2);
  carveHairGaps(ctx, radius, 26, random, 1);
  return canvas;
}

export const roundBristle: BuiltinBrushSpec = {
  id: 'builtin-round-bristle',
  name: '丸筆',
  category: 'brush',
  // 先端どうしが重なりすぎると毛の隙間が埋まるので、広めに置く
  spacingRatio: 0.09,
  // 絵の具を含んだ丸筆。重ねるほど濃くなり、毛先がわずかに揺れる
  defaults: { size: 32, opacity: 0.95, pressureSize: true, pressureOpacity: true },
  feel: {
    sizeResponse: { min: 0.6, max: 2.2, curve: 1.05 },
    opacityResponse: { min: 0.2, max: 1, curve: 1 },
    flow: 0.6,
    scatter: 0.03,
  },
  createTip,
};
