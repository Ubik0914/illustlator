import { seededRandom } from '@/engine/brush';
import type { BuiltinBrushSpec } from './types';

/**
 * スプレー（飛沫）。粒をばらまいた先端。
 * 押すたびに向きを変えて使うことで、同じ粒の並びが線に沿って繰り返すのを防ぐ
 */
function createTip(size = 256): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const random = seededRandom(0x452821e6);
  const radius = size / 2 - 1;
  ctx.translate(size / 2, size / 2);
  ctx.fillStyle = '#000';
  for (let i = 0; i < 90; i++) {
    // 中心ほど密に、外へいくほどまばらにする
    const distance = radius * Math.sqrt(random()) * 0.98;
    const angle = random() * Math.PI * 2;
    const drop = radius * (0.02 + random() * random() * 0.11);
    ctx.globalAlpha = 0.35 + random() * 0.6;
    ctx.beginPath();
    ctx.arc(Math.cos(angle) * distance, Math.sin(angle) * distance, drop, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  return canvas;
}

export const spatter: BuiltinBrushSpec = {
  id: 'builtin-spatter',
  name: 'スプレー',
  category: 'spray',
  spacingRatio: 0.08,
  rotateJitter: true,
  // 飛沫。粒の大きさも飛ぶ場所も大きくばらつく
  defaults: { size: 60, opacity: 0.7, pressureSize: false, pressureOpacity: true },
  feel: {
    opacityResponse: { min: 0.2, max: 1, curve: 1.2 },
    sizeJitter: 0.3,
    scatter: 0.22,
    flow: 0.7,
  },
  createTip,
};
