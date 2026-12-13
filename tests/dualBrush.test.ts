import { describe, expect, it } from 'vitest';
import { dualPlacements } from '@/engine/dualBrush';
import { seededRandom } from '@/engine/brush';

describe('dualPlacements', () => {
  it('指定した数だけ、散布の範囲に置く', () => {
    const placements = dualPlacements(seededRandom(1), 40, 0.5, 1, 5);
    expect(placements).toHaveLength(5);
    for (const placement of placements) {
      expect(Math.abs(placement.dx)).toBeLessThanOrEqual(20);
      expect(Math.abs(placement.dy)).toBeLessThanOrEqual(20);
      expect(placement.size).toBe(20);
    }
  });

  it('散布 0 なら中心に重ねる', () => {
    const placements = dualPlacements(seededRandom(2), 40, 1, 0, 3);
    for (const placement of placements) {
      expect(placement.dx).toBeCloseTo(0);
      expect(placement.dy).toBeCloseTo(0);
    }
  });

  it('数や大きさが小さすぎても 1 個以上・1 画素以上にする', () => {
    const placements = dualPlacements(seededRandom(3), 2, 0, 0, 0);
    expect(placements).toHaveLength(1);
    expect(placements[0].size).toBeGreaterThanOrEqual(1);
  });
});
