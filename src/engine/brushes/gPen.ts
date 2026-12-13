import type { BuiltinBrushSpec } from './types';
import { createInkTip } from './tips';

function createTip(size = 256): HTMLCanvasElement {
  // 紙にわずかにインクがにじむぶん、製図ペンよりは縁をやわらかくする
  return createInkTip(size, 0.9);
}

export const gPen: BuiltinBrushSpec = {
  id: 'builtin-g-pen',
  name: 'G ペン',
  category: 'pen',
  spacingRatio: 0.01,
  // 漫画の主線用。軽く触れると細く、ぐっと押し込んで初めて太くなる。
  // この「押し込んでから開く」効き方が G ペンらしさの正体
  defaults: { size: 14, opacity: 1, pressureSize: true, pressureOpacity: false },
  feel: { sizeResponse: { min: 0.45, max: 3.2, curve: 1.7 } },
  createTip,
};
