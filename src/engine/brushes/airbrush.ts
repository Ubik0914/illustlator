import type { BuiltinBrushSpec } from './types';

function createTip(size = 256): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(0,0,0,0.35)');
  gradient.addColorStop(0.6, 'rgba(0,0,0,0.12)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

export const airbrush: BuiltinBrushSpec = {
  id: 'builtin-airbrush',
  name: 'エアブラシ',
  category: 'spray',
  // 間隔を詰めると同じ場所に何十回も重なり、一筆で塗りつぶしに近くなる
  spacingRatio: 0.1,
  // 霧を吹き付ける道具なので、一度ではほとんど色がつかず、重ねた回数だけ
  // 濃くなる。一度で乗りきるソフト円ブラシとはここで分かれる。
  // 押し込む強さが吹き出す量になるので、濃さは筆圧に任せる
  defaults: { pressureOpacity: true },
  feel: { flow: 0.12, opacityResponse: { min: 0.28, max: 1, curve: 1.2 } },
  createTip,
};
