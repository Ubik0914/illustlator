import { describe, expect, it } from 'vitest';
import { angleFromCenter, projectOntoRay } from '@/engine/perspective';

describe('projectOntoRay', () => {
  it('水平方向（0度）の直線上に、真上の点を投影すると中心に重なる', () => {
    const result = projectOntoRay({ x: 100, y: 100 }, 0, 100, 150);
    expect(result.x).toBeCloseTo(100, 5);
    expect(result.y).toBeCloseTo(100, 5);
  });

  it('水平方向（0度）の直線上に、右上の点を投影するとx成分だけが残る', () => {
    const result = projectOntoRay({ x: 0, y: 0 }, 0, 30, 40);
    expect(result.x).toBeCloseTo(30, 5);
    expect(result.y).toBeCloseTo(0, 5);
  });

  it('垂直方向（90度）の直線上に投影するとy成分だけが残る', () => {
    const result = projectOntoRay({ x: 0, y: 0 }, Math.PI / 2, 30, 40);
    expect(result.x).toBeCloseTo(0, 5);
    expect(result.y).toBeCloseTo(40, 5);
  });

  it('直線上の点はそのまま返る', () => {
    const angle = Math.PI / 6;
    const center = { x: 10, y: 20 };
    const x = center.x + Math.cos(angle) * 50;
    const y = center.y + Math.sin(angle) * 50;
    const result = projectOntoRay(center, angle, x, y);
    expect(result.x).toBeCloseTo(x, 5);
    expect(result.y).toBeCloseTo(y, 5);
  });

  it('中心から見て反対側の点は、直線の反対方向へ投影される', () => {
    const result = projectOntoRay({ x: 0, y: 0 }, 0, -30, 40);
    expect(result.x).toBeCloseTo(-30, 5);
    expect(result.y).toBeCloseTo(0, 5);
  });
});

describe('angleFromCenter', () => {
  it('右方向の点は角度0を返す', () => {
    expect(angleFromCenter({ x: 0, y: 0 }, 10, 0)).toBeCloseTo(0, 5);
  });

  it('下方向の点は角度 PI/2 を返す', () => {
    expect(angleFromCenter({ x: 0, y: 0 }, 0, 10)).toBeCloseTo(Math.PI / 2, 5);
  });
});
