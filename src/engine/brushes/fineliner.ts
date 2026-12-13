import { NEUTRAL_RESPONSE } from '@/engine/brush';
import type { BuiltinBrushSpec } from './types';
import { createInkTip } from './tips';

function createTip(size = 256): HTMLCanvasElement {
  return createInkTip(size, 1);
}

export const fineliner: BuiltinBrushSpec = {
  id: 'builtin-fineliner',
  name: 'ミリペン',
  category: 'pen',
  spacingRatio: 0.01,
  // 製図ペン。強く押しても細くしても、太さも濃さもまったく変わらない
  defaults: { size: 5, opacity: 1, pressureSize: false, pressureOpacity: false },
  feel: { sizeResponse: NEUTRAL_RESPONSE, opacityResponse: NEUTRAL_RESPONSE },
  createTip,
};
