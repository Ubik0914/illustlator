export interface RayPoint {
  x: number;
  y: number;
}

// center から angleRad の向きに伸びる直線上の、(x, y) にいちばん近い点を返す。
// 集中線定規・パース定規で、線が決まった向きから外れないようにするために使う
export function projectOntoRay(center: RayPoint, angleRad: number, x: number, y: number): RayPoint {
  const dx = Math.cos(angleRad);
  const dy = Math.sin(angleRad);
  const vx = x - center.x;
  const vy = y - center.y;
  const t = vx * dx + vy * dy;
  return {
    x: center.x + dx * t,
    y: center.y + dy * t,
  };
}

// center から見て (x, y) がどの向きにあるかを角度（ラジアン）で返す
export function angleFromCenter(center: RayPoint, x: number, y: number): number {
  return Math.atan2(y - center.y, x - center.x);
}
