import { seededRandom } from '@/engine/brush';
import type { BuiltinBrushSpec } from './types';

/**
 * 平筆。毛を平たく並べた筆なので、先端は細長い長方形になる。
 *
 * 向きは押すたびに変わらないため、斜めに寝かせて置く。
 * こうすると縦と横で線幅が変わり、平筆らしい抑揚が出る
 */
function createTip(size = 256): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const random = seededRandom(0x1b873593);
  const halfLong = size * 0.47;
  const halfShort = size * 0.15;

  ctx.translate(size / 2, size / 2);
  ctx.rotate(-Math.PI / 4);
  ctx.fillStyle = 'rgba(0,0,0,0.92)';
  ctx.beginPath();
  ctx.roundRect(-halfLong, -halfShort, halfLong * 2, halfShort * 2, halfShort * 0.35);
  ctx.fill();

  // 毛の隙間は長辺に沿って走る。長辺方向の細い帯を抜いて作る
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#000';
  for (let i = 0; i < 18; i++) {
    const offset = (random() * 2 - 1) * halfShort;
    const thickness = halfShort * (0.04 + random() * 0.12);
    ctx.globalAlpha = 0.3 + random() * 0.6;
    ctx.beginPath();
    ctx.roundRect(-halfLong * (0.7 + random() * 0.35), offset - thickness, halfLong * 1.6, thickness * 2, thickness);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  return canvas;
}

export const flatBristle: BuiltinBrushSpec = {
  id: 'builtin-flat-bristle',
  name: '平筆',
  category: 'brush',
  spacingRatio: 0.04,
  // 平たい穂先。向きで太さが変わるのが持ち味なので、筆圧の効きは控えめにする
  defaults: { size: 40, opacity: 0.95, pressureSize: true, pressureOpacity: false },
  feel: {
    sizeResponse: { min: 0.8, max: 1.7, curve: 1.1 },
    flow: 0.85,
    scatter: 0.015,
  },
  createTip,
};
