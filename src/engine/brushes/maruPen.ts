import type { BuiltinBrushSpec } from './types';
import { createInkTip } from './tips';

function createTip(size = 256): HTMLCanvasElement {
  return createInkTip(size, 0.96);
}

export const maruPen: BuiltinBrushSpec = {
  id: 'builtin-maru-pen',
  name: '丸ペン',
  category: 'pen',
  spacingRatio: 0.01,
  // 細部・描き込み用。G ペンより細く、抑揚も控えめで扱いやすい
  defaults: { size: 5, opacity: 1, pressureSize: true, pressureOpacity: false },
  feel: { sizeResponse: { min: 0.8, max: 1.75, curve: 1.5 } },
  createTip,
};
