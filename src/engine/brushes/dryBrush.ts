import { seededRandom } from '@/engine/brush';
import type { BuiltinBrushSpec } from './types';
import { carveHairGaps } from './tips';

/**
 * かすれ筆（ドライブラシ）。絵の具の少ない筆で擦ったときのように、
 * 毛の隙間が大きく開いて紙の地が残る先端。
 */
function createTip(size = 256): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const radius = size / 2 - 1;
  const random = seededRandom(0xcc9e2d51);
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, radius);
  gradient.addColorStop(0, 'rgba(0,0,0,0.8)');
  gradient.addColorStop(0.75, 'rgba(0,0,0,0.62)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.translate(size / 2, size / 2);
  carveHairGaps(ctx, radius, 34, random, 1);
  return canvas;
}

export const dryBrush: BuiltinBrushSpec = {
  id: 'builtin-dry-brush',
  name: 'かすれ筆',
  category: 'brush',
  // 先端どうしが重なるとかすれが埋まってただの薄い筆になってしまう。
  // 毛の隙間がそのまま紙に残るくらい広く置く
  spacingRatio: 0.12,
  textured: true,
  // 絵の具の少ない筆。毛が紙をかすめるので、乗り方が薄く不揃いになる。
  // 木炭と違って粉ではないため、粒の荒さではなく「かすれ」で分ける
  defaults: { size: 36, opacity: 0.85, pressureSize: true, pressureOpacity: true },
  feel: {
    sizeResponse: { min: 0.85, max: 1.9, curve: 1.35 },
    opacityResponse: { min: 0.12, max: 1, curve: 1.4 },
    flow: 0.75,
    scatter: 0.05,
    grainStrength: 0.55,
  },
  createTip,
};
