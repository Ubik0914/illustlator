import type { BuiltinBrushSpec } from './types';
import { createInkTip } from './tips';

function createTip(size = 256): HTMLCanvasElement {
  // 玉が転がってインクを置くので、線の濃さが均一にならない。少し薄く置く
  return createInkTip(size, 0.86, 0.82);
}

export const ballpoint: BuiltinBrushSpec = {
  id: 'builtin-ballpoint',
  name: 'ボールペン',
  category: 'pen',
  spacingRatio: 0.01,
  // 太さは変わらず、玉の転がりでインクの乗りがまだらになる
  defaults: { size: 4, opacity: 1, pressureSize: false, pressureOpacity: true },
  feel: {
    // 玉が転がってインクを置くので、軽く走らせると目に見えて薄くなる
    opacityResponse: { min: 0.3, max: 1, curve: 0.7 },
    sizeJitter: 0.06,
    flow: 0.8,
  },
  createTip,
};
