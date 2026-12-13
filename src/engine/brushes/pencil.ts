import type { BuiltinBrushSpec } from './types';
import { createPencilTip } from './tips';

export const pencil: BuiltinBrushSpec = {
  id: 'builtin-pencil',
  name: '鉛筆',
  category: 'pencil',
  // 先端どうしが重なりすぎると紙の目が潰れるため、他より広めに置く
  spacingRatio: 0.05,
  textured: true,
  rotateJitter: true,
  createTip: createPencilTip,
};
