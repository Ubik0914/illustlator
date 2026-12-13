import type { BuiltinBrushSpec } from './types';
import { createChunkTip } from './tips';

function createTip(size = 256): HTMLCanvasElement {
  // 木炭はチョークより崩れやすいので、縁の欠けを大きくする
  return createChunkTip(size, 0.8, 0x5f356495, 0.24);
}

export const charcoal: BuiltinBrushSpec = {
  id: 'builtin-charcoal',
  name: '木炭',
  category: 'dry',
  spacingRatio: 0.07,
  textured: true,
  rotateJitter: true,
  // いちばん荒い道具。太さも位置も大きくばらつき、紙の目にも深く食い込む
  defaults: { size: 46, opacity: 0.85, pressureSize: true, pressureOpacity: true },
  feel: {
    sizeResponse: { min: 0.8, max: 1.8, curve: 0.9 },
    opacityResponse: { min: 0.25, max: 1, curve: 0.8 },
    sizeJitter: 0.22,
    scatter: 0.09,
    grainStrength: 1,
  },
  createTip,
};
