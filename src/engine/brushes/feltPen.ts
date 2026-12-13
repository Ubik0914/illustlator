import type { BuiltinBrushSpec } from './types';
import { createInkTip } from './tips';

function createTip(size = 256): HTMLCanvasElement {
  // フェルトの先は繊維でできていて、縁がインクペンほど立たない
  return createInkTip(size, 0.7, 0.96);
}

export const feltPen: BuiltinBrushSpec = {
  id: 'builtin-felt-pen',
  name: 'サインペン',
  category: 'pen',
  spacingRatio: 0.01,
  // フェルトの先。押すと繊維が潰れるぶんだけ太くなるが、
  // 金属の先と違って範囲は狭い。まったく変わらないミリペンとはここで分かれる
  defaults: { size: 12, opacity: 1, pressureSize: true, pressureOpacity: false },
  feel: { sizeResponse: { min: 0.92, max: 1.45, curve: 0.8 }, flow: 0.96 },
  createTip,
};
