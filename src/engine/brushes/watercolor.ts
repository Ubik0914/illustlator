import { seededRandom } from '@/engine/brush';
import type { BuiltinBrushSpec } from './types';

/**
 * 水彩。輪郭がにじんで広がり、真ん中よりも縁のほうがわずかに濃くなる。
 * 薄く重ねて色を作る道具なので、先端そのものはかなり薄くしておく
 */
function createTip(size = 256): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const random = seededRandom(0x9b05688c);
  const radius = size / 2 - 1;

  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, radius);
  gradient.addColorStop(0, 'rgba(0,0,0,0.5)');
  gradient.addColorStop(0.55, 'rgba(0,0,0,0.55)');
  // 水が乾くときに顔料が縁へ寄る（いわゆるにじみの輪）
  gradient.addColorStop(0.86, 'rgba(0,0,0,0.68)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.translate(size / 2, size / 2);

  // 水の含み方のむら。大きめの染みで作らないと、ブラシサイズへ縮小するときに
  // 平均されて消え、ただの半透明の帯になってしまう
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#000';
  for (let i = 0; i < 10; i++) {
    const angle = random() * Math.PI * 2;
    const distance = radius * random() * 0.75;
    ctx.globalAlpha = 0.12 + random() * 0.28;
    ctx.beginPath();
    ctx.arc(
      Math.cos(angle) * distance,
      Math.sin(angle) * distance,
      radius * (0.18 + random() * 0.3),
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  // 縁を波打たせる。まん丸のままだと絵の具の広がりに見えない
  for (let i = 0; i < 14; i++) {
    const angle = ((i + random() * 0.8) / 14) * Math.PI * 2;
    const distance = radius * (0.95 + random() * 0.2);
    ctx.globalAlpha = 0.5 + random() * 0.5;
    ctx.beginPath();
    ctx.arc(Math.cos(angle) * distance, Math.sin(angle) * distance, radius * (0.12 + random() * 0.16), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  return canvas;
}

export const watercolor: BuiltinBrushSpec = {
  id: 'builtin-watercolor',
  name: '水彩',
  category: 'brush',
  spacingRatio: 0.05,
  // 水彩紙の凹凸に絵の具がたまる。紙の目はキャンバス側に固定されているので、
  // 重ね塗りしても模様がずれず、塗った跡が紙の上に乗って見える
  textured: true,
  // 薄く何度も重ねて色を作る。一度置いただけではほとんど色がつかない
  defaults: { size: 64, opacity: 0.35, pressureSize: true, pressureOpacity: true },
  feel: {
    sizeResponse: { min: 0.7, max: 2.4, curve: 0.8 },
    opacityResponse: { min: 0.25, max: 1, curve: 1 },
    flow: 0.45,
    grainStrength: 0.6,
  },
  createTip,
};
