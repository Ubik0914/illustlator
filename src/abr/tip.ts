import type { AbrBrushData } from './parser';

export function tipToCanvas(brush: AbrBrushData): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = brush.width;
  canvas.height = brush.height;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(brush.width, brush.height);
  for (let i = 0; i < brush.alpha.length; i++) {
    image.data[i * 4 + 3] = brush.alpha[i];
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

export function renderTipThumbnail(tip: HTMLCanvasElement, size = 44): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#e8e8e8';
  ctx.fillRect(0, 0, size, size);
  const scale = Math.min((size - 6) / tip.width, (size - 6) / tip.height, 1_000);
  const width = tip.width * scale;
  const height = tip.height * scale;
  ctx.drawImage(tip, (size - width) / 2, (size - height) / 2, width, height);
  return canvas;
}
