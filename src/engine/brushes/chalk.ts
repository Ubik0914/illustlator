import type { BuiltinBrushSpec } from './types';
import { createChunkTip } from './tips';

function createTip(size = 256): HTMLCanvasElement {
  return createChunkTip(size, 0.88, 0xa1b2c3d4, 0.16);
}

export const chalk: BuiltinBrushSpec = {
  id: 'builtin-chalk',
  name: 'チョーク',
  category: 'dry',
  // 粒どうしが重なりすぎると崩れた縁が埋まるので、鉛筆よりずっと広く置く
  spacingRatio: 0.13,
  textured: true,
  rotateJitter: true,
  // 削れた角を当てて描くので、当たる面が置くたびに変わる
  defaults: { size: 40, opacity: 0.9, pressureSize: false, pressureOpacity: true },
  feel: {
    opacityResponse: { min: 0.35, max: 1, curve: 0.9 },
    // 粉が崩れながら乗るので、鉛筆のように紙の目がそのまま出ることはない。
    // 当たる面が毎回変わり、縁がぼろぼろと崩れる
    sizeJitter: 0.26,
    scatter: 0.14,
    flow: 0.5,
    grainStrength: 0.5,
  },
  createTip,
};
