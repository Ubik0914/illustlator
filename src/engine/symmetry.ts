import type { SymmetryConfig } from '@/state/store';

export interface SymmetryPoint {
  x: number;
  y: number;
}

// 対称定規の設定にしたがって、指定した点を写した先の位置を返す（元の点そのものは含まない）
export function symmetryCopies(x: number, y: number, symmetry: SymmetryConfig): SymmetryPoint[] {
  const dx = x - symmetry.center.x;
  const dy = y - symmetry.center.y;
  if (symmetry.kind === 'mirror') {
    const rad = (symmetry.angle * Math.PI) / 180;
    const cos2 = Math.cos(2 * rad);
    const sin2 = Math.sin(2 * rad);
    return [
      {
        x: symmetry.center.x + dx * cos2 + dy * sin2,
        y: symmetry.center.y + dx * sin2 - dy * cos2,
      },
    ];
  }
  const count = Math.min(16, Math.max(2, Math.round(symmetry.count)));
  const points: SymmetryPoint[] = [];
  for (let i = 1; i < count; i++) {
    const theta = (2 * Math.PI * i) / count;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    points.push({
      x: symmetry.center.x + dx * cos - dy * sin,
      y: symmetry.center.y + dx * sin + dy * cos,
    });
  }
  return points;
}
