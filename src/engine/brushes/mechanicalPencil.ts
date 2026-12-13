import type { BuiltinBrushSpec } from './types';
import { createPencilTip } from './tips';

export const mechanicalPencil: BuiltinBrushSpec = {
  id: 'builtin-mechanical-pencil',
  name: 'シャープペンシル',
  category: 'pencil',
  spacingRatio: 0.04,
  textured: true,
  rotateJitter: true,
  // 芯が細く一定なので太さは変えない。硬い芯なので紙の谷までは届かず、
  // しっかり押さないと濃くならない
  defaults: { size: 4, opacity: 0.9, pressureSize: false, pressureOpacity: true },
  feel: {
    opacityResponse: { min: 0.2, max: 1, curve: 1.5 },
    grainStrength: 0.45,
  },
  createTip: createPencilTip,
};
