export interface ShapePoint {
  x: number;
  y: number;
}

export type ShapeKind = 'line' | 'rect' | 'ellipse' | 'curve' | 'arrow';

const ANGLE_SNAP_STEP = Math.PI / 4;
// 矢じりは軸の長さに合わせて伸び縮みさせる。短すぎ長すぎを避けるため上下限を置く
const ARROW_HEAD_RATIO = 0.22;
const ARROW_HEAD_MIN_PX = 8;
const ARROW_HEAD_MAX_PX = 140;
const ARROW_HEAD_ANGLE = Math.PI / 7;
const SAMPLE_STEP_PX = 3;
const MIN_SAMPLES = 16;
const MAX_SAMPLES = 720;

export function snapLineEnd(start: ShapePoint, end: ShapePoint): ShapePoint {
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  if (length === 0) {
    return end;
  }
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const snapped = Math.round(angle / ANGLE_SNAP_STEP) * ANGLE_SNAP_STEP;
  return {
    x: start.x + Math.cos(snapped) * length,
    y: start.y + Math.sin(snapped) * length,
  };
}

export function constrainSquareEnd(start: ShapePoint, end: ShapePoint): ShapePoint {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const size = Math.max(Math.abs(dx), Math.abs(dy));
  return {
    x: start.x + Math.sign(dx || 1) * size,
    y: start.y + Math.sign(dy || 1) * size,
  };
}

export function shapeOutline(
  kind: ShapeKind,
  start: ShapePoint,
  end: ShapePoint,
  control: ShapePoint | null,
  constrain: boolean,
): ShapePoint[] {
  switch (kind) {
    case 'line': {
      const lineEnd = constrain ? snapLineEnd(start, end) : end;
      return [start, lineEnd];
    }
    case 'rect': {
      const corner = constrain ? constrainSquareEnd(start, end) : end;
      return [
        start,
        { x: corner.x, y: start.y },
        corner,
        { x: start.x, y: corner.y },
        start,
      ];
    }
    case 'ellipse': {
      const corner = constrain ? constrainSquareEnd(start, end) : end;
      return sampleEllipse(start, corner);
    }
    case 'arrow': {
      const arrowEnd = constrain ? snapLineEnd(start, end) : end;
      return arrowOutline(start, arrowEnd);
    }
    case 'curve': {
      const controlPoint = control ?? {
        x: (start.x + end.x) / 2,
        y: (start.y + end.y) / 2,
      };
      return sampleQuadBezier(start, controlPoint, end);
    }
    default:
      throw new Error(`未対応の図形種別です (${kind satisfies never})`);
  }
}

// 軸 → 矢じりの底辺中央 → 片翼 → 先端 → もう片翼 → 底辺中央、と一筆で辿る。
// 途中で線が途切れないよう、軸は矢じりの底辺までで止める
function arrowOutline(start: ShapePoint, end: ShapePoint): ShapePoint[] {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) {
    return [start, end];
  }
  const angle = Math.atan2(dy, dx);
  const headLength = Math.min(
    length,
    ARROW_HEAD_MAX_PX,
    Math.max(ARROW_HEAD_MIN_PX, length * ARROW_HEAD_RATIO),
  );
  const barb = (side: number): ShapePoint => ({
    x: end.x - Math.cos(angle + side * ARROW_HEAD_ANGLE) * headLength,
    y: end.y - Math.sin(angle + side * ARROW_HEAD_ANGLE) * headLength,
  });
  const baseDistance = headLength * Math.cos(ARROW_HEAD_ANGLE);
  const baseCenter: ShapePoint = {
    x: end.x - Math.cos(angle) * baseDistance,
    y: end.y - Math.sin(angle) * baseDistance,
  };
  return [start, baseCenter, barb(-1), end, barb(1), baseCenter];
}

function sampleEllipse(start: ShapePoint, end: ShapePoint): ShapePoint[] {
  const centerX = (start.x + end.x) / 2;
  const centerY = (start.y + end.y) / 2;
  const radiusX = Math.abs(end.x - start.x) / 2;
  const radiusY = Math.abs(end.y - start.y) / 2;
  const perimeter =
    Math.PI *
    (3 * (radiusX + radiusY) -
      Math.sqrt((3 * radiusX + radiusY) * (radiusX + 3 * radiusY)));
  const samples = Math.min(
    MAX_SAMPLES,
    Math.max(MIN_SAMPLES, Math.ceil(perimeter / SAMPLE_STEP_PX)),
  );
  const points: ShapePoint[] = [];
  for (let i = 0; i <= samples; i++) {
    const t = (i / samples) * Math.PI * 2;
    points.push({
      x: centerX + Math.cos(t) * radiusX,
      y: centerY + Math.sin(t) * radiusY,
    });
  }
  return points;
}

function sampleQuadBezier(
  start: ShapePoint,
  control: ShapePoint,
  end: ShapePoint,
): ShapePoint[] {
  const approxLength =
    Math.hypot(control.x - start.x, control.y - start.y) +
    Math.hypot(end.x - control.x, end.y - control.y);
  const samples = Math.min(
    MAX_SAMPLES,
    Math.max(MIN_SAMPLES, Math.ceil(approxLength / SAMPLE_STEP_PX)),
  );
  const points: ShapePoint[] = [];
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const u = 1 - t;
    points.push({
      x: u * u * start.x + 2 * u * t * control.x + t * t * end.x,
      y: u * u * start.y + 2 * u * t * control.y + t * t * end.y,
    });
  }
  return points;
}
