export interface FillRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FillResult {
  alpha: Uint8Array;
  rect: FillRect;
}

export function computeFillMask(
  reference: Uint8ClampedArray,
  width: number,
  height: number,
  seedX: number,
  seedY: number,
  tolerance: number,
  gapClose: number,
  antialias = true,
): FillResult | null {
  const x = Math.floor(seedX);
  const y = Math.floor(seedY);
  if (x < 0 || y < 0 || x >= width || y >= height) {
    return null;
  }
  const total = width * height;
  const seedIndex = y * width + x;
  const seedOffset = seedIndex * 4;
  const seedR = reference[seedOffset];
  const seedG = reference[seedOffset + 1];
  const seedB = reference[seedOffset + 2];
  const seedA = reference[seedOffset + 3];

  const matches = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    const offset = i * 4;
    const diff = Math.max(
      Math.abs(reference[offset] - seedR),
      Math.abs(reference[offset + 1] - seedG),
      Math.abs(reference[offset + 2] - seedB),
      Math.abs(reference[offset + 3] - seedA),
    );
    matches[i] = diff <= tolerance ? 1 : 0;
  }

  let barrier = invert(matches);
  if (gapClose > 0) {
    const closed = dilate(barrier, width, height, gapClose);
    if (closed[seedIndex]) {
      // 隙間閉じの膨張がクリック位置まで達した場合は隙間閉じなしで塗る
      barrier = invert(matches);
    } else {
      barrier = closed;
    }
  }

  const filled = floodFill(barrier, width, height, seedIndex);
  if (!filled) {
    return null;
  }
  if (gapClose > 0) {
    growIntoMatches(filled, matches, width, height, gapClose);
  }

  const rect = maskBounds(filled, width, height);
  if (!rect) {
    return null;
  }
  if (!antialias) {
    const alpha = new Uint8Array(rect.width * rect.height);
    for (let ry = 0; ry < rect.height; ry++) {
      for (let rx = 0; rx < rect.width; rx++) {
        alpha[ry * rect.width + rx] = filled[(rect.y + ry) * width + (rect.x + rx)] ? 255 : 0;
      }
    }
    return { alpha, rect };
  }
  return { alpha: antialiasMask(filled, width, height, rect), rect };
}

function invert(source: Uint8Array): Uint8Array {
  const out = new Uint8Array(source.length);
  for (let i = 0; i < source.length; i++) {
    out[i] = source[i] ? 0 : 1;
  }
  return out;
}

function dilate(source: Uint8Array, width: number, height: number, iterations: number): Uint8Array {
  let current = source;
  for (let step = 0; step < iterations; step++) {
    const next = new Uint8Array(current);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (next[i]) {
          continue;
        }
        if (
          (x > 0 && current[i - 1]) ||
          (x < width - 1 && current[i + 1]) ||
          (y > 0 && current[i - width]) ||
          (y < height - 1 && current[i + width])
        ) {
          next[i] = 1;
        }
      }
    }
    current = next;
  }
  return current;
}

function floodFill(
  barrier: Uint8Array,
  width: number,
  height: number,
  seedIndex: number,
): Uint8Array | null {
  if (barrier[seedIndex]) {
    return null;
  }
  const filled = new Uint8Array(barrier.length);
  const stack: number[] = [seedIndex];
  filled[seedIndex] = 1;
  while (stack.length > 0) {
    const index = stack.pop()!;
    const x = index % width;
    const y = (index - x) / width;
    if (x > 0 && !filled[index - 1] && !barrier[index - 1]) {
      filled[index - 1] = 1;
      stack.push(index - 1);
    }
    if (x < width - 1 && !filled[index + 1] && !barrier[index + 1]) {
      filled[index + 1] = 1;
      stack.push(index + 1);
    }
    if (y > 0 && !filled[index - width] && !barrier[index - width]) {
      filled[index - width] = 1;
      stack.push(index - width);
    }
    if (y < height - 1 && !filled[index + width] && !barrier[index + width]) {
      filled[index + width] = 1;
      stack.push(index + width);
    }
  }
  return filled;
}

function growIntoMatches(
  filled: Uint8Array,
  matches: Uint8Array,
  width: number,
  height: number,
  iterations: number,
): void {
  for (let step = 0; step < iterations; step++) {
    const additions: number[] = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (filled[i] || !matches[i]) {
          continue;
        }
        if (
          (x > 0 && filled[i - 1]) ||
          (x < width - 1 && filled[i + 1]) ||
          (y > 0 && filled[i - width]) ||
          (y < height - 1 && filled[i + width])
        ) {
          additions.push(i);
        }
      }
    }
    if (additions.length === 0) {
      break;
    }
    for (const i of additions) {
      filled[i] = 1;
    }
  }
}

function maskBounds(filled: Uint8Array, width: number, height: number): FillRect | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (filled[y * width + x]) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) {
    return null;
  }
  const x = Math.max(0, minX - 1);
  const y = Math.max(0, minY - 1);
  return {
    x,
    y,
    width: Math.min(width - 1, maxX + 1) - x + 1,
    height: Math.min(height - 1, maxY + 1) - y + 1,
  };
}

function antialiasMask(
  filled: Uint8Array,
  width: number,
  height: number,
  rect: FillRect,
): Uint8Array {
  const alpha = new Uint8Array(rect.width * rect.height);
  for (let ry = 0; ry < rect.height; ry++) {
    for (let rx = 0; rx < rect.width; rx++) {
      const x = rect.x + rx;
      const y = rect.y + ry;
      const index = y * width + x;
      if (filled[index]) {
        alpha[ry * rect.width + rx] = 255;
        continue;
      }
      if (!hasFilledNeighbor(filled, width, height, x, y)) {
        continue;
      }
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < width && ny < height && filled[ny * width + nx]) {
            sum += 1;
          }
        }
      }
      alpha[ry * rect.width + rx] = Math.round((sum / 9) * 255);
    }
  }
  return alpha;
}

function hasFilledNeighbor(
  filled: Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
): boolean {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) {
        continue;
      }
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < width && ny < height && filled[ny * width + nx]) {
        return true;
      }
    }
  }
  return false;
}
